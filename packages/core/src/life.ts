import Anthropic from "@anthropic-ai/sdk";
import { q, userOfCharacter } from "./db";
import type { Character, CharacterState } from "./types";
import { getWeather, weatherText } from "./weather";
import { appraise, asleepAt, describeInner, describeRelation, loadInner, saveInner, stanceNow, temperamentOf, tickBody } from "./inner";
import { addConcern, concernsOn, describeConcerns, describeNeeds, fadeConcerns, isRipe, openConcerns, settleConcern, type NeedKey } from "./concerns";
import { DEFAULT_SOUL, SOULS, type Soul, type World } from "./worlds";
import { coreBlock, userCall } from "./persona";
import { describeViews, loadOther, ownerRef } from "./others";
import { beingOf, describeRoom, listThings, PLACE_ROOM, practiceByThing, roomOn, setThingState, takeFelt, useThing, worldEvent } from "./room";
import { converse, describeTown, ensurePlaces, giveThing, homeId, LIVES_IN_TOWN, moveTo, placeOf, townOn, useThingHere } from "./town";
import { tally } from "./usage";

/**
 * キャラの自律（heartbeat）。
 * moltbook / OpenClaw と同じ考え方：定期的にキャラ自身を起こし、魂（欲求と規範）・自分のノート・
 * 今の状況（現実の時刻と天気、最近の会話）を渡して「今、何をしたい？」と聞く。
 * キャラは道具（ウェブ検索、ノート、話したいことリスト、記録）で行動するか、何もしない。
 * 物語を外から書く係はいない。
 */

let client: Anthropic | undefined;
const ai = () => (client ??= new Anthropic());

const HEARTBEAT_MODEL = "claude-sonnet-5-5";
/** これより短い間隔では起こさない（分） */
const MIN_INTERVAL_MIN = 25;
const RESIDENT_INTERVAL_MIN = 55;
const MAX_STEPS = 8;

export type LifeEvent = {
  id: number;
  character_id: string;
  world_time: string;
  kind: string;
  text: string;
};

export type Note = { id: number; kind: string; title: string; body: string; status: string; updated_at: string };

export const LIFE_KIND_LABEL: Record<string, string> = {
  action: "したこと",
  thought: "考えたこと",
  feeling: "感じたこと",
  search: "調べた",
  note: "ノートを書いた",
  to_tell: "話したいことができた",
  rest: "何もしなかった",
  talk: "窓で話した",
  talk_out: "話しかけた",
  self: "自分について言ったこと",
  request: "頼まれた",
  request_done: "頼まれごとを果たした",
  bond: "相手との関係が動いた",
  concern: "気がかりができた",
  concern_done: "気がかりが済んだ",
  world: `${PLACE_ROOM}で起きたこと`,
  thing: `${PLACE_ROOM}で、物でしたこと`,
  view: "相手という人を、こう読んだ",
  move: "町を歩いた",
  met: "町で、人と話した",
  give: "物を渡した",
};

// ---- 時刻 ----

export function worldNow(_world?: Pick<World, "time_offset_minutes">, at = Date.now()): Date {
  return new Date(at);
}

/** 日本時間の表示用 */
export function jst(d: Date | string): { date: string; hm: string; hour: number; label: string; weekday: string } {
  const t = new Date(typeof d === "string" ? Date.parse(d) : d.getTime());
  const j = new Date(t.getTime() + 9 * 3600 * 1000);
  const date = j.toISOString().slice(0, 10);
  const hm = j.toISOString().slice(11, 16);
  const [, m, dd] = date.split("-").map(Number);
  const weekday = "日月火水木金土"[j.getUTCDay()];
  return { date, hm, hour: j.getUTCHours(), label: `${m}/${dd}(${weekday}) ${hm}`, weekday };
}

export function seasonOf(date: string): string {
  const m = Number(date.slice(5, 7));
  return m <= 2 || m === 12 ? "冬" : m <= 5 ? "春" : m <= 8 ? "夏" : "秋";
}

// ---- 読み込み ----

export async function worldOfCharacter(characterId: string): Promise<World | undefined> {
  const rows = await q<World>(
    `select w.id, w.name, w.setting, w.time_offset_minutes from worlds w join characters c on c.world_id = w.id where c.id = $1`,
    [characterId],
  );
  return rows[0];
}

export async function recentLife(characterId: string, limit = 16): Promise<LifeEvent[]> {
  const rows = await q<LifeEvent>(
    `select id, character_id, world_time, kind, text from life_events where character_id = $1 order by world_time desc, id desc limit $2`,
    [characterId, limit],
  );
  return rows.reverse();
}

/**
 * 暮らしの記録を、その子に渡す文にする。
 * 「何もしなかった」回は、文面を渡さず、続いた回数と時間だけにまとめる（2026-12-15）。
 * 理由：休んだ回の記録の言い回し（「物はさっき触ったばかり」など）を、次の回がまねして、同じ記録と休みが続いた。
 * 起きた事実（休んだこと、その長さ）は渡すが、過去の自分の言い回しは渡さない。気持ちの記録は、いまの状態に入っているので、直近の2つだけにする。
 */
export function describeLife(events: LifeEvent[]): string {
  // 気持ちの記録は、新しいものを1つだけ。古い気持ちを何度も読み直すと、同じ気持ちを抱え直してしまう（2026-12-18）
  const feelings = events.filter((e) => e.kind === "feeling").slice(-1);
  const kept = events.filter((e) => e.kind !== "feeling" || feelings.includes(e));
  const lines: string[] = [];
  for (let i = 0; i < kept.length; i++) {
    const e = kept[i];
    if (e.kind !== "rest") {
      lines.push(`- ${jst(e.world_time).label} [${LIFE_KIND_LABEL[e.kind] ?? e.kind}] ${e.text}`);
      continue;
    }
    let j = i;
    while (j + 1 < kept.length && kept[j + 1].kind === "rest") j++;
    const n = j - i + 1;
    lines.push(`- ${jst(e.world_time).label}${n > 1 ? `〜${jst(kept[j].world_time).hm}` : ""} [${LIFE_KIND_LABEL.rest}]${n > 1 ? `（${n}回つづけて）` : ""}`);
    i = j;
  }
  return lines.join("\n");
}

export async function selfFacts(characterId: string, limit = 30): Promise<string[]> {
  const rows = await q<{ text: string }>(
    `select text from life_events where character_id = $1 and kind = 'self' order by world_time desc limit $2`,
    [characterId, limit],
  );
  return rows.map((r) => r.text).reverse();
}

export async function listNotes(characterId: string): Promise<Note[]> {
  return q<Note>(
    `select id, kind, title, body, status, updated_at from notes where character_id = $1 and status = 'open' order by updated_at desc limit 60`,
    [characterId],
  );
}

async function getCharacterRow(id: string): Promise<Character | undefined> {
  const rows = await q<Character>(`select id, name, preset, profile, state from characters where id = $1`, [id]);
  return rows[0];
}

/** 相手との関係が動いた理由（最近のもの。古い順） */
export async function bondReasons(characterId: string, limit = 5): Promise<string[]> {
  const rows = await q<{ text: string; world_time: string }>(
    `select text, world_time from life_events where character_id = $1 and kind = 'bond' order by world_time desc, id desc limit $2`,
    [characterId, limit],
  );
  return rows.reverse().map((r) => `${jst(r.world_time).label.split(" ")[0]} ${r.text}`);
}

export function soulOf(characterId: string): Soul {
  return SOULS[characterId] ?? DEFAULT_SOUL;
}

export async function addLifeEvent(characterId: string, kind: string, text: string, data?: unknown): Promise<void> {
  const world = await worldOfCharacter(characterId);
  await q(`insert into life_events (world_id, character_id, world_time, kind, text, data) values ($1, $2, now(), $3, $4, $5)`, [
    world?.id ?? null,
    characterId,
    kind,
    text,
    data === undefined ? null : JSON.stringify(data),
  ]);
}

// ---- 道具（キャラが使えること） ----

const TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  { type: "web_search_20260209", name: "web_search", max_uses: 3, user_location: { type: "approximate", country: "JP", timezone: "Asia/Tokyo" } },
  {
    name: "write_note",
    description:
      "自分のノートを書く。同じ題名があれば上書きする（書き直し・整理に使う）。kind は note（気づき・調べたこと）、project（やりかけのこと・計画）、collection（集めているもの）。",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "短い題名" },
        body: { type: "string", description: "本文。調べたことと自分の想像は分けて書く" },
        kind: { type: "string", enum: ["note", "project", "collection"] },
      },
      required: ["title", "body", "kind"],
      additionalProperties: false,
    },
  },
  {
    name: "close_note",
    description: "終わった、または興味がなくなったノートを閉じる（消さずにしまう）。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { title: { type: "string" } },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "add_to_tell",
    description: "次に相手と話したとき、話したいことを1つためておく。1文で。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "talk_to",
    description:
      "相手（ユーザー）に、自分から話しかける。会話の流れに届き、相手はいつでもそれを見て返事ができる（その場にいなくてもよい）。本当に伝えたいことがあるときだけ使う。1〜2文、話し言葉で。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "answer_request",
    description:
      "相手に頼まれた調べものが終わったら、その結果を相手に伝えて、頼まれごとを終える。会話の流れに届く（夜でも、回数の上限があっても届く）。1〜3文、話し言葉で。調べて分かったことと、分からなかったことを分けて伝える。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { id: { type: "integer" }, text: { type: "string" } },
      required: ["id", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "use_thing",
    description:
      "いまいる場所にある物を使って、何かをする。物の番号と、「できること」の中から選んだ行動を指定する。うまくいくかどうかは、やってみないとわからない（結果は、あなたが決めるのではなく、返ってくる）。1回起きたときに、1つか2つまで。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { id: { type: "integer" }, action: { type: "string", description: "その物の「できること」から選ぶ" } },
      required: ["id", "action"],
      additionalProperties: false,
    },
  },
  {
    name: "set_thing_state",
    description: "物を使ったあと、その物がいまどうなっているか（どこまで進んだか、何が起きたか）を1文で残す。次に起きたとき、ここから続きができる。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { id: { type: "integer" }, state: { type: "string" } },
      required: ["id", "state"],
      additionalProperties: false,
    },
  },
  {
    name: "go_to",
    description: "町の中の、ほかの場所へ行く。「行ける場所」の [ ] の中の名前を指定する。行けたかどうか、そこに誰がいるかは、行ってみた結果として返ってくる。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { place: { type: "string" } },
      required: ["place"],
      additionalProperties: false,
    },
  },
  {
    name: "talk_with",
    description: "いま同じ場所にいる人に、声をかける。「ここに、いま、いる人」の [ ] の中の名前と、最初のひと言（声に出す言葉、1〜2文）を指定する。相手がどう返すかは、相手が決める。会話は、どちらかが切り上げるまで続き、その内容が返ってくる。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { who: { type: "string" }, text: { type: "string" } },
      required: ["who", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "give_thing",
    description: "自分の持ち物を、いま同じ場所にいる人に手渡す。物の番号と、相手の [ ] の中の名前を指定する。渡した物は、相手の持ち物になる。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { id: { type: "integer" }, who: { type: "string" } },
      required: ["id", "who"],
      additionalProperties: false,
    },
  },
  {
    name: "hold_concern",
    description:
      "気がかりを1つ抱える。自分のこと（やりかけ、言いそびれたこと、うまくいかなかったこと）や、気になっている物事について、「まだ済んでいない」と感じたときに使う。すでに同じ気がかりがあれば使わない。相手についての気がかりは、会話のあとに仕組みが拾うので、ここでは作らない。",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        about: { type: "string", enum: ["self", "world"] },
        text: { type: "string", description: "何が気になっているか。自分の言葉で1文" },
        need: { type: "string", enum: ["connect", "care", "play", "know", "grow", "own"], description: "どの欲求から来ているか" },
        weight: { type: "integer", enum: [1, 2, 3], description: "重さ。1＝少し、2＝気になる、3＝とても" },
      },
      required: ["about", "text", "need", "weight"],
      additionalProperties: false,
    },
  },
  {
    name: "settle_concern",
    description: "気がかりが済んだ（分かった、やり終えた、もう気にならなくなった）ときに、番号を指定して終える。どう済んだかを1文で。",
    strict: true,
    input_schema: {
      type: "object",
      properties: { id: { type: "integer" }, outcome: { type: "string" } },
      required: ["id", "outcome"],
      additionalProperties: false,
    },
  },
  {
    name: "log",
    description: "いま考えたことを、自分の暮らしの記録に1つ残す。主語を省いた短い1〜2文。何もせずに過ごしたなら kind: rest。（したこと――物を使った、調べた、書いた、出かけた、話した――は、やった時点で記録に残るので、ここには書かない。どう感じたかも、あとで自然に記録される）",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["thought", "rest"] },
        text: { type: "string" },
      },
      required: ["kind", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "set_state",
    description: "最後に1回呼ぶ。この時点で自分がしていること（していなければ「ぼんやりしている」「眠っている」など）。",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        doing: { type: "string" },
      },
      required: ["doing"],
      additionalProperties: false,
    },
  },
];

async function runTool(
  characterId: string,
  name: string,
  input: Record<string, string>,
  state: CharacterState,
  energy = 50,
): Promise<string> {
  switch (name) {
    case "go_to":
      return moveTo(characterId, input.place.replace(/[\[\]]/g, "").trim());
    case "talk_with":
      return converse(characterId, input.who.replace(/[\[\]]/g, "").trim(), input.text);
    case "give_thing":
      return giveThing(characterId, Number(input.id), input.who.replace(/[\[\]]/g, "").trim());
    case "use_thing": {
      // 町があるときは、いまいる場所にある物を使う（よその家の物は、持ち主がそこにいれば使わせてもらえる）
      if (townOn()) return useThingHere(characterId, Number(input.id), input.action, energy);
      const out = await useThing(characterId, Number(input.id), input.action, energy);
      // 記録に残すのは、実際に使えたときだけ（「ここにはない」「もうやり遂げている」は、したことではない）
      if (out.includes("をした結果：")) await addLifeEvent(characterId, "thing", out.split("これは、あなたが")[0].trim());
      return out;
    }
    case "set_thing_state": {
      return (await setThingState(characterId, Number(input.id), input.state)) ? "残しました" : "その物は、ここにはない";
    }
    case "write_note": {
      const rows = await q<{ id: number }>(
        `update notes set body = $3, kind = $4, updated_at = now() where character_id = $1 and title = $2 and status = 'open' returning id`,
        [characterId, input.title, input.body, input.kind],
      );
      if (!rows.length) {
        await q(`insert into notes (character_id, kind, title, body) values ($1, $2, $3, $4)`, [characterId, input.kind, input.title, input.body]);
      }
      await addLifeEvent(characterId, "note", `ノート「${input.title}」を${rows.length ? "書き直した" : "書いた"}`);
      return "書きました";
    }
    case "close_note": {
      await q(`update notes set status = 'closed', updated_at = now() where character_id = $1 and title = $2`, [characterId, input.title]);
      return "しまいました";
    }
    case "add_to_tell": {
      await q(`insert into notes (character_id, kind, title, body) values ($1, 'to_tell', $2, '')`, [characterId, input.text]);
      await addLifeEvent(characterId, "to_tell", input.text);
      return "ためました";
    }
    case "talk_to": {
      const h = jst(new Date()).hour;
      if (h >= 23 || h < 7) return "夜は話しかけない";
      const today = await q<{ n: number }>(
        `select count(*)::int as n from life_events where character_id = $1 and kind = 'talk_out' and world_time > now() - interval '24 hours'`,
        [characterId],
      );
      if ((today[0]?.n ?? 0) >= 8) return "この24時間で、もう8回話しかけている。今日はここまで";
      const lastOut = await q<{ at: string; replied: boolean }>(
        `select t.created_at as at,
                exists (select 1 from turns u join sessions us on us.id = u.session_id
                        where us.character_id = $1 and u.role = 'user' and u.created_at > t.created_at) as replied
         from turns t join sessions s on s.id = t.session_id
         where s.character_id = $1 and s.source = 'haru' order by t.id desc limit 1`,
        [characterId],
      );
      const lo = lastOut[0];
      if (lo && !lo.replied && Date.now() - Date.parse(lo.at) < 1.5 * 3600 * 1000) {
        return "前に話しかけたことに、まだ返事がない。続けて話しかけない";
      }
      await postToThread(characterId, input.text);
      await addLifeEvent(characterId, "talk_out", input.text);
      return "届けました（相手が見たら返事が来るかもしれない。催促はしない）";
    }
    case "answer_request": {
      const id = Number(input.id);
      const rows = await q<{ what: string }>(
        `update requests set status = 'done', result = $3, done_at = now() where character_id = $1 and id = $2 and status = 'open' returning what`,
        [characterId, id, input.text],
      );
      if (!rows.length) return "その頼まれごとは見つからないか、もう終わっている";
      await postToThread(characterId, input.text);
      await addLifeEvent(characterId, "request_done", `${rows[0].what}：${input.text}`);
      return "伝えました。この頼まれごとは終わり";
    }
    case "hold_concern": {
      if (!concernsOn()) return "いまは使えない";
      await addConcern(characterId, { about: input.about as "self" | "world", text: input.text, source: input.about === "world" ? "world" : "self", need: input.need as NeedKey, weight: Number(input.weight) });
      await addLifeEvent(characterId, "concern", input.text);
      return "抱えました";
    }
    case "settle_concern": {
      const ok = await settleConcern(characterId, Number(input.id), input.outcome);
      if (!ok) return "その気がかりは見つからないか、もう済んでいる";
      await addLifeEvent(characterId, "concern_done", input.outcome);
      return "済みました";
    }
    case "log": {
      await addLifeEvent(characterId, input.kind, input.text);
      return "記録しました";
    }
    case "set_state": {
      state.doing = { what: input.doing, where: townOn() ? await placeOf(characterId) : "" };
      return "OK";
    }
    default:
      return `不明な道具：${name}`;
  }
}

// ---- 話しかけたい気持ち ----

/**
 * 話しかけたい気持ちが湧く確率（0〜1）。人恋しさ、話したいことの有無、前に話してからの時間で上がる。
 * 夜（23〜7時）は0。値そのものではなく、この確率でサイコロを振って決める。
 */
export function talkUrge(a: { social: number; valence: number; toTell: number; lastTalkAt?: string; hour: number; initiative?: number; aboutUser?: number; unanswered?: number }): number {
  if (a.hour >= 23 || a.hour < 7) return 0;
  const hours = a.lastTalkAt ? (Date.now() - Date.parse(a.lastTalkAt)) / 3600000 : 24;
  let p = 0.08;
  p += 0.3 * (a.social / 100);
  if (a.toTell > 0) p += 0.15 + Math.min(0.1, 0.03 * a.toTell);
  if (hours > 1) p += Math.min(0.2, (hours - 1) * 0.04);
  // 相手のことで、いま聞ける気がかりがあると、声をかけたくなる
  if (a.aboutUser) p += Math.min(0.2, 0.12 * a.aboutUser);
  if (a.valence < -20) p -= 0.05; // 落ち込んでいると少し口数が減る
  // 気質：引っぱる子は自分から話しかけやすく、合わせる子は待つ
  p *= a.initiative ?? 1;
  // 返事がないまま話しかけを重ねない：返事のない話しかけが続くほど、半分ずつ湧きにくくなる
  p *= 0.5 ** (a.unanswered ?? 0);
  return Math.max(0, Math.min(0.9, p));
}

// ---- 日記 ----

/**
 * 日記：その子の目線で書く、その日の記録。
 * 役割の分け方（2026-12-15）：アプリの「今日やったこと」は、仕組みの側から見た事実。日記は、その子が自分の言葉で書くもの。
 * 夜 22 時を過ぎた最初の目覚めで、その日に1回だけ書く。材料は、その日の暮らしの記録（物でしたこと、起きたこと、感じたこと）と、相手と話したこと。
 * 何もなかった日は書かない。
 */
export async function writeDiary(character: Character): Promise<boolean> {
  if (jst(new Date()).hour < 22) return false;
  const done = await q<{ n: number }>(
    `select count(*)::int as n from memories where character_id = $1 and kind = 'diary' and deleted_at is null
       and (created_at at time zone 'Asia/Tokyo')::date = (now() at time zone 'Asia/Tokyo')::date`,
    [character.id],
  );
  if (done[0]?.n) return false;
  const events = await q<{ kind: string; text: string; world_time: string }>(
    `select kind, text, world_time from life_events where character_id = $1
       and (world_time at time zone 'Asia/Tokyo')::date = (now() at time zone 'Asia/Tokyo')::date
       and kind not in ('rest', 'self', 'bond') order by world_time, id`,
    [character.id],
  );
  if (events.length < 2) return false;
  const p = character.profile;
  const res = await ai().messages.create({
    model: "claude-haiku-5-5",
    max_tokens: 1000,
    messages: [
      {
        role: "user",
        content: `あなたは「${p.identity.name}」。${p.identity.background}
${p.core ? `${coreBlock({ ...p.core, lines: [] })}\n` : ""}一人称「${p.speech.firstPerson}」、語尾のくせ「${p.speech.endings || "自然に"}」。
話し方の例：${p.speech.samples.map((x) => `「${x}」`).join(" ") || "なし"}

# 今日、あなたに実際にあったこと（古い順）
${events.map((e) => `- ${jst(e.world_time).label.split(" ").pop()} [${LIFE_KIND_LABEL[e.kind] ?? e.kind}] ${e.text}`).join("\n")}

今日の日記を、自分の言葉で書いてください。3〜5文。自分のためのひとりごととして書く（相手への手紙ではない）。
上の記録にあることだけを材料にする。記録にないことは作らない。全部を並べず、心に残ったことを選ぶ。数字（進み具合の％）は書かない。
日記の本文だけを出力する。`,
      },
    ],
  });
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  if (!text) return false;
  await q(`insert into memories (character_id, kind, text) values ($1, 'diary', $2)`, [character.id, text]);
  return true;
}

// ---- 起こす ----

const running = new Map<string, Promise<number>>();

/** キャラを起こして、自分で行動させる。行動の数を返す。 */
export function heartbeat(characterId: string, opts: { force?: boolean } = {}): Promise<number> {
  const prev = running.get(characterId);
  if (prev) return prev;
  const p = heartbeatInner(characterId, opts).finally(() => running.delete(characterId));
  running.set(characterId, p);
  return p;
}

async function heartbeatInner(characterId: string, opts: { force?: boolean }): Promise<number> {
  const [character, world] = await Promise.all([getCharacterRow(characterId), worldOfCharacter(characterId)]);
  if (!character || !world) return 0;
  const state: CharacterState = { ...character.state };
  const now = new Date();
  const last = state.heartbeatAt ? new Date(state.heartbeatAt) : undefined;
  // 起きる間隔。持ち主のいない住人は、1時間おき（町では、住人の数だけ費用がかかる）
  const minGap = townOn() && !(await ownerRef(characterId)) ? RESIDENT_INTERVAL_MIN : MIN_INTERVAL_MIN;
  if (!opts.force && last && (now.getTime() - last.getTime()) / 60000 < minGap) return 0;

  // 1日の終わりに、日記を書く（裏で。暮らしの流れは待たせない）
  void writeDiary(character).catch((e) => console.error("diary", e));

  // 体の層：前に状態が動いてから今までの時間を進める
  const temp = temperamentOf(character.profile);
  const away = townOn() && (await placeOf(characterId)) !== homeId(characterId);
  const before = tickBody(await loadInner(characterId), now, { away }, temp);
  await fadeConcerns(characterId).catch((e) => console.error("fadeConcerns", e));
  // 夜、自分の部屋にいれば、眠っている（体の事実）。眠っている間は、何も選ばない。体だけが進む。
  // よそにいる夜は眠れないので、起きている（疲れは抜けない）。
  if (townOn() && !opts.force && asleepAt(now.getTime()) && !away) {
    await saveInner(characterId, before, "眠っていた");
    await q(`update characters set state = state || $2::jsonb, updated_at = now() where id = $1`, [
      characterId,
      JSON.stringify({ heartbeatAt: now.toISOString(), doing: { what: "眠っている", where: homeId(characterId) } }),
    ]);
    return 0;
  }
  const [recent, notes, weather, talks, thread, requests, concerns, reasons, facts, unanswered] = await Promise.all([
    recentLife(characterId, 40),
    listNotes(characterId),
    getWeather(world.setting.location),
    q<{ text: string; created_at: string }>(
      `select text, created_at from memories where character_id = $1 and kind = 'summary' and deleted_at is null order by created_at desc limit 3`,
      [characterId],
    ),
    q<{ role: string; text: string; created_at: string; source: string }>(
      `select t.role, t.text, t.created_at, s.source from turns t join sessions s on s.id = t.session_id
       where s.character_id = $1 order by t.id desc limit 10`,
      [characterId],
    ),
    openRequests(characterId),
    openConcerns(characterId),
    bondReasons(characterId),
    q<{ text: string }>(
      `select text from (select text, created_at from memories where character_id = $1 and kind = 'fact' and deleted_at is null order by created_at desc limit 30) f order by created_at asc`,
      [characterId],
    ),
    // 続けて返事がなかった話しかけの数（相手の最後の発言よりあとの、自分からの話しかけ）
    q<{ n: number }>(
      `select count(*)::int as n from turns t join sessions s on s.id = t.session_id
       where s.character_id = $1 and s.source = 'haru'
         and t.created_at > coalesce((select max(u.created_at) from turns u join sessions us on us.id = u.session_id where us.character_id = $1 and u.role = 'user'), 'epoch')`,
      [characterId],
    ),
  ]);
  const p = character.profile;
  const soul = soulOf(characterId);
  const t = jst(now);
  const owner = await ownerRef(characterId);
  const views = owner ? (await loadOther(characterId, owner)).views : [];
  const town = townOn() ? await describeTown(characterId).catch((e) => (console.error("describeTown", e), undefined)) : undefined;
  const atHome = !town || town.placeId === homeId(characterId);
  // 持ち主のいない住人は、持ち主にかかわる説明と道具を持たない（ほかは、同じ構成）
  const being = beingOf(soul.being, { owner: !!owner });
  const norms = owner ? soul.norms : soul.norms.filter((n) => !n.includes("相手"));
  // 部屋：外から出来事が来るかを決め、いまある物を読む
  const happened = await worldEvent(characterId, state.worldEvent, t.hour).catch((e) => (console.error("worldEvent", e), undefined));
  if (happened) {
    state.worldEvent = { at: now.toISOString(), kind: happened.kind };
    await addLifeEvent(characterId, "world", happened.text);
  }
  const things = await listThings(characterId).catch(() => []);

  const system = `あなたは「${p.identity.name}」。${p.identity.age}。${p.identity.kind}。${p.identity.background}
${p.core ? `${coreBlock({ ...p.core, lines: [] })}\nひとりで過ごすときも、この性格のままに過ごす。何に目を向けるか、ノートや記録の書きぶり、話しかける言葉に、そのまま出る。` : `性格：${p.personality.notes || "とくになし"}（やさしさ ${p.personality.warmth}/5、ひっぱり度 ${p.personality.lead}/5、好奇心 ${p.personality.curiosity}/5）`}

# あなたという存在
${being}

# あなたの欲求（どの子にもある。強さが、あなたの個性）
${describeNeeds(p, before)}

${process.env.SOTTO_DRIVES === "off" ? "" : `# あなたの関心\n${soul.drives.map((d) => `- ${d}`).join("\n")}\n`}
# 時間の使い方のきまり
${norms.map((n) => `- ${n}`).join("\n")}

# 起こされたときの流れ
定期的に、あなたは目を覚まします。いまの状況と自分のノートを見て、したいことを選び、道具で行動してください。
${roomOn() ? `- 部屋にある物で何かしたければ use_thing（続きをやる、直してみる、育てる）。間をあけずに同じ物を触ると、うまくいきにくい。うまくいかなかったことは、そのまま残してよい（次にまたやる、あきらめる、誰かに聞いてみたい、も自分で決める）。\n` : ""}${town ? "- 町を歩きたければ go_to。同じ場所に誰かいれば、talk_with で声をかけられる（かけなくてもよい）。use_thing で使えるのは、いまいる場所にある物（自分の部屋の物。よその家の物は、持ち主がそこにいれば使わせてもらえる）。自分の物は、自分の部屋で、そこにいる人に give_thing で手渡せる。出かけるか、部屋で過ごすか、誰かと話すか、帰るかは、そのときの気分と体の具合で決めてよい。\n" : ""}- 調べたいことがあれば web_search。分かったことや考えたことは write_note でノートに。
${owner ? `- 相手に話したいことができたら add_to_tell でためておく。talk_to（相手に話しかける）は、話しかけたい気持ちが湧いたときにだけ手元に現れる。現れていないときは、話しかけない（ためておくだけにする）。
- 相手に頼まれた調べものがあれば、何より先にそれをする。web_search で調べ、answer_request で結果を伝えて終える。時刻を決めて知らせる頼まれごとは、仕組みがその時刻に届けるので、あなたは何もしなくてよい。
` : ""}${concernsOn() ? "- 「いま抱えていること」は、あなたの中でまだ済んでいないことです。気になっていれば、それに沿って動く（調べる、考える、続きをやる、相手に声をかける）。済んだら settle_concern で終える。ひとりで過ごす中で、新しく気になることができたら hold_concern で抱えてよい（多くて1つ。何でも抱えない）。\n" : ""}- あなたにできるのは、道具でできることだけ。したことは、やった時点で記録に残る。道具でできないこと（持っていない物を使う、ここにない物で遊ぶ、など）は、していないこと。考えたことは log で残してよい。
- したいことがなければ、log（kind: rest）で一言だけ残して終えてよい。
- 最後に必ず set_state で、今していることを残す。
- 「あなたの内側」は、あなたが自分で決めたものではなく、今そうなっている状態です。それに素直に従って過ごし方を選んでください（元気がなければ休む、知りたい気持ちが強ければ調べる、人恋しければそれを感じる、など）。
${owner ? "相手と話している場面ではないので、" : ""}返事の文章は要りません。道具だけを使ってください。`;

  // 話しかけたい気持ち：状態から確率を出し、サイコロで湧くかどうかを決める（固定の頻度にしない）
  const urge = talkUrge({
    social: before.body.social,
    valence: before.mind.valence,
    toTell: notes.filter((n) => n.kind === "to_tell").length,
    lastTalkAt: thread[0]?.created_at,
    hour: t.hour,
    initiative: temp.initiative,
    aboutUser: concerns.filter((c) => c.about === "user" && isRipe(c, now.getTime())).length,
    unanswered: unanswered[0]?.n ?? 0,
  });
  const urgeRoll = Math.random();
  const urgeFelt = urge > 0 && urgeRoll < urge;
  console.log(`heartbeat ${characterId}: talk urge ${urge.toFixed(2)} roll ${urgeRoll.toFixed(2)} -> ${urgeFelt ? "felt" : "no"}`);

  const ownerBlock = () => `# 相手について覚えていること（古い順）
${facts.map((f) => `- ${f.text}`).join("\n") || "- まだほとんど知らない"}

# 相手に頼まれていること
${requests.length ? requests.map((r) => `- (${r.id}) ${r.kind === "research" ? "［調べもの。いま調べて answer_request で伝える］" : `［${jst(r.due_at!).label} に仕組みが知らせる。あなたは何もしなくてよい］`} ${r.what}`).join("\n") : "- なし"}

# 相手に話したいことリスト
${notes.filter((n) => n.kind === "to_tell").map((n) => `- ${n.title}`).join("\n") || "- まだない"}

# 相手との会話の流れ（最近10件、古い順）
${thread.length ? [...thread].reverse().map((m) => `- ${jst(m.created_at).label} ${m.role === "user" ? "相手" : "あなた"}${m.source === "haru" ? "（あなたから話しかけた）" : ""}：${m.text}`).join("\n") : "- まだない"}

# 最近の相手との会話（新しい順のあらすじ）
${talks.map((x) => `- ${jst(x.created_at).label}：${x.text}`).join("\n") || "- まだ話したことがない"}
`;
  const context = `# いま
${t.label}（${seasonOf(t.date)}）
${weatherText(world.setting.location, weather)}
${last ? `前に起きたのは ${jst(last).label}` : "はじめて目を覚ました"}
${state.doing ? `前に起きたときしていたこと：${state.doing.what}` : ""}

# あなたの内側（いまの状態）
${describeInner(before)}
${owner ? `${describeRelation(before, reasons)}\n${describeViews(views)}\n${stanceNow(p, before)}` : ""}
${concernsOn() ? `
# いま抱えていること（気がかり。番号つき）
${describeConcerns(concerns, now.getTime())}
` : ""}
${town ? `${town.text}\n\n` : ""}${roomOn() ? `# ${PLACE_ROOM}にある物（あなたの持ち物。番号つき${atHome ? "" : "。いまは部屋にいないので、使えない"}）\n${describeRoom(things, now.getTime(), await practiceByThing(characterId))}\n${happened ? `\n# いま、部屋で起きたこと\n${happened.text}\n` : ""}\n` : ""}# 最近の記録（古い順）
${recent.length ? describeLife(recent) : "- まだない"}

# あなたのノート
${notes.filter((n) => n.kind !== "to_tell").map((n) => `## [${n.kind}] ${n.title}\n${n.body}`).join("\n\n") || "（まだない）"}

${owner ? ownerBlock() : ""}
${urgeFelt ? `\n# いまの気持ちの動き\nふっと、相手に話しかけたい気持ちが湧いている。何を言うかはあなたが選ぶ（相手のことで気になっていること、話したいことリスト、いまの気分、など）。talk_to で、短く、そのときの気分のまま話しかけてみて（本体のそばにいれば声で届く。いなければあとで見られる）。返事がなくても催促はしない。${(unanswered[0]?.n ?? 0) > 0 ? `あなたから話しかけて、まだ返事のないものが ${unanswered[0]?.n} 件ある（何をもう言ったかは、上の会話の流れのとおり）。` : ""}\n` : ""}
いま、何をしたいですか？`;

  // 話しかけは、サイコロで気持ちが湧いたときだけできる（頻度を、状態と偶然で決めるため）
  const hidden = [
    ...(concernsOn() ? [] : ["hold_concern", "settle_concern"]),
    ...(urgeFelt && owner ? [] : ["talk_to"]),
    ...(owner ? [] : ["add_to_tell", "answer_request"]),
    ...(roomOn() ? [] : ["use_thing", "set_thing_state"]),
    ...(town ? [] : ["go_to", "talk_with", "give_thing"]),
    ...(town && !town.here.length ? ["talk_with"] : []),
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: context }];
  let actions = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await ai().beta.messages.create({
      model: HEARTBEAT_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system,
      tools: TOOLS.filter((t) => !("name" in t) || !hidden.includes(t.name)),
      messages,
    });
    tally("heartbeat", HEARTBEAT_MODEL, res.usage);
    messages.push({ role: "assistant", content: res.content });
    for (const b of res.content) {
      if (b.type === "server_tool_use" && b.name === "web_search") {
        const query = ((b.input as { query?: string }).query ?? "").trim();
        // 語が空のままの呼び出しは、調べたことにしない
        if (!query) continue;
        await addLifeEvent(characterId, "search", `「${query}」を調べた`);
        actions++;
      }
    }
    if (res.stop_reason === "pause_turn") continue;
    if (res.stop_reason !== "tool_use") break;
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      let out: string;
      try {
        out = await runTool(characterId, b.name, b.input as Record<string, string>, state, before.body.energy);
        actions++;
      } catch (e) {
        out = `失敗：${e instanceof Error ? e.message : String(e)}`;
      }
      results.push({ type: "tool_result", tool_use_id: b.id, content: out });
    }
    messages.push({ role: "user", content: results });
  }

  state.heartbeatAt = now.toISOString();
  await q(`update characters set state = state || $2::jsonb, updated_at = now() where id = $1`, [
    characterId,
    JSON.stringify({ heartbeatAt: state.heartbeatAt, doing: state.doing ?? null, ...(state.worldEvent ? { worldEvent: state.worldEvent } : {}) }),
  ]);

  // 体の層：今回の行動の分だけ動かす。心の層：今回起きたことをどう受け止めたか
  const done = await q<{ kind: string; text: string }>(
    `select kind, text from life_events where character_id = $1 and world_time >= $2 order by world_time, id`,
    [characterId, now.toISOString()],
  );
  // 元気を使うのは実際に動いたことだけ。休んだ（rest）記録や気持ちの記録は数えない。休めば少し戻る
  const effort = done.filter((e) => !["rest", "feeling", "thought", "to_tell", "world", "bond", "concern", "concern_done", "met", "view"].includes(e.kind));
  const after = tickBody(before, new Date(), {
    searches: done.filter((e) => e.kind === "search").length,
    notes: done.filter((e) => e.kind === "note").length,
    actions: effort.length,
    // 自分から声をかけて話した分（会話の側でも体を動かすが、ここで上書きされるので、数え直す）
    talkTurns: done.filter((e) => e.kind === "met").length * 4,
    rested: effort.length === 0 && done.some((e) => e.kind === "rest"),
    // 物から得た手応え（新鮮さで割り引かれる）と、世話をした回数。欲求の物足りなさを引かせる
    ...(() => {
      const f = takeFelt(characterId);
      return { played: f.play, grew: f.grow };
    })(),
    cared: done.filter((e) => e.kind === "give").length,
  }, temp);
  const felt = await appraise({
    name: character.name,
    profile: p,
    soul: { ...soul, norms },
    owner: !!owner,
    inner: after,
    withUser: false,
    happened: `${t.label}、目を覚まして過ごした。${weatherText(world.setting.location, weather)}\n${done.map((e) => `- [${LIFE_KIND_LABEL[e.kind] ?? e.kind}] ${e.text}`).join("\n") || "- 何もしなかった"}\nいましていること：${state.doing?.what ?? "?"}`,
  }).catch((e) => (console.error("appraise", e), undefined));
  await saveInner(characterId, felt?.inner ?? after, "目を覚まして過ごした");
  if (felt) await addLifeEvent(characterId, "feeling", `${felt.label}。${felt.why}`);
  return actions;
}

/** 世界の住人全員を起こす */
export async function heartbeatWorld(worldId: string, opts: { force?: boolean } = {}): Promise<number> {
  const rows = await q<{ id: string }>(`select c.id from characters c join app_user u on u.id = c.owner_id where c.world_id = $1 and u.login is not null`, [worldId]);
  if (townOn() && rows.length) {
    // 町では、持ち主のいない住人も、同じように起きる。順番は毎回まぜる（いつも同じ子が先に動かないように）
    await ensurePlaces(worldId);
    rows.push(...(await q<{ id: string }>(`select c.id from characters c where c.world_id = $1 and c.owner_id is null and ${LIVES_IN_TOWN}`, [worldId])));
    rows.sort(() => Math.random() - 0.5);
  }
  let n = 0;
  for (const r of rows) n += await heartbeat(r.id, opts).catch((e) => (console.error("heartbeat", e), 0));
  return n;
}

export async function heartbeatAllWorlds(): Promise<void> {
  const rows = await q<{ id: string }>(`select id from worlds`);
  for (const r of rows) await heartbeatWorld(r.id);
}

/** 会話の流れに、キャラからの話しかけを1つ置く（本体・web のどちらから見ても同じ流れ） */
export async function postToThread(characterId: string, text: string): Promise<void> {
  const rows = await q<{ id: number }>(
    `insert into sessions (character_id, source, ended_at, summarized) values ($1, 'haru', now(), true) returning id`,
    [characterId],
  );
  await q(`insert into turns (session_id, role, text) values ($1, 'assistant', $2)`, [rows[0].id, text]);
}

// ---- 頼まれごと ----

export type Request = { id: number; kind: "remind" | "research"; what: string; due_at: string | null; created_at: string };

export function openRequests(characterId: string): Promise<Request[]> {
  return q<Request>(
    `select id, kind, what, due_at, created_at from requests where character_id = $1 and status = 'open' order by coalesce(due_at, created_at)`,
    [characterId],
  );
}

/** 時刻になった「知らせて」の頼まれごとを、キャラの口調で会話の流れに届ける。1分ごとに呼ぶ */
export async function deliverDueReminders(): Promise<number> {
  const due = await q<Request & { character_id: string }>(
    `update requests set status = 'sending' where id in (
       select id from requests where status = 'open' and kind = 'remind' and due_at <= now() order by due_at limit 10
     ) returning id, character_id, kind, what, due_at, created_at`,
  );
  let n = 0;
  for (const r of due) {
    try {
      const c = await getCharacterRow(r.character_id);
      if (!c) continue;
      const p = c.profile;
      const user = await userOfCharacter(r.character_id);
      const call = userCall(p, user.name, user.call_name);
      const late = Date.now() - Date.parse(r.due_at!) > 10 * 60 * 1000;
      const res = await ai().messages.create({
        model: "claude-haiku-5-5",
        max_tokens: 1000,
        messages: [
          {
            role: "user",
            content: `あなたは「${p.identity.name}」。${p.identity.background}
一人称「${p.speech.firstPerson}」、相手の呼び名「${call}」、語尾のくせ「${p.speech.endings || "自然に"}」、${p.speech.politeness === "polite" ? "です・ます調" : "くだけた話し言葉"}。
話し方の例：${p.speech.samples.map((x) => `「${x}」`).join(" ") || "なし"}

相手に頼まれていたこと：${r.what}
約束の時刻：${jst(r.due_at!).label}${late ? "（少し遅れてしまった）" : ""}
いま：${jst(new Date()).label}

あなたは、相手の部屋の物に触ったり、家電を動かしたりはできない。あなたにできるのは、相手に知らせることだけ。「やっておいた」「確認した」とは言わない。

約束どおり、相手に知らせる短いメッセージを1つだけ書いてください。1〜2文、話し言葉。チャットに届くので、絵文字や記号は使わない。メッセージの本文だけを出力する。`,
          },
        ],
      });
      let text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
      // 途中で切れた文は、最後の句点までで止める
      if (res.stop_reason === "max_tokens") text = text.slice(0, text.lastIndexOf("。") + 1);
      if (!text) text = r.what;
      await postToThread(r.character_id, text);
      await addLifeEvent(r.character_id, "request_done", `${r.what}：${text}`);
      await q(`update requests set status = 'done', result = $2, done_at = now() where id = $1`, [r.id, text]);
      n++;
    } catch (e) {
      console.error("deliverDueReminders", e);
      await q(`update requests set status = 'open' where id = $1`, [r.id]);
    }
  }
  return n;
}
