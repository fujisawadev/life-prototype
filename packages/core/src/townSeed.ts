import { q } from "./db";
import type { Measure } from "./room";

/**
 * 町の最初の住人と物（2026-12-18）。
 * 個人の試作（Railway）で 12/16 から暮らしている、持ち主のいない住人3体（ソラ・シオリ・ゲン）と、
 * 町に最初からある物。どのサーバーでも同じ町から始まるように、コードで持つ。
 * - 住人の中身（profile）は、個人の試作のデータベースから写した。
 *   ただし 12/16 の作成時にハルの中身を土台にしたため、ハルの「この子らしさ」・足し書き・声が入っていた。それは外した（版 2）
 * - 版 3：数えられることを物に持たせ（何歩・何回）、広場の物を足した
 * - 物は、個人の試作に最初に置いたもの（scripts/town-sim.mts と同じ）
 * - いなければ作るだけ。すでにいる住人・物は変えない（何度呼んでも同じ）
 * - 住人の id は全体で1つなので、最初の世界（here）にだけ住む
 */
export const SEED_WORLD = "here";

type Seed = [name: string, about: string, affords: string[], hard: number];

export const SEED_RESIDENTS: Array<{ id: string; name: string; profile: unknown }> = [
  {
    "id": "sora",
    "name": "ソラ",
    "profile": {
      "core": {
        "gap": "",
        "axes": {
          "lead": 2,
          "warm": 0,
          "bright": 3,
          "steady": 1
        },
        "flaw": "じっとしていられない。細かい作業や読みものは、すぐ飽きる",
        "type": "",
        "want": "体を動かすこと。きのうの自分の記録を超えること",
        "lines": [],
        "voiceDesc": "",
        "voicePrompt": ""
      },
      "voice": {
        "name": "el:j210dv0vWm7fCknyQpbA",
        "rate": 0,
        "pitch": 0
      },
      "speech": {
        "humor": 4,
        "dialect": "",
        "endings": "〜っす、〜だろ",
        "samples": [
          "よっしゃ、もう一回やるか"
        ],
        "callUser": "",
        "politeness": "casual",
        "firstPerson": "おれ",
        "talkativeness": 4
      },
      "identity": {
        "age": "17歳くらい",
        "kind": "男の子",
        "name": "ソラ",
        "fiction": "self",
        "background": "体を動かしていないと落ち着かない、体育会系。勝ち負けと記録にこだわる"
      },
      "personality": {
        "lead": 4,
        "notes": "",
        "warmth": 4,
        "curiosity": 5
      },
      "relationship": {
        "role": "partner",
        "closeness": 4,
        "hierarchy": "equal"
      }
    }
  },
  {
    "id": "shiori",
    "name": "シオリ",
    "profile": {
      "core": {
        "gap": "",
        "axes": {
          "lead": -2,
          "warm": 1,
          "bright": -2,
          "steady": 2
        },
        "flaw": "体を動かすのは苦手で、おっくう。人前に出るのも苦手",
        "type": "",
        "want": "気に入った言葉を集めること。物語の続きを知ること",
        "lines": [],
        "voiceDesc": "",
        "voicePrompt": ""
      },
      "voice": {
        "name": "el:8EkOjt4xTPGMclNlh1pk",
        "rate": 0,
        "pitch": 0
      },
      "speech": {
        "humor": 4,
        "dialect": "",
        "endings": "〜かな、〜だと思う",
        "samples": [
          "……それ、どこで読んだの"
        ],
        "callUser": "",
        "politeness": "casual",
        "firstPerson": "私",
        "talkativeness": 4
      },
      "identity": {
        "age": "30歳くらい",
        "kind": "女の人",
        "name": "シオリ",
        "fiction": "self",
        "background": "ひとりで静かに過ごすのが好きな、内向的な人。本と言葉が好き"
      },
      "personality": {
        "lead": 4,
        "notes": "",
        "warmth": 4,
        "curiosity": 5
      },
      "relationship": {
        "role": "partner",
        "closeness": 4,
        "hierarchy": "equal"
      }
    }
  },
  {
    "id": "gen",
    "name": "ゲン",
    "profile": {
      "core": {
        "gap": "",
        "axes": {
          "lead": 1,
          "warm": -1,
          "bright": -1,
          "steady": 3
        },
        "flaw": "愛想がない。物を雑に扱う人には、冷たい",
        "type": "",
        "want": "壊れた物を直すこと。物を、ちゃんと使う人の手に渡すこと",
        "lines": [],
        "voiceDesc": "",
        "voicePrompt": ""
      },
      "voice": {
        "name": "el:GKDaBI8TKSBJVhsCLD6n",
        "rate": 0,
        "pitch": 0
      },
      "speech": {
        "humor": 4,
        "dialect": "",
        "endings": "",
        "samples": [
          "ふん。まあ、見ていけ"
        ],
        "callUser": "",
        "politeness": "casual",
        "firstPerson": "わし",
        "talkativeness": 4
      },
      "identity": {
        "age": "60歳くらい",
        "kind": "男の人",
        "name": "ゲン",
        "fiction": "self",
        "background": "古い物を集めて、直すのが好き。家は、集めた物でいっぱい。口数は少なく、ぶっきらぼう"
      },
      "personality": {
        "lead": 4,
        "notes": "",
        "warmth": 4,
        "curiosity": 5
      },
      "relationship": {
        "role": "partner",
        "closeness": 4,
        "hierarchy": "equal"
      }
    }
  }
];

/** 住人それぞれの部屋の物（物の多くはゲンの家にある。ゲンの家は、店の役目もする） */
const SEED_THINGS: Record<string, Seed[]> = {
  "sora": [
    [
      "読みかけの文庫本",
      "古本の短編集。しおりがはさまっている",
      [
        "続きを読む",
        "気に入った一節を書き写す"
      ],
      0.2
    ]
  ],
  "shiori": [
    [
      "なわとび",
      "持ち手が木の、古いなわとび",
      [
        "前とびを続けて何回とべるか数える",
        "二重とびに挑戦する"
      ],
      0.5
    ]
  ],
  "gen": [
    [
      "小さなゴムボール",
      "よくはずむ、手のひらサイズのボール",
      [
        "壁当てを続ける",
        "落とさずに何回つけるか数える"
      ],
      0.5
    ],
    [
      "水を入れたボトル 2本",
      "ダンベルの代わりになる、重いボトル",
      [
        "腕をきたえる",
        "持ち上げた回数の記録をのばす"
      ],
      0.4
    ],
    [
      "色えんぴつ 6本",
      "短くなった色えんぴつ。箱はない",
      [
        "窓から見えるものを描く",
        "ノートの表紙に色をつける"
      ],
      0.5
    ],
    [
      "粘土のかたまり",
      "こぶしくらいの、白い粘土",
      [
        "小さな動物をつくる",
        "器の形にしてみる"
      ],
      0.5
    ],
    [
      "木のかけらと紙やすり",
      "手のひらにのる木片と、紙やすり",
      [
        "角を丸くみがく",
        "スプーンの形にけずる"
      ],
      0.6
    ],
    [
      "厚い図鑑",
      "鳥と草花の図鑑。ところどころページが折ってある",
      [
        "気になるページを読む",
        "窓から見えた鳥を調べる"
      ],
      0.3
    ],
    [
      "古い詩集",
      "表紙のすりきれた詩集。書きこみがある",
      [
        "1編だけ読む",
        "気に入った行を書き写す"
      ],
      0.2
    ],
    [
      "ネジ巻きのオルゴール",
      "音が途中で止まってしまう、古いオルゴール",
      [
        "巻いて鳴らす",
        "ふたを開けて直してみる"
      ],
      0.7
    ],
    [
      "ハーモニカ",
      "少しさびた、10穴のハーモニカ",
      [
        "知っている曲を吹いてみる",
        "音階を練習する"
      ],
      0.6
    ],
    [
      "1000ピースの空のパズル",
      "ほとんどが空の青で、むずかしい",
      [
        "少し進める",
        "端のピースを探す"
      ],
      0.6
    ],
    [
      "止まった置き時計",
      "振り子の止まった、木の置き時計",
      [
        "中を開けて調べる",
        "部品をみがく"
      ],
      0.7
    ]
  ]
};

/** 広場の、誰の物でもない物（12/18 版3で4つ足した。少ない物だけだと、同じことのくり返しになりやすい） */
const SQUARE_THINGS: Seed[] = [
  ["大きな木", "広場のまんなかの、太い木。枝が低いところまで張っている", ["登ってみる", "幹のまわりを走って、何周できるか数える", "木かげに座って、葉の音を聞く"], 0.5],
  ["ベンチ", "木のそばの、古いベンチ", ["座って、空を眺める", "通る人を眺める"], 0.1],
  ["石だたみ", "広場の地面。四角い石が並んでいる", ["石を1つとばしで跳んでいく", "端から端まで、何歩で行けるか数える"], 0.4],
  ["鉄棒", "広場のすみの、低い鉄棒。少しさびている", ["逆上がりに挑戦する", "ぶら下がって、何秒もつか数える"], 0.6],
  ["花壇", "ベンチの横の、小さな花壇。冬の花が少し咲いている", ["花を眺める", "雑草を抜いて、手入れをする"], 0.3],
  ["掲示板", "広場の入り口の、木の掲示板。古い貼り紙が何枚かある", ["貼り紙を読む", "貼り紙を書いて、貼る"], 0.3],
  ["落ち葉の山", "木の下に積もった落ち葉", ["ほうきで掃き集める", "いちばんきれいな1枚を探す"], 0.3],
];

/** 数えられること（物の名前 → 何を、どの単位で、どのくらいの範囲で。better は room.ts の Measure） */
const MEASURES: Record<string, Measure[]> = {
  大きな木: [{ match: "何周", unit: "周", lo: 3, hi: 12 }],
  石だたみ: [{ match: "何歩", unit: "歩", lo: 22, hi: 30, better: "none" }, { match: "とばし", unit: "個つづけて跳べた", lo: 4, hi: 20 }],
  鉄棒: [{ match: "何秒", unit: "秒", lo: 5, hi: 60 }],
  なわとび: [{ match: "何回", unit: "回", lo: 5, hi: 60 }, { match: "二重とび", unit: "回", lo: 0, hi: 6 }],
  小さなゴムボール: [{ match: "何回", unit: "回", lo: 5, hi: 50 }, { match: "壁当て", unit: "回つづいた", lo: 3, hi: 40 }],
  "水を入れたボトル 2本": [{ match: "回数", unit: "回", lo: 5, hi: 30 }],
};

/** 住人の中身の版。上げると、すでにいる最初の住人の profile を、ここの中身で書き直す（記憶・状態・関係はそのまま） */
const SEED_VERSION = 3;
let done = false;

export async function ensureTownSeed(worldId: string): Promise<void> {
  if (done || worldId !== SEED_WORLD) return;
  const ver = Number((await q<{ value: unknown }>(`select value from settings where key = 'town_seed_version'`))[0]?.value ?? 0);
  for (const r of SEED_RESIDENTS) {
    await q(
      `insert into characters (id, name, profile, world_id, owner_id) values ($1, $2, $3, $4, null) on conflict (id) do nothing`,
      [r.id, r.name, JSON.stringify(r.profile), worldId],
    );
    if (ver < SEED_VERSION) await q(`update characters set profile = $2, updated_at = now() where id = $1 and owner_id is null`, [r.id, JSON.stringify(r.profile)]);
    if ((await q(`select 1 from things where character_id = $1 limit 1`, [r.id])).length) continue;
    for (const [name, about, affords, hard] of SEED_THINGS[r.id] ?? []) {
      await q(`insert into things (character_id, name, about, affords, hard) values ($1, $2, $3, $4, $5)`, [r.id, name, about, JSON.stringify(affords), hard]);
    }
  }
  // 広場の物：まだない物だけ足す（名前で見る。使われて状態が変わった物は、そのまま）
  for (const [name, about, affords, hard] of SQUARE_THINGS) {
    if ((await q(`select 1 from things where place_id = 'square' and character_id is null and name = $1 limit 1`, [name])).length) continue;
    await q(`insert into things (character_id, place_id, name, about, affords, hard) values (null, 'square', $1, $2, $3, $4)`, [name, about, JSON.stringify(affords), hard]);
  }
  // 数えられること：版が上がったときに、同じ名前の物へ入れ直す（住人の物と、広場の物）
  if (ver < SEED_VERSION) {
    for (const [name, measures] of Object.entries(MEASURES)) {
      await q(
        `update things set measures = $2 where name = $1 and (place_id = 'square' or character_id = any($3::text[]))`,
        [name, JSON.stringify(measures), SEED_RESIDENTS.map((r) => r.id)],
      );
    }
  }
  if (ver < SEED_VERSION) {
    await q(`insert into settings (key, value) values ('town_seed_version', $1) on conflict (key) do update set value = $1`, [JSON.stringify(SEED_VERSION)]);
  }
  done = true;
}
