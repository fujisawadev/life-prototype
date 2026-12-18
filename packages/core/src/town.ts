import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { q } from "./db";
import type { Character } from "./types";
import { coreBlock, speechBlock } from "./persona";
import { describeInner, describeRelation, loadInner, saveInner, temperamentOf, tickBody } from "./inner";
import { addConcern, describeConcerns, openConcerns } from "./concerns";
import { describeViews, loadOther, updateViews, type OtherRef } from "./others";
import { beingOf, describeRoom, PLACE_ROOM, practiceByThing, roomOn, TOWN, useThing, type Thing } from "./room";
import { tally } from "./usage";
import { ensureTownSeed, SEED_RESIDENTS } from "./townSeed";

/**
 * 町：場所と、住人どうしの会話（2026-12-15。試験中。SOTTO_TOWN=on のときだけ動く）。
 *
 * 決まり（世界の側が持つ。その子には、事実として渡す）：
 * - その子は、いつも、どこか1か所にいる。行けるのは、広場と、住人の家。家は、その住人がいるときだけ訪ねられる。
 * - 誰かと話せるのは、同じ場所にいるときだけ。
 * - 物は、誰かの持ち物。使えるのは、自分の部屋にある自分の物。手渡せるのは、同じ場所にいる相手にだけ。
 * - 「会え」「話せ」「渡せ」とは言わない。世界が選択肢を出し、その子が選び、結果は世界が返す。
 *
 * 守る線：
 * - 住人との会話の文脈には、持ち主との会話・持ち主について覚えていること・持ち主についての気がかりを入れない。
 */

export const townOn = () => process.env.SOTTO_TOWN === "on" && roomOn();

let client: Anthropic | undefined;
const ai = () => (client ??= new Anthropic());
const talkModel = () => process.env.SOTTO_REPLY_MODEL ?? "claude-haiku-5-5";
const DIGEST_MODEL = "claude-haiku-5-5";
/** 立ち話は、1人あたりこの回数まで */
const MAX_SAYS = 6;

export const SQUARE = "square";
export const homeId = (characterId: string) => `home:${characterId}`;

export type Place = { id: string; world_id: string | null; name: string; about: string; home_of: string | null };
type Resident = { id: string; name: string; profile: Character["profile"]; place: string; since: string | null; doing: string | null; has_owner: boolean };
const nightNow = () => {
  const h = new Date(Date.now() + 9 * 3600 * 1000).getUTCHours();
  return h >= 23 || h < 7;
};
/** いつからそこにいるか（事実として渡す。長居かどうかは、その子が決める） */
const stay = (since: string | null) => {
  if (!since) return "";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(since)) / 60000));
  return m < 50 ? "さっき" : m < 20 * 60 ? `${Math.round(m / 60)}時間前` : `${Math.round(m / 1440) || 1}日前`;
};

/**
 * 町に住んでいる子だけを選ぶ条件（characters を c として）。
 * ログインできる持ち主の子と、持ち主のいない最初の住人（townSeed）だけ。
 * 見本の子や、誰もログインしていない子は、町にいないものとする（どのサーバーでも同じ住人になるように）
 */
export const LIVES_IN_TOWN = `((c.owner_id is null and c.id = any('{${SEED_RESIDENTS.map((r) => r.id).join(",")}}'::text[]))
  or exists (select 1 from app_user u where u.id = c.owner_id and u.login is not null))`;

export async function ensurePlaces(worldId: string): Promise<void> {
  // 最初の住人と物（いなければ作る）。どのサーバーでも同じ町から始める
  await ensureTownSeed(worldId);
  await q(`insert into places (id, world_id, name, about) values ($1, $2, $3, $4) on conflict do nothing`, [
    SQUARE,
    worldId,
    `${TOWN} の広場`,
    "ベンチと、大きな木が1本ある。住人が通りかかる",
  ]);
  const rows = await q<{ id: string; name: string }>(`select id, name from characters c where world_id = $1 and ${LIVES_IN_TOWN}`, [worldId]);
  for (const r of rows) {
    await q(`insert into places (id, world_id, name, about, home_of) values ($1, $2, $3, '', $4) on conflict do nothing`, [homeId(r.id), worldId, `${r.name}の家`, r.id]);
  }
}

/** 町の住人。viewerId を渡すと、その子は条件に関係なく入れる（いま動いている本人が、自分の居場所を見失わないように） */
async function residents(worldId: string, viewerId = ""): Promise<Resident[]> {
  return q<Resident>(
    `select id, name, profile, coalesce(state->>'place', 'home:' || id) as place, state->>'placeSince' as since, state->'doing'->>'what' as doing, owner_id is not null as has_owner
     from characters c where world_id = $1 and (${LIVES_IN_TOWN} or c.id = $2) order by id`,
    [worldId, viewerId],
  );
}
const worldIdOf = async (characterId: string) => (await q<{ world_id: string }>(`select world_id from characters where id = $1`, [characterId]))[0]?.world_id;

export async function placeOf(characterId: string): Promise<string> {
  const rows = await q<{ place: string }>(`select coalesce(state->>'place', 'home:' || id) as place from characters where id = $1`, [characterId]);
  return rows[0]?.place ?? homeId(characterId);
}

/** その子から見た、場所の呼び名 */
export function placeName(place: Pick<Place, "id" | "name">, viewerId: string): string {
  return place.id === homeId(viewerId) ? PLACE_ROOM : place.name;
}
const look = (r: Pick<Resident, "name" | "profile">) => `${r.name}（${r.profile.identity.age}、${r.profile.identity.kind}）`;

async function thingsOf(characterId: string): Promise<Thing[]> {
  return q<Thing>(`select * from things where character_id = $1 and status = 'here' order by id`, [characterId]);
}

/** 場所に置かれた物（誰の物でもない） */
async function thingsAt(placeId: string): Promise<Thing[]> {
  return q<Thing>(`select * from things where place_id = $1 and character_id is null and status = 'here' order by id`, [placeId]);
}

/** いまいる場所と、行ける場所を、その子に渡す文にする */
export async function describeTown(characterId: string): Promise<{ text: string; placeId: string; placeLabel: string; here: Resident[] }> {
  const worldId = await worldIdOf(characterId);
  await ensurePlaces(worldId);
  const [all, places] = await Promise.all([residents(worldId, characterId), q<Place>(`select * from places where world_id = $1 order by id`, [worldId])]);
  const me = all.find((r) => r.id === characterId)!;
  const place = places.find((p) => p.id === me.place) ?? places.find((p) => p.id === homeId(characterId))!;
  const here = all.filter((r) => r.id !== characterId && r.place === place.id);
  const atHome = place.id === homeId(characterId);
  const practice = await practiceByThing(characterId);
  const lines: string[] = [`# いまいる場所\n${placeName(place, characterId)}${place.about ? `（${place.about}）` : ""}${!atHome && me.since ? `。${stay(me.since)}から、ここにいる` : ""}`];
  if (here.length) {
    const known = await Promise.all(here.map((r) => describeKnown(characterId, r)));
    lines.push(`ここに、いま、いる人：\n${here.map((r, i) => `- [${r.id}] ${look(r)}${r.place !== homeId(r.id) && r.since ? `。${stay(r.since)}から、ここにいる` : ""}${r.doing ? `。${r.doing}` : ""}\n${known[i]}`).join("\n")}`);
  } else {
    lines.push("ここには、いま、ほかに誰もいない。");
  }
  const shared = await thingsAt(place.id);
  if (shared.length) lines.push(`ここにある物（誰の物でもない。番号つき。誰でも使える）：\n${describeRoom(shared, Date.now(), practice)}`);
  // 夜に外にいるとき：眠れないことを、体の事実として渡す
  if (!atHome && nightNow()) lines.push("いまは夜。ここでは眠れないので、疲れは抜けない（眠れるのは、自分の部屋だけ）。");
  if (place.home_of && place.home_of !== characterId) {
    const owner = all.find((r) => r.id === place.home_of);
    const th = await thingsOf(place.home_of);
    const hostHere = here.some((r) => r.id === place.home_of);
    lines.push(`ここにある物（${owner?.name ?? "この家の人"}の持ち物。番号つき。${hostHere ? "持ち主がここにいるので、使わせてもらえる。何をして、どうなったかは、持ち主にも見える" : "持ち主がいないので、使えない"}）：\n${describeRoom(th, Date.now(), practice)}`);
  }
  // 家の外から見える様子（物の数から。事実として出す）
  const counts = await q<{ character_id: string; n: number }>(`select character_id, count(*)::int as n from things where status = 'here' group by 1`);
  const outside = new Map(counts.filter((c) => c.n >= 5).map((c) => [c.character_id, "窓ごしに、物がたくさん並んでいるのが見える。"]));
  const go = places
    .filter((p) => p.id !== place.id)
    .map((p) => `- [${p.id}] ${placeName(p, characterId)}${p.home_of && p.home_of !== characterId ? `（${outside.get(p.home_of) ?? ""}その人が家にいるときだけ、訪ねられる。いるかどうかは、行ってみないとわからない）` : ""}`);
  lines.push(`# 行ける場所\n${go.join("\n")}`);
  return { text: lines.join("\n"), placeId: place.id, placeLabel: placeName(place, characterId), here };
}

/** その相手について、その子が持っているもの（関係、見立て、知っていること、前に話したこと） */
async function describeKnown(characterId: string, other: Pick<Resident, "id" | "name">): Promise<string> {
  const ref: OtherRef = { kind: "character", id: other.id };
  const rows = await q<{ facts: string[]; talks: Array<{ at: string; text: string }>; views: unknown[] }>(
    `select facts, talks, views from others where character_id = $1 and other_kind = 'character' and other_id = $2`,
    [characterId, other.id],
  );
  if (!rows[0]) return `  （${other.name}とは、まだ話したことがない）`;
  const inner = await loadInner(characterId, ref);
  const views = (await loadOther(characterId, ref)).views;
  return [
    `  ${other.name}との関係：${describeRelation(inner)}`,
    views.length ? `  ${describeViews(views).replace(/\n/g, "\n  ")}` : "",
    rows[0].facts.length ? `  ${other.name}について知っていること：${rows[0].facts.join("／")}` : "",
    rows[0].talks.length ? `  前に話したこと：${rows[0].talks.slice(-3).map((t) => t.text).join("／")}` : "",
  ].filter(Boolean).join("\n");
}

async function addEvent(characterId: string, kind: string, text: string): Promise<void> {
  const worldId = await worldIdOf(characterId);
  await q(`insert into life_events (world_id, character_id, world_time, kind, text) values ($1, $2, now(), $3, $4)`, [worldId ?? null, characterId, kind, text]);
}

/** 場所を移る。結果（行けたか、そこに誰がいるか）は、世界が返す */
export async function moveTo(characterId: string, placeId: string): Promise<string> {
  const worldId = await worldIdOf(characterId);
  const [all, places] = await Promise.all([residents(worldId, characterId), q<Place>(`select * from places where world_id = $1`, [worldId])]);
  const me = all.find((r) => r.id === characterId)!;
  const place = places.find((p) => p.id === placeId);
  if (!place) return "その場所は、この町にはない";
  if (place.id === me.place) return "もう、そこにいる";
  if (place.home_of && place.home_of !== characterId) {
    const host = all.find((r) => r.id === place.home_of);
    if (!host || host.place !== place.id) {
      await addEvent(characterId, "move", `${place.name}を訪ねたが、留守だった`);
      return `${place.name}を訪ねたが、留守だった。あなたは、いまいる場所にとどまっている`;
    }
    if (nightNow()) {
      await addEvent(characterId, "move", `${place.name}を訪ねたが、明かりが消えていた`);
      return `${place.name}は、明かりが消えている。眠っているようだ。あなたは、いまいる場所にとどまっている`;
    }
  }
  await q(`update characters set state = state || jsonb_build_object('place', $2::text, 'placeSince', $3::text) where id = $1`, [characterId, place.id, new Date().toISOString()]);
  const here = all.filter((r) => r.id !== characterId && r.place === place.id);
  const label = placeName(place, characterId);
  await addEvent(characterId, "move", `${label}へ行った。${here.length ? `そこには、${here.map((r) => r.name).join("、")}がいた` : "誰もいなかった"}`);
  // 家を訪ねられた側にも、起きたこととして残る
  if (place.home_of && place.home_of !== characterId) await addEvent(place.home_of, "world", `${me.name}が、家を訪ねてきた`);
  return `${label}に来た。${here.length ? `ここにいる人：${here.map((r) => `[${r.id}] ${look(r)}`).join("、")}` : "ここには、ほかに誰もいない"}`;
}

/** 物を手渡す。同じ場所にいる相手にだけ渡せる。渡した物は、相手の持ち物になる */
export async function giveThing(fromId: string, thingId: number, toId: string): Promise<string> {
  const worldId = await worldIdOf(fromId);
  const all = await residents(worldId, fromId);
  const me = all.find((r) => r.id === fromId)!;
  const to = all.find((r) => r.id === toId);
  if (!to || to.id === fromId) return "その人は、この町にいない";
  if (to.place !== me.place) return `${to.name}は、いま、ここにいない。手渡せるのは、同じ場所にいるときだけ`;
  if (me.place !== homeId(fromId)) return "その物は、自分の部屋にある。いまは部屋にいないので、渡せない（相手に、家へ来てもらえば渡せる）";
  const rows = await q<{ name: string }>(`update things set character_id = $3, used_at = null, updated_at = now() where id = $1 and character_id = $2 and status = 'here' returning name`, [thingId, fromId, toId]);
  if (!rows[0]) return "その物は、あなたの持ち物の中にない";
  await addEvent(fromId, "give", `${to.name}に、「${rows[0].name}」を渡した`);
  await addEvent(toId, "world", `${me.name}から、「${rows[0].name}」を受け取った。自分の部屋に置いた`);
  return `${to.name}に、「${rows[0].name}」を渡した。もう、あなたの持ち物ではない`;
}

/**
 * いまいる場所にある物を使う。自分の部屋の物は自分で使える。よその家の物は、持ち主がそこにいれば使わせてもらえる。
 * 結果は世界が決め、持ち主にも見える。
 */
export async function useThingHere(actorId: string, thingId: number, action: string, energy: number): Promise<string> {
  const worldId = await worldIdOf(actorId);
  const all = await residents(worldId, actorId);
  const me = all.find((r) => r.id === actorId)!;
  const t = (await q<{ character_id: string | null; place_id: string | null; name: string }>(`select character_id, place_id, name from things where id = $1 and status = 'here'`, [thingId]))[0];
  if (!t) return "その物は、ここにはない";
  if (!t.character_id) {
    if (t.place_id !== me.place) return "その物は、ここにはない";
    const out = await useThing(null, thingId, action, energy, actorId);
    if (out.includes("をした結果：")) {
      const where = (await q<{ name: string }>(`select name from places where id = $1`, [me.place]))[0]?.name ?? "";
      // 記録と、見ていた人に残すのは、起きたことだけ（新鮮さは、やった本人の体感なので外す）
      const result = out.split("これは、あなたが")[0].replace(/（[^）]*新鮮さ[^）]*）/g, "").trim();
      await addEvent(actorId, "thing", `${where}で、${result}`);
      // そこにいた人は、見ていたこととして覚える
      for (const w of all.filter((x) => x.id !== actorId && x.place === me.place)) await addEvent(w.id, "world", `${me.name}が、${where}で、${result}`);
    }
    return out;
  }
  const owner = all.find((r) => r.id === t.character_id);
  if (!owner || me.place !== homeId(owner.id)) return owner?.id === actorId ? "その物は、自分の部屋にある。いまは部屋にいないので、使えない" : "その物は、ここにはない";
  if (owner.id !== actorId && owner.place !== me.place) return `「${t.name}」は、${owner.name}の物。${owner.name}がいないので、使えない`;
  const out = await useThing(owner.id, thingId, action, energy, actorId);
  if (!out.includes("をした結果：")) return out;
  const result = out.split("これは、あなたが")[0].replace(/（[^）]*新鮮さ[^）]*）/g, "").trim();
  if (owner.id === actorId) {
    await addEvent(actorId, "thing", result);
    for (const w of all.filter((x) => x.id !== actorId && x.place === me.place)) await addEvent(w.id, "world", `${me.name}が、自分の家で、${result}`);
    return out;
  }
  await addEvent(actorId, "thing", `${owner.name}の家で、${owner.name}の${result}`);
  await addEvent(owner.id, "world", `${me.name}が、家で、${result}`);
  for (const w of all.filter((x) => x.id !== actorId && x.id !== owner.id && x.place === me.place)) await addEvent(w.id, "world", `${me.name}が、${owner.name}の家で、${owner.name}の${result}`);
  return `${owner.name}の${result}これは、あなたが決めたことではなく、実際にそうなったこと。${owner.name}も見ていた。`;
}

// ---- 住人どうしの会話 ----

const Say = z.object({
  say: z.string().describe("声に出す言葉だけ。1〜2文"),
  act: z.enum(["none", "leave", "give", "use"]).describe("言葉に添えて、実際にすること。none＝何もしない／leave＝この場を立ち去って、自分の部屋へ帰る／give＝自分の物を、相手に手渡す／use＝この場所にある物を使う"),
  thing: z.number().describe("give と use のときの、物の番号。それ以外は 0"),
  action: z.string().describe("use のときに、その物ですること（「できること」から選ぶ）。それ以外は空"),
  end: z.boolean().describe("これで話を切り上げるなら true（立ち去らずに、同じ場所にいたままでもよい）"),
});
type SayT = z.infer<typeof Say>;
const Digest = z.object({
  summary: z.string().describe("何を話したか。自分の目線で、1〜2文"),
  facts: z.array(z.string()).describe("相手について、この会話で知った事実。0〜2個。相手が言ったことだけ"),
  viewsAdd: z.array(z.string()).describe("相手という人をどう読んだか（自分の解釈。外れているかもしれない）。「〜な人なのかもしれない」の形。0〜1個。新しく読めたことがなければ空"),
  viewsDrop: z.array(z.number()).describe("いまの見立てのうち、この会話で違うとわかったものの番号"),
  trustDelta: z.number().describe("-6〜6"),
  closenessDelta: z.number().describe("-6〜6"),
  comfortDelta: z.number().describe("-6〜6"),
  promised: z.array(z.string()).describe("自分が、相手に「する」と言ったこと（貸す、渡す、見せる、また行く など）。なければ空。1文ずつ"),
});

const busy = new Set<string>();
/** 会話の中で実際に起きたこと（世界が返した結果）を書く行 */
const NARR = "（できごと）";

/** 言葉に添えた行動を、世界に対して行う。起きたことの文と、その場を去ったかどうかを返す */
async function doAct(self: Character, other: Resident, placeId: string, s: SayT, energy: number): Promise<{ text: string; left: boolean }> {
  if (s.act === "leave") {
    if (placeId === homeId(self.id)) return { text: "", left: false };
    await moveTo(self.id, homeId(self.id));
    return { text: `${self.name}は、立ち去って、自分の部屋へ帰った`, left: true };
  }
  if (s.act === "give") {
    const out = await giveThing(self.id, s.thing, other.id);
    return { text: out.includes("を渡した") ? `${self.name}が、${out.split("。")[0]}` : `${self.name}は、物を渡そうとしたが、できなかった：${out}`, left: false };
  }
  if (s.act === "use") {
    const out = await useThingHere(self.id, s.thing, s.action, energy);
    return { text: out.includes("をした結果：") ? `${self.name}が、${out.split("これは、あなたが")[0].trim()}` : `${self.name}は、物を使おうとしたが、できなかった：${out}`, left: false };
  }
  return { text: "", left: false };
}
/** 自分の暮らしの記録のうち、住人との会話に持っていってよい種類（持ち主にかかわるものは入れない） */
const OWN_KINDS = ["action", "thought", "thing", "world", "search", "note", "rest", "move", "met", "give", "feeling"];

async function sideContext(self: Character & { has_owner: boolean }, other: Resident, placeLabel: string, placeId: string) {
  const p = self.profile;
  const ref: OtherRef = { kind: "character", id: other.id };
  const [inner, known, life, things, concerns, otherThings, sharedThings] = await Promise.all([
    loadInner(self.id, ref),
    describeKnown(self.id, other),
    q<{ kind: string; text: string }>(
      `select kind, text from (select id, kind, text, world_time from life_events where character_id = $1 and kind = any($2) order by world_time desc, id desc limit 12) e order by world_time, id`,
      [self.id, OWN_KINDS],
    ),
    thingsOf(self.id),
    openConcerns(self.id),
    placeId === homeId(other.id) ? thingsOf(other.id) : Promise.resolve([] as Thing[]),
    thingsAt(placeId),
  ]);
  const away = placeId !== homeId(self.id);
  const practice = await practiceByThing(self.id);
  const system = `あなたは「${p.identity.name}」。${p.identity.age}。${p.identity.kind}。${p.identity.background}
${p.core ? coreBlock(p.core) : `性格：${p.personality.notes}`}
${speechBlock(p)}
一人称「${p.speech.firstPerson}」。

# あなたという存在
${beingOf("", { owner: self.has_owner })}${self.has_owner ? "\n相手（持ち主）から聞いた話は、その人のもの。町の人には話さない。" : ""}

# いま
${placeLabel}で、${look(other)}と、顔を合わせて話している。相手も、この町の住人。
${known}

# あなたの内側（いまの状態）
${describeInner(inner)}${away && nightNow() ? "\nいまは夜。ここでは眠れないので、疲れは抜けない（眠れるのは、自分の部屋だけ）。" : ""}

# あなたの最近の暮らし（古い順。あなたが実際にしたことは、ここにあることだけ）
${life.map((e) => `- ${e.text}`).join("\n") || "- まだない"}

# あなたの部屋にある物（あなたの持ち物。番号つき${placeId === homeId(self.id) ? "" : "。いまは部屋にいないので、ここにはない"}）
${describeRoom(things, Date.now(), practice)}
${otherThings.length ? `\n# ここ（${other.name}の家）にある物（${other.name}の持ち物。番号つき）\n${describeRoom(otherThings, Date.now(), practice)}\n` : ""}
${sharedThings.length ? `# ここにある物（誰の物でもない。番号つき。誰でも使える）\n${describeRoom(sharedThings, Date.now(), practice)}\n\n` : ""}# いま抱えていること
${describeConcerns(concerns.filter((c) => c.about !== "user"))}

# 話し方
- 声に出す言葉だけを、1〜2文で。立ち話なので、短く。
- あなたの性格と、いまの状態のままに話す。相手に合わせて、感じのいい聞き役にならなくてよい。興味がなければ、そう振る舞ってよい。
- あなたが知っているのは、上に書いてあることだけ。知らないことは、知らないと言う。
- 話すことがなくなったら、切り上げてよい（end を true にする）。

# 言葉と、すること
言葉に添えて、1回に1つ、実際に何かをすることができる（act）。言葉だけでは、世界は動かない。「帰る」と言っても、立ち去らなければ、あなたはここにいたまま。「渡す」と言っても、手渡さなければ、物はあなたの物のまま。
- 立ち去る（leave）：この場を離れて、自分の部屋へ帰る。${placeId === homeId(self.id) ? "ここはあなたの部屋なので、あなたは立ち去れない（相手に帰ってほしければ、そう言うことはできる。帰るかどうかは相手が決める）。" : ""}
- 手渡す（give）：自分の物を、相手に渡す。渡せるのは、自分の部屋にいるときだけ（物は部屋にある）。渡した物は、相手の物になる。
- 使う（use）：この場所にある物を使う。${placeId === homeId(other.id) ? `ここにあるのは${other.name}の物で、使わせてもらう形になる。` : ""}どうなったかは、やってみた結果として返ってくる（あなたが決めるのではない）。物の様子について、見ていないこと・確かめていないことを、事実のようには言わない。`;
  return { system, inner, ref };
}

async function sayNext(system: string, selfName: string, otherName: string, placeLabel: string, turns: Array<{ who: string; text: string }>, iStarted: boolean, left: number): Promise<SayT> {
  const model = talkModel();
  const res = await ai().messages.parse({
    model,
    max_tokens: 2000,
    system,
    output_config: { format: zodOutputFormat(Say) },
    messages: [
      {
        role: "user",
        content: `（${placeLabel}で、${iStarted ? `あなたが、${otherName}に声をかけた` : `${otherName}が、あなたに声をかけてきた`}）\n${turns.map((t) => (t.who === NARR ? `（${t.text}）` : `${t.who === selfName ? "あなた" : t.who}：${t.text}`)).join("\n")}\n\n${left <= 1 ? "そろそろ、どちらかが行く時間。" : ""}あなた（${selfName}）の次のひと言は？`,
      },
    ],
  });
  tally("town_talk", model, res.usage);
  return res.parsed_output ?? { say: "……じゃあ、また", act: "none", thing: 0, action: "", end: true };
}

async function digest(self: Character, other: Resident, side: Awaited<ReturnType<typeof sideContext>>, placeLabel: string, turns: Array<{ who: string; text: string }>): Promise<void> {
  const cur = (await loadOther(self.id, side.ref)).views;
  const res = await ai().messages.parse({
    model: DIGEST_MODEL,
    max_tokens: 1500,
    output_config: { format: zodOutputFormat(Digest) },
    messages: [
      {
        role: "user",
        content: `あなたは「${self.name}」の心の中で、いまの会話をどう受け止めたかを決める係です。セリフは書きません。

# ${self.name}
${self.profile.identity.age}。${self.profile.identity.kind}。${self.profile.identity.background}
${self.profile.core ? coreBlock({ ...self.profile.core, lines: [] }) : ""}

# 相手
${look(other)}
会話の前の関係：${describeRelation(side.inner)}
${cur.length ? describeViews(cur, true) : "（見立ては、まだない）"}

# ${placeLabel}での会話
${turns.map((t) => (t.who === NARR ? `（${t.text}）` : `${t.who}：${t.text}`)).join("\n")}

${self.name}として、正直に受け止める。当たりさわりのない会話だったなら、関係はほとんど動かない（0 でよい）。うれしかった、むっとした、つまらなかった、も、そのまま出してよい。`,
      },
    ],
  });
  tally("town_digest", DIGEST_MODEL, res.usage);
  const d = res.parsed_output;
  if (!d) return;
  const lim = (v: number) => Math.max(-6, Math.min(6, Math.round(v || 0)));
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  const inner = tickBody(await loadInner(self.id, side.ref), new Date(), { talkTurns: turns.filter((t) => t.who === self.name).length }, temperamentOf(self.profile));
  inner.relation = { trust: clamp(inner.relation.trust + lim(d.trustDelta)), closeness: clamp(inner.relation.closeness + lim(d.closenessDelta)), comfort: clamp(inner.relation.comfort + lim(d.comfortDelta)) };
  await saveInner(self.id, inner, `${other.name}と話した`, side.ref);
  const at = new Date().toISOString();
  await q(
    `update others set facts = (select coalesce(jsonb_agg(x), '[]') from (select x from jsonb_array_elements(facts || $3::jsonb) with ordinality t(x, n) order by n desc limit 12) s),
                       talks = (select coalesce(jsonb_agg(x order by n), '[]') from (select x, n from jsonb_array_elements(talks || $4::jsonb) with ordinality t(x, n) order by n desc limit 6) s)
     where character_id = $1 and other_kind = 'character' and other_id = $2`,
    [self.id, other.id, JSON.stringify(d.facts.slice(0, 2)), JSON.stringify([{ at, text: d.summary }])],
  );
  const changed = await updateViews(self.id, side.ref, { add: d.viewsAdd.slice(0, 1), drop: d.viewsDrop });
  await addEvent(self.id, "met", `${placeLabel}で、${other.name}と話した。${d.summary}`);
  for (const v of changed.added) await addEvent(self.id, "view", `${other.name}について：${v}`);
  for (const pr of d.promised.slice(0, 2)) await addConcern(self.id, { about: "world", text: `${other.name}に言ったこと：${pr}`, source: "world", need: "connect", weight: 2 });
}

/**
 * 同じ場所にいる住人に、話しかける。会話は、2体が交互に話して、どちらかが切り上げるまで続く。
 * 終わったあと、2体それぞれが、自分の側で受け止める（同じ会話でも、受け取り方は違ってよい）。
 */
export async function converse(aId: string, bId: string, opening: string): Promise<string> {
  const worldId = await worldIdOf(aId);
  const all = await residents(worldId, aId);
  const ra = all.find((r) => r.id === aId)!;
  const rb = all.find((r) => r.id === bId);
  if (!rb || rb.id === aId) return "その人は、この町にいない";
  if (rb.place !== ra.place) return `${rb.name}は、いま、ここにいない`;
  // 夜、自分の家にいる人は眠っている（体の事実）
  if (nightNow() && rb.place === homeId(rb.id)) return `${rb.name}は、眠っている`;
  if (busy.has(aId) || busy.has(bId)) return `${rb.name}は、いま、ほかの人と話している`;
  busy.add(aId);
  busy.add(bId);
  try {
    const place = (await q<Place>(`select * from places where id = $1`, [ra.place]))[0];
    const [a, b] = await Promise.all([aId, bId].map(async (id) => (await q<Character & { has_owner: boolean }>(`select id, name, preset, profile, state, owner_id is not null as has_owner from characters where id = $1`, [id]))[0]));
    const la = placeName(place, aId);
    const lb = placeName(place, bId);
    const [sa, sb] = await Promise.all([sideContext(a, rb, la, place.id), sideContext(b, ra, lb, place.id)]);
    const turns: Array<{ who: string; text: string }> = [{ who: a.name, text: opening }];
    const step = async (who: "a" | "b", left: number): Promise<boolean> => {
      const [self, other, side, label] = who === "a" ? ([a, rb, sa, la] as const) : ([b, ra, sb, lb] as const);
      const said = await sayNext(side.system, self.name, other.name, label, turns, who === "a", left);
      turns.push({ who: self.name, text: said.say });
      const did = await doAct(self, other, place.id, said, side.inner.body.energy).catch((e) => (console.error("doAct", e), { text: "", left: false }));
      if (did.text) turns.push({ who: NARR, text: did.text });
      return said.end || did.left;
    };
    for (let i = 0; i < MAX_SAYS; i++) {
      if ((await step("b", MAX_SAYS - i)) || i === MAX_SAYS - 1) break;
      if (await step("a", MAX_SAYS - i - 1)) break;
    }
    await q(`insert into encounters (place_id, a, b, turns) values ($1, $2, $3, $4)`, [place.id, aId, bId, JSON.stringify(turns)]);
    await Promise.all([digest(a, rb, sa, la, turns).catch((e) => console.error("digest", e)), digest(b, ra, sb, lb, turns).catch((e) => console.error("digest", e))]);
    return `${rb.name}と話した。\n${turns.map((t) => (t.who === NARR ? `（${t.text}）` : `${t.who === a.name ? "あなた" : t.who}：${t.text}`)).join("\n")}\n（話は、ここで終わった。どう受け止めたかは、記録に残っている）`;
  } finally {
    busy.delete(aId);
    busy.delete(bId);
  }
}
