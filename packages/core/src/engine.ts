import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { getSettings, q, userOfCharacter, type Settings } from "./db";
import { buildOpeningRequest, buildSystem, buildTurnNote, coreBlock, stripSpeechTags, type OpeningScene } from "./persona";
import type { Character, CharacterState, TurnMetrics } from "./types";
import { VOICES } from "./presets";
import { addLifeEvent, bondReasons, heartbeat, jst, listNotes, openRequests, recentLife, selfFacts, soulOf, worldNow, worldOfCharacter } from "./life";
import { describeRoom, listThings, roomOn } from "./room";
import { describeViews, loadOther, ownerRef, updateViews, type View } from "./others";
import { addConcern, concernsOn, describeConcerns, openConcerns, settleConcern, type Concern } from "./concerns";
import { getWeather, weatherText } from "./weather";
import { appraise, describeInner, describeRelation, loadInner, saveInner, stanceNow, temperamentOf, tickBody, type Inner } from "./inner";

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

/** その人のキャラ。ownerId を省くと全員分（管理用） */
export async function listCharacters(ownerId?: number): Promise<Character[]> {
  if (ownerId === undefined) return q<Character>(`select id, name, preset, profile, state from characters order by created_at`);
  return q<Character>(`select id, name, preset, profile, state from characters where owner_id = $1 order by created_at`, [ownerId]);
}


async function loadContext(characterId: string) {
  // しばらく起きていなければ、裏で起こしておく（会話は待たない）
  void heartbeat(characterId).catch((e) => console.error("heartbeat", e));
  const [character, settings, user, facts, summaries, world, life, self, notes, requests, concerns, reasons] = await Promise.all([
    getCharacter(characterId),
    getSettings(),
    userOfCharacter(characterId),
    q<{ text: string }>(
      `select text from memories where character_id = $1 and kind = 'fact' and deleted_at is null order by created_at asc limit 60`,
      [characterId],
    ),
    q<{ text: string }>(
      `select text from (select text, created_at from memories where character_id = $1 and kind = 'summary' and deleted_at is null order by created_at desc limit 4) s order by created_at asc`,
      [characterId],
    ),
    worldOfCharacter(characterId),
    recentLife(characterId, 40),
    selfFacts(characterId, 30),
    listNotes(characterId),
    openRequests(characterId),
    openConcerns(characterId),
    bondReasons(characterId),
  ]);
  const other = await ownerRef(characterId);
  const views = other ? (await loadOther(characterId, other)).views : [];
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
    requests,
    weather,
    soul: soulOf(characterId),
    concerns: concernsOn() ? concerns : undefined,
    room: roomOn() ? describeRoom(await listThings(characterId)) : undefined,
    reasons,
    other,
    views,
    innerText: innerTextOf(character.profile, await loadInner(characterId), reasons, views),
  };
}

/** 会話に渡す「いまの内側」：状態、関係（理由つき）、いまの相手への出方 */
function innerTextOf(profile: Character["profile"], i: Inner, reasons: string[], views: View[] = []): string {
  return [describeInner(i), describeRelation(i, reasons), describeViews(views), stanceNow(profile, i)].filter(Boolean).join("\n");
}

type Ctx = Awaited<ReturnType<typeof loadContext>>;
type Live = {
  ctx: Promise<Ctx>;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  hist: Promise<void>;
  /** この会話のうち、もう受け止め（気分・関係の更新）が済んだ発言の数 */
  appraised: number;
  /** 進行中の受け止め */
  appraising?: Promise<void>;
};
/** 会話中はキャラ・設定・記憶を手元に持つ（返事のたびにデータベースを往復しないため） */
const live = new Map<number, Live>();

function liveSession(sessionId: number, characterId: string): Live {
  let l = live.get(sessionId);
  if (!l) {
    const history: Live["history"] = [];
    // 会話は1本の流れ：本体・web・ハルからの話しかけを区別せず、直近の流れを引き継ぐ
    const hist = q<{ role: "user" | "assistant"; text: string }>(
      `select t.role, t.text from turns t join sessions s on s.id = t.session_id
       where s.character_id = $1 and t.session_id <> $2 and t.created_at > now() - interval '12 hours'
       order by t.id desc limit 20`,
      [characterId, sessionId],
    )
      .then((rows) => {
        history.unshift(...rows.reverse());
      })
      .catch((e) => console.error("history", e));
    l = { ctx: loadContext(characterId), history, hist, appraised: 0 };
    l.ctx.catch(() => live.delete(sessionId));
    live.set(sessionId, l);
  }
  return l;
}

/**
 * 聞きながら話す音声モデル（GPT-Live）に渡す、その子の指示文。
 * 人格・記憶・暮らし・いまの状態・直近の会話を、1つの文章にまとめる。
 */
export async function liveVoiceContext(sessionId: number, characterId: string): Promise<{ instructions: string; gender: "f" | "m"; name: string; voice: string }> {
  const l = liveSession(sessionId, characterId);
  const ctx = await l.ctx;
  await l.hist;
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
    requests: ctx.requests,
    concerns: ctx.concerns,
    room: ctx.room,
    live: true,
  });
  const note = buildTurnNote({
    profile: ctx.character.profile,
    state: ctx.character.state,
    settings: ctx.settings,
    userName: ctx.user.name,
    callName: ctx.user.call_name,
    world: ctx.world,
    weather: ctx.weather,
    innerText: ctx.innerText,
  });
  const name = ctx.character.profile.identity.name;
  const recent = l.history.slice(-20).map((h) => `${h.role === "user" ? "相手" : name}：${h.text}`).join("\n");
  const gender = VOICES.find((v) => v.name === ctx.character.profile.voice.name)?.gender ?? "f";
  return {
    instructions: `${system}\n\n# いま\n${note}${recent ? `\n\n# 直近の会話（12時間以内）\n${recent}` : ""}`,
    gender,
    name,
    voice: ctx.character.profile.voice.name,
  };
}

/**
 * 保存していない下書きのキャラで、返事を1つ書く（キャラの実験台用）。記憶や暮らしは使わず、人格と話し方だけで書く。
 * 返すのは読み上げ用の文（演技タグつき）。
 */
export async function draftReply(
  profile: Character["profile"],
  userName: string,
  messages: Array<{ role: "user" | "assistant"; text: string }>,
): Promise<string> {
  const settings = await getSettings();
  const system = buildSystem({ profile, userName, callName: userName, facts: [], summaries: [], settings });
  const res = await ai().messages.create({
    model: settings.model,
    max_tokens: 2000,
    thinking: thinkingOff(settings.model),
    system,
    messages: messages.map((m) => ({ role: m.role, content: m.text })),
  });
  return res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
}

/** 音声モデルが聞き取った・話した文を、会話の記録に残す */
export function recordTurn(sessionId: number, role: "user" | "assistant", text: string): void {
  const t = text.trim();
  if (!t) return;
  live.get(sessionId)?.history.push({ role, text: t });
  bg(q(`insert into turns (session_id, role, text) values ($1, $2, $3)`, [sessionId, role, t]));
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
  /** text は表示・記録用（演技タグなし）、speech は読み上げ用（演技タグつき） */
  | { type: "sentence"; text: string; speech: string; atMs: number }
  | { type: "done"; text: string; metrics: TurnMetrics };

async function* streamReply(
  sessionId: number,
  characterId: string,
  userText: string | null,
  opts: {
    opening?: boolean;
    scene?: OpeningScene;
    modelOverride?: Settings["model"];
    /**
     * 返事を出してよいかの判定（自分への話しかけか）。これを待たずに返事を作り始め、
     * 最初の文を出す前に結果を確かめる。false なら何も出さず、記録もしない。
     */
    gate?: Promise<boolean>;
    /** 相手に遮られたら、返事づくりを止める */
    signal?: AbortSignal;
  } = {},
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
    requests: ctx.requests,
    concerns: ctx.concerns,
    room: ctx.room,
  });
  await l.hist;
  const history = l.history.slice(-20);

  const messages: Anthropic.MessageParam[] = [];
  for (const h of history) {
    const last = messages[messages.length - 1];
    if (!last && h.role === "assistant") messages.push({ role: "user", content: "（会話開始）" });
    messages.push({ role: h.role, content: h.text });
  }
  const userContent = opts.opening
    ? buildOpeningRequest(ctx.character.state, ctx.summaries.length > 0, opts.scene)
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
      innerText: ctx.innerText,
      recentOpenings: [...new Set(history.filter((h) => h.role === "assistant").slice(-3).map((h) => h.text.slice(0, 3)))],
      askedLast: /[？?]\s*$/.test([...history].reverse().find((h) => h.role === "assistant")?.text ?? ""),
    }),
  } as unknown as Anthropic.MessageParam);

  const commitUser = () => {
    if (userText && !opts.opening) {
      l.history.push({ role: "user", text: userText });
      bg(q(`insert into turns (session_id, role, text) values ($1, 'user', $2)`, [sessionId, userText]));
    }
  };
  if (!opts.gate) commitUser();

  const open = () => {
    const s = ai().messages.stream({
      model,
      // 上限は、返事の長さを決めるものではない（長さは指示と状態で決まる）。Sonnet 5.5 は、返事の前に考えることがあり、
      // その分もこの上限に数えられる。400 だと、考えるだけで使い切って、返事が空や途中切れになった（2026-12-15 の町の試験、5日目）
      max_tokens: 2000,
      thinking: thinkingOff(model),
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages,
    });
    // 判定を待たずに作り始めた返事は、判定が no なら止めて捨てる
    s.on("error", () => {});
    return s;
  };
  let stream = open();
  /**
   * 直前に渡した確認の文（「あなたは◯◯。一人称…」）を、そのまま返事として言い始めることが、まれにある
   * （2026-12-15 の試験で、Sonnet 5.5 の約70回の返事のうち1回）。声に出る前に気づいて、1回だけ作り直す。
   */
  const leakHead = `あなたは${ctx.character.profile.identity.name}。`;
  let retried = false;
  let gateOk: boolean | undefined = opts.gate ? undefined : true;
  const passGate = async () => {
    if (gateOk === undefined) {
      gateOk = await opts.gate!.catch(() => true);
      if (gateOk) commitUser();
      else stream.abort();
    }
    return gateOk;
  };

  let full = "";
  /**
   * かっこ書き（気持ちや状況の説明）を、声に出す前に取り除く。
   * 指示で禁じていても、ときどき「（うれしそうに）」「（ハルの気分：…）」のように漏れるため、仕組みで止める。
   */
  let parenDepth = 0;
  /** ＊ため息まじりに＊ のように、星印で囲んだト書きの中にいるか */
  let inStars = false;
  let rawAll = "";
  const dropParens = (chunk: string): string => {
    let out = "";
    for (const ch of chunk) {
      if (ch === "*" || ch === "＊") inStars = !inStars;
      else if (ch === "\n" && inStars) inStars = false; // 閉じ忘れは、行の終わりで打ち切る
      else if (inStars) continue;
      else if (ch === "（" || ch === "(") parenDepth++;
      else if ((ch === "）" || ch === ")") && parenDepth > 0) parenDepth--;
      else if (parenDepth === 0) out += ch;
    }
    return out;
  };
  /** 遮られたとき：そこまでの返事を、途中で切れた形で残す（次の返事が流れを踏まえられるように） */
  const cutShort = () => {
    stream.abort();
    const said = stripSpeechTags(full);
    if (gateOk && said) {
      l.history.push({ role: "assistant", text: `${said}…` });
      bg(q(`insert into turns (session_id, role, text) values ($1, 'assistant', $2)`, [sessionId, `${said}…`]));
    }
  };
  let buf = "";
  let firstTokenMs = -1;
  let firstSentenceMs = -1;
  attempt: while (true) {
  for await (const ev of stream) {
    if (opts.signal?.aborted) return cutShort();
    if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
      if (firstTokenMs < 0) firstTokenMs = Date.now() - t0;
      rawAll += ev.delta.text;
      const spoken = dropParens(ev.delta.text);
      full += spoken;
      buf += spoken;
      const head = full.trimStart();
      if (head.startsWith(leakHead)) {
        stream.abort();
        console.error("reply: 確認の文をそのまま言い始めた。作り直す", { retried });
        if (retried) return;
        retried = true;
        full = buf = rawAll = "";
        parenDepth = 0;
        inStars = false;
        stream = open();
        continue attempt;
      }
      // まだ見分けがつかないうちは、声に出さずに待つ
      if (leakHead.startsWith(head)) continue;
      let idx: number;
      while ((idx = buf.search(SENTENCE_END)) >= 0) {
        const sentence = buf.slice(0, idx + 1).trim();
        buf = buf.slice(idx + 1);
        if (stripSpeechTags(sentence)) {
          if (!(await passGate())) return;
          if (firstSentenceMs < 0) firstSentenceMs = Date.now() - t0;
          yield { type: "sentence", text: stripSpeechTags(sentence), speech: sentence, atMs: Date.now() - t0 };
        }
      }
    }
  }
  break;
  }
  if (!(await passGate())) return;
  if (opts.signal?.aborted) return cutShort();
  // 返事がまるごとかっこの中だったときは、かっこだけ外して、中身を声に出す（黙ってしまわないように）
  if (!stripSpeechTags(full) && stripSpeechTags(rawAll.replace(/[（）()*＊]/g, ""))) {
    full = rawAll.replace(/[（）()*＊]/g, "");
    buf = full;
  }
  const rest = buf.trim();
  if (stripSpeechTags(rest)) {
    if (firstSentenceMs < 0) firstSentenceMs = Date.now() - t0;
    yield { type: "sentence", text: stripSpeechTags(rest), speech: rest, atMs: Date.now() - t0 };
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
  const text = stripSpeechTags(full);
  l.history.push({ role: "assistant", text });
  await q(`insert into turns (session_id, role, text, metrics) values ($1, 'assistant', $2, $3)`, [
    sessionId,
    text,
    JSON.stringify(metrics),
  ]);
  yield { type: "done", text, metrics };
  if (!opts.opening) feelMidway(sessionId, characterId, l, ctx);
}

/** 何往復ごとに、会話の途中で受け止めるか */
const FEEL_EVERY_USER_TURNS = 3;

/**
 * 会話の途中でも、気分と関係を動かす（会話の最初に読んだ状態のまま最後まで話すと、
 * きつい一言を言われても、うれしい知らせを聞いても、その会話の中では何も変わらない）。
 * 返事は待たせない。受け止めが終わったら、次の返事から新しい状態が話し方に出る。
 */
function feelMidway(sessionId: number, characterId: string, l: Live, ctx: Ctx): void {
  if (l.appraising) return;
  l.appraising = (async () => {
    const turns = await q<{ role: string; text: string }>(`select role, text from turns where session_id = $1 order by id`, [sessionId]);
    const fresh = turns.slice(l.appraised);
    if (fresh.filter((t) => t.role === "user").length < FEEL_EVERY_USER_TURNS) return;
    const name = ctx.character.name;
    const felt = await appraise({
      name,
      profile: ctx.character.profile,
      soul: ctx.soul,
      inner: await loadInner(characterId),
      withUser: true,
      happened: `窓（本体）で相手と話している途中。\n${fresh.map((t) => `${t.role === "user" ? "相手" : name}：${t.text}`).join("\n")}`,
    });
    if (!felt) return;
    l.appraised = turns.length;
    await saveInner(characterId, felt.inner, "相手と話している途中");
    if (felt.relationWhy) {
      await addLifeEvent(characterId, "bond", felt.relationWhy, felt.relationDelta);
      ctx.reasons = [...ctx.reasons, felt.relationWhy].slice(-5);
    }
    ctx.innerText = innerTextOf(ctx.character.profile, felt.inner, ctx.reasons);
  })()
    .catch((e) => console.error("feelMidway", e))
    .finally(() => {
      l.appraising = undefined;
    });
}

export function reply(
  sessionId: number,
  characterId: string,
  userText: string,
  modelOverride?: Settings["model"],
  gate?: Promise<boolean>,
  signal?: AbortSignal,
) {
  return streamReply(sessionId, characterId, userText, { modelOverride, gate, signal });
}

export function opening(sessionId: number, characterId: string, scene: OpeningScene = "arrived", signal?: AbortSignal) {
  return streamReply(sessionId, characterId, null, { opening: true, scene, signal });
}

/** 音声側の計測値を、最後の返事の記録に足す */
export async function addTurnMetrics(sessionId: number, extra: Partial<TurnMetrics>): Promise<void> {
  await q(
    `update turns set metrics = coalesce(metrics, '{}'::jsonb) || $2::jsonb where id = (select max(id) from turns where session_id = $1 and role = 'assistant')`,
    [sessionId, JSON.stringify(extra)],
  );
}

const SessionDigest = z.object({
  summary: z.string().describe("この会話のあらすじ。2〜3文。あとで思い出すため。「あした」「あさって」「来週」などは、必ず日付に直して書く（例：12/17 に面接）"),
  facts: z
    .array(z.string())
    .describe("相手について新しく分かった、長く覚えておく価値のある事実。各1文。予定は日付つきで。なければ空"),
  userName: z.string().describe("相手が名乗った名前や呼んでほしい名前。分からなければ空文字"),
  selfFacts: z
    .array(z.string())
    .describe("キャラが自分自身や自分の暮らしについて、この会話で新しく言ったこと（あとで矛盾させないため）。各1文。なければ空"),
  lifeNote: z.string().describe("キャラの暮らしの記録として残す1文。窓で相手と何を話したか。主語を省いた短い記録"),
  toldIds: z.array(z.number()).describe("「話したいことリスト」のうち、この会話でキャラが実際に話した項目の番号。なければ空"),
  requests: z
    .array(
      z.object({
        kind: z.enum(["remind", "research"]).describe("remind＝決まった時刻に知らせる・声をかける。research＝調べて、分かったら伝える"),
        what: z.string().describe("キャラがすることを1文で。キャラにできるのは知らせることと調べることだけ。例：「7時に起きる時間だと知らせる」「お風呂のお湯を止める時間だと知らせる」「週末の箱根の天気を調べて伝える」"),
        dueAt: z
          .string()
          .describe("remind のときの時刻。日本時間で「YYYY-MM-DD HH:mm」。「今から10分後」など相対の言い方は、下の現在時刻から計算する。research なら空文字"),
      }),
    )
    .describe("この会話で相手からキャラに頼まれたこと。キャラが引き受けたかどうかに関係なく、相手がはっきり頼んだものだけ。なければ空"),
  concerns: z
    .array(
      z.object({
        about: z.enum(["user", "self"]).describe("user＝相手のこと（相手の予定、悩み、体調、結果待ちのこと）。self＝キャラ自身のこと（言いそびれた、気まずくなった、約束した、うまく返せなかった）"),
        text: z.string().describe("キャラの気持ちとして、何が気になっているかを1文で。例：「金曜の面接、うまくいったかな」「さっき、きつく言いすぎたかも」"),
        origin: z.string().describe("もとになった出来事を、短く1文で。例：「12/14、相手が金曜に転職の面接があると言っていた」"),
        need: z.enum(["connect", "care", "play", "know", "grow", "own"]).describe("どの欲求から来ているか。相手との関係のこと＝connect、相手を気にかける・役に立ちたい＝care、ふざけたい・面白がりたい＝play、知りたい＝know、うまくなりたい＝grow、自分で決めたい＝own"),
        weight: z.number().describe("重さ。1＝少し気になる、2＝気になる、3＝とても気になる"),
        ripeAt: z.string().describe("結果が出る・聞けるようになる日時。日本時間で「YYYY-MM-DD HH:mm」。相手の予定がこれからなら、その予定が終わるころ。いつでも聞けるなら空文字"),
      }),
    )
    .describe(
      "この会話で、キャラの心に新しく残った気がかり（まだ済んでいないこと）。ふつうは0か1つ。多くて2つ。入れるのは、(1) これから結果が出ること（面接、試験、通院、返事待ち）、(2) 相手が困っている・迷っている・けんかしていること、(3) 体調、(4) キャラが言いそびれた・言いすぎた・気まずくなったこと、(5) キャラが相手に向けて言ったこと・したことが、どう受け取られたのか、まだわからなくて気になっていること、だけ。入れないもの：その場で済んだ雑談、「もっと詳しく聞きたい」というだけの興味、「疲れていた」などその日かぎりの様子、すでに抱えている気がかりと同じ・その続きのもの",
    ),
  views: z
    .object({
      add: z.array(z.string()).describe("新しく持った見立て。各1文、キャラの言葉で。ふつうは0か1つ。多くて2つ"),
      drop: z.array(z.number()).describe("これまでの見立てのうち、この会話で当てはまらなくなった・書き換えたいものの番号"),
    })
    .describe(
      "キャラが、相手という人をどう読んでいるか（見立て）の更新。事実ではなく、キャラの解釈。この会話で、キャラが言ったこと・したことに相手がどう返したかから、キャラの性格なりに読み取ったこと。外れていてよい。確信がなければ「〜なのかも」と書く。同じ反応でも、「この人はこういう人だ」と読むか、「まだ仲が浅いからか」と読むか、「たまたま今日は疲れていたのか」と読むかは、キャラ次第で、どれと決まっているわけではない。相手について分かった事実（仕事、予定、好きなもの）は facts に入れ、ここには入れない。とくに読み取るものがなければ、両方とも空",
    ),
  settled: z
    .array(z.object({ id: z.number().describe("済んだ気がかりの番号"), outcome: z.string().describe("どう済んだかを1文で") }))
    .describe("「いま抱えている気がかり」のうち、この会話で済んだもの（結果を聞けた、解決した、仲直りした、治った、相手がもういいと言った、もう意味がなくなった）。迷ったら、済んだことにする。なければ空"),
});

/** 「YYYY-MM-DD HH:mm」（日本時間）を Date に */
function parseJst(s: string): Date | undefined {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return undefined;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`);
  return isNaN(d.getTime()) ? undefined : d;
}

/** 会話の終わりに、要約・事実・日記を作って記憶に入れる（リフレクション）。 */
export async function endSession(sessionId: number): Promise<{ summarized: boolean }> {
  const sessions = await q<{ character_id: string; summarized: boolean }>(
    `select character_id, summarized from sessions where id = $1`,
    [sessionId],
  );
  const s = sessions[0];
  // 途中の受け止めが走っていれば、終わるのを待つ（同じ発言を2回受け止めないため）
  const l = live.get(sessionId);
  await l?.appraising;
  const appraised = l?.appraised ?? 0;
  live.delete(sessionId);
  if (!s || s.summarized) return { summarized: false };
  await q(`update sessions set ended_at = now() where id = $1`, [sessionId]);
  const turns = await q<{ role: string; text: string }>(
    `select role, text from turns where session_id = $1 order by id`,
    [sessionId],
  );
  const userTurns = turns.filter((t) => t.role === "user").length;
  if (userTurns < 1) return { summarized: false };

  const ctx = await loadContext(s.character_id);
  const transcript = turns
    .map((t) => `${t.role === "user" ? "相手" : ctx.character.name}：${t.text}`)
    .join("\n");
  // 出力が途中で切れて読めないことがあるので、1回だけやり直す
  const digest = () => ai().messages.parse({
    model: "claude-haiku-5-5",
    max_tokens: 4000,
    output_config: { format: zodOutputFormat(SessionDigest) },
    messages: [
      {
        role: "user",
        content: `あなたは会話の記録係です。次は「${ctx.character.name}」と相手の会話です。${ctx.character.profile.core ? `\n\n# ${ctx.character.name}の性格（日記と「自分について言ったこと」は、この性格・口調のままに書く）\n${coreBlock({ ...ctx.character.profile.core, lines: [] })}\n\n` : ""}現在時刻は ${jst(new Date()).label}（日本時間、${new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ")}）。すでに覚えている事実は次のとおりです。重複する事実は出さないでください。\n\n# すでに覚えている事実（相手について）\n${ctx.facts.map((f) => `- ${f}`).join("\n") || "- なし"}\n\n# キャラがすでに自分について言ったこと\n${ctx.selfFacts.map((f) => `- ${f}`).join("\n") || "- なし"}\n\n# 話したいことリスト（番号つき）\n${ctx.notes.filter((n) => n.kind === "to_tell").map((n) => `- (${n.id}) ${n.title}`).join("\n") || "- なし"}\n\n# キャラがいま抱えている気がかり（番号つき）\n${describeConcerns(ctx.concerns ?? [])}\n\n# キャラが、相手という人についてこれまでに持っている見立て（番号つき）\n${ctx.views.map((v) => `- (${v.id}) ${v.text}`).join("\n") || "- まだない"}\n\n# 会話前のキャラの気分\n${ctx.character.state.mood ? `${ctx.character.state.mood.label}（${ctx.character.state.mood.why}）` : "ふつう"}\n\n# 会話\n${transcript}`,
      },
    ],
  });
  const res = await digest().catch((e) => (console.error("digest", e), digest()));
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
  // 日記は、ここでは書かない。1日の終わりに、その日の暮らしと会話の両方から書く（life.ts の writeDiary）
  if (d.userName) {
    await q(
      `update app_user set name = $1 where id = (select owner_id from characters where id = $2) and (name = '' or name = 'あなた')`,
      [d.userName, cid],
    );
  }
  if (d.lifeNote) await addLifeEvent(cid, "talk", d.lifeNote);
  for (const f of d.selfFacts ?? []) await addLifeEvent(cid, "self", f);
  let research = false;
  for (const r of d.requests ?? []) {
    const due = r.kind === "remind" ? parseJst(r.dueAt) : undefined;
    if (r.kind === "remind" && !due) continue;
    await q(`insert into requests (character_id, kind, what, due_at, session_id) values ($1, $2, $3, $4, $5)`, [
      cid,
      r.kind,
      r.what,
      due?.toISOString() ?? null,
      sessionId,
    ]);
    await addLifeEvent(cid, "request", `頼まれた：${r.what}${due ? `（${jst(due).label}）` : ""}`);
    if (r.kind === "research") research = true;
  }
  if (concernsOn()) {
    for (const x of d.settled ?? []) {
      if (await settleConcern(cid, x.id, x.outcome)) await addLifeEvent(cid, "concern_done", x.outcome);
    }
    for (const c of (d.concerns ?? []).slice(0, 2)) {
      await addConcern(cid, { about: c.about, text: c.text, origin: c.origin, source: c.about === "user" ? "user" : "self", need: c.need, weight: c.weight, ripeAt: parseJst(c.ripeAt), sessionId });
      await addLifeEvent(cid, "concern", c.text);
    }
  }
  // 見立て：相手をどう読んだか。相手ごとに持つ
  if (ctx.other && d.views && (d.views.add?.length || d.views.drop?.length)) {
    const ch = await updateViews(cid, ctx.other, d.views);
    for (const t of ch.added) await addLifeEvent(cid, "view", t);
  }
  if (d.toldIds?.length) {
    await q(`update notes set status = 'done', updated_at = now() where character_id = $1 and kind = 'to_tell' and id = any($2::int[])`, [cid, d.toldIds]);
  }
  // 会話の回数などは、会話の最中に状態が進んでいる場合があるので必要な項目だけ足す
  const fresh = (await getCharacter(cid))?.state ?? ctx.character.state;
  const nowW = new Date();
  const today = nowW.toISOString().slice(0, 10);
  const talkDays = (fresh.talkDays ?? 0) + (fresh.lastTalkedAt?.slice(0, 10) !== today ? 1 : 0);
  await q(`update characters set state = state || $2::jsonb, updated_at = now() where id = $1`, [
    cid,
    JSON.stringify({ talkDays, lastTalkedAt: nowW.toISOString(), totalTurns: (fresh.totalTurns ?? 0) + userTurns }),
  ]);
  // 体の層：会話した分だけ人恋しさが満たされ、少し疲れる。心の層：会話をどう受け止めたか
  const inner = tickBody(await loadInner(cid), nowW, { talkTurns: userTurns }, temperamentOf(ctx.character.profile));
  // 途中で受け止めた分は除き、残りだけを受け止める
  const rest = transcript.split("\n").slice(appraised);
  const felt = rest.length
    ? await appraise({
        name: ctx.character.name,
        profile: ctx.character.profile,
        soul: ctx.soul,
        inner,
        withUser: true,
        happened: `窓（本体）で相手と話した。\nあらすじ：${d.summary}\n\n会話${appraised ? "（終わりの部分）" : ""}：\n${rest.slice(-30).join("\n")}`,
      }).catch((e) => (console.error("appraise", e), undefined))
    : undefined;
  await saveInner(cid, felt?.inner ?? inner, "相手と話した");
  if (felt) await addLifeEvent(cid, "feeling", `${felt.label}。${felt.why}`);
  if (felt?.relationWhy) await addLifeEvent(cid, "bond", felt.relationWhy, felt.relationDelta);
  await q(`update sessions set summarized = true where id = $1`, [sessionId]);
  // 調べものを頼まれたら、30分を待たずにすぐ起こす
  if (research) void heartbeat(cid, { force: true }).catch((e) => console.error("heartbeat", e));
  return { summarized: true };
}

/** 会話中のセッションの履歴に、外から届いた発言（ハルからの話しかけなど）を足す */
export function appendLiveHistory(sessionId: number, role: "user" | "assistant", text: string): void {
  live.get(sessionId)?.history.push({ role, text });
}

/**
 * 聞き取った文が、このキャラへの話しかけかを確かめる（テレビのセリフや、ほかの人との会話を除くため）。
 * 迷うときは話しかけとみなす。失敗したときも話しかけとみなす。
 */
export async function isAddressedToMe(characterId: string, text: string): Promise<boolean> {
  try {
    const c = await getCharacter(characterId);
    const recent = await q<{ role: string; text: string }>(
      `select t.role, t.text from turns t join sessions s on s.id = t.session_id
       where s.character_id = $1 order by t.id desc limit 4`,
      [characterId],
    );
    const ctxText = recent
      .reverse()
      .map((r) => `${r.role === "user" ? "相手" : c?.profile.identity.name ?? "キャラ"}：${r.text}`)
      .join("\n");
    const res = await ai().messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 5,
      thinking: { type: "disabled" } as Anthropic.ThinkingConfigParam,
      messages: [
        {
          role: "user",
          content: `部屋に置いた会話デバイスのキャラ「${c?.profile.identity.name ?? ""}」が、マイクで次の発言を拾った。このキャラは持ち主のそばにいる相棒なので、持ち主の独り言・つぶやき・ため息（「疲れた」「寒い」「よし」など）にも反応してよい。
no にするのは、次のどちらかがはっきりしているときだけ：
- テレビ・動画・ラジオの音声（ナレーション、ニュース、ドラマや番組のセリフ、CM など）
- 持ち主がほかの人と話している（電話、同じ部屋の人との会話）
それ以外、迷うときは yes。yes か no だけで答える。

直前のやりとり：
${ctxText || "（なし）"}

拾った発言：「${text}」`,
        },
      ],
    });
    const out = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim().toLowerCase();
    return !out.startsWith("no");
  } catch (e) {
    console.error("isAddressedToMe", e);
    return true;
  }
}
