/**
 * 30分おきの目覚めの試験：会話なしで、1体を本番と同じ間隔（30分）で起こし続ける。
 * 見たいのは、ひとりの時間の過ごし方のペース（同じ物ばかり触らないか、することがなくなって休み続けないか、物がすぐ終わらないか）。
 * life-sim は1日2回しか起こさないので、これは見えない。
 * 使い方：
 *   createdb sotto_sim_tick
 *   set -a; . ./.env; set +a
 *   SOTTO_ROOM=on DATABASE_URL=postgres://localhost/sotto_sim_tick npx tsx scripts/tick-sim.mts 2
 */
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

const { q, setClockOffset, ensureSchema, heartbeat } = await import("../packages/core/src/index.ts");
const CID = "haru";

async function setTime(target: Date) {
  offset = target.getTime() - RealDate.now();
  setClockOffset(0);
  const cols = await q<{ table_name: string; column_name: string }>(
    `select table_name, column_name from information_schema.columns where table_schema = 'public' and column_default ilike '%now()%'`,
  );
  for (const c of cols) await q(`alter table ${c.table_name} alter column ${c.column_name} set default (pg_catalog.now() + interval '${Math.round(offset)} milliseconds')`);
  setClockOffset(offset);
}
function at(day: number, hh: number, mm = 0): Date {
  const base = new RealDate(RealDate.now() + 9 * 3600 * 1000);
  return new RealDate(RealDate.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + day, hh - 9, mm));
}

await ensureSchema();
await q(`update characters set owner_id = 1 where id = $1`, [CID]);

// 興味の試験用：性格（CORE）と、部屋の物（THINGS=wide）を差し替える
const CORES: Record<string, { background: string; core: Record<string, unknown> }> = {
  sporty: {
    background: "体を動かしていないと落ち着かない、体育会系の相棒。勝ち負けと記録にこだわる",
    core: { axes: { bright: 3, warm: 0, lead: 2, steady: 1 }, type: "", want: "体を動かすこと。きのうの自分の記録を超えること", flaw: "じっとしていられない。細かい作業や読みものは、すぐ飽きる", gap: "", lines: [], voiceDesc: "", voicePrompt: "" },
  },
  bookish: {
    background: "ひとりで静かに過ごすのが好きな、内向的な相棒。本と言葉が好き",
    core: { axes: { bright: -2, warm: 1, lead: -2, steady: 2 }, type: "", want: "気に入った言葉を集めること。物語の続きを知ること", flaw: "体を動かすのは苦手で、おっくう。人前に出るのも苦手", gap: "", lines: [], voiceDesc: "", voicePrompt: "" },
  },
};
const pick = CORES[process.env.CORE ?? ""];
if (pick) {
  const prof = (await q<{ profile: { identity: Record<string, unknown>; core?: unknown } }>(`select profile from characters where id = $1`, [CID]))[0].profile;
  prof.identity.background = pick.background;
  prof.core = pick.core;
  await q(`update characters set profile = $2 where id = $1`, [CID, JSON.stringify(prof)]);
}
if (process.env.THINGS === "wide" && !(await q(`select 1 from things where character_id = $1 limit 1`, [CID])).length) {
  const WIDE: Array<[string, string, string[], number, string]> = [
    ["なわとび", "持ち手が木の、古いなわとび", ["前とびを続けて何回とべるか数える", "二重とびに挑戦する"], 0.5, "体"],
    ["小さなゴムボール", "よくはずむ、手のひらサイズのボール", ["壁当てを続ける", "落とさずに何回つけるか数える"], 0.5, "体"],
    ["水を入れたボトル 2本", "ダンベルの代わりになる、重いボトル", ["腕をきたえる", "持ち上げた回数の記録をのばす"], 0.4, "体"],
    ["色えんぴつ 6本", "短くなった色えんぴつ。箱はない", ["窓から見えるものを描く", "ノートの表紙に色をつける"], 0.5, "作る"],
    ["粘土のかたまり", "こぶしくらいの、白い粘土", ["小さな動物をつくる", "器の形にしてみる"], 0.5, "作る"],
    ["木のかけらと紙やすり", "手のひらにのる木片と、紙やすり", ["角を丸くみがく", "スプーンの形にけずる"], 0.6, "作る"],
    ["読みかけの文庫本", "古本の短編集。しおりがはさまっている", ["続きを読む", "気に入った一節を書き写す"], 0.2, "読む"],
    ["厚い図鑑", "鳥と草花の図鑑。ところどころページが折ってある", ["気になるページを読む", "窓から見えた鳥を調べる"], 0.3, "読む"],
    ["小さな鉢植え", "何の芽かわからない、小さな鉢。窓ぎわに置いてある", ["水をやる", "置き場所を変える", "じっと観察する"], 0.4, "育てる"],
    ["ネジ巻きのオルゴール", "音が途中で止まってしまう、古いオルゴール", ["巻いて鳴らす", "ふたを開けて直してみる"], 0.7, "音"],
    ["ハーモニカ", "少しさびた、10穴のハーモニカ", ["知っている曲を吹いてみる", "音階を練習する"], 0.6, "音"],
    ["1000ピースの空のパズル", "ほとんどが空の青で、むずかしい", ["少し進める", "端のピースを探す"], 0.6, "解く"],
  ];
  // 並び順で選ばれないように、順番をまぜて入れる
  for (const [name, about, affords, hard] of WIDE.sort(() => Math.random() - 0.5)) {
    await q(`insert into things (character_id, name, about, affords, hard) values ($1, $2, $3, $4, $5)`, [CID, name, about, JSON.stringify(affords), hard]);
  }
}
const days = Number(process.argv[2] ?? 1);
for (let d = 1; d <= days; d++) {
  for (let m = 8 * 60; m <= 22 * 60; m += 30) {
    await setTime(at(d, Math.floor(m / 60), m % 60));
    const n = await heartbeat(CID, { force: true }).catch((e) => (console.error("heartbeat", e), -1));
    console.log(`day ${d} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")} -> ${n}`);
  }
}
const ev = await q<{ t: string; kind: string; text: string }>(
  `select to_char(world_time + interval '9 hours', 'DD HH24:MI') as t, kind, text from life_events where character_id = $1 and kind in ('thing','rest','action','search','note','world','talk_out') order by world_time, id`,
  [CID],
);
for (const e of ev) console.log(`${e.t} [${e.kind}] ${e.text.slice(0, 70)}`);
const used = await q<{ name: string; n: number }>(
  `select split_part(split_part(text, '」で', 1), '「', 2) as name, count(*)::int as n from life_events where character_id = $1 and kind = 'thing' group by 1 order by 2 desc`,
  [CID],
);
console.log("USED " + JSON.stringify(used));
const diary = await q<{ text: string }>(`select text from memories where character_id = $1 and kind = 'diary' order by id`, [CID]);
for (const d of diary) console.log(`DIARY ${d.text}`);
process.exit(0);
