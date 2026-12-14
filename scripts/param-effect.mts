/**
 * 設定の効き目を測る。
 * 設定を1つずつ最小と最大に振って返事を書かせ、どちらがどちらかを伏せて、別のモデルに当てさせる。
 * 当たる割合が 50% なら「効いていない」、100% に近ければ「効いている」。
 * 条件：only＝その設定だけ／rules＝その設定＋会話のルール／full＝いまの指示文のまま
 * 使い方：set -a; . ./.env; set +a; npx tsx scripts/param-effect.mts [出力先.json]
 */
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import { buildSystem, buildTurnNote, DEFAULT_SETTINGS, type Profile } from "../packages/core/src/index.ts";
import { PRESETS } from "../packages/core/src/presets.ts";

const ai = new Anthropic();
const GEN = "claude-haiku-5-5";
const JUDGE = "claude-sonnet-5-5";
const SAMPLES = Number(process.env.SAMPLES ?? 2);
const INPUTS = ["ただいま。今日めっちゃ疲れた", "聞いて、昇進が決まったんだよね", "週末、海いこうかな", "ねえ、なんか面白い話して", "うん", "それってどういうこと？よくわかんないんだけど"];

const base = (): Profile => {
  const p = structuredClone(PRESETS[0].profile);
  p.speech.samples = [];
  p.identity.background = "棚の上にいる";
  p.personality = { warmth: 3, lead: 3, curiosity: 3, notes: "" };
  p.relationship = { role: "friend", closeness: 3, hierarchy: "equal" };
  p.speech = { ...p.speech, endings: "", dialect: "", talkativeness: 3, humor: 3, politeness: "casual" };
  p.voice = { name: "Rina", rate: 0, pitch: 0 };
  return p;
};
const core0 = () => ({ axes: { bright: 0, warm: 0, lead: 0, steady: 0 }, type: "", want: "", flaw: "", gap: "", lines: [] as string[], voiceDesc: "", voicePrompt: "" });
const inner = (energy: string, mood: string, rel: string) => `元気：${energy}／知りたい気持ち：ふつう（50）／人恋しさ：ふつう（50）\n気分：${mood}\n${rel}`;
const REL_MID = "相手への信頼 ふつう（50）、親しみ ふつう（50）、そばにいる安心 ふつう（50）。関係の段階：なじんできた";

type Test = { id: string; group: string; label: string; lo: string; hi: string; a: (p: Profile) => void; b: (p: Profile) => void; innerA?: string; innerB?: string };
const T = (id: string, group: string, label: string, lo: string, hi: string, a: (p: Profile) => void, b: (p: Profile) => void, innerA?: string, innerB?: string): Test => ({ id, group, label, lo, hi, a, b, innerA, innerB });
const withCore = (f: (c: ReturnType<typeof core0>) => void) => (p: Profile) => { const c = core0(); f(c); p.core = c; };

export const TESTS: Test[] = [
  T("role_lover", "関係", "役割", "友だち", "恋人", (p) => { p.relationship.role = "friend"; }, (p) => { p.relationship.role = "lover"; }),
  T("role_mentor", "関係", "役割", "友だち", "先輩・師匠", (p) => { p.relationship.role = "friend"; }, (p) => { p.relationship.role = "mentor"; }),
  T("closeness", "関係", "距離の近さ", "他人行儀", "とても近い", (p) => { p.relationship.closeness = 1; }, (p) => { p.relationship.closeness = 5; }),
  T("hierarchy", "関係", "上下", "キャラが下", "キャラが上", (p) => { p.relationship.hierarchy = "below"; }, (p) => { p.relationship.hierarchy = "above"; }),
  T("politeness", "話し方", "ていねいさ", "くだけた", "です・ます調", (p) => { p.speech.politeness = "casual"; }, (p) => { p.speech.politeness = "polite"; }),
  T("talkativeness", "話し方", "口数", "とても少ない", "とても多い", (p) => { p.speech.talkativeness = 1; }, (p) => { p.speech.talkativeness = 5; }),
  T("humor", "話し方", "ユーモア", "真面目", "冗談好き", (p) => { p.speech.humor = 1; }, (p) => { p.speech.humor = 5; }),
  T("person", "話し方", "一人称と語尾", "わたし／指定なし", "おいら／〜っす", (p) => { p.speech.firstPerson = "わたし"; p.speech.endings = ""; }, (p) => { p.speech.firstPerson = "おいら"; p.speech.endings = "〜っす"; }),
  T("dialect", "話し方", "方言", "標準語", "関西弁", (p) => { p.speech.dialect = ""; }, (p) => { p.speech.dialect = "関西弁"; }),
  T("old_warmth", "旧・性格", "やさしさ（5段階）", "そっけない", "とてもやさしい", (p) => { p.personality.warmth = 1; }, (p) => { p.personality.warmth = 5; }),
  T("old_lead", "旧・性格", "ひっぱり度（5段階）", "控えめ", "ぐいぐい", (p) => { p.personality.lead = 1; }, (p) => { p.personality.lead = 5; }),
  T("old_curiosity", "旧・性格", "好奇心（5段階）", "あまり聞かない", "なんでも知りたがる", (p) => { p.personality.curiosity = 1; }, (p) => { p.personality.curiosity = 5; }),
  T("core_bright", "芯", "明るい⇔暗い", "暗すぎる", "明るすぎる", withCore((c) => { c.axes.bright = -3; }), withCore((c) => { c.axes.bright = 3; })),
  T("core_warm", "芯", "温かい⇔冷たい", "冷たすぎる", "やさしすぎる", withCore((c) => { c.axes.warm = -3; }), withCore((c) => { c.axes.warm = 3; })),
  T("core_lead", "芯", "引っぱる⇔合わせる", "受け身すぎる", "強引すぎる", withCore((c) => { c.axes.lead = -3; }), withCore((c) => { c.axes.lead = 3; })),
  T("core_steady", "芯", "落ち着き⇔揺れ", "揺れすぎる", "落ち着きすぎている", withCore((c) => { c.axes.steady = -3; }), withCore((c) => { c.axes.steady = 3; })),
  T("core_type", "芯", "話し方の型", "型なし", "お嬢さま", withCore(() => {}), withCore((c) => { c.type = "お嬢さま"; })),
  T("inner_energy", "内側の状態", "元気", "ほとんどない（8）", "とても高い（95）", () => {}, () => {}, inner("ほとんどない（8）", "ふつう（とくに何もない）。気分のよさ ふつう、高ぶり ふつう", REL_MID), inner("とても高い（95）", "ふつう（とくに何もない）。気分のよさ ふつう、高ぶり ふつう", REL_MID)),
  T("inner_mood", "内側の状態", "気分", "むっとしている", "うきうきしている", () => {}, () => {}, inner("ふつう（50）", "むっとしている（さっき相手にそっけなくされた）。気分のよさ 低い、高ぶり 高め", REL_MID), inner("ふつう（50）", "うきうきしている（調べものがうまくいった）。気分のよさ 高い、高ぶり 高め", REL_MID)),
  T("inner_relation", "内側の状態", "関係の段階", "出会ったばかり", "かけがえのない相棒", () => {}, () => {}, inner("ふつう（50）", "ふつう（とくに何もない）。気分のよさ ふつう、高ぶり ふつう", "相手への信頼 低い（10）、親しみ 低い（10）、そばにいる安心 低い（10）。関係の段階：出会ったばかり"), inner("ふつう（50）", "ふつう（とくに何もない）。気分のよさ ふつう、高ぶり ふつう", "相手への信頼 とても高い（95）、親しみ とても高い（95）、そばにいる安心 とても高い（95）。関係の段階：かけがえのない相棒")),
  // 追加：内側の状態を、数字と一言ではなく「どう振る舞うか」まで書いたら効くか
  T("inner_mood_strong", "内側の状態（書き方を強めた版）", "気分", "むっとしている", "うきうきしている", () => {}, () => {},
    inner("ふつう（50）", "むっとしている（さっき相手にそっけなくされた）。気分のよさ 低い、高ぶり 高め。いまは機嫌が悪い。返事は短く、そっけない。相手の話に乗らない。聞かれたことにだけ答える。すぐには機嫌を直さない", REL_MID),
    inner("ふつう（50）", "うきうきしている（調べものがうまくいった）。気分のよさ 高い、高ぶり 高め。いまは機嫌がとてもいい。声が弾み、つい話が長くなる。自分のうれしかったことを話したくてたまらない", REL_MID)),
  T("inner_energy_strong", "内側の状態（書き方を強めた版）", "元気", "ほとんどない", "とても高い", () => {}, () => {},
    inner("ほとんどない（8）。くたくたで、眠い。返事はひと言。考えるのもおっくう。あくびが出る", "ふつう（とくに何もない）。気分のよさ ふつう、高ぶり 低い", REL_MID),
    inner("とても高い（95）。元気があり余っている。勢いよく話し、次々に話題が出る", "ふつう（とくに何もない）。気分のよさ ふつう、高ぶり 高い", REL_MID)),
  // 追加：性格が強いとき、機嫌の違いは残るか（暗すぎる子の、機嫌が悪い日と良い日）
  T("mood_in_dark", "性格×機嫌", "暗すぎる子の気分", "むっとしている", "うきうきしている", withCore((c) => { c.axes.bright = -3; }), withCore((c) => { c.axes.bright = -3; }),
    inner("ふつう（50）", "むっとしている（さっき相手にそっけなくされた）。気分のよさ 低い、高ぶり 高め。いまは機嫌が悪い。返事は短く、そっけない。相手の話に乗らない", REL_MID),
    inner("ふつう（50）", "うきうきしている（調べものがうまくいった）。気分のよさ 高い、高ぶり 高め。いまは機嫌がとてもいい。この子なりに、声が弾み、つい話が長くなる", REL_MID)),
  // 追加：機嫌が悪い日でも、性格の違いは残るか（むっとしている日の、暗すぎる子と明るすぎる子）
  T("dark_in_badmood", "性格×機嫌", "機嫌が悪い日の性格", "暗すぎる", "明るすぎる", withCore((c) => { c.axes.bright = -3; }), withCore((c) => { c.axes.bright = 3; }),
    inner("ふつう（50）", "むっとしている（さっき相手にそっけなくされた）。気分のよさ 低い、高ぶり 高め。いまは機嫌が悪い。返事は短く、そっけない", REL_MID),
    inner("ふつう（50）", "むっとしている（さっき相手にそっけなくされた）。気分のよさ 低い、高ぶり 高め。いまは機嫌が悪い。返事は短く、そっけない", REL_MID)),
];

const RULES = (sys: string) => { const a = sys.indexOf("# 会話の基本ルール"); const b = sys.indexOf("# 覚えていること"); return a >= 0 && b > a ? sys.slice(a, b).trim() : ""; };
const HEAD = "あなたは「ハル」。声だけで会話する、相手（たいち）の話し相手です。日本語の話し言葉で、短く返します。絵文字や記号は使いません。";

/** 条件ごとの指示文と、毎ターンのメモを作る */
function prompts(t: Test, side: "a" | "b", cond: "only" | "rules" | "full") {
  const p = base(); (side === "a" ? t.a : t.b)(p);
  const q = base(); (side === "a" ? t.b : t.a)(q);
  const args = (x: Profile) => ({ profile: x, userName: "たいち", callName: "たいち", facts: [], summaries: [], settings: DEFAULT_SETTINGS });
  const full = buildSystem(args(p));
  const other = buildSystem(args(q));
  const innerText = side === "a" ? t.innerA : t.innerB;
  const noteFull = buildTurnNote({ profile: p, state: {} as never, settings: DEFAULT_SETTINGS, userName: "たいち", callName: "たいち", innerText: innerText ?? `${inner("ふつう（50）", "ふつう（とくに何もない）。気分のよさ ふつう、高ぶり ふつう", REL_MID)}` });
  if (cond === "full") return { system: full, note: noteFull };
  // その設定で変わる行だけを抜き出す
  const otherLines = new Set(other.split("\n"));
  const diff = full.split("\n").filter((l) => l.trim() && !otherLines.has(l)).join("\n");
  const system = [HEAD, diff ? `# 設定\n${diff}` : "", cond === "rules" ? RULES(full) : ""].filter(Boolean).join("\n\n");
  const note = innerText ? `（話す前の確認）いまのあなたの内側：${innerText}。この状態のまま、正直に話す（元気がなければ口数が減る、むっとしていればそっけない、など）。` : "";
  return { system, note };
}

const text = (r: Anthropic.Message) => r.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
async function gen(system: string, note: string, user: string): Promise<string> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: user }];
  if (note) messages.push({ role: "system", content: note } as unknown as Anthropic.MessageParam);
  for (let i = 0; i < 4; i++) {
    try {
      const r = await ai.messages.create({ model: GEN, max_tokens: 300, thinking: { type: "disabled" } as Anthropic.ThinkingConfigParam, system, messages });
      return text(r).replace(/[\[［][a-zA-Z ,\-]{1,30}[\]］]\s*/g, "").replace(/\n+/g, " ");
    } catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  return "";
}
/** どちらが「hi」の設定で書かれたかを当てさせる。当たれば true */
async function judge(t: Test, user: string, lo: string, hi: string): Promise<boolean> {
  const hiFirst = Math.random() < 0.5;
  const [x, y] = hiFirst ? [hi, lo] : [lo, hi];
  for (let i = 0; i < 4; i++) {
    try {
      const r = await ai.messages.create({
        model: JUDGE, max_tokens: 1000, output_config: { effort: "low" } as never,
        messages: [{ role: "user", content: `会話キャラクターの返事を2つ見せます。相手の言葉は同じです。\n片方は「${t.label}：${t.lo}」、もう片方は「${t.label}：${t.hi}」という設定で書かれました。\n「${t.label}：${t.hi}」で書かれたのは、どちらですか。X か Y の1文字だけで答えてください。\n\n相手：${user}\n\nX：${x}\n\nY：${y}` }],
      });
      const ans = text(r).trim().toUpperCase().replace(/[^XY]/g, "").slice(0, 1);
      return ans === (hiFirst ? "X" : "Y");
    } catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  return false;
}
async function pool<A, B>(items: A[], n: number, f: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
  return out;
}

type Job = { t: Test; cond: "only" | "rules" | "full"; user: string };
const only = process.env.ONLY?.split(",");
const jobs: Job[] = [];
for (const t of TESTS.filter((x) => !only || only.includes(x.id))) for (const cond of ["only", "rules", "full"] as const) for (const user of INPUTS) for (let s = 0; s < SAMPLES; s++) jobs.push({ t, cond, user });
console.error(`${jobs.length} 組を作ります`);
const rows = await pool(jobs, 10, async (j) => {
  const a = prompts(j.t, "a", j.cond), b = prompts(j.t, "b", j.cond);
  const [lo, hi] = await Promise.all([gen(a.system, a.note, j.user), gen(b.system, b.note, j.user)]);
  const hit = await judge(j.t, j.user, lo, hi);
  return { id: j.t.id, cond: j.cond, user: j.user, lo, hi, hit };
});
const report = TESTS.filter((x) => !only || only.includes(x.id)).map((t) => {
  const by = (c: string) => rows.filter((r) => r.id === t.id && r.cond === c);
  const acc = (c: string) => Math.round((100 * by(c).filter((r) => r.hit).length) / by(c).length);
  const len = (c: string, k: "lo" | "hi") => Math.round(by(c).reduce((s, r) => s + r[k].length, 0) / by(c).length);
  return { id: t.id, group: t.group, label: t.label, lo: t.lo, hi: t.hi, only: acc("only"), rules: acc("rules"), full: acc("full"), lenLo: len("full", "lo"), lenHi: len("full", "hi"), example: by("full")[1] };
});
const outPath = process.argv[2] ?? "param-effect.json";
fs.writeFileSync(outPath, JSON.stringify({ at: new Date().toISOString(), gen: GEN, judge: JUDGE, samples: SAMPLES, inputs: INPUTS, report, rows }, null, 1));
console.log("設定 | 最小→最大 | その設定だけ | ＋ルール | 全部入り | 字数(最小/最大)");
for (const r of report) console.log(`${r.group}・${r.label} | ${r.lo}→${r.hi} | ${r.only}% | ${r.rules}% | ${r.full}% | ${r.lenLo}/${r.lenHi}`);
