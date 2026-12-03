import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Profile } from "./types";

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
