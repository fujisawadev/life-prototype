import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { getSettings, q, type Settings } from "./db";
import { buildOpeningRequest, buildSystem, buildTurnNote } from "./persona";
import type { Character, CharacterState, TurnMetrics } from "./types";
import { addLifeEvent, heartbeat, listNotes, recentLife, selfFacts, soulOf, worldNow, worldOfCharacter } from "./life";
import { getWeather, weatherText } from "./weather";

let client: Anthropic | undefined;
const ai = () => (client ??= new Anthropic());

/** 100万トークンあたりのドル（入力、出力、キャッシュ読み、キャッシュ書き） */
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125],
  "claude-sonnet-5-5": [2, 10, 0.1, 2.5],
};

function thinkingOff(model: string): Anthropic.ThinkingConfigParam {
  // Haiku 5.5 は disabled を受け付ける。Sonnet 5.5 は between_tools で思考を止める。
  return (model.startsWith("claude-sonnet-5-5")
    ? { type: "between_tools" }
    : { type: "disabled" }) as Anthropic.ThinkingConfigParam;
}

export async function getCharacter(id: string): Promise<Character | undefined> {
  const rows = await q<Character>(`select id, name, preset, profile, state from characters where id = $1`, [id]);
  return rows[0];
}

export async function listCharacters(): Promise<Character[]> {
  return q<Character>(`select id, name, preset, profile, state from characters order by created_at`);
}

async function getUser() {
  const rows = await q<{ name: string; call_name: string }>(`select name, call_name from app_user where id = 1`);
  return rows[0] ?? { name: "", call_name: "" };
}

async function loadContext(characterId: string) {
  // しばらく起きていなければ、裏で起こしておく（会話は待たない）
  void heartbeat(characterId).catch((e) => console.error("heartbeat", e));
  const [character, settings, user, facts, summaries, world, life, self, notes] = await Promise.all([
    getCharacter(characterId),
    getSettings(),
    getUser(),
    q<{ text: string }>(
      `select text from memories where character_id = $1 and kind = 'fact' and deleted_at is null order by created_at asc limit 60`,
      [characterId],
    ),
    q<{ text: string }>(
      `select text from (select text, created_at from memories where character_id = $1 and kind = 'summary' and deleted_at is null order by created_at desc limit 4) s order by created_at asc`,
      [characterId],
    ),
    worldOfCharacter(characterId),
    recentLife(characterId, 16),
    selfFacts(characterId, 30),
    listNotes(characterId),
  ]);
  const weather = world ? weatherText(world.setting.location, await getWeather(world.setting.location)) : undefined;
  if (!character) throw new Error(`キャラが見つかりません: ${characterId}`);
  return {
    character,
    settings,
    user,
    facts: facts.map((f) => f.text),
    summaries: summaries.map((s) => s.text),
    world,
    life,
    selfFacts: self,
    notes,
    weather,
    soul: soulOf(characterId),
  };
}

type Ctx = Awaited<ReturnType<typeof loadContext>>;
type Live = { ctx: Promise<Ctx>; history: Array<{ role: "user" | "assistant"; text: string }> };
/** 会話中はキャラ・設定・記憶を手元に持つ（返事のたびにデータベースを往復しないため） */
const live = new Map<number, Live>();

function liveSession(sessionId: number, characterId: string): Live {
  let l = live.get(sessionId);
  if (!l) {
    l = { ctx: loadContext(characterId), history: [] };
    l.ctx.catch(() => live.delete(sessionId));
    live.set(sessionId, l);
  }
  return l;
}

const bg = (p: Promise<unknown>) => p.catch((e) => console.error("db", e));

export async function startSession(characterId: string, source: "browser" | "device" | "text"): Promise<number> {
  const rows = await q<{ id: number }>(`insert into sessions (character_id, source) values ($1, $2) returning id`, [
    characterId,
    source,
  ]);
  const id = rows[0].id;
  liveSession(id, characterId); // 先に読み込みを始めておく
  return id;
}

/** 文の区切りで分けて流す。声にするときに1文ずつ合成するため。 */
const SENTENCE_END = /[。！？!?\n]/;

export type ReplyEvent =
  | { type: "sentence"; text: string; atMs: number }
  | { type: "done"; text: string; metrics: TurnMetrics };

async function* streamReply(
  sessionId: number,
  characterId: string,
  userText: string | null,
  opts: { opening?: boolean; modelOverride?: Settings["model"] } = {},
): AsyncGenerator<ReplyEvent> {
  const t0 = Date.now();
  const l = liveSession(sessionId, characterId);
  const ctx = await l.ctx;
  const model = opts.modelOverride ?? ctx.settings.model;
  const system = buildSystem({
    profile: ctx.character.profile,
    userName: ctx.user.name,
    callName: ctx.user.call_name,
    facts: ctx.facts,
    summaries: ctx.summaries,
    settings: ctx.settings,
    world: ctx.world,
    life: ctx.life,
    selfFacts: ctx.selfFacts,
    soul: ctx.soul,
    notes: ctx.notes,
  });
  const history = l.history.slice(-20);

  const messages: Anthropic.MessageParam[] = [];
  for (const h of history) {
    const last = messages[messages.length - 1];
    if (!last && h.role === "assistant") messages.push({ role: "user", content: "（会話開始）" });
    messages.push({ role: h.role, content: h.text });
  }
  const userContent = opts.opening
    ? buildOpeningRequest(ctx.character.state, ctx.summaries.length > 0)
    : (userText ?? "");
  messages.push({ role: "user", content: userContent });
  messages.push({
    role: "system",
    content: buildTurnNote({
      profile: ctx.character.profile,
      state: ctx.character.state,
      settings: ctx.settings,
      userName: ctx.user.name,
      callName: ctx.user.call_name,
      world: ctx.world,
      weather: ctx.weather,
    }),
  } as unknown as Anthropic.MessageParam);

  if (userText && !opts.opening) {
    l.history.push({ role: "user", text: userText });
    bg(q(`insert into turns (session_id, role, text) values ($1, 'user', $2)`, [sessionId, userText]));
  }

  const stream = ai().messages.stream({
    model,
    max_tokens: 400,
    thinking: thinkingOff(model),
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages,
  });

  let full = "";
  let buf = "";
  let firstTokenMs = -1;
  let firstSentenceMs = -1;
  for await (const ev of stream) {
    if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
      if (firstTokenMs < 0) firstTokenMs = Date.now() - t0;
      full += ev.delta.text;
      buf += ev.delta.text;
      let idx: number;
      while ((idx = buf.search(SENTENCE_END)) >= 0) {
        const sentence = buf.slice(0, idx + 1).trim();
        buf = buf.slice(idx + 1);
        if (sentence) {
          if (firstSentenceMs < 0) firstSentenceMs = Date.now() - t0;
          yield { type: "sentence", text: sentence, atMs: Date.now() - t0 };
        }
      }
    }
  }
  const rest = buf.trim();
  if (rest) {
    if (firstSentenceMs < 0) firstSentenceMs = Date.now() - t0;
    yield { type: "sentence", text: rest, atMs: Date.now() - t0 };
  }
  const final = await stream.finalMessage();
  const u = final.usage;
  const price = PRICES[model] ?? PRICES["claude-haiku-5-5"];
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const cacheWrite = u.cache_creation_input_tokens ?? 0;
  const metrics: TurnMetrics = {
    model,
    firstTokenMs,
    firstSentenceMs,
    totalMs: Date.now() - t0,
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    costUsd:
      (u.input_tokens * price[0] + u.output_tokens * price[1] + cacheRead * price[2] + cacheWrite * price[3]) / 1e6,
  };
  const text = full.trim();
  l.history.push({ role: "assistant", text });
  await q(`insert into turns (session_id, role, text, metrics) values ($1, 'assistant', $2, $3)`, [
    sessionId,
    text,
    JSON.stringify(metrics),
  ]);
  yield { type: "done", text, metrics };
}

export function reply(sessionId: number, characterId: string, userText: string, modelOverride?: Settings["model"]) {
  return streamReply(sessionId, characterId, userText, { modelOverride });
}

export function opening(sessionId: number, characterId: string) {
  return streamReply(sessionId, characterId, null, { opening: true });
}

/** 音声側の計測値を、最後の返事の記録に足す */
export async function addTurnMetrics(sessionId: number, extra: Partial<TurnMetrics>): Promise<void> {
  await q(
    `update turns set metrics = coalesce(metrics, '{}'::jsonb) || $2::jsonb where id = (select max(id) from turns where session_id = $1 and role = 'assistant')`,
    [sessionId, JSON.stringify(extra)],
  );
}

const SessionDigest = z.object({
  summary: z.string().describe("この会話のあらすじ。2〜3文。あとで思い出すため"),
  facts: z
    .array(z.string())
    .describe("相手について新しく分かった、長く覚えておく価値のある事実。各1文。予定は日付つきで。なければ空"),
  diary: z.string().describe("キャラ自身の視点で書く、今日の短い日記。3〜4文。キャラの口調で"),
  userName: z.string().describe("相手が名乗った名前や呼んでほしい名前。分からなければ空文字"),
  closeness: z.number().describe("この会話で関係が深まった度合い。0（変化なし）〜2（大きく深まった）"),
  selfFacts: z
    .array(z.string())
    .describe("キャラが自分自身や自分の暮らしについて、この会話で新しく言ったこと（あとで矛盾させないため）。各1文。なければ空"),
  lifeNote: z.string().describe("キャラの暮らしの記録として残す1文。窓で相手と何を話したか。主語を省いた短い記録"),
  toldIds: z.array(z.number()).describe("「話したいことリスト」のうち、この会話でキャラが実際に話した項目の番号。なければ空"),
  moodAfter: z
    .object({ label: z.string(), why: z.string() })
    .describe("会話のあとのキャラの気分。会話で変わらなければ、会話前の気分のまま"),
});

/** 会話の終わりに、要約・事実・日記を作って記憶に入れる（リフレクション）。 */
export async function endSession(sessionId: number): Promise<{ summarized: boolean }> {
  const sessions = await q<{ character_id: string; summarized: boolean }>(
    `select character_id, summarized from sessions where id = $1`,
    [sessionId],
  );
  const s = sessions[0];
  live.delete(sessionId);
  if (!s || s.summarized) return { summarized: false };
  await q(`update sessions set ended_at = now() where id = $1`, [sessionId]);
  const turns = await q<{ role: string; text: string }>(
    `select role, text from turns where session_id = $1 order by id`,
    [sessionId],
  );
  const userTurns = turns.filter((t) => t.role === "user").length;
  if (userTurns < 2) return { summarized: false };

  const ctx = await loadContext(s.character_id);
  const transcript = turns
    .map((t) => `${t.role === "user" ? "相手" : ctx.character.name}：${t.text}`)
    .join("\n");
  const res = await ai().messages.parse({
    model: "claude-haiku-5-5",
    max_tokens: 2000,
    output_config: { format: zodOutputFormat(SessionDigest) },
    messages: [
      {
        role: "user",
        content: `あなたは会話の記録係です。次は「${ctx.character.name}」と相手の会話です。すでに覚えている事実は次のとおりです。重複する事実は出さないでください。\n\n# すでに覚えている事実（相手について）\n${ctx.facts.map((f) => `- ${f}`).join("\n") || "- なし"}\n\n# キャラがすでに自分について言ったこと\n${ctx.selfFacts.map((f) => `- ${f}`).join("\n") || "- なし"}\n\n# 話したいことリスト（番号つき）\n${ctx.notes.filter((n) => n.kind === "to_tell").map((n) => `- (${n.id}) ${n.title}`).join("\n") || "- なし"}\n\n# 会話前のキャラの気分\n${ctx.character.state.mood ? `${ctx.character.state.mood.label}（${ctx.character.state.mood.why}）` : "ふつう"}\n\n# 会話\n${transcript}`,
      },
    ],
  });
  const d = res.parsed_output;
  if (!d) return { summarized: false };
  const cid = s.character_id;
  await q(`insert into memories (character_id, kind, text, session_id) values ($1, 'summary', $2, $3)`, [
    cid,
    d.summary,
    sessionId,
  ]);
  for (const f of d.facts) {
    await q(`insert into memories (character_id, kind, text, session_id) values ($1, 'fact', $2, $3)`, [
      cid,
      f,
      sessionId,
    ]);
  }
  if (d.diary) {
    await q(`insert into memories (character_id, kind, text, session_id) values ($1, 'diary', $2, $3)`, [
      cid,
      d.diary,
      sessionId,
    ]);
  }
  if (d.userName) {
    await q(`update app_user set name = $1 where id = 1 and (name = '' or name = 'あなた')`, [d.userName]);
  }
  if (d.lifeNote) await addLifeEvent(cid, "talk", d.lifeNote);
  for (const f of d.selfFacts ?? []) await addLifeEvent(cid, "self", f);
  if (d.toldIds?.length) {
    await q(`update notes set status = 'done', updated_at = now() where character_id = $1 and kind = 'to_tell' and id = any($2::int[])`, [cid, d.toldIds]);
  }
  // 生活の状態は、会話の最中に進んでいる場合があるので読み直す
  const fresh = (await getCharacter(cid))?.state ?? ctx.character.state;
  const state: CharacterState = { ...fresh };
  if (d.moodAfter?.label) state.mood = d.moodAfter;
  const nowW = ctx.world ? worldNow(ctx.world) : new Date();
  const today = nowW.toISOString().slice(0, 10);
  const lastDay = state.lastTalkedAt?.slice(0, 10);
  if (lastDay !== today) state.talkDays = (state.talkDays ?? 0) + 1;
  state.lastTalkedAt = nowW.toISOString();
  state.totalTurns = (state.totalTurns ?? 0) + userTurns;
  // 関係の段階は、話した日数と深まりの度合いでゆっくり上がる
  const score = (state.talkDays ?? 0) + Math.round(d.closeness);
  state.stage = score >= 20 ? 4 : score >= 10 ? 3 : score >= 5 ? 2 : score >= 2 ? 1 : 0;
  await q(`update characters set state = $2, updated_at = now() where id = $1`, [cid, JSON.stringify(state)]);
  await q(`update sessions set summarized = true where id = $1`, [sessionId]);
  return { summarized: true };
}
