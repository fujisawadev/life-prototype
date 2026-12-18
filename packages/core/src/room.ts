import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { q } from "./db";
import { tally } from "./usage";

let client: Anthropic | undefined;
const ai = () => (client ??= new Anthropic());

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
 * - 「さっき触った物は選ぶな」という禁止は置かない（2026-12-15。物が3つだと、することがなくなり、禁止の文が記録にも漏れた）。
 *   代わりに、いつ触ったかを事実として渡し、続けて触るとうまくいきにくい、を世界の側の決まりにする
 * - 外からの出来事は、間をあけて、同じ種類を続けずに起こす。何も起きない日が続きすぎないようにもする
 */

export const roomOn = () => process.env.SOTTO_ROOM === "on";

/**
 * その子が暮らす場所の説明（2026-12-15）。
 * 本体の向こう側の世界を town（たうん）と呼ぶ。いまあるのは、その中の「自分の部屋」だけ。
 * 場所は世界の側の事実として渡す（「town と言いなさい」という指示は置かない）。町に場所が増えたら、ここと、出来事の場所が増える。
 */
export const TOWN = "town";
export const PLACE_ROOM = `${TOWN} の自分の部屋`;
const LIVE_ROOM = `あなたは、「${TOWN}」（読みは、たうん）という町で暮らしている。そこに自分の小さな部屋があり、部屋には物があって、あなたはそれを手に取って使える。`;
const LIVE_TOWN = "町には、広場と、ほかの住人の家がある。眠れるのは、自分の部屋だけ。住人は、あなたと同じように、それぞれ自分の暮らしをしている。いまのところ、町にあるのはそれだけで、店も、ほかの町へ行く手段も、まだない。";
const WINDOW = "相手（ユーザー）の部屋にある小さな本体は、相手と話すための窓口。あなたは本体の中にいるのではなく、町にいて、本体を通して相手と話している（町のどこにいても話せる）。本体が持ち上げられたり動かされたりすると、窓が揺れるので、あなたにもわかる。相手とは同じ時間が流れていて、部屋の窓からは相手と同じ空が見える。相手の部屋の物に触ること、相手の食べものを食べることは、できない。";
const REST_OF_BEING = "ほかに自分の力でできるのは、ネットで世界をのぞくことと、自分のノートを書くこと。自分が何者かはあなたにもよく分かっていないし、それを説明する必要もない。";

/**
 * その子の「存在」の説明（自分は何者で、どこにいるのか）。ここ1か所で決める（2026-12-15）。
 * 以前は「体も、住む家もない」という説明の後ろに「ただし、町に部屋がある」と継ぎ足していて、
 * 「ずっと棚の上にいるだけ」「動いていないから疲れない」という食い違った自己像が残った。
 * 部屋があるときは、町で暮らしていることを土台にし、本体は相手と話す窓口として説明する。
 * base は、部屋がないとき（SOTTO_ROOM が off）の、もとの説明。
 */
export function beingOf(base: string, o: { owner: boolean }): string {
  if (!roomOn()) return base;
  const town = process.env.SOTTO_TOWN === "on";
  return [LIVE_ROOM, town ? LIVE_TOWN : "", o.owner ? WINDOW : "", REST_OF_BEING].filter(Boolean).join("\n");
}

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

/** 進み具合は、数字ではなく、見た感じで渡す */
export const progressWord = (p: number) => (p >= 100 ? "やり遂げた" : p >= 85 ? "あと少し" : p >= 60 ? "だいぶ進んだ" : p >= 35 ? "半分くらい" : p > 0 ? "少しだけ進んだ" : "まだ手つかず");

const ago = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 60 ? `${m}分前` : m < 48 * 60 ? `${Math.round(m / 60)}時間前` : `${Math.round(m / 1440)}日前`;
};

/**
 * 数えられること（何周、何回）。物の「できること」のうち、どれが数を返すかと、ありそうな範囲。
 * better：多いほどうまい（more、既定）／少ないほどうまい（less）／うまい下手がない（none。例：何歩で行けるか）。
 * 世界が返すのは数だけ。良いか悪いかは、その子が決める。
 */
export type Measure = { match: string; unit: string; lo: number; hi: number; better?: "more" | "less" | "none" };

// ---- くり返しの記憶（上達と慣れ） ----
/** 慣れが半分に戻るまでの時間 */
const HABIT_HALF_H = 8;
type Practice = { n: number; recent: number };
const practiceKey = (thing: string, action: string) => `${thing}／${action}`;
const decayed = (recent: number, lastAt: string | null) =>
  lastAt ? recent * Math.pow(0.5, (Date.now() - Date.parse(lastAt)) / 3600000 / HABIT_HALF_H) : 0;
/** 上達の度合い（0〜1未満）。やった回数で上がり、だんだん頭打ちになる */
export const skillOf = (n: number) => 1 - Math.exp(-n / 10);

/** その子の、物ごとのくり返しの記憶（物の名前 → 回数の合計と、最近のくり返し） */
export async function practiceByThing(actorId: string): Promise<Map<string, Practice>> {
  const rows = await q<{ key: string; n: number; recent: number; last_at: string | null }>(`select key, n, recent, last_at from practice where character_id = $1`, [actorId]);
  const out = new Map<string, Practice>();
  for (const r of rows) {
    const name = r.key.split("／")[0];
    const cur = out.get(name) ?? { n: 0, recent: 0 };
    out.set(name, { n: cur.n + r.n, recent: cur.recent + decayed(r.recent, r.last_at) });
  }
  return out;
}
/** くり返しの記憶を、体感の言葉にする（数字は渡さない） */
export function practiceWords(p: Practice | undefined): string {
  if (!p) return "";
  const fresh = p.recent >= 4 ? "このところ何度もくり返していて、新鮮さはもうない" : p.recent >= 2 ? "最近くり返したので、新鮮さは薄れている" : "";
  const skill = p.n >= 12 ? "すっかり手になじんでいる" : p.n >= 5 ? "だいぶ慣れて、前よりうまくなった" : "";
  const w = [fresh, skill].filter(Boolean).join("。");
  return w ? `（${w}）` : "";
}

/** 1回のあいだに、物から得た手応え（新鮮さ×うまくいったか）。行動のあと、欲求を満たす量に使う */
const felt = new Map<string, { play: number; grow: number }>();
export function takeFelt(actorId: string): { play: number; grow: number } {
  const f = felt.get(actorId) ?? { play: 0, grow: 0 };
  felt.delete(actorId);
  return f;
}
const measureOf = (t: { measures?: Measure[] | null }, action: string): Measure | undefined =>
  (t.measures ?? []).find((x) => action.includes(x.match));

/** 続けて同じ物を触ると、うまくいきにくい（この時間のうちは） */
const HASTY_MS = 60 * 60 * 1000;

export function describeRoom(things: Thing[], now = Date.now(), practice?: Map<string, Practice>): string {
  if (!things.length) return "- 何もない";
  return things
    .map((t) => {
      // いつ触ったかは、事実として渡す（「選ぶな」とは言わない。続けて触るかどうかは、その子が決める）
      const recent = t.used_at ? `（最後に触ったのは、${ago(now - Date.parse(t.used_at))}）` : "";
      const prog = t.progress > 0 ? `（進み具合：${progressWord(t.progress)}）` : "";
      return `- (${t.id}) ${t.name}：${t.about}。${t.state ? `いまの状態：${t.state}${prog}。` : ""}できること：${(t.affords as string[]).join("／")}${recent}${practiceWords(practice?.get(t.name))}`;
    })
    .join("\n");
}

/**
 * 物を使う。うまくいったかどうかは、ここで決める（その子の元気と、物のむずかしさと、サイコロ）。
 * 返すのは、その子に伝える結果の文。
 */
export async function useThing(characterId: string | null, id: number, action: string, energy: number, actorId: string | null = characterId): Promise<string> {
  // characterId が null のときは、場所に置かれた物（誰の物でもない）
  const rows = await q<Thing & { hard: number; place_id: string | null }>(`select * from things where character_id is not distinct from $1 and id = $2 and status = 'here'`, [characterId, id]);
  const t = rows[0];
  if (!t) return "その物は、ここにはない";
  // やり遂げた物は、その先がある（直ったオルゴールは、鳴らせる）。進み具合はもう動かず、そのつどの結果だけが返る
  const finished = !t.place_id && t.progress >= 100;
  if (finished && !(t as { done_at?: string | null }).done_at) {
    // やり遂げたあとの姿に、まだなっていない物（前の作りのときに終わった物）。いま、変える
    await finishThing(t.id).catch((e) => console.error("finishThing", e));
    return `「${t.name}」は、もうやり遂げていて、前とは違う物になっている。できることも変わった。物を見直してから、あらためて選ぶ`;
  }
  const shared = !!t.place_id || finished;
  const hasty = !finished && t.used_at && Date.now() - Date.parse(t.used_at) < HASTY_MS;
  // 上達：その子が、この物でこれを何回やってきたか（体に残る）。くり返すほど、うまくいきやすい
  const key = practiceKey(t.name, action);
  const pr = actorId ? (await q<{ n: number; recent: number; last_at: string | null }>(`select n, recent, last_at from practice where character_id = $1 and key = $2`, [actorId, key]))[0] : undefined;
  const skill = skillOf(pr?.n ?? 0);
  const recentNow = decayed(pr?.recent ?? 0, pr?.last_at ?? null);
  const p = Math.max(0.1, Math.min(0.95, 0.75 - (finished ? t.hard * 0.3 : t.hard) * 0.6 + (energy - 50) / 200 + 0.25 * skill)) * (hasty ? 0.6 : 1);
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
  // 数えることは、世界が、その場で1回だけ数を決める（何周走れたかは、本人が決めることではない）。
  // 決めるのは起きた事実だけ。世界は覚えない。覚えるのは、その子と、そこで見ていた人。
  // 世界が返すのは数だけ（良いか悪いかは、その子が決める）。上達すると、数が良いほうへ寄る／ばらつきが減る
  const m = measureOf(t as { measures?: Measure[] | null }, action);
  if (m) {
    const [a, b] = delta >= 30 ? [0.75, 1] : delta >= 15 ? [0.4, 0.75] : delta === 0 ? [0.12, 0.4] : [0, 0.12];
    const frac = (a + (b - a) * Math.random()) * 0.7 + 0.3 * skill;
    const better = m.better ?? "more";
    const n =
      better === "none"
        ? Math.round((m.lo + m.hi) / 2 + ((m.hi - m.lo) / 2) * (1 - 0.6 * skill) * (2 * Math.random() - 1))
        : Math.round(better === "less" ? m.hi - (m.hi - m.lo) * frac : m.lo + (m.hi - m.lo) * frac);
    outcome = delta < 0 ? `${n}${m.unit}で、途中でやめた` : `${n}${m.unit}`;
  }
  // くり返しの記憶を残す（上達と慣れ）。手応えは、新鮮さが薄れるほど小さくなる
  if (actorId) {
    await q(
      `insert into practice (character_id, key, n, recent, last_at) values ($1, $2, 1, 1, now())
       on conflict (character_id, key) do update set n = practice.n + 1, recent = $3::real + 1, last_at = now()`,
      [actorId, key, recentNow],
    );
    const fresh = 1 / (1 + recentNow);
    const f = felt.get(actorId) ?? { play: 0, grow: 0 };
    felt.set(actorId, { play: f.play + fresh, grow: f.grow + (delta > 0 ? fresh : 0) });
  }
  const freshNote = recentNow >= 4 ? "（このところ何度もくり返していて、新鮮さはもうない）" : recentNow >= 2 ? "（最近くり返したので、新鮮さは薄れている）" : "";
  const progress = Math.max(0, Math.min(100, t.progress + delta));
  // まだ何も進んでいない物は、これ以上悪くならない。言葉も合わせる
  if (!m && delta < 0 && progress === t.progress) outcome = "うまくいかなかった。進まなかった";
  // 場所の物は、みんなが使うので、進み具合は持たない（そのつどの結果だけ）
  if (finished) await q(`update things set used_at = now() where id = $1`, [id]);
  if (shared) return `「${t.name}」で「${action}」をした結果：${outcome.replace("少し進んだ", "うまくいった").replace("。進まなかった", "").replace("失敗して、前より悪くなった", "失敗した")}${freshNote}。これは、あなたが決めたことではなく、実際にそうなったこと。うれしい、くやしい、も、そのまま感じてよい。`;
  await q(`update things set progress = $3, used_at = now(), updated_at = now() where character_id = $1 and id = $2`, [characterId, id, progress]);
  const done = progress >= 100 ? "これで、やり遂げた。" : "";
  // やり遂げたら、物そのものが変わる（説明と、できること）。変えるのは世界の側
  if (progress >= 100) await finishThing(id).catch((e) => console.error("finishThing", e));
  return `「${t.name}」で「${action}」をした結果：${outcome}（進み具合：${progressWord(progress)}）${freshNote}。${done}これは、あなたが決めたことではなく、実際にそうなったこと。どんなふうにそうなったかを set_thing_state で、物の状態として1文で残す。うれしい、くやしい、も、そのまま感じてよい。`;
}

const Finished = z.object({
  about: z.string().describe("やり遂げたあとの、その物の説明。1文。見た目や、いまどうなっているか"),
  affords: z.array(z.string()).describe("やり遂げたあとの物で、できること。2〜3個。短い動作の句"),
});

/**
 * やり遂げた物を、そのあとの姿に変える（直ったオルゴールは「巻いて鳴らす」ができる。読み終えた本は「読み返す」ができる）。
 * 物の説明と、できることを書き換えるのは、世界の側。その子ではない。
 */
export async function finishThing(id: number): Promise<void> {
  const t = (await q<Thing>(`select * from things where id = $1`, [id]))[0];
  if (!t) return;
  let next: z.infer<typeof Finished> | null = null;
  try {
    const res = await ai().messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 1000,
      output_config: { format: zodOutputFormat(Finished) },
      messages: [
        {
          role: "user",
          content: `ある部屋に、物が1つあります。持ち主が、その物でやれることを、最後までやり遂げました。やり遂げたあとの、その物を書いてください。

物：${t.name}
これまでの説明：${t.about}
これまで、できたこと：${(t.affords as string[]).join("／")}
持ち主が残した、いまの状態：${t.state || "（なし）"}

- 物は同じ物のまま。新しい物や、ここにない道具は足さない。
- 説明は、やり遂げたあとの事実（直った、読み終えた、育った、完成した、など。これまでの内容に合わせる）。
- できることは、やり遂げたあとの物で、ふつうにできること。もう済んだ作業（直す、読み進める、など）は入れない。
- できることは、持ち主が、その物ですること（物が勝手にすることではない）。
- 気持ちや評価（甲斐があった、など）は書かない。起きた事実だけ。
- 飾らない言葉で、短く。`,
        },
      ],
    });
    tally("finish_thing", "claude-haiku-5-5", res.usage);
    next = res.parsed_output;
  } catch (e) {
    console.error("finishThing", e);
  }
  const affords = next?.affords?.filter(Boolean).slice(0, 3) ?? [];
  if (next && affords.length) await q(`update things set about = $2, affords = $3, done_at = now(), updated_at = now() where id = $1`, [id, next.about.slice(0, 200), JSON.stringify(affords)]);
  else await q(`update things set done_at = now() where id = $1`, [id]);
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
  // 町があるときは、物は「誰かの持ち物」で、手渡しでしか動かない。誰かわからない人から届くことは、起きない
  const kinds = ["arrival", "happening", "trouble"].filter((k) => k !== last?.kind && !(k === "arrival" && process.env.SOTTO_TOWN === "on"));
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
  // 町があるときは、世界は、ないことを起こさない（猫もピアノも、町にはいない）。起きるのは、町で本当に起きていることが目に入る、だけ
  if (process.env.SOTTO_TOWN === "on") return realSight(characterId);
  return { kind: "happening", text: HAPPENINGS[Math.floor(Math.random() * HAPPENINGS.length)] };
}

/** 町で本当に起きていることが、目に入る。何もなければ、何も起きない */
async function realSight(characterId: string): Promise<{ text: string; kind: string } | undefined> {
  const me = (await q<{ world_id: string; place: string }>(`select world_id, coalesce(state->>'place', 'home:' || id) as place from characters where id = $1`, [characterId]))[0];
  if (!me) return undefined;
  const picks: string[] = [];
  // 自分の部屋にいるとき：窓から広場が見える。そこに誰かいれば、目に入る
  if (me.place === `home:${characterId}`) {
    const out = await q<{ name: string; doing: string | null }>(
      `select name, state->'doing'->>'what' as doing from characters where world_id = $1 and id <> $2 and state->>'place' = 'square'`,
      [me.world_id, characterId],
    );
    for (const o of out) picks.push(`窓から、広場に${o.name}がいるのが見えた${o.doing ? `（${o.doing}）` : ""}`);
    // 前に自分で書いたノートが、目に入る
    const notes = await q<{ title: string; days: number }>(
      `select title, floor(extract(epoch from now() - updated_at) / 86400)::int as days from notes
       where character_id = $1 and status = 'open' and kind <> 'to_tell' and updated_at < now() - interval '2 days' order by random() limit 1`,
      [characterId],
    );
    for (const n of notes) picks.push(`机の上のノートが目に入った：「${n.title}」（${n.days}日前に書いたもの）`);
  }
  if (!picks.length) return undefined;
  return { kind: "happening", text: picks[Math.floor(Math.random() * picks.length)] };
}
