import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Profile } from "./types";
import { coreBlock } from "./persona";

/**
 * 「〇〇っぽく」「料理好きで関西弁の幼なじみ」のような言葉から、キャラの設定を作る。
 * 既存の作品のキャラは、名前・固有の設定・決め台詞をそのまま使わず、雰囲気だけを取り入れたオリジナルにする。
 */

let client: Anthropic | undefined;
const ai = () => (client ??= new Anthropic());

const GenProfile = z.object({
  identity: z.object({
    name: z.string().describe("オリジナルの名前（カタカナかひらがな、2〜4文字）。既存作品のキャラ名は使わない"),
    age: z.string().describe("見た目の年齢感。例：20歳くらい、年齢不詳"),
    kind: z.string().describe("どんな存在か。例：女の子、くまのぬいぐるみ"),
    background: z.string().describe("ひとことの背景。1文"),
  }),
  personality: z.object({
    warmth: z.number().describe("やさしさ 1〜5"),
    lead: z.number().describe("ひっぱり度 1〜5"),
    curiosity: z.number().describe("好奇心 1〜5"),
    notes: z.string().describe("性格の足し書き。1〜2文"),
  }),
  relationship: z.object({
    role: z.enum(["friend", "partner", "family", "lover", "mentor", "listener"]),
    closeness: z.number().describe("距離の近さ 1〜5"),
    hierarchy: z.enum(["equal", "above", "below"]),
  }),
  speech: z.object({
    firstPerson: z.string(),
    politeness: z.enum(["casual", "mixed", "polite"]),
    endings: z.string().describe("語尾のくせ。例：〜だよ、〜じゃん"),
    dialect: z.string().describe("方言。標準語なら空文字"),
    talkativeness: z.number().describe("口数 1〜5"),
    humor: z.number().describe("ユーモア 1〜5"),
    samples: z.array(z.string()).describe("この子の話し方の例を3つ。日常の短いせりふ"),
  }),
  voiceGender: z.enum(["f", "m"]).describe("声の性別の印象"),
  voiceTone: z.enum(["chat", "cheerful", "calm"]).describe("声の雰囲気"),
  summary: z.string().describe("どんな子にしたかを、利用者に向けて1〜2文で説明"),
  inspiredBy: z.string().describe("既存の作品やキャラを参考にした場合、その名前。なければ空文字"),
});

const clamp = (n: number) => Math.max(1, Math.min(5, Math.round(n || 3)));

export async function generateProfile(description: string): Promise<{ profile: Profile; summary: string; inspiredBy: string }> {
  const res = await ai().messages.parse({
    model: "claude-sonnet-5-5",
    max_tokens: 4000,
    output_config: { format: zodOutputFormat(GenProfile), effort: "low" },
    messages: [
      {
        role: "user",
        content: `あなたは、声で話すコンパニオン（話し相手）のキャラクターを作る係です。利用者の言葉から、キャラの設定を作ってください。

# 利用者の言葉
${description}

# 作り方
- 利用者の言葉の雰囲気（性格、話し方、関係）を、できるだけ忠実に反映する。
- 既存の作品のキャラを挙げられたら、その性格や話し方の「らしさ」は取り入れてよい。ただし名前・作品固有の設定・決め台詞はそのまま使わず、オリジナルのキャラにする（名前も新しく付ける）。
- 声で話すので、話し方の例は短く、話し言葉で。
- 子どもに向かない設定（性的、暴力的）にはしない。`,
      },
    ],
  });
  const g = res.parsed_output;
  if (!g) throw new Error("設定を作れませんでした");
  const voice =
    g.voiceGender === "m"
      ? { name: "ja-JP-KeitaNeural", rate: 0, pitch: 0 }
      : { name: "ja-JP-NanamiNeural", rate: 0, pitch: 0, style: g.voiceTone === "cheerful" ? "cheerful" : "chat" };
  const profile: Profile = {
    identity: g.identity,
    personality: { warmth: clamp(g.personality.warmth), lead: clamp(g.personality.lead), curiosity: clamp(g.personality.curiosity), notes: g.personality.notes },
    relationship: { ...g.relationship, closeness: clamp(g.relationship.closeness) },
    speech: { ...g.speech, callUser: "", talkativeness: clamp(g.speech.talkativeness), humor: clamp(g.speech.humor), samples: g.speech.samples.slice(0, 3) },
    voice,
  };
  return { profile, summary: g.summary, inspiredBy: g.inspiredBy };
}


const CoreExtras = z.object({
  lines: z
    .array(z.string())
    .describe("この子の台詞の見本を8つ。場面：相手が帰ってきた／相手が疲れている／相手のうれしい報告／興味のわかない話を聞いた／ほめられた／自分から話しかける／聞かれたことを知らない／寝る前。1つ10〜40字の話し言葉。芯と型を、はっきり出す"),
  voiceDesc: z.string().describe("この子の性格に合う声の説明。日本語で2〜3文。年齢感、高さ、速さ、抑揚の幅、声の質感、話しぶり"),
  voicePrompt: z
    .string()
    .describe("同じ内容を、音声合成の『声を作る』機能に渡す英語の説明文にしたもの。必ず Japanese speaker と書く。年齢・性別・高さ・速さ・抑揚・質感・感情の出方。200〜400字"),
});

/**
 * キャラの芯（軸・型・こだわり・欠点・意外な一面）から、台詞の見本と、性格に合う声の説明を作る。
 * 形容詞だけでは会話が進むと無難な人格に戻るので、見本の台詞で支える。声は、言葉の性格とそろえる。
 */
export async function generateCoreExtras(profile: Profile): Promise<{ lines: string[]; voiceDesc: string; voicePrompt: string }> {
  if (!profile.core) throw new Error("芯がありません");
  const res = await ai().messages.parse({
    model: "claude-sonnet-5-5",
    max_tokens: 3000,
    output_config: { format: zodOutputFormat(CoreExtras), effort: "low" },
    messages: [
      {
        role: "user",
        content: `声で話すコンパニオン（話し相手）のキャラクターの、台詞の見本と、声の説明を作ってください。

# キャラ
- 名前：${profile.identity.name}（${profile.identity.age}、${profile.identity.kind}）
- 一人称：${profile.speech.firstPerson}／語尾：${profile.speech.endings || "自然に"}／方言：${profile.speech.dialect || "なし"}

${coreBlock({ ...profile.core, lines: [] })}

# 作り方
- 【核】と書かれた点を、台詞でも声でも、はっきり振り切る。無難にまとめない。聞いた瞬間に「この子だ」とわかること。
- 台詞は、説明ではなく、その子がその場で言うひと言。読み上げるので、記号や絵文字は使わない。
- 声は、性格とそろえる（暗い子なら低く小さく抑揚が少ない、明るすぎる子なら高く大きく抑揚が大きい、など）。
- 既存の作品のキャラの決め台詞は使わない。子どもに向かない内容にしない。`,
      },
    ],
  });
  const g = res.parsed_output;
  if (!g) throw new Error("見本を作れませんでした");
  return { lines: g.lines.slice(0, 8), voiceDesc: g.voiceDesc, voicePrompt: g.voicePrompt };
}
