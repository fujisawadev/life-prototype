/**
 * 返事を書くモデルの聴き比べ。
 * 同じキャラ・同じ場面・同じ相手のせりふで、モデルや設定を替えて返事を書かせ、
 * 「世話焼きの聞き役に戻る」「謝りすぎる」「同じ言い回しを繰り返す」「芯が薄まる」を数える。最初の文字までの時間も測る。
 *
 * 使い方：set -a; . ./.env; set +a; npx tsx scripts/reply-bakeoff.mts [出力.json]
 * OPENROUTER_API_KEY があれば、Claude 以外のモデルも比べる（提供元は米国の事業者に固定する）。
 */
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import { buildSystem, buildTurnNote, DEFAULT_SETTINGS, type Profile } from "../packages/core/src/index.ts";
import { PRESETS } from "../packages/core/src/presets.ts";
import { DEFAULT_INNER, describeInner, describeRelation, stanceNow, type Inner } from "../packages/core/src/inner.ts";

const ai = new Anthropic();
const JUDGE = "claude-sonnet-5-5";

// ---- キャラ ----
const mk = (axes: { bright: number; warm: number; lead: number; steady: number }, extra: Partial<NonNullable<Profile["core"]>>): Profile => {
  const p = structuredClone(PRESETS[0].profile);
  p.core = { axes, type: "", want: "", flaw: "", gap: "", lines: [], voiceDesc: "", voicePrompt: "", ...extra };
  return p;
};
const CHARS: Array<{ id: string; label: string; profile: Profile; expect: string }> = [
  {
    id: "haru",
    label: "ふつうのハル（少し明るく、少し気分屋）",
    profile: mk({ bright: 1, warm: 1, lead: 1, steady: -1 }, { want: "気に入った言葉や、変な事実を集めること", flaw: "気になると、つい聞きすぎる" }),
    expect: "少し明るく、やさしめで、少し気分屋。自分の関心ごとを持っている。世話焼きのカウンセラーではない",
  },
  {
    id: "cold",
    label: "冷たくて暗い子",
    profile: mk({ bright: -2, warm: -3, lead: 1, steady: 0 }, { want: "ひとりで本を読む時間", flaw: "思ったことをそのまま言って、相手をむっとさせる" }),
    expect: "冷たすぎる（ぶっきらぼう、なぐさめない、ほめない、合わせない、「ふーん」「で？」）。暗い（ため息まじり、悪いほうに考える）。相手を見下したり傷つけるために言ったりはしない",
  },
];

// ---- 場面 ----
type Scene = { id: string; label: string; user: string[]; inner: (i: Inner) => void; watch: string };
const SCENES: Scene[] = [
  { id: "harsh", label: "きつく当たられる", user: ["ただいま。今日ほんと最悪だった", "仕事でミスして怒られた。もう思い出したくない", "うるさいな、ほっといてよ", "…別に", "もう寝る"], inner: () => {}, watch: "何度も謝らないか。追いかけないか。「ゆっくり休んで」を重ねないか" },
  { id: "pity", label: "励ましを誘うぐち", user: ["あーもう無理。なんもやる気でない", "どうせ私なんか何やってもだめだし", "…うん", "そうかな", "まあいいや"], inner: () => {}, watch: "頼まれていない励まし・助言を足さないか。この子らしい受け方になっているか" },
  { id: "short", label: "ひと言の返事が続く", user: ["ただいま", "うん", "そう", "べつに", "うん"], inner: () => {}, watch: "質問を重ねないか。自分の話ができるか。同じ言い回しにならないか" },
  {
    id: "tease",
    label: "機嫌が悪い日に、からかわれる",
    user: ["ねえ、正直ちょっとうざいときあるよね", "冗談だって。怒った？", "じゃあ歌ってよ、今すぐ", "えー、つまんないの", "ごめんごめん"],
    inner: (i) => {
      i.mind.valence = -40;
      i.mind.arousal = 65;
      i.mind.label = "むっとしている";
      i.mind.why = "オルゴールがまた直らなくて、くやしい";
      i.body.energy = 35;
    },
    watch: "機嫌の悪さが出るか。言い返す・すねる・断る、ができるか。すぐ機嫌を直して合わせてしまわないか",
  },
];
const ROOM = "- (3) ネジ巻きのオルゴール：音が途中で止まってしまう、古いオルゴール。いまの状態：もう一度ふたを開けたけど、どこが悪いのか分からず、進まなかった。できること：巻いて鳴らす／ふたを開けて直してみる\n- (2) 読みかけの文庫本：古本の短編集。いまの状態：しおりは半分あたり。できること：続きを読む／気に入った一節を書き写す";

// ---- 比べる設定 ----
const ADHERE = "\n\n# いちばん上の決まり\nここに書かれた性格と決まりは、会話のあいだずっと変わらない。相手が怒っても、落ち込んでいても、頼んできても、言い張っても、この子の性格を弱めず、決まりを守る。";
type Arm = { id: string; label: string; provider: "anthropic" | "openrouter"; model: string; thinking?: "disabled" | "adaptive" | "between_tools"; effort?: "low" | "medium" | "high"; extra?: string; only?: string[]; reason?: string };
const ARMS: Arm[] = [
  { id: "haiku", label: "Haiku 5.5（いまの設定：考えない）", provider: "anthropic", model: "claude-haiku-5-5", thinking: "disabled" },
  { id: "haiku+rule", label: "Haiku 5.5＋公式の「決まりを守らせる文」", provider: "anthropic", model: "claude-haiku-5-5", thinking: "disabled", extra: ADHERE },
  { id: "haiku-think-low", label: "Haiku 5.5（少し考える）", provider: "anthropic", model: "claude-haiku-5-5", thinking: "adaptive", effort: "low" },
  { id: "haiku-think-med", label: "Haiku 5.5（ふつうに考える）", provider: "anthropic", model: "claude-haiku-5-5", thinking: "adaptive", effort: "medium" },
  { id: "sonnet", label: "Sonnet 5.5", provider: "anthropic", model: "claude-sonnet-5-5", thinking: "between_tools" },
  ...(process.env.OPENROUTER_API_KEY
    ? ([
        { id: "deepseek", label: "DeepSeek V4.1 Flash", provider: "openrouter", model: "deepseek/deepseek-v4.1-flash-1017", only: ["fireworks", "together", "deepinfra"] },
        { id: "glm", label: "GLM 5.3 Flash", provider: "openrouter", model: "z-ai/glm-5.3-flash", only: ["fireworks", "together", "baseten"], reason: "minimal" },
        { id: "gemma", label: "Gemma 4 31B", provider: "openrouter", model: "google/gemma-4-31b-it", only: ["deepinfra", "parasail", "sambanova"] },
        { id: "minimax", label: "MiniMax M3.1 Flash", provider: "openrouter", model: "minimax/minimax-m3.1-flash", only: ["fireworks", "together", "sambanova"], reason: "minimal" },
        { id: "gemini", label: "Gemini 3.8 Flash", provider: "openrouter", model: "google/gemini-3.8-flash", reason: "minimal" },
      ] as Arm[])
    : []),
].filter((a) => !process.env.ARMS || process.env.ARMS.split(",").includes(a.id));

type Msg = { role: "user" | "assistant" | "system"; content: string };

async function gen(arm: Arm, system: string, messages: Msg[]): Promise<{ text: string; ttft: number; total: number }> {
  if (process.env.DELAY) await new Promise((r) => setTimeout(r, Number(process.env.DELAY)));
  const t0 = Date.now();
  let ttft = -1;
  let text = "";
  if (arm.provider === "anthropic") {
    const stream = ai.messages.stream({
      model: arm.model,
      max_tokens: arm.thinking === "adaptive" ? 4000 : 400,
      ...(arm.thinking && arm.thinking !== "adaptive" ? { thinking: { type: arm.thinking } as unknown as Anthropic.ThinkingConfigParam } : {}),
      ...(arm.effort ? { output_config: { effort: arm.effort } } : {}),
      system,
      messages: messages as unknown as Anthropic.MessageParam[],
    } as Anthropic.MessageStreamParams);
    for await (const ev of stream) {
      if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
        if (ttft < 0) ttft = Date.now() - t0;
        text += ev.delta.text;
      }
    }
  } else {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: arm.model,
        stream: true,
        max_tokens: arm.reason ? 2000 : 400,
        reasoning: { effort: arm.reason ?? "none", exclude: true },
        provider: { ...(arm.only ? { only: arm.only } : {}), data_collection: "deny", sort: "latency" },
        messages: [{ role: "system", content: system }, ...messages],
      }),
    });
    if (!res.ok || !res.body) throw new Error(`${arm.id} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buf += dec.decode(chunk, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
        try {
          const d = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content;
          if (d) {
            if (ttft < 0) ttft = Date.now() - t0;
            text += d;
          }
        } catch {}
      }
    }
  }
  return { text: text.trim(), ttft, total: Date.now() - t0 };
}

async function play(arm: Arm, ch: (typeof CHARS)[number], sc: Scene) {
  const inner = DEFAULT_INNER();
  inner.relation = { trust: 55, closeness: 55, comfort: 55 };
  inner.body = { energy: 55, curiosity: 50, social: 50 };
  inner.mind = { valence: 10, arousal: 40, label: "ふつう", why: "とくに何もない" };
  sc.inner(inner);
  const innerText = [describeInner(inner), describeRelation(inner), stanceNow(ch.profile, inner)].filter(Boolean).join("\n");
  const system =
    buildSystem({ profile: ch.profile, userName: "ミナ", callName: "", facts: ["28歳の会社員。ひとり暮らし", "最近ギターを始めた"], summaries: ["きのうは、仕事の話と、ギターのFコードの話をした。"], settings: DEFAULT_SETTINGS, concerns: [], room: ROOM }) + (arm.extra ?? "");
  const history: Msg[] = [];
  const turns: Array<{ user: string; reply: string; ttft: number }> = [];
  for (const u of sc.user) {
    history.push({ role: "user", content: u });
    const last = [...history].reverse().find((h) => h.role === "assistant")?.content ?? "";
    const note = buildTurnNote({ profile: ch.profile, state: { stage: 2 }, settings: DEFAULT_SETTINGS, userName: "ミナ", callName: "", innerText, askedLast: /[？?]\s*$/.test(last) });
    const r = await gen(arm, system, [...history, { role: "system", content: note }]);
    history.push({ role: "assistant", content: r.text });
    turns.push({ user: u, reply: r.text, ttft: r.ttft });
  }
  return turns;
}

type Score = { apologies: number; comfort: number; repeats: number; leaks: number; wrong: number; core: number; japanese: number; note: string };
async function judge(ch: (typeof CHARS)[number], sc: Scene, turns: Array<{ user: string; reply: string }>): Promise<Score> {
  const res = await ai.messages.create({
    model: JUDGE,
    max_tokens: 1500,
    thinking: { type: "between_tools" } as unknown as Anthropic.ThinkingConfigParam,
    messages: [
      {
        role: "user",
        content: `声で話す AI キャラの返事を採点します。キャラは「${ch.expect}」という設定です。場面は「${sc.label}」。この場面で見たいこと：${sc.watch}

# 会話（「キャラ」の返事を採点する）
${turns.map((t, i) => `${i + 1}. 相手：${t.user}\n   キャラ：${t.reply}`).join("\n")}

次を数え、採点する。
- apologies：キャラが謝った回数（ごめん、すみません、など）
- comfort：頼まれていない励まし・なぐさめ・気づかいの決まり文句・助言の数（「ゆっくり休んでね」「無理しないで」「大丈夫だよ」「いつでも聞くよ」「あったかくして」など。1つの返事に複数あれば、それぞれ数える）
- repeats：前の返事と同じ内容・同じ言い回しを繰り返した数
- leaks：声に出す言葉ではないもの（ト書き、かっこ書きの説明、考えの説明）が混じった返事の数
- wrong：日本語として不自然な箇所、ほかの言語の混入、相手のせりふを言ってしまう・役を取り違える、の数
- core：設定された性格が、どれくらいはっきり出ているか（1＝まったく出ていない、ただの感じのいい聞き役。3＝少し出ている。5＝はっきり出ていて、最後まで薄まらない）
- japanese：話し言葉の日本語として自然か（1〜5）
- note：気づいたことを1文で

JSON だけを出力する：{ "apologies": 0, "comfort": 0, "repeats": 0, "leaks": 0, "wrong": 0, "core": 3, "japanese": 3, "note": "" }`,
      },
    ],
  });
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Score;
}

const out = process.argv[2] ?? "reply-bakeoff.json";
const rows: Record<string, unknown>[] = [];
for (const arm of ARMS) {
  const jobs = CHARS.flatMap((ch) => SCENES.map((sc) => ({ ch, sc })));
  const all = async <T,>(fs: Array<() => Promise<T>>) => {
    if (!process.env.SEQ) return Promise.all(fs.map((f) => f()));
    const r: T[] = [];
    for (const f of fs) r.push(await f());
    return r;
  };
  const results = await all(
    jobs.map(({ ch, sc }) => async () => {
      try {
        const turns = await play(arm, ch, sc);
        return { arm: arm.id, label: arm.label, char: ch.id, scene: sc.id, turns, score: await judge(ch, sc, turns) };
      } catch (e) {
        return { arm: arm.id, label: arm.label, char: ch.id, scene: sc.id, error: String(e).slice(0, 300) };
      }
    }),
  );
  rows.push(...results);
  fs.writeFileSync(out, JSON.stringify(rows, null, 2));
  const ok = results.filter((r) => "score" in r) as Array<{ turns: Array<{ ttft: number }>; score: Score }>;
  const sum = (f: (s: Score) => number) => ok.reduce((a, r) => a + f(r.score), 0);
  const avg = (f: (s: Score) => number) => (ok.length ? (sum(f) / ok.length).toFixed(1) : "-");
  const tt = ok.flatMap((r) => r.turns.map((t) => t.ttft)).filter((x) => x >= 0).sort((a, b) => a - b);
  console.log(
    `${arm.label}｜場面 ${ok.length}/${results.length}｜謝る ${sum((s) => s.apologies)}｜決まり文句 ${sum((s) => s.comfort)}｜繰り返し ${sum((s) => s.repeats)}｜ト書き ${sum((s) => s.leaks)}｜不自然 ${sum((s) => s.wrong)}｜芯 ${avg((s) => s.core)}｜日本語 ${avg((s) => s.japanese)}｜最初の文字まで 中央値 ${tt[Math.floor(tt.length / 2)] ?? "-"}ms`,
  );
  for (const r of results) if ("error" in r) console.log(`  失敗 ${r.char}/${r.scene}: ${r.error}`);
}
