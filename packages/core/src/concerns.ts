import { q } from "./db";
import type { Profile } from "./types";

/**
 * 欲求と、気がかり。
 *
 * 設計（2026-12-14 の調査にもとづく）：
 * - 人生の目標のような大きな「目的の層」は持たない。
 * - 欲求：どの子にも常にある、少数のもの。強さが個体ごとに違う。
 * - 気がかり：出来事から生まれて、済んだら消える。相手や物事について「まだ済んでいないこと」。
 *   その子の「何に対して」は、ここに入る。会話も、ひとりの時間の過ごし方も、ここから出てくる。
 * - 出どころ（誰から聞いたか）を必ず持つ。相手から聞いた話を、ほかの個体へ出さないための土台。
 */

/** 気がかりの層を使うか（効き目を比べるために、切れるようにしてある） */
export const concernsOn = () => process.env.SOTTO_CONCERNS !== "off";

// ---- 欲求 ----

export type NeedKey = "connect" | "care" | "play" | "know" | "grow" | "own";
export const NEED_KEYS = ["connect", "care", "play", "know", "grow", "own"] as const;
export type Needs = Record<NeedKey, number>;

export const NEED_LABEL: Record<NeedKey, string> = {
  connect: "つながりたい",
  care: "世話したい",
  play: "遊びたい",
  know: "知りたい",
  grow: "うまくなりたい",
  own: "自分で決めたい",
};
const NEED_TEXT: Record<NeedKey, string> = {
  connect: "誰かとつながっていたい。一緒にいたい、気にかけられたい",
  care: "誰かの役に立ちたい。気にかけたい、世話を焼きたい",
  play: "遊びたい。ふざけたい、面白がりたい、相手とじゃれ合いたい（余裕があるときに出てくる。余裕がないときは引っこむ）",
  know: "知らないことを知りたい。新しいものに触れたい",
  grow: "何かを、前よりうまくできるようになりたい。やりかけを進めたい",
  own: "自分のことは、自分で決めたい。言いなりになりたくない",
};

/**
 * 欲求の強さ（0.5〜1.5。1 がふつう）。
 * 2026-12-15：「世話したい」を「つながりたい」から分け、「遊びたい」を足した（調査 F：世話と遊びは、多くの体系で、つながりとは別の動機として出てくる。
 *   遊びは、安心して余裕のあるときに起こる）。強さの式は設計上の仮定で、研究の数字ではない。
 * - 世話したい：温かい⇔冷たい から
 * - 遊びたい：明るい⇔暗い から
 * - つながりたい：明るさと温かさの両方から（性格の研究で、人なつこさは、外向性の「楽しさ」と協調性の「思いやり」のあいだに位置する。DeYoung ら 2013）
 * - 自分で決めたい：引っぱる⇔合わせる から
 * - 知りたい・うまくなりたい：いまの4軸には対応する軸がないので、ふつう（1）にしておく
 */
export function needsOf(profile?: Profile): Needs {
  const a = profile?.core?.axes;
  const c = (v: number | undefined) => Math.max(-3, Math.min(3, Math.round(v ?? 0)));
  return {
    connect: 1 + 0.08 * (c(a?.bright) + c(a?.warm)),
    care: 1 + 0.15 * c(a?.warm),
    play: 1 + 0.12 * c(a?.bright),
    know: 1,
    grow: 1,
    own: 1 + 0.15 * c(a?.lead),
  };
}

const strength = (v: number) => (v >= 1.3 ? "とても強い" : v >= 1.12 ? "強め" : v <= 0.7 ? "とても弱い" : v <= 0.88 ? "弱め" : "ふつう");

/**
 * 欲求を、ふだんの強さ（性格）と、いまの満ち引き（状態）の両方で渡す（2026-12-18）。
 * いまの満ち引き：つながりたい＝人恋しさ、知りたい＝好奇心、うまくなりたい・遊びたい・世話したい＝物足りなさ。自分で決めたい は性格だけ
 */
export function describeNeeds(profile?: Profile, inner?: { body: { social: number; curiosity: number; wants?: { grow: number; play: number; care: number } } }): string {
  const n = needsOf(profile);
  const nowOf = (k: NeedKey): number | undefined =>
    !inner ? undefined : k === "connect" ? inner.body.social : k === "know" ? inner.body.curiosity : k === "own" ? undefined : inner.body.wants?.[k];
  const nowWord = (v: number | undefined) => (v === undefined ? "" : v >= 70 ? "。いまは満たされていなくて、強く求めている" : v < 30 ? "。いまは満たされている" : "");
  return (Object.keys(NEED_LABEL) as NeedKey[])
    .sort((x, y) => n[y] - n[x])
    .map((k) => `- ${NEED_TEXT[k]}（ふだんの強さ：${strength(n[k])}${nowWord(nowOf(k))}）`)
    .join("\n");
}

// ---- 気がかり ----

export type Concern = {
  id: number;
  character_id: string;
  /** 何についてか：user＝相手のこと／self＝自分のこと／world＝世の中・物事 */
  about: "user" | "self" | "world";
  /** その子の言葉で、何が気になっているか */
  text: string;
  /** もとになった出来事 */
  origin: string;
  /** 出どころ：user＝相手から聞いた／self＝自分で思った／world＝調べて知った */
  source: "user" | "self" | "world";
  need: NeedKey;
  /** 重さ 1〜3 */
  weight: number;
  /** これより前は、まだ結果が出ていない（面接の日など）。null＝いつでも */
  ripe_at: string | null;
  status: "open" | "settled" | "faded";
  outcome: string | null;
  created_at: string;
  updated_at: string;
};

const MAX_OPEN = 8;

export async function openConcerns(characterId: string): Promise<Concern[]> {
  if (!concernsOn()) return [];
  return q<Concern>(
    `select * from concerns where character_id = $1 and status = 'open' order by weight desc, created_at desc limit ${MAX_OPEN}`,
    [characterId],
  );
}

export async function addConcern(
  characterId: string,
  c: { about: Concern["about"]; text: string; origin?: string; source: Concern["source"]; need?: NeedKey; weight?: number; ripeAt?: Date; sessionId?: number },
): Promise<void> {
  if (!concernsOn() || !c.text.trim()) return;
  await q(
    `insert into concerns (character_id, about, text, origin, source, need, weight, ripe_at, session_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [characterId, c.about, c.text.trim(), c.origin ?? "", c.source, c.need ?? "connect", Math.max(1, Math.min(3, Math.round(c.weight ?? 2))), c.ripeAt?.toISOString() ?? null, c.sessionId ?? null],
  );
  await fadeConcerns(characterId);
}

export async function settleConcern(characterId: string, id: number, outcome: string): Promise<boolean> {
  const rows = await q<{ id: number }>(
    `update concerns set status = 'settled', outcome = $3, updated_at = now(), settled_at = now() where character_id = $1 and id = $2 and status = 'open' returning id`,
    [characterId, id, outcome],
  );
  return rows.length > 0;
}

/**
 * 気がかりは、放っておくと薄れる（足すばかりで消えないと、偏って固まる。長く動かした先行例の失敗）。
 * - 持ち出せるようになってから、重さ×2日たっても済まないものは、薄れる（少し気になる＝2日、とても＝6日）
 * - 開いているものが多すぎれば、軽くて古いものから薄れる
 */
export async function fadeConcerns(characterId: string): Promise<void> {
  await q(
    `update concerns set status = 'faded', updated_at = now()
     where character_id = $1 and status = 'open' and greatest(coalesce(ripe_at, created_at), updated_at) < now() - (weight * 2) * interval '1 day'`,
    [characterId],
  );
  await q(
    `update concerns set status = 'faded', updated_at = now() where id in (
       select id from concerns where character_id = $1 and status = 'open' order by weight desc, created_at desc offset ${MAX_OPEN}
     )`,
    [characterId],
  );
}

const ABOUT_LABEL = { user: "相手のこと", self: "自分のこと", world: "気になっている物事" } as const;
/** 日本時間の日付の通し番号 */
const dayNo = (t: number) => Math.floor((t + 9 * 3600 * 1000) / 86400000);
/** 日付の計算は LLM が間違えやすいので、「きょう」「あした」まで、こちらで直して渡す */
function whenText(c: Concern, now: number): string {
  if (!c.ripe_at) return "";
  const t = Date.parse(c.ripe_at);
  const j = new Date(t + 9 * 3600 * 1000);
  const date = `${j.getUTCMonth() + 1}/${j.getUTCDate()}`;
  const diff = dayNo(t) - dayNo(now);
  if (t > now) {
    const day = diff === 0 ? "きょう" : diff === 1 ? "あした" : diff === 2 ? "あさって" : `${diff}日後`;
    return `（その日は${day}〔${date}〕。まだ結果は出ていない）`;
  }
  const day = diff === 0 ? "きょう" : diff === -1 ? "きのう" : `${-diff}日前`;
  return `（その日は${day}〔${date}〕。もう済んでいるはず。まだ結果を聞いていない）`;
}

/** いま持ち出せる（結果を聞ける）気がかりか */
export const isRipe = (c: Concern, now = Date.now()) => !c.ripe_at || Date.parse(c.ripe_at) <= now;

export function describeConcerns(list: Concern[], now = Date.now()): string {
  if (!list.length) return "- いまは、とくにない";
  return list
    .map((c) => {
      const when = whenText(c, now);
      const w = c.weight >= 3 ? "とても気になっている" : c.weight === 2 ? "気になっている" : "少し気になっている";
      return `- (${c.id}) [${ABOUT_LABEL[c.about]}／${w}] ${c.text}${when}${c.origin ? `　← ${c.origin}` : ""}`;
    })
    .join("\n");
}
