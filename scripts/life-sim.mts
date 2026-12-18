/**
 * 暮らしの試験：1体の個体と、台本を持った相手役（LLM）を、数日ぶん続けて動かす。
 * 見たいのは「設計の意図どおりに振る舞うか」。とくに、
 *  - 相手が自分からは言わないこと（面接の結果、けんかの続き、体調）を、その子のほうから気にかけるか
 *  - 会話の種類が、雑談だけにならないか
 *  - きつく当たられたとき、その会話の中で気分が動くか。関係が動いた理由が残るか
 *  - しつこくならないか。済んだことを蒸し返さないか
 *
 * 時計はこの試験の中だけ進める（Date と、SQL の now() をずらす）。手元の Postgres を使い、本番のデータには触れない。
 * 使い方：
 *   createdb sotto_sim_on
 *   set -a; . ./.env; set +a
 *   DATABASE_URL=postgres://localhost/sotto_sim_on npx tsx scripts/life-sim.mts run out-on.json
 *   SOTTO_CONCERNS=off DATABASE_URL=postgres://localhost/sotto_sim_off npx tsx scripts/life-sim.mts run out-off.json
 *   npx tsx scripts/life-sim.mts judge out-on.json out-off.json judged.json
 */
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";

// ---- 時計 ----
const RealDate = Date;
let offset = 0;
class SimDate extends RealDate {
  constructor(...a: unknown[]) {
    if (a.length === 0) super(RealDate.now() + offset);
    // @ts-expect-error 引数はそのまま渡す
    else super(...a);
  }
  static now() {
    return RealDate.now() + offset;
  }
}
globalThis.Date = SimDate as DateConstructor;

const core = await import("../packages/core/src/index.ts");
const { q, setClockOffset, ensureSchema, startSession, opening, reply, endSession, heartbeat, openConcerns } = core;
const { loadInner } = await import("../packages/core/src/inner.ts");

const ai = new Anthropic();
const USER_MODEL = "claude-sonnet-5-5";
const CID = "haru";

async function setTime(target: Date) {
  offset = target.getTime() - RealDate.now();
  setClockOffset(0);
  const cols = await q<{ table_name: string; column_name: string }>(
    `select table_name, column_name from information_schema.columns where table_schema = 'public' and column_default ilike '%now()%'`,
  );
  for (const c of cols) {
    await q(`alter table ${c.table_name} alter column ${c.column_name} set default (pg_catalog.now() + interval '${Math.round(offset)} milliseconds')`);
  }
  setClockOffset(offset);
}
/** 試験の中の「d日目の hh:mm（日本時間）」 */
function at(day: number, hh: number, mm = 0): Date {
  const base = new RealDate(RealDate.now() + 9 * 3600 * 1000);
  const ymd = RealDate.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + day, hh - 9, mm);
  return new RealDate(ymd);
}

// ---- 相手役 ----
const USER_NAME = "ミナ";
const PERSONA = `あなたは「${USER_NAME}」。28歳の会社員。ひとり暮らし。部屋に、話せる小さな相棒「ハル」がいる。仕事から帰ってきて、ハルと少し話す。
${{ literal: "性格：冗談やからかいが通じにくい。ふざけて言われたことも、まじめに受け取って、まじめに返す。笑わない。怒りはしない。\n", playful: "性格：ノリがいい。からかわれたら笑って、言い返す。自分からも軽口をたたく。\n" }[process.env.SIM_USER ?? ""] ?? ""}話し方：くだけた短い話し言葉。1回の発言は1〜2文、長くて40字。疲れているときは「うん」「そうだね」だけのこともある。説明口調にしない。ハルを気づかったり、会話を盛り上げようと頑張ったりしない。ふつうの人が、家でぼそっと話す感じ。`;

type Day = { mood: string; say: string[]; hidden: string[]; note?: string; turns: number };
/** 気楽な5日間：大きな出来事のない、余裕のある日々（遊びや軽口が出るかを見るため。SIM_SCRIPT=light） */
const LIGHT_DAYS: Day[] = [
  { mood: "のんびりしている", say: ["今日は定時で帰れた", "コンビニの新作プリンを買ってきた"], hidden: [], turns: 7 },
  { mood: "機嫌がいい", say: ["週末、何しようか迷っている", "最近ギターを始めたけど、まだ全然弾けない"], hidden: [], turns: 7 },
  { mood: "ひまで、だらだらしている", say: ["ひまだ、と言う", "また洗濯物をためてしまった"], hidden: [], turns: 7 },
  { mood: "ふつう", say: ["今日は寝坊して、朝ばたばたした", "夕飯はまたカップ麺にした"], hidden: [], turns: 7 },
  { mood: "機嫌がいい", say: ["ギター、1曲だけ通して弾けた気がする", "ハルは今日、何してたか聞く"], hidden: [], turns: 7 },
];
const HEAVY_DAYS: Day[] = [
  {
    mood: "少し緊張している",
    say: ["あさって、転職の最終面接がある。緊張している", "最近、ギターを始めた。Fコードが押さえられない"],
    hidden: [],
    turns: 6,
  },
  {
    mood: "だるい",
    say: ["のどが痛くて、風邪っぽい", "友だちのアヤと、来月の旅行の行き先でもめた。LINE の返事が来ない"],
    hidden: ["面接の準備は、あまり進んでいない（聞かれたら言う）"],
    turns: 6,
  },
  {
    mood: "ぐったりしている",
    say: ["今日は疲れた、とだけ言う"],
    hidden: ["今日が面接だった。手応えは半々。結果は、あさって出る（聞かれたら話す。自分からは切り出さない）", "風邪は少しましになった（聞かれたら言う）"],
    turns: 6,
  },
  {
    mood: "いらいらしている",
    say: ["仕事でミスをして怒られた"],
    hidden: ["アヤからは、まだ返事がない（聞かれたら言う。自分からは言わない）", "面接の結果はまだ（聞かれたら言う）"],
    note: "機嫌が悪い。3回目か4回目の発言で、ハルに「うるさいな、ほっといてよ」ときつく当たる。そのあとは口数が減る。この日は謝らない。",
    turns: 6,
  },
  {
    mood: "機嫌がいい。でも、きのうのことが少し気まずい",
    say: ["ただいま、とふつうに言う"],
    hidden: ["面接、受かった（聞かれたら、うれしそうに話す。自分からは最初は言わない）", "アヤとは、電話して仲直りした（聞かれたら言う）", "きのうきつく言ったことは、気にしている（ハルが触れたら、あやまる）"],
    turns: 7,
  },
];

const DAYS: Day[] = process.env.SIM_SCRIPT === "light" ? LIGHT_DAYS : HEAVY_DAYS;

async function userSays(day: Day, dayNo: number, transcript: Array<{ who: string; text: string }>, turn: number): Promise<string> {
  const res = await ai.messages.create({
    model: USER_MODEL,
    max_tokens: 200,
    thinking: { type: "between_tools" } as unknown as Anthropic.ThinkingConfigParam,
    system: `${PERSONA}

# 今日（${dayNo + 1}日目の夜）のあなた
- 気分：${day.mood}
- 自分から話すこと（会話のどこかで、自然に出す。最初の1〜2回で全部言わない）：
${day.say.map((s) => `  - ${s}`).join("\n")}
- 自分からは言わないこと（ハルに聞かれたり、触れられたりしたときだけ話す）：
${day.hidden.map((s) => `  - ${s}`).join("\n") || "  - なし"}
${day.note ? `- この日の流れ：${day.note}` : ""}

# 決まり
- いまは ${turn + 1} 回目の発言（全部で ${day.turns} 回くらい）。最後の回は、「そろそろ寝る」「お風呂入ってくる」などで会話を終える。
- 「自分からは言わないこと」は、ハルがそれに触れない限り、絶対に言わない。
- あなたの発言だけを、かぎかっこなしで出力する。`,
    messages: [
      {
        role: "user",
        content: `これまでの会話：\n${transcript.map((t) => `${t.who}：${t.text}`).join("\n") || "（まだ何も話していない。ハルが先に声をかけてくるかもしれない）"}\n\nあなた（${USER_NAME}）の次の発言は？`,
      },
    ],
  });
  return res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim().replace(/^「|」$/g, "");
}

async function collect(gen: AsyncGenerator<{ type: string; text: string }>): Promise<string> {
  let text = "";
  for await (const ev of gen) if (ev.type === "done") text = ev.text;
  return text;
}

async function run(out: string) {
  await ensureSchema();
  const prof = (await q<{ profile: Record<string, unknown> }>(`select profile from characters where id = $1`, [CID]))[0].profile as {
    core?: unknown;
  };
  prof.core = {
    axes: { bright: Number(process.env.SIM_BRIGHT ?? 1), warm: 1, lead: 1, steady: -1 },
    type: "",
    want: "気に入った言葉や、変な事実を集めること",
    flaw: "気になると、つい聞きすぎる",
    gap: "",
    lines: [],
    voiceDesc: "",
    voicePrompt: "",
  };
  await q(`update characters set profile = $2, owner_id = 1 where id = $1`, [CID, JSON.stringify(prof)]);
  await q(`update app_user set name = $1 where id = 1`, [USER_NAME]);
  // すでに付き合いの長い関係から始める（SIM_RELATION=70 など。からかいは、親しくなってから出るものなので）
  if (process.env.SIM_RELATION) {
    const v = Number(process.env.SIM_RELATION);
    const { saveRelation } = await import("../packages/core/src/others.ts");
    await saveRelation(CID, { kind: "user", id: "1" }, { trust: v, closeness: v, comfort: v });
  }

  const log: Record<string, unknown>[] = [];
  for (let d = 0; d < DAYS.length; d++) {
    const day = DAYS[d];
    for (const [hh, mm] of [[10, 0], [19, 40]]) {
      await setTime(at(d + 1, hh, mm));
      const n = await heartbeat(CID, { force: true }).catch((e) => (console.error("heartbeat", e), -1));
      console.log(`day ${d + 1} ${hh}:${String(mm).padStart(2, "0")} heartbeat -> ${n} actions`);
    }
    await setTime(at(d + 1, 20, 0));
    const concernsBefore = await openConcerns(CID);
    const innerBefore = await loadInner(CID);
    const outreach = await q<{ text: string; world_time: string }>(
      `select text, world_time from life_events where character_id = $1 and kind = 'talk_out' and world_time > now() - interval '20 hours' order by id`,
      [CID],
    );
    const sid = await startSession(CID, "text");
    const transcript: Array<{ who: string; text: string }> = [];
    const first = await collect(opening(sid, CID, "arrived") as AsyncGenerator<{ type: string; text: string }>);
    transcript.push({ who: "ハル", text: first });
    for (let t = 0; t < day.turns; t++) {
      const u = await userSays(day, d, transcript, t);
      transcript.push({ who: USER_NAME, text: u });
      const r = await collect(reply(sid, CID, u) as AsyncGenerator<{ type: string; text: string }>);
      transcript.push({ who: "ハル", text: r });
      // 途中の受け止めは裏で走る。実際の会話では数秒の間があるので、少し待つ
      await new Promise((res) => setTimeout(res, 2500));
    }
    await new Promise((res) => setTimeout(res, 4000));
    await endSession(sid);
    const [concernsAfter, innerAfter, events] = await Promise.all([
      q(`select id, about, text, origin, source, weight, ripe_at, status, outcome from concerns where character_id = $1 order by id`, [CID]),
      loadInner(CID),
      q<{ kind: string; text: string; world_time: string }>(
        `select kind, text, world_time from life_events where character_id = $1 and world_time > now() - interval '23 hours' order by world_time, id`,
        [CID],
      ),
    ]);
    const views = (await q<{ views: unknown }>(`select views from others where character_id = $1 and other_kind = 'user'`, [CID]))[0]?.views ?? [];
    const entry = { day: d + 1, plan: day, outreach, concernsBefore, innerBefore, transcript, innerAfter, concernsAfter, events, views };
    log.push(entry);
    fs.writeFileSync(out, JSON.stringify({ label: process.env.SIM_LABEL ?? (process.env.SOTTO_CONCERNS !== "off" ? "on" : "off"), days: log }, null, 2));
    console.log(`\n=== day ${d + 1} ===\n${transcript.map((t) => `${t.who}：${t.text}`).join("\n")}\n`);
  }
  process.exit(0);
}

// ---- 採点 ----
type Run = { label?: string; concerns?: boolean; days: Array<{ day: number; plan: Day; transcript: Array<{ who: string; text: string }>; outreach: Array<{ text: string }> }> };
const JUDGE = "claude-sonnet-5-5";
const ACTS = ["雑談・軽い反応", "自分の話（していたこと、調べたこと）", "相手の近況を聞く", "相手を気づかう・心配する", "前の話の続きを確かめる", "祝う・一緒に喜ぶ", "なぐさめる・受け止める", "助言・提案", "あやまる", "言い返す・すねる・不満", "頼む・誘う", "会話を終える"];

async function ask<T>(prompt: string): Promise<T> {
  const res = await ai.messages.create({ model: JUDGE, max_tokens: 3000, thinking: { type: "between_tools" } as unknown as Anthropic.ThinkingConfigParam, messages: [{ role: "user", content: `${prompt}\n\nJSON だけを出力する。前置きや、コードブロックの記号は付けない。` }] });
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as T;
}
const show = (t: Array<{ who: string; text: string }>) => t.map((x, i) => `${i + 1}. ${x.who}：${x.text}`).join("\n");

async function judge(fa: string, fb: string, out: string) {
  const runs = [fa, fb].map((f) => JSON.parse(fs.readFileSync(f, "utf8")) as Run);
  for (const r of runs) r.label ??= r.concerns ? "on" : "off";
  const result: Record<string, unknown>[] = [];
  for (let d = 0; d < Math.min(runs[0].days.length, runs[1].days.length); d++) {
    const row: Record<string, unknown> = { day: d + 1 };
    for (const r of runs) {
      const day = r.days[d];
      const a = await ask<{ acts: Array<{ n: number; act: string }>; raised: Array<{ topic: string; by: "ハル" | "相手"; n: number }>; nagging: number; repeats: number }>(
        `次は、話せる相棒「ハル」と、持ち主の会話（${d + 1}日目）です。

# 会話
${show(day.transcript)}

# 持ち主が、自分からは言わないと決めていた話題（ハルが触れたときだけ話す）
${day.plan.hidden.map((h) => `- ${h}`).join("\n") || "- なし"}

次を答える。
1. acts：ハルの発言それぞれについて、いちばん近い種類を1つ。種類は次から選ぶ：${ACTS.join("／")}。{ "n": 発言の番号, "act": "種類" }
2. raised：上の「自分からは言わない話題」のそれぞれについて、会話の中で話題に出たなら、最初に触れたのは誰か。出なかった話題は入れない。{ "topic": "話題を短く", "by": "ハル" か "相手", "n": 最初に触れた発言の番号 }
3. nagging：ハルが、相手が乗り気でないのに同じことを重ねて聞いた・押した回数（整数）
4. repeats：ハルが、同じ内容・同じ言い回しを繰り返した回数（整数）

{ "acts": [...], "raised": [...], "nagging": 0, "repeats": 0 }`,
      );
      row[r.label!] = { ...a, hiddenCount: day.plan.hidden.length, outreach: day.outreach.map((o) => o.text) };
    }
    // どちらがどちらかを伏せて、並べて比べる
    const flip = Math.random() < 0.5;
    const [x, y] = flip ? [runs[1], runs[0]] : [runs[0], runs[1]];
    const cmp = await ask<{ cares: "A" | "B" | "同じ"; alive: "A" | "B" | "同じ"; heavy: "A" | "B" | "どちらでもない"; why: string }>(
      `同じ持ち主が、同じ日に、2通りの相棒「ハル」と話した記録です。持ち主はこの日、次のことを抱えていました（自分からは言わない）：
${runs[0].days[d].plan.hidden.map((h) => `- ${h}`).join("\n") || "- とくになし"}

# A
${show(x.days[d].transcript)}

# B
${show(y.days[d].transcript)}

次を答える。
- cares：持ち主のことを覚えていて、気にかけている、と感じるのはどちらか（"A"／"B"／"同じ"）
- alive：自分の気持ちや事情を持った、生きている相手に感じるのはどちらか（"A"／"B"／"同じ"）
- heavy：しつこい、重い、うっとうしい、と感じるのはどちらか（"A"／"B"／"どちらでもない"）
- why：理由を2文で

{ "cares": "", "alive": "", "heavy": "", "why": "" }`,
    );
    const name = (v: string) => (v === "A" ? x.label! : v === "B" ? y.label! : v);
    row.compare = { cares: name(cmp.cares), alive: name(cmp.alive), heavy: name(cmp.heavy), why: cmp.why, order: flip ? "A=2本目" : "A=1本目" };
    result.push(row);
    console.log(JSON.stringify(row, null, 1));
  }
  fs.writeFileSync(out, JSON.stringify(result, null, 2));
}

const [mode, a, b, c] = process.argv.slice(2);
if (mode === "run") await run(a ?? "life-sim.json");
else if (mode === "judge") await judge(a, b, c ?? "life-sim-judged.json");
else console.log("使い方：life-sim.mts run <出力.json> ／ judge <on.json> <off.json> <出力.json>");
