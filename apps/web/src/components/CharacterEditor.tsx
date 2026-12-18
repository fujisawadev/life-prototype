"use client";

import { previewVoice, type Profile } from "@/lib/client";

type Voice = { name: string; label: string; styles: string[]; provider: "soniox" | "azure" | "elevenlabs" | "fish"; available: boolean };

const ENGINE: Record<Voice["provider"], string> = { soniox: "Soniox", azure: "Azure", elevenlabs: "ElevenLabs", fish: "Fish Audio" };

const ROLES: Array<[Profile["relationship"]["role"], string]> = [
  ["friend", "友だち"],
  ["partner", "相棒"],
  ["family", "家族"],
  ["lover", "恋人"],
  ["mentor", "先輩・師匠"],
  ["listener", "聞き役"],
];

function Chips<T extends string>(props: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {props.options.map(([v, label]) => (
        <button key={v} type="button" className="chip" data-on={props.value === v} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Scale(props: { label: string; left: string; right: string; value: number; onChange: (n: number) => void }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span className="font-bold text-ink">{props.label}</span>
        <span className="font-mont text-xs text-accent">{props.value}/5</span>
      </div>
      <input type="range" min={1} max={5} step={1} value={props.value} className="w-full" onChange={(e) => props.onChange(Number(e.target.value))} />
      <div className="flex justify-between text-xs text-note">
        <span>{props.left}</span>
        <span>{props.right}</span>
      </div>
    </div>
  );
}

function Field(props: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block px-1 text-[13px] font-semibold text-sub">{props.label}</span>
      {props.children}
      {props.hint && <span className="mt-1 block text-xs text-note">{props.hint}</span>}
    </label>
  );
}

export type EditorStep = "identity" | "personality" | "relationship" | "speech" | "voice";

export const STEP_META: Record<EditorStep, { label: string; title: string; lead: string }> = {
  identity: { label: "01 素性", title: "どんな子？", lead: "名前と、見た目の年齢感、ひとことの背景を決めます。" },
  personality: { label: "02 性格", title: "どんな性格？", lead: "研究で使われる軸（やさしさ×ひっぱり度）をもとにしています。" },
  relationship: { label: "03 関係", title: "あなたとの関係は？", lead: "同じ性格でも、関係が変わるとふるまいが変わります。" },
  speech: { label: "04 話し方", title: "どんな話し方？", lead: "話し方は性格とは別に決められます。やさしいのに口が悪い、もありです。" },
  voice: { label: "05 声", title: "どんな声？", lead: "試し聞きしながら選べます。" },
};

export function CharacterStep(props: {
  step: EditorStep;
  profile: Profile;
  voices: Voice[];
  onChange: (p: Profile) => void;
}) {
  const p = props.profile;
  const set = <K extends keyof Profile>(k: K, v: Partial<Profile[K]>) => props.onChange({ ...p, [k]: { ...p[k], ...v } });

  if (props.step === "identity")
    return (
      <div className="space-y-5">
        <Field label="名前"><input className="field" value={p.identity.name} onChange={(e) => set("identity", { name: e.target.value })} /></Field>
        <Field label="見た目の年齢感" hint="例：20歳くらい、年齢不詳"><input className="field" value={p.identity.age} onChange={(e) => set("identity", { age: e.target.value })} /></Field>
        <Field label="どんな存在？" hint="例：女の子、男の人、ぬいぐるみに住む小さな子"><input className="field" value={p.identity.kind} onChange={(e) => set("identity", { kind: e.target.value })} /></Field>
        <Field label="ひとことの背景"><textarea className="field min-h-20" value={p.identity.background} onChange={(e) => set("identity", { background: e.target.value })} /></Field>
      </div>
    );

  if (props.step === "personality")
    return (
      <div className="space-y-6">
        <Scale label="やさしさ" left="クール" right="とてもやさしい" value={p.personality.warmth} onChange={(n) => set("personality", { warmth: n })} />
        <Scale label="ひっぱり度" left="聞き手" right="ぐいぐい" value={p.personality.lead} onChange={(n) => set("personality", { lead: n })} />
        <Scale label="好奇心" left="あまり聞かない" right="なんでも知りたい" value={p.personality.curiosity} onChange={(n) => set("personality", { curiosity: n })} />
        <Field label="足し書き（自由に）" hint="例：前向きで、ちょっとおせっかい"><textarea className="field min-h-20" value={p.personality.notes} onChange={(e) => set("personality", { notes: e.target.value })} /></Field>
      </div>
    );

  if (props.step === "relationship")
    return (
      <div className="space-y-6">
        <Field label="役割"><Chips value={p.relationship.role} options={ROLES} onChange={(v) => set("relationship", { role: v })} /></Field>
        <Scale label="距離の近さ" left="少し距離がある" right="とても近い" value={p.relationship.closeness} onChange={(n) => set("relationship", { closeness: n })} />
        <Field label="上下">
          <Chips value={p.relationship.hierarchy} options={[["equal", "対等"], ["above", "相手が少し上"], ["below", "相手が少し下"]]} onChange={(v) => set("relationship", { hierarchy: v })} />
        </Field>
      </div>
    );

  if (props.step === "speech")
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <Field label="一人称"><input className="field" value={p.speech.firstPerson} onChange={(e) => set("speech", { firstPerson: e.target.value })} /></Field>
          <Field label="あなたの呼び方" hint="空ならあなたの名前で"><input className="field" value={p.speech.callUser} onChange={(e) => set("speech", { callUser: e.target.value })} /></Field>
        </div>
        <Field label="ていねいさ">
          <Chips value={p.speech.politeness} options={[["casual", "くだけた"], ["mixed", "やわらかい"], ["polite", "です・ます"]]} onChange={(v) => set("speech", { politeness: v })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="語尾のくせ"><input className="field" value={p.speech.endings} onChange={(e) => set("speech", { endings: e.target.value })} /></Field>
          <Field label="方言"><input className="field" placeholder="標準語" value={p.speech.dialect} onChange={(e) => set("speech", { dialect: e.target.value })} /></Field>
        </div>
        <Scale label="口数" left="少ない" right="多い" value={p.speech.talkativeness} onChange={(n) => set("speech", { talkativeness: n })} />
        <Scale label="ユーモア" left="真面目" right="冗談好き" value={p.speech.humor} onChange={(n) => set("speech", { humor: n })} />
        <Field label="話し方の例（1行に1つ）" hint="例文があると話し方が安定します">
          <textarea className="field min-h-24" value={p.speech.samples.join("\n")} onChange={(e) => set("speech", { samples: e.target.value.split("\n").filter((s) => s.trim()) })} />
        </Field>
      </div>
    );

  const current = props.voices.find((v) => v.name === p.voice.name);
  return (
    <div className="space-y-6">
      <div className="grid gap-2">
        {/* キーのあるエンジンの声だけ出す（いま選んでいる声は、キーがなくても残す） */}
        {props.voices.filter((v) => v.available || v.name === p.voice.name).map((v) => (
          <button key={v.name} type="button" className="chip flex items-center justify-between !rounded-xl !py-3 text-left" data-on={p.voice.name === v.name}
            onClick={() => set("voice", { name: v.name, style: v.styles[0] })}>
            <span>
              {v.label}
              <span className="ml-2 text-[10px] opacity-60">{ENGINE[v.provider]}{v.available ? "" : "・キー未設定"}</span>
            </span>
            <span className="text-xs opacity-60" onClick={(e) => { e.stopPropagation(); void previewVoice({ ...p.voice, name: v.name, style: v.styles[0] }, `こんにちは、${p.identity.name || "わたし"}だよ。よろしくね。`); }}>▶ 試聴</span>
          </button>
        ))}
      </div>
      {current && current.styles.length > 0 && (
        <Field label="声の雰囲気">
          <Chips value={(p.voice.style ?? current.styles[0]) as string} options={current.styles.map((s) => [s, s === "chat" ? "おしゃべり" : s === "cheerful" ? "明るい" : "ていねい"] as [string, string])} onChange={(v) => set("voice", { style: v })} />
        </Field>
      )}
      <div>
        <div className="mb-1 flex justify-between text-sm"><span className="font-bold text-ink">速さ</span><span className="text-xs text-accent">{p.voice.rate > 0 ? "+" : ""}{p.voice.rate}%</span></div>
        <input type="range" min={-30} max={30} step={2} value={p.voice.rate} className="w-full" onChange={(e) => set("voice", { rate: Number(e.target.value) })} />
      </div>
      {current?.provider === "azure" && <div>
        <div className="mb-1 flex justify-between text-sm"><span className="font-bold text-ink">高さ</span><span className="text-xs text-accent">{p.voice.pitch > 0 ? "+" : ""}{p.voice.pitch}%</span></div>
        <input type="range" min={-20} max={20} step={2} value={p.voice.pitch} className="w-full" onChange={(e) => set("voice", { pitch: Number(e.target.value) })} />
      </div>}
      <button type="button" className="btn btn-ghost w-full" onClick={() => void previewVoice(p.voice, p.speech.samples[0] || `こんにちは、${p.identity.name}だよ。`)}>
        ▶ この設定で話し方の例を聞く
      </button>
    </div>
  );
}
