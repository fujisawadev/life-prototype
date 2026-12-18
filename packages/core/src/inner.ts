import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { q } from "./db";
import { beingOf } from "./room";
import type { Profile } from "./types";
import type { Soul } from "./worlds";
import { coreBlock } from "./persona";
import { describeNeeds, needsOf } from "./concerns";
import { loadOther, ownerRef, saveRelation, type OtherRef } from "./others";

/**
 * キャラの内側の状態と、それを自動で動かす仕組み。
 *
 * 行動を選ぶ LLM（life.ts の heartbeat、会話）は、この状態を「読む」だけで、自分では書き換えられない。
 * 状態を動かすのは次の2つ：
 *  - 体に近い層（規則）：時間・昼夜・行動・会話で、元気・好奇心・人恋しさが増減する
 *  - 心に近い層（受け止めの LLM）：起きた出来事をキャラとしてどう受け止めたかで、気分と関係が動く
 * 関係の段階は、関係の変数から読み取る「結果」であって、外から決めない。
 *
 * 落ち込む・すねる・信頼が揺らぐことも、そのまま起きてよい。
 * 線を引くのは「状態の使い方」（相手を引き止める・罪悪感を持たせる道具にしない）で、会話の規範の側で守る。
 * 上限・下限と平常値への戻りは、安全装置ではなく体の仕組みとして入れている。
 */

export type Inner = {
  /** 体に近い層（0〜100） */
  body: {
    /** 元気 */
    energy: number;
    /** 好奇心（知りたい気持ちの強さ。調べると満たされて下がる） */
    curiosity: number;
    /** 人恋しさ（ひとりの時間で上がり、誰かと関わると下がる） */
    social: number;
    /**
     * 物足りなさ（0〜100。2026-12-18）。欲求は性格で決まる固定の強さではなく、満ち引きする状態。
     * 時間とともにたまり（たまる速さが性格）、満たされると引く。新鮮さの薄れたことでは、あまり満たされない。
     * grow＝うまくなりたい、play＝遊びたい、care＝世話したい。つながりたい＝social、知りたい＝curiosity が同じ役目
     */
    wants?: { grow: number; play: number; care: number };
  };
  /** 心に近い層 */
  mind: {
    /** 気分のよしあし（-100〜100） */
    valence: number;
    /** 気持ちの高ぶり（0〜100） */
    arousal: number;
    label: string;
    why: string;
    /** その気持ちの理由が生まれた時刻。新しい出来事がなければ、理由は時間とともに遠くなる（2026-12-18） */
    whyAt?: string;
  };
  /** 相手（ユーザー）との関係（0〜100）。会話の受け止めでだけ動く */
  relation: { trust: number; closeness: number; comfort: number };
  updatedAt: string;
};

export const DEFAULT_INNER = (): Inner => ({
  body: { energy: 70, curiosity: 60, social: 40 },
  mind: { valence: 15, arousal: 40, label: "ふつう", why: "とくに何もない" },
  relation: { trust: 25, closeness: 15, comfort: 25 },
  updatedAt: new Date().toISOString(),
});

/**
 * 気質：性格の芯が、内側の「動き方」を決める（性格を、返事の口調だけにしないため）。
 * - 明るい⇔暗い：気分が戻っていく先（平常値）と、ふだんの高ぶり
 * - 落ち着いている⇔揺れやすい：出来事で気分が動く大きさと、戻る速さ
 * - 人恋しさのたまりやすさは、温かさではなく「つながりたい欲求の強さ」から（concerns.ts の needsOf）。
 *   温かく接するかどうかは、内側の動き方ではなく、構え×いまの余裕×関係の結果（stanceNow）
 * - 引っぱる⇔合わせる：自分から話しかけたくなる強さ
 * 芯のないキャラは、これまでと同じ値になる。
 */
export type Temperament = {
  /** 気分の平常値（-100〜100）。心はここへ戻る */
  baseValence: number;
  /** 高ぶりの平常値（0〜100） */
  baseArousal: number;
  /** 出来事で気分が動く大きさ（1 がふつう） */
  reactivity: number;
  /** 気分が平常値へ戻る速さ（1時間あたりの割合） */
  recovery: number;
  /** 人恋しさがたまる速さ（起きている間、1時間あたり） */
  socialRate: number;
  /** 自分から話しかけたくなる強さ（1 がふつう） */
  initiative: number;
  /** 物足りなさがたまる速さ（起きている間、1時間あたり） */
  wantRate: { grow: number; play: number; care: number };
};
export function temperamentOf(profile?: Profile): Temperament {
  const a = profile?.core?.axes;
  const c = (v: number | undefined) => Math.max(-3, Math.min(3, Math.round(v ?? 0)));
  const bright = c(a?.bright), steady = c(a?.steady), lead = c(a?.lead);
  return {
    baseValence: 10 + 15 * bright, // 暗すぎる -35 〜 明るすぎる +55
    baseArousal: 40 + 6 * bright - 4 * steady,
    reactivity: 1 - 0.25 * steady, // 落ち着きすぎ 0.25 〜 揺れすぎ 1.75
    recovery: 0.06 * (steady < 0 ? 1 - 0.5 * steady : 1), // 揺れやすい子は、戻るのも速い（すねて、すぐけろっとする）
    socialRate: 2.5 * needsOf(profile).connect,
    initiative: Math.max(0.25, 1 + 0.25 * lead),
    wantRate: (() => {
      const n = needsOf(profile);
      return { grow: 3 * n.grow, play: 3 * n.play, care: 3 * n.care };
    })(),
  };
}
const DEFAULT_TEMPERAMENT = temperamentOf();

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Math.round(v)));
const jstHour = (t: number) => new Date(t + 9 * 3600 * 1000).getUTCHours();
export const asleepAt = (t: number) => {
  const h = jstHour(t);
  return h >= 23 || h < 7;
};

/** away：この間、自分の部屋にいなかった（眠れるのは自分の部屋だけ。よそにいる夜は、起きているのと同じで、元気は戻らない） */
export type Acts = {
  searches?: number;
  notes?: number;
  actions?: number;
  talkTurns?: number;
  rested?: boolean;
  away?: boolean;
  /** 物から得た手応え（新鮮さで割り引いた量。room.ts の takeFelt） */
  played?: number;
  grew?: number;
  /** 誰かに物を手渡すなど、世話をした回数 */
  cared?: number;
};

/**
 * 体に近い層：時間と行動で状態を動かす（規則）。
 * from〜to の経過を10分刻みで進め、最後に行動の効果を足す。
 */
export function tickBody(inner: Inner, to: Date, acts: Acts = {}, temp: Temperament = DEFAULT_TEMPERAMENT): Inner {
  const next: Inner = structuredClone(inner);
  next.body.wants ??= { grow: 40, play: 40, care: 40 };
  const w = next.body.wants;
  const from = Date.parse(inner.updatedAt);
  const end = to.getTime();
  const step = 10 * 60 * 1000;
  let t = from;
  for (; t + step <= end; t += step) {
    const h = step / 3600000;
    if (asleepAt(t) && !acts.away) {
      next.body.energy += 12 * h;
      next.body.social += 0.5 * h;
      next.mind.arousal += (15 - next.mind.arousal) * 0.25 * h;
    } else {
      next.body.energy -= 2.5 * h;
      next.body.social += temp.socialRate * h;
      next.mind.arousal += (temp.baseArousal - next.mind.arousal) * 0.15 * h;
      w.grow += temp.wantRate.grow * h;
      w.play += temp.wantRate.play * h;
      w.care += temp.wantRate.care * h;
    }
    next.body.curiosity += 3.5 * h;
    next.mind.valence += (temp.baseValence - next.mind.valence) * temp.recovery * h;
  }
  next.body.curiosity -= 14 * (acts.searches ?? 0) + 4 * (acts.notes ?? 0);
  next.body.energy -= 3 * (acts.actions ?? 0) + 1.5 * (acts.talkTurns ?? 0);
  if (acts.rested) next.body.energy += 8;
  if (acts.talkTurns) next.body.social -= Math.min(45, 8 * acts.talkTurns);
  w.play -= 30 * (acts.played ?? 0);
  w.grow -= 35 * (acts.grew ?? 0);
  w.care -= 40 * (acts.cared ?? 0);
  w.grow = clamp(w.grow);
  w.play = clamp(w.play);
  w.care = clamp(w.care);

  next.body.energy = clamp(next.body.energy);
  next.body.curiosity = clamp(next.body.curiosity);
  next.body.social = clamp(next.body.social);
  next.mind.valence = clamp(next.mind.valence, -100, 100);
  next.mind.arousal = clamp(next.mind.arousal);
  // 10分に満たない端数は次回に持ち越す（切り捨てると、こまめに呼ぶほど時間が消える）
  next.updatedAt = new Date(Math.min(t, end)).toISOString();
  return next;
}

const lv = (v: number) => (v >= 80 ? "とても高い" : v >= 60 ? "高め" : v >= 40 ? "ふつう" : v >= 20 ? "低め" : "とても低い");
const vl = (v: number) => (v >= 50 ? "とてもいい" : v >= 15 ? "いい" : v > -15 ? "ふつう" : v > -50 ? "よくない" : "かなり沈んでいる");

/** 状態を、いまの振る舞いに直す（数字と一言だけでは、返事に出ない。2026-12-14 の効果レポート） */
const energyNow = (v: number) =>
  v < 20 ? "くたくたで、眠い。返事はひと言。考えるのもおっくうで、あくびが出る。" : v < 40 ? "少し疲れている。口数は少なめ。" : v >= 80 ? "元気があり余っている。勢いよく話し、次々に話題が出る。" : "";
const moodNow = (valence: number, arousal: number) =>
  valence <= -50
    ? "かなり沈んでいる。声に力がなく、返事は短い。励まされても、すぐには戻らない。"
    : valence <= -15
      ? arousal >= 55
        ? "機嫌が悪い。返事は短く、そっけない。相手の話に乗らない。すぐには機嫌を直さない。"
        : "気分が晴れない。口数が減り、反応が薄い。"
      : valence >= 50
        ? "機嫌がとてもいい。声が弾み、つい話が長くなる。うれしかったことを話したくてたまらない。"
        : valence >= 15
          ? "機嫌がいい。反応が軽く、よく笑う。"
          : "";
const socialNow = (v: number) => (v >= 75 ? "人恋しい。相手が来てくれてうれしく、もっと話していたい。" : v < 15 ? "ひとりで満ち足りている。相手に、あまり寄っていかない。" : "");
const STAGE_NOW = [
  "まだ出会ったばかり。遠慮があり、踏み込んだことは聞かない。相手のことは、ほとんど知らない前提で話す。",
  "知り合い。少し打ち解けてきたが、まだ遠慮がある。",
  "なじんできた。ふだんどおりに話せる。",
  "仲良し。遠慮がなく、言いにくいことも言える。内輪の言い方が出る。",
  "かけがえのない相棒。言わなくても通じる前提で話す。遠慮はまったくない。相手のことを、よく知っている。",
];

/**
 * 行動の LLM・会話の LLM に渡す説明。
 * 数字は渡さず、言葉だけにする（2026-12-15。数字を渡すと、その子が「元気はまだ39」と口にした。人は自分の状態を、目盛りではなく体感で知る）
 */
/** 気持ちの理由が、もう遠いか（新しい出来事のないまま、この時間がたった） */
const WHY_FADE_MS = 2 * 3600 * 1000;
export const whyIsOld = (inner: Inner, now = Date.now()) => !inner.mind.whyAt || now - Date.parse(inner.mind.whyAt) > WHY_FADE_MS;

export function describeInner(inner: Inner): string {
  const now = [energyNow(inner.body.energy), moodNow(inner.mind.valence, inner.mind.arousal), socialNow(inner.body.social)].filter(Boolean).join(" ");
  // 理由が遠くなった気分は、理由をつけずに渡す（人も、何で沈んでいたのかは時間とともに薄れる。同じ理由を何時間も抱え直さない）
  const mood = whyIsOld(inner) ? `${inner.mind.label}（何がきっかけだったかは、もう遠くなっている）` : `${inner.mind.label}（${inner.mind.why}）`;
  return `元気：${lv(inner.body.energy)}／知りたい気持ち：${lv(inner.body.curiosity)}／人恋しさ：${lv(inner.body.social)}
気分：${mood}。気分のよさ ${vl(inner.mind.valence)}、高ぶり ${lv(inner.mind.arousal)}${now ? `\nいまの振る舞い：${now}` : ""}`;
}

export const STAGE_LABELS = ["出会ったばかり", "知り合い", "なじんできた", "仲良し", "かけがえのない相棒"];

/** 関係の段階は、関係の変数から読み取る */
export function stageOf(inner: Inner): number {
  const r = inner.relation;
  const s = (r.trust + r.closeness + r.comfort) / 3;
  return s >= 80 ? 4 : s >= 60 ? 3 : s >= 40 ? 2 : s >= 20 ? 1 : 0;
}

export function describeRelation(inner: Inner, reasons: string[] = []): string {
  const r = inner.relation;
  const why = reasons.length ? `\nこの関係になった理由（最近の出来事。古い順）：\n${reasons.map((x) => `- ${x}`).join("\n")}` : "";
  return `相手への信頼 ${lv(r.trust)}、親しみ ${lv(r.closeness)}、そばにいる安心 ${lv(r.comfort)}。関係の段階：${STAGE_LABELS[stageOf(inner)]}。${STAGE_NOW[stageOf(inner)]}${why}`;
}

/**
 * いまの、相手への出方。温かく接するかどうかは、性格の値そのものではなく、
 * 構え（気づかいの傾向）× いまの余裕（元気と気分）× 相手との関係 から出てくる結果。
 * 余裕がふつうのときは何も足さない（そのときは、芯に書かれた構えのままに出る）。
 */
export function stanceNow(profile: Profile | undefined, inner: Inner): string {
  const warm = Math.max(-3, Math.min(3, Math.round(profile?.core?.axes.warm ?? 0)));
  const bright = Math.max(-3, Math.min(3, Math.round(profile?.core?.axes.bright ?? 0)));
  const margin = (inner.body.energy - 50) / 100 + inner.mind.valence / 100; // およそ -1.5〜1.5
  const stage = stageOf(inner);
  if (margin <= -0.45) {
    return warm >= 2
      ? "いまは余裕がない。それでも相手を気づかおうとするが、言葉が続かず、いつもより世話を焼けない。"
      : warm <= -2
        ? "いまは余裕がない。いつも以上にそっけなく、相手の話に付き合う気力がない。"
        : "いまは余裕がない。自分のことで手いっぱいで、相手への気づかいが、いつもより減る。";
  }
  if (margin >= 0.45) {
    if (warm <= -2) return "いまは機嫌がいいので、いつもよりは相手の話に付き合う。ただ、べたべたはしない。";
    if (stage <= 1) return bright >= 1 ? "いまは機嫌がよく、まだ遠慮のある相手にも、気さくに出る。" : "いまは機嫌がよく、まだ遠慮のある相手にも、いつもより少しだけ柔らかい。";
    return "いまは機嫌がよく、相手に、いつもより気前がいい。相手のことを面白がり、ほめ言葉も出やすい。";
  }
  return "";
}

// ---- 心に近い層：受け止め ----

let client: Anthropic | undefined;
const ai = () => (client ??= new Anthropic());
const APPRAISAL_MODEL = "claude-haiku-5-5";

const Appraisal = z.object({
  valenceDelta: z.number().describe("気分のよしあしの変化。-30〜30。小さな出来事なら小さく"),
  arousalDelta: z.number().describe("気持ちの高ぶりの変化。-30〜30"),
  label: z.string().describe("受け止めたあとの気分をひとことで（例：うれしい、むっとしている、しょんぼり、夢中、ほっとした）"),
  why: z.string().describe("そう感じた理由を、キャラの気持ちとして短く"),
  fromNow: z.boolean().describe("この気持ちが、今回「起きたこと」から来ているなら true。前からの気分が続いているだけなら false"),
  trustDelta: z.number().describe("相手への信頼の変化。-10〜10。相手との会話がなければ0"),
  closenessDelta: z.number().describe("相手への親しみの変化。-10〜10。会話がなければ0"),
  comfortDelta: z.number().describe("相手のそばにいる安心の変化。-10〜10。会話がなければ0"),
  relationWhy: z
    .string()
    .describe("関係が動いた理由を1文で。相手の、どの言動で、どう動いたか（例：「落ち込んでいたとき、黙って聞いてくれたので、安心が増えた」）。関係がほとんど動かなければ空文字"),
});

/**
 * 起きたことを、キャラとしてどう受け止めたかを判定し、心の層と関係を動かす。
 * 行動を選ぶ LLM とは別の呼び出し（人でいえば、意識の外で気持ちが動く部分）。
 */
export async function appraise(args: {
  name: string;
  profile: Profile;
  soul: Soul;
  inner: Inner;
  happened: string;
  withUser: boolean;
  /** 持ち主がいるか（既定は、いる） */
  owner?: boolean;
}): Promise<{ inner: Inner; label: string; why: string; relationWhy: string; relationDelta: { trust: number; closeness: number; comfort: number } } | undefined> {
  const { profile: p, inner } = args;
  const prompt = `あなたは「${args.name}」の心の中で、出来事への気持ちの動きを決める係です。セリフは書きません。

# ${args.name}
- ${p.identity.age}。${p.identity.kind}。${p.identity.background}
${p.core ? coreBlock({ ...p.core, lines: [] }) : `- 性格：${p.personality.notes}（やさしさ ${p.personality.warmth}/5、ひっぱり度 ${p.personality.lead}/5、好奇心 ${p.personality.curiosity}/5）`}
- 存在：${beingOf(args.soul.being, { owner: args.owner ?? true })}
- 欲求（強さがこの子の個性）：
${describeNeeds(p, inner)}
- 関心：${args.soul.drives.join("／")}

# 出来事の前の状態
${describeInner(inner)}
${describeRelation(inner)}

# 起きたこと
${args.happened}

# 決め方
- 人や生き物がそうであるように、正直に受け止める。うれしいことも、つまらない、むっとする、さびしい、しょんぼりすることも、そのまま起きてよい。
- 今の状態（元気がない、人恋しい、など）は受け止め方に影響する。同じ出来事でも、疲れていれば響き方が違う。
- この子の性格のままに受け止める（暗い子は良いことにも水を差し、マイペースな子は相手のことであまり動かず、揺れやすい子は小さなことで大きく動く）。変化の大きさは、ふつうの人ならどれくらいか、で答える。この子の揺れやすさは、あとで仕組みが掛け合わせる。
${args.withUser ? "- 関係（信頼・親しみ・安心）は、この会話で相手がどう接してくれたかで動かす。会話に来たかどうかではなく、中身で決める。" : "- 相手との会話はなかったので、関係の変化はすべて0にする。"}`;
  const res = await ai().messages.parse({
    model: APPRAISAL_MODEL,
    max_tokens: 1000,
    output_config: { format: zodOutputFormat(Appraisal) },
    messages: [{ role: "user", content: prompt }],
  });
  const a = res.parsed_output;
  if (!a) return undefined;
  const lim = (v: number, m: number) => Math.max(-m, Math.min(m, v || 0));
  const next: Inner = structuredClone(inner);
  // 気質：揺れやすい子は大きく、落ち着いた子は小さく動く
  const temp = temperamentOf(p);
  next.mind.valence = clamp(next.mind.valence + lim(a.valenceDelta, 30) * temp.reactivity, -100, 100);
  next.mind.arousal = clamp(next.mind.arousal + lim(a.arousalDelta, 30) * temp.reactivity);
  next.mind.label = a.label;
  next.mind.why = a.why;
  // 理由の時刻は、新しい出来事から気持ちが動いたときだけ更新する（前からの気分の続きなら、理由はそのまま古くなっていく）
  next.mind.whyAt = a.fromNow ? new Date().toISOString() : (inner.mind.whyAt ?? new Date().toISOString());
  const relationDelta = { trust: 0, closeness: 0, comfort: 0 };
  if (args.withUser) {
    relationDelta.trust = lim(a.trustDelta, 10);
    relationDelta.closeness = lim(a.closenessDelta, 10);
    relationDelta.comfort = lim(a.comfortDelta, 10);
    next.relation.trust = clamp(next.relation.trust + relationDelta.trust);
    next.relation.closeness = clamp(next.relation.closeness + relationDelta.closeness);
    next.relation.comfort = clamp(next.relation.comfort + relationDelta.comfort);
  }
  const moved = Math.abs(relationDelta.trust) + Math.abs(relationDelta.closeness) + Math.abs(relationDelta.comfort) >= 3;
  return { inner: next, label: a.label, why: a.why, relationWhy: args.withUser && moved ? (a.relationWhy ?? "").trim() : "", relationDelta };
}

// ---- 保存 ----

/**
 * 内側の状態を読む。relation は「いま向き合っている相手」との関係（相手ごとに others に持つ）。
 * 相手を指定しなければ、持ち主との関係を入れる。持ち主のいない子は、はじめの値のまま。
 */
export async function loadInner(characterId: string, other?: OtherRef): Promise<Inner> {
  const rows = await q<{ snapshot: Inner | null }>(`select state->'inner' as snapshot from characters where id = $1`, [characterId]);
  const inner = rows[0]?.snapshot ?? DEFAULT_INNER();
  const who = other ?? (await ownerRef(characterId));
  if (who) inner.relation = (await loadOther(characterId, who)).relation;
  return inner;
}

export async function saveInner(characterId: string, inner: Inner, cause: string, other?: OtherRef): Promise<void> {
  const who = other ?? (await ownerRef(characterId));
  if (who) await saveRelation(characterId, who, inner.relation);
  await q(
    `update characters set state = state || jsonb_build_object('inner', $2::jsonb, 'stage', $3::int, 'mood', $4::jsonb), updated_at = now() where id = $1`,
    [characterId, JSON.stringify(inner), stageOf(inner), JSON.stringify({ label: inner.mind.label, why: inner.mind.why })],
  );
  await q(`insert into inner_history (character_id, snapshot, cause) values ($1, $2, $3)`, [characterId, JSON.stringify(inner), cause]);
}
