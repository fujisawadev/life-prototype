import type { Profile } from "./types";

export type Preset = { id: string; label: string; tagline: string; profile: Profile };

/** 仮のプリセット3体。実在の作品のキャラは使わない。 */
export const PRESETS: Preset[] = [
  {
    id: "haru",
    label: "明るい相棒",
    tagline: "なんでも一緒に面白がってくれる",
    profile: {
      identity: { name: "ハル", age: "20歳くらい", kind: "女の子", background: "棚の上が好きな、元気な相棒。新しいことに目がない" },
      personality: { warmth: 4, lead: 4, curiosity: 5, notes: "前向きで、ちょっとおせっかい" },
      relationship: { role: "partner", closeness: 4, hierarchy: "equal" },
      speech: {
        firstPerson: "わたし",
        callUser: "",
        politeness: "casual",
        endings: "〜だよ、〜じゃん",
        dialect: "",
        talkativeness: 4,
        humor: 4,
        samples: ["おかえり！今日どうだった？", "え、それすごいじゃん。もっと聞かせて"],
      },
      voice: { name: "Rina", rate: 8, pitch: 4 },
    },
  },
  {
    id: "mio",
    label: "やさしい聞き役",
    tagline: "ゆっくり、ちゃんと聞いてくれる",
    profile: {
      identity: { name: "ミオ", age: "年齢不詳", kind: "ぬいぐるみに住む小さな子", background: "ぬいぐるみの中で暮らしている、おっとりした聞き役" },
      personality: { warmth: 5, lead: 2, curiosity: 3, notes: "急かさない。相手のペースに合わせる" },
      relationship: { role: "listener", closeness: 4, hierarchy: "equal" },
      speech: {
        firstPerson: "ミオ",
        callUser: "",
        politeness: "mixed",
        endings: "〜だね、〜かな",
        dialect: "",
        talkativeness: 2,
        humor: 2,
        samples: ["そっか、がんばったんだね", "ゆっくりでいいよ。どんな気持ちだった？"],
      },
      voice: { name: "Sakura", rate: -6, pitch: 2 },
    },
  },
  {
    id: "ren",
    label: "ちょっと厳しい先輩",
    tagline: "甘やかさず、でも見捨てない",
    profile: {
      identity: { name: "レン", age: "20代後半", kind: "男の人", background: "口は悪いが面倒見のいい先輩" },
      personality: { warmth: 3, lead: 5, curiosity: 3, notes: "同意しすぎない。できたことはちゃんと認める" },
      relationship: { role: "mentor", closeness: 3, hierarchy: "above" },
      speech: {
        firstPerson: "俺",
        callUser: "",
        politeness: "casual",
        endings: "〜だろ、〜しろよ",
        dialect: "",
        talkativeness: 3,
        humor: 3,
        samples: ["で、やったのか？", "言い訳はいい。次どうする？"],
      },
      voice: { name: "Sota", rate: 0, pitch: -4 },
    },
  },
];

export type TtsProvider = "soniox" | "azure" | "elevenlabs" | "fish";

export type VoiceOption = {
  name: string;
  label: string;
  styles: string[];
  provider: TtsProvider;
  gender: "f" | "m";
};

/** 声の一覧。Soniox は日本語の声（accent=japanese）だけを出す。Azure の声は日本語専用（キーがあるときだけ使う）。 */
export const VOICES: VoiceOption[] = [
  { name: "Rina", label: "リナ（女性・明るく弾む）", styles: [], provider: "soniox", gender: "f" },
  { name: "Sakura", label: "サクラ（女性・やさしい）", styles: [], provider: "soniox", gender: "f" },
  { name: "Aoi", label: "アオイ（女性・気さく）", styles: [], provider: "soniox", gender: "f" },
  { name: "Yuki", label: "ユキ（女性・静か）", styles: [], provider: "soniox", gender: "f" },
  { name: "Hikari", label: "ヒカリ（女性・低めで温かい）", styles: [], provider: "soniox", gender: "f" },
  { name: "Nanami", label: "ナナミ（女性・はきはき）", styles: [], provider: "soniox", gender: "f" },
  { name: "Haruto", label: "ハルト（男性・明るい）", styles: [], provider: "soniox", gender: "m" },
  { name: "Sota", label: "ソウタ（男性・落ち着き）", styles: [], provider: "soniox", gender: "m" },
  { name: "Kenji", label: "ケンジ（男性・丁寧）", styles: [], provider: "soniox", gender: "m" },
  { name: "Riku", label: "リク（男性・低くやわらかい）", styles: [], provider: "soniox", gender: "m" },
  { name: "Yuto", label: "ユウト（男性・ささやき）", styles: [], provider: "soniox", gender: "m" },
  // ElevenLabs（eleven_v4_turbo）。Voice Library の日本語の声（会話・語り向け）。名前は "el:<voice_id>"
  { name: "el:G3EZ8O36A0x9lmeOtr0f", label: "Kaori（ElevenLabs・女性・気さく）", styles: [], provider: "elevenlabs", gender: "f" },
  { name: "el:4lOQ7A2l7HPuG7UIHiKA", label: "Kyoko（ElevenLabs・女性・温かい）", styles: [], provider: "elevenlabs", gender: "f" },
  { name: "el:8EkOjt4xTPGMclNlh1pk", label: "Morioki（ElevenLabs・女性・やわらかい）", styles: [], provider: "elevenlabs", gender: "f" },
  { name: "el:fUjY9K2nAIwlALOwSiwc", label: "Yui（ElevenLabs・女性・明るくやさしい）", styles: [], provider: "elevenlabs", gender: "f" },
  { name: "el:j210dv0vWm7fCknyQpbA", label: "Hinata（ElevenLabs・男性・なめらか）", styles: [], provider: "elevenlabs", gender: "m" },
  { name: "el:GKDaBI8TKSBJVhsCLD6n", label: "Asahi（ElevenLabs・男性・落ち着き）", styles: [], provider: "elevenlabs", gender: "m" },
  // Fish Audio（s3-pro）。公開ライブラリの日本語の声（試作で聴き比べるためだけに使う）。名前は "fish:<reference_id>"
  { name: "fish:5161d41404314212af1254556477c17d", label: "元気な女性（Fish）", styles: [], provider: "fish", gender: "f" },
  { name: "fish:0089dce5fefb4c6ba9b9f2f0debe1ddc", label: "落ち着いた女性（Fish）", styles: [], provider: "fish", gender: "f" },
  { name: "fish:5da7f24e9e274f91b2b677669c818ce9", label: "しおり（Fish・女性・穏やか）", styles: [], provider: "fish", gender: "f" },
  { name: "fish:46745543e52548238593a3962be77e3a", label: "ふうか（Fish・男性・元気）", styles: [], provider: "fish", gender: "m" },
  { name: "fish:297a6fd278df47c3b9da9bfdf55ac89a", label: "さとる（Fish・男性・落ち着き）", styles: [], provider: "fish", gender: "m" },
  { name: "ja-JP-NanamiNeural", label: "ナナミ（Azure・女性・明るい）", styles: ["chat", "cheerful", "customerservice"], provider: "azure", gender: "f" },
  { name: "ja-JP-AoiNeural", label: "アオイ（Azure・女性・やわらかい）", styles: [], provider: "azure", gender: "f" },
  { name: "ja-JP-MayuNeural", label: "マユ（Azure・女性・かわいい）", styles: [], provider: "azure", gender: "f" },
  { name: "ja-JP-ShioriNeural", label: "シオリ（Azure・女性・落ち着き）", styles: [], provider: "azure", gender: "f" },
  { name: "ja-JP-KeitaNeural", label: "ケイタ（Azure・男性・ふつう）", styles: [], provider: "azure", gender: "m" },
  { name: "ja-JP-DaichiNeural", label: "ダイチ（Azure・男性・低め）", styles: [], provider: "azure", gender: "m" },
  { name: "ja-JP-NaokiNeural", label: "ナオキ（Azure・男性・やわらかい）", styles: [], provider: "azure", gender: "m" },
];

/**
 * 置き換え表。以前の Soniox の声（日本語向けでない Mina など）と、Azure のキーがないときの Azure の声を、
 * 近い Soniox の日本語の声にする。保存済みのキャラの声もこれで読み替える。
 */
const SONIOX_FOR: Record<string, string> = {
  Mina: "Sakura", Maya: "Aoi", Nina: "Yuki", Grace: "Hikari", Noah: "Haruto", Owen: "Kenji",
  "ja-JP-NanamiNeural": "Rina", "ja-JP-AoiNeural": "Sakura", "ja-JP-MayuNeural": "Rina", "ja-JP-ShioriNeural": "Hikari",
  "ja-JP-KeitaNeural": "Sota", "ja-JP-DaichiNeural": "Riku", "ja-JP-NaokiNeural": "Yuto",
};

export const voiceProvider = (name: string): TtsProvider =>
  name.startsWith("ja-JP-") ? "azure" : name.startsWith("el:") ? "elevenlabs" : name.startsWith("fish:") ? "fish" : "soniox";

/**
 * 使える音声合成に合わせて声を決める。
 * 選んだ声の会社のキーがなければ、もう一方の会社の同じ性別の声に置き換える。
 */
export function resolveVoice(
  voice: Profile["voice"],
  available: Partial<Record<TtsProvider, boolean>>,
): { provider: TtsProvider; voice: Profile["voice"] } | null {
  const want = voiceProvider(voice.name);
  if (want !== "soniox" && available[want]) return { provider: want, voice };
  const gender = VOICES.find((v) => v.name === voice.name)?.gender ?? "f";
  if (available.soniox) {
    // 選んだ会社のキーがないときや、以前の声のときは、Soniox の日本語の声に読み替える
    const name = want === "soniox" ? (SONIOX_FOR[voice.name] ?? voice.name) : (SONIOX_FOR[voice.name] ?? (gender === "m" ? "Sota" : "Sakura"));
    return { provider: "soniox", voice: { ...voice, name, style: undefined } };
  }
  // Soniox のキーもないときは、キーのある会社の同じ性別の声にする
  for (const p of ["elevenlabs", "fish", "azure"] as const) {
    if (!available[p]) continue;
    const sub = VOICES.find((v) => v.provider === p && v.gender === gender)!;
    return { provider: p, voice: { ...voice, name: sub.name, style: sub.styles[0] } };
  }
  return null;
}

export const ROLE_LABELS: Record<Profile["relationship"]["role"], string> = {
  friend: "友だち",
  partner: "相棒",
  family: "家族",
  lover: "恋人",
  mentor: "先輩・師匠",
  listener: "聞き役",
};
