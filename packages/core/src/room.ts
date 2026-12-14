import { q } from "./db";

/**
 * その子の部屋：物と、外から来る出来事。
 *
 * ねらい（2026-12-14 の暮らしの試験から）：
 * 気がかりが相手のことばかりだと、会話は世話焼きに偏る。その子自身に事情（やりかけ、うまくいかない、
 * 届いた、なくした）があって、はじめて、自分の話・頼みごと・ぐち・自慢が出てくる。
 *
 * 決まり：
 * - 物が「ここでできること」を出す。その子は、その中から選ぶ（行動の引き出しは、物を足せば増える）
 * - その子が書けるのは「何をしようとしたか」まで。うまくいったかどうかは、世界の側（ここ）がサイコロで決める
 * - やりかけは、物の状態として残る。次に起きたとき、続きから始められる
 * - 外からの出来事は、間をあけて、同じ種類を続けずに起こす。何も起きない日が続きすぎないようにもする
 */

export const roomOn = () => process.env.SOTTO_ROOM === "on";

export type Thing = {
  id: number;
  character_id: string;
  name: string;
  about: string;
  /** この物でできること */
  affords: string[];
  /** いまの状態（やりかけ）。その子の言葉 */
  state: string;
  /** 進み具合 0〜100 */
  progress: number;
  status: "here" | "gone";
  used_at: string | null;
};

type Seed = { name: string; about: string; affords: string[]; hard: number };
/** はじめから部屋にある物 */
const START: Seed[] = [
  { name: "小さな鉢植え", about: "何の芽かわからない、小さな鉢。窓ぎわに置いてある", affords: ["水をやる", "置き場所を変える", "じっと観察する"], hard: 0.4 },
  { name: "読みかけの文庫本", about: "古本の短編集。しおりがはさまっている", affords: ["続きを読む", "気に入った一節を書き写す"], hard: 0.2 },
  { name: "ネジ巻きのオルゴール", about: "音が途中で止まってしまう、古いオルゴール", affords: ["巻いて鳴らす", "ふたを開けて直してみる"], hard: 0.7 },
];
/** あとから届く物 */
const ARRIVALS: Seed[] = [
  { name: "色えんぴつ 6本", about: "短くなった色えんぴつ。箱はない", affords: ["窓から見えるものを描く", "ノートの表紙に色をつける"], hard: 0.5 },
  { name: "1000ピースの空のパズル", about: "ほとんどが空の青で、むずかしい", affords: ["少し進める", "端のピースを探す"], hard: 0.6 },
  { name: "絵はがき", about: "知らない港町の絵はがき。差出人は書いていない", affords: ["どこの町か調べる", "壁に飾る"], hard: 0.3 },
  { name: "あやとりのひも", about: "赤い毛糸のひも", affords: ["新しい形に挑戦する", "覚えた形を練習する"], hard: 0.6 },
  { name: "種の小袋", about: "ラベルのはがれた種の袋", affords: ["鉢のすみにまいてみる", "何の種か調べる"], hard: 0.4 },
];
/** 外で起きること（物は増えない） */
const HAPPENINGS = [
  "窓の外を、見たことのない白い猫が通っていった。こちらを一度だけ見た",
  "どこかの部屋から、へたなピアノの練習が聞こえてくる。同じところで何度も止まる",
  "風で、机の上のノートのページがめくれて、前に書いたことが目に入った",
  "窓ガラスに、小さな虫がとまって、しばらく動かなかった",
  "遠くで、祭りのような太鼓の音がしている",
  "棚のすみで、なくしたと思っていたしおりが見つかった",
];
/** 物に起きること（悪いことも起きる） */
const TROUBLES: Array<{ match: string; text: string; state: string; delta: number }> = [
  { match: "鉢植え", text: "鉢植えの葉が、1枚しおれている。水が多すぎたのか、足りないのか、わからない", state: "葉が1枚しおれている", delta: -15 },
  { match: "鉢植え", text: "鉢植えに、新しい芽が出ている", state: "新しい芽が出た", delta: 15 },
  { match: "オルゴール", text: "オルゴールのネジが、空回りするようになった", state: "ネジが空回りする", delta: -20 },
  { match: "パズル", text: "パズルのピースが1つ、どこにも見当たらない", state: "ピースが1つ足りない", delta: -10 },
];

export async function listThings(characterId: string): Promise<Thing[]> {
  if (!roomOn()) return [];
  let rows = await q<Thing>(`select * from things where character_id = $1 and status = 'here' order by id`, [characterId]);
  if (!rows.length) {
    for (const s of START) {
      await q(`insert into things (character_id, name, about, affords, hard) values ($1, $2, $3, $4, $5)`, [characterId, s.name, s.about, JSON.stringify(s.affords), s.hard]);
    }
    rows = await q<Thing>(`select * from things where character_id = $1 and status = 'here' order by id`, [characterId]);
  }
  return rows;
}

export function describeRoom(things: Thing[], now = Date.now()): string {
  if (!things.length) return "- 何もない";
  return things
    .map((t) => {
      const recent = t.used_at && now - Date.parse(t.used_at) < 6 * 3600 * 1000 ? "（さっき触ったばかり）" : "";
      const prog = t.progress >= 100 ? "（やり遂げた）" : t.progress > 0 ? `（進み具合 ${t.progress}%）` : "";
      return `- (${t.id}) ${t.name}：${t.about}。${t.state ? `いまの状態：${t.state}${prog}。` : ""}できること：${(t.affords as string[]).join("／")}${recent}`;
    })
    .join("\n");
}

/**
 * 物を使う。うまくいったかどうかは、ここで決める（その子の元気と、物のむずかしさと、サイコロ）。
 * 返すのは、その子に伝える結果の文。
 */
export async function useThing(characterId: string, id: number, action: string, energy: number): Promise<string> {
  const rows = await q<Thing & { hard: number }>(`select * from things where character_id = $1 and id = $2 and status = 'here'`, [characterId, id]);
  const t = rows[0];
  if (!t) return "その物は、ここにはない";
  if (t.progress >= 100) return `「${t.name}」は、もうやり遂げている。眺めることはできる`;
  const p = Math.max(0.1, Math.min(0.9, 0.75 - t.hard * 0.6 + (energy - 50) / 200));
  const r = Math.random();
  let outcome: string;
  let delta: number;
  if (r < p * 0.35) {
    outcome = "思った以上に、うまくいった";
    delta = 30;
  } else if (r < p) {
    outcome = "少し進んだ";
    delta = 15;
  } else if (r < p + (1 - p) * 0.7) {
    outcome = "うまくいかなかった。進まなかった";
    delta = 0;
  } else {
    outcome = "失敗して、前より悪くなった";
    delta = -10;
  }
  const progress = Math.max(0, Math.min(100, t.progress + delta));
  await q(`update things set progress = $3, used_at = now(), updated_at = now() where character_id = $1 and id = $2`, [characterId, id, progress]);
  const done = progress >= 100 ? "これで、やり遂げた。" : "";
  return `「${t.name}」で「${action}」をした結果：${outcome}（進み具合 ${t.progress}% → ${progress}%）。${done}これは、あなたが決めたことではなく、実際にそうなったこと。どんなふうにそうなったかを set_thing_state で、物の状態として1文で残す。うれしい、くやしい、も、そのまま感じてよい。`;
}

export async function setThingState(characterId: string, id: number, state: string): Promise<boolean> {
  const rows = await q<{ id: number }>(`update things set state = $3, updated_at = now() where character_id = $1 and id = $2 and status = 'here' returning id`, [characterId, id, state.slice(0, 200)]);
  return rows.length > 0;
}

/**
 * 外から来る出来事を、起こすかどうか決める。起きたら、その文を返す。
 * - 前の出来事から 16 時間は起こさない。48 時間あいたら、必ず起こす。そのあいだは、6割で起きる
 * - 同じ種類（届く／外で何かある／物に何か起きる）を続けない
 */
export async function worldEvent(characterId: string, last: { at?: string; kind?: string } | undefined, hour: number): Promise<{ text: string; kind: string } | undefined> {
  if (!roomOn() || hour >= 23 || hour < 7) return undefined;
  const gap = last?.at ? (Date.now() - Date.parse(last.at)) / 3600000 : 999;
  if (gap < 16) return undefined;
  if (gap < 48 && Math.random() > 0.6) return undefined;
  const things = await listThings(characterId);
  const kinds = ["arrival", "happening", "trouble"].filter((k) => k !== last?.kind);
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  if (kind === "arrival") {
    const have = new Set(things.map((t) => t.name));
    const pool = ARRIVALS.filter((a) => !have.has(a.name));
    const a = pool[Math.floor(Math.random() * pool.length)];
    if (a && things.length < 7) {
      await q(`insert into things (character_id, name, about, affords, hard) values ($1, $2, $3, $4, $5)`, [characterId, a.name, a.about, JSON.stringify(a.affords), a.hard]);
      return { kind, text: `部屋に、新しい物が届いていた：${a.name}（${a.about}）。誰が置いたのかは、わからない` };
    }
  }
  if (kind === "trouble") {
    const pool = TROUBLES.filter((x) => things.some((t) => t.name.includes(x.match) && t.progress < 100));
    const x = pool[Math.floor(Math.random() * pool.length)];
    const t = x && things.find((t) => t.name.includes(x.match));
    if (x && t) {
      await q(`update things set state = $2, progress = greatest(0, least(100, progress + $3)), updated_at = now() where id = $1`, [t.id, x.state, x.delta]);
      return { kind, text: x.text };
    }
  }
  return { kind: "happening", text: HAPPENINGS[Math.floor(Math.random() * HAPPENINGS.length)] };
}
