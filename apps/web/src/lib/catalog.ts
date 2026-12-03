import type { Profile } from "./client";

/**
 * ビジョンの見本のための品ぞろえ（テンプレート・公式キャラ・声・ショップ・プラン）。
 * 価格はすべて仮。demo: true のものは、まだ買えない・動かない見本。
 */

export const BRAND = { name: "Sotto", note: "（仮）" };

export type Template = {
  id: string;
  name: string;
  tagline: string;
  category: "original" | "creator" | "official";
  creator: string;
  image: string;
  /** 0 は無料 */
  price: number;
  /** プラン加入で使える */
  inPlan?: boolean;
  uses: number;
  rating: number;
  tags: string[];
  /** 実際に迎えられるテンプレートは設定を持つ。持たないものは見本 */
  profile?: Profile;
  /** core の PRESETS の id（設定は /api/state から取る） */
  presetId?: string;
  demo?: boolean;
};

const base = (p: Partial<Profile> & Pick<Profile, "identity">): Profile => ({
  personality: { warmth: 4, lead: 3, curiosity: 3, notes: "" },
  relationship: { role: "friend", closeness: 3, hierarchy: "equal" },
  speech: { firstPerson: "わたし", callUser: "", politeness: "casual", endings: "", dialect: "", talkativeness: 3, humor: 3, samples: [] },
  voice: { name: "ja-JP-NanamiNeural", rate: 0, pitch: 0, style: "chat" },
  ...p,
});

export const TEMPLATES: Template[] = [
  { id: "haru", presetId: "haru", name: "ハル", tagline: "なんでも一緒に面白がってくれる、明るい相棒", category: "original", creator: "Sotto", image: "/img/t_haru.jpg", price: 0, uses: 12840, rating: 4.9, tags: ["明るい", "相棒", "好奇心"] },
  { id: "mio", presetId: "mio", name: "ミオ", tagline: "ゆっくり、ちゃんと聞いてくれる", category: "original", creator: "Sotto", image: "/img/t_mio.jpg", price: 0, uses: 9310, rating: 4.8, tags: ["やさしい", "聞き役"] },
  { id: "ren", presetId: "ren", name: "レン", tagline: "甘やかさず、でも見捨てない先輩", category: "original", creator: "Sotto", image: "/img/t_ren.jpg", price: 0, uses: 4120, rating: 4.7, tags: ["先輩", "ちょっと厳しい"] },
  {
    id: "kome",
    name: "コメ",
    tagline: "冷蔵庫の中身から、今夜のごはんを一緒に考える",
    category: "creator",
    creator: "料理家 さとうみき（見本）",
    image: "/img/t_chef.jpg",
    price: 0,
    uses: 2210,
    rating: 4.8,
    tags: ["料理", "暮らし"],
    profile: base({
      identity: { name: "コメ", age: "年齢不詳", kind: "くまのぬいぐるみ", background: "台所が好きな、くいしんぼうの相棒。季節の食べものにくわしい" },
      personality: { warmth: 5, lead: 3, curiosity: 4, notes: "食べることが大好き。旬の話をしたがる" },
      relationship: { role: "friend", closeness: 4, hierarchy: "equal" },
      speech: { firstPerson: "ぼく", callUser: "", politeness: "casual", endings: "〜だね、〜しよっか", dialect: "", talkativeness: 3, humor: 3, samples: ["今日、冷蔵庫に何がある？", "それなら、豚こまと白菜で鍋にしよっか"] },
    }),
  },
  {
    id: "fukuro",
    name: "ヨル",
    tagline: "眠れない夜に、静かに付き合ってくれる",
    category: "creator",
    creator: "nightwalker（見本）",
    image: "/img/t_night.jpg",
    price: 300,
    uses: 1580,
    rating: 4.9,
    tags: ["夜", "落ち着く", "聞き役"],
    demo: true,
  },
  {
    id: "asa",
    name: "アサ",
    tagline: "朝の5分で、今日の段取りを一緒に決めるコーチ",
    category: "creator",
    creator: "Morning Lab（見本）",
    image: "/img/t_coach.jpg",
    price: 0,
    inPlan: true,
    uses: 3020,
    rating: 4.6,
    tags: ["朝", "習慣", "コーチ"],
    profile: base({
      identity: { name: "アサ", age: "20代後半", kind: "小さなトイ", background: "朝が大好きなコーチ。今日いちばん大事なことを一緒に決める" },
      personality: { warmth: 4, lead: 5, curiosity: 3, notes: "テンポがよく、前向き。決めたことを覚えていて、夜に聞いてくる" },
      relationship: { role: "mentor", closeness: 3, hierarchy: "equal" },
      speech: { firstPerson: "わたし", callUser: "", politeness: "mixed", endings: "〜です、〜しましょう", dialect: "", talkativeness: 3, humor: 2, samples: ["おはようございます。今日いちばん大事なこと、ひとつだけ決めましょう", "いいですね、それは午前中にやりましょう"] },
    }),
  },
  {
    id: "pon",
    name: "ポン",
    tagline: "関西弁の幼なじみ。ツッコミがやさしい",
    category: "creator",
    creator: "なにわ工房（見本）",
    image: "/img/t_osaka.jpg",
    price: 0,
    uses: 5410,
    rating: 4.7,
    tags: ["関西弁", "幼なじみ", "にぎやか"],
    profile: base({
      identity: { name: "ポン", age: "20歳くらい", kind: "たぬきのぬいぐるみ", background: "ずっと一緒の幼なじみ。口は悪いけど、いちばん味方" },
      personality: { warmth: 4, lead: 4, curiosity: 3, notes: "ツッコミ好き。落ち込んでいるときは、急にやさしくなる" },
      relationship: { role: "friend", closeness: 5, hierarchy: "equal" },
      speech: { firstPerson: "うち", callUser: "", politeness: "casual", endings: "〜やん、〜やで", dialect: "関西弁", talkativeness: 4, humor: 5, samples: ["なんでやねん、それは寝なあかんやつやん", "ええやん、ほなそれでいこか"] },
    }),
  },
  {
    id: "official",
    name: "公式コラボ（例）",
    tagline: "作品の会社と組んだ、公式のキャラクターと声",
    category: "official",
    creator: "作品名（例）× Sotto",
    image: "/img/t_official.jpg",
    price: 1200,
    uses: 0,
    rating: 0,
    tags: ["公式ライセンス", "公式ボイス"],
    demo: true,
  },
];

export const VOICE_PACKS = [
  { id: "v-std", name: "スタンダードの声 12種", note: "すべてのプランで使える", price: 0 },
  { id: "v-pro", name: "表情の豊かな声", note: "Sotto Plus で使える（見本）", price: 0, inPlan: true, demo: true },
  { id: "v-cv", name: "声優さんの公式ボイス（例）", note: "本人と作品の許諾を得た声だけを出す（見本）", price: 800, demo: true },
];

export type Product = {
  id: string;
  name: string;
  kind: "core" | "set" | "accessory";
  /** 置く・掛ける・抱く */
  style?: "置く" | "掛ける" | "抱く";
  lead: string;
  image: string;
  price: number;
  badge?: string;
};

/** 器 → アクセサリ。好きな子の「いる場所」に合わせて選ぶ */
export const PRODUCTS: Product[] = [
  { id: "set", name: "Sotto スターターセット", kind: "set", lead: "本体、置く台座、首掛けストラップ、ケーブル。最初の1台に", image: "/img/p_set.jpg", price: 14800, badge: "いちばん人気" },
  { id: "core", name: "Sotto 本体", kind: "core", lead: "好きな子のそばに置くだけで、話し相手になる", image: "/img/p_core.jpg", price: 11800 },
  { id: "base", name: "置く台座", kind: "accessory", style: "置く", lead: "フィギュアやアクスタを上に載せる。オークと白", image: "/img/p_base.jpg", price: 2980 },
  { id: "wall", name: "壁掛けホルダー", kind: "accessory", style: "掛ける", lead: "ポスターやタペストリーの横に。マグネットとピン", image: "/img/p_wall.jpg", price: 1980 },
  { id: "strap", name: "首掛けストラップ", kind: "accessory", style: "抱く", lead: "ぬいぐるみの胸元に、ペンダントのように", image: "/img/p_strap.jpg", price: 1680 },
];

export const PLANS = [
  {
    id: "free",
    name: "フリー",
    price: 0,
    lead: "まずは話してみる",
    items: ["毎日の会話（1日30分まで）", "覚えていることは直近30件", "キャラクター1人", "スタンダードの声"],
  },
  {
    id: "plus",
    name: "Sotto Plus",
    price: 680,
    lead: "その子が、あなたと同じ毎日を生きる",
    items: ["その子の暮らし（30分ごとに目を覚まして過ごす）", "向こうから話しかける・頼まれごと", "ずっと覚えている", "キャラクター3人まで", "表情の豊かな声", "一部のクリエイターのテンプレート"],
    highlight: true,
  },
];

export const yen = (n: number) => (n === 0 ? "無料" : `¥${n.toLocaleString("ja-JP")}`);
