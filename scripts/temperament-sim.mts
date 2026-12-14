/**
 * 性格（気質）が、内側の状態の動き方をどう変えるかを確かめる。
 * 1) 同じ1日（同じ出来事）を、性格だけ変えて流す（規則の部分。LLM は使わない）
 * 2) 同じ出来事を、性格だけ変えて受け止めさせる（受け止めの LLM を実際に呼ぶ）
 * 使い方：set -a; . ./.env; set +a; npx tsx scripts/temperament-sim.mts
 */
import { DEFAULT_INNER, describeInner, temperamentOf, tickBody, type Inner } from "../packages/core/src/inner.ts";
import { appraise } from "../packages/core/src/inner.ts";
import { talkUrge } from "../packages/core/src/life.ts";
import { PRESETS } from "../packages/core/src/presets.ts";
import { SOULS } from "../packages/core/src/worlds.ts";
import type { Profile } from "../packages/core/src/types.ts";

const mk = (axes: Partial<NonNullable<Profile["core"]>["axes"]>): Profile => {
  const p = structuredClone(PRESETS[0].profile);
  p.personality.notes = "";
  p.core = { axes: { bright: 0, warm: 0, lead: 0, steady: 0, ...axes }, type: "", want: "", flaw: "", gap: "", lines: [], voiceDesc: "", voicePrompt: "" };
  return p;
};
const KIDS: Array<[string, Profile]> = [
  ["ふつう", mk({})],
  ["暗すぎる", mk({ bright: -3 })],
  ["明るすぎる", mk({ bright: 3 })],
  ["揺れすぎる", mk({ steady: -3 })],
  ["落ち着きすぎ", mk({ steady: 3 })],
];
const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 15, h - 9, m)); // 日本時間
const mood = (i: Inner) => (describeInner(i).split("いまの振る舞い：")[1] ?? "（とくになし）").slice(0, 34);

console.log("■ 1) 同じ1日を、性格だけ変えて流す（気分のよさ：-100〜100）");
console.log("　朝8時に起きる → 10時に嫌なこと（ふつうの人で -25）→ 15時に良いこと（+20）→ 夜");
console.log("性格 | 平常値 | 8時 | 10時 嫌なこと直後 | 12時 | 15時 良いこと直後 | 18時 | 22時 | 嫌なこと直後の振る舞い");
for (const [name, p] of KIDS) {
  const t = temperamentOf(p);
  let i = DEFAULT_INNER();
  i.mind.valence = t.baseValence; i.mind.arousal = t.baseArousal; i.body.energy = 70; i.updatedAt = at(8).toISOString();
  const hit = (d: number) => { i.mind.valence = Math.max(-100, Math.min(100, Math.round(i.mind.valence + d * t.reactivity))); };
  const v: Record<string, number> = { "8": i.mind.valence };
  i = tickBody(i, at(10), {}, t); hit(-25); v["10"] = i.mind.valence; const after = mood(i);
  i = tickBody(i, at(12), {}, t); v["12"] = i.mind.valence;
  i = tickBody(i, at(15), {}, t); hit(20); v["15"] = i.mind.valence;
  i = tickBody(i, at(18), {}, t); v["18"] = i.mind.valence;
  i = tickBody(i, at(22), {}, t); v["22"] = i.mind.valence;
  console.log(`${name} | ${t.baseValence} | ${v["8"]} | ${v["10"]} | ${v["12"]} | ${v["15"]} | ${v["18"]} | ${v["22"]} | ${after}`);
}

console.log("\n■ 2) 自分から話しかけたくなる確率（30分ごとの1回あたり。昼、3時間ひとり、話したいことが1つある）");
for (const [name, axes] of [["合わせすぎる", { lead: -3 }], ["ふつう", {}], ["引っぱりすぎる", { lead: 3 }], ["冷たすぎる", { warm: -3 }], ["やさしすぎる", { warm: 3 }]] as const) {
  const t = temperamentOf(mk(axes));
  let i = DEFAULT_INNER(); i.body.social = 30; i.updatedAt = at(10).toISOString();
  i = tickBody(i, at(13), {}, t);
  const urge = talkUrge({ social: i.body.social, valence: i.mind.valence, toTell: 1, lastTalkAt: new Date(Date.now() - 3 * 3600e3).toISOString(), hour: 13, initiative: t.initiative });
  console.log(`${name} | 人恋しさ ${i.body.social} | 話しかけたくなる確率 ${Math.round(urge * 100)}%`);
}

console.log("\n■ 3) 同じ出来事を、性格だけ変えて受け止めさせる（受け止めの LLM を3回ずつ呼んだ平均）");
const EVENTS = [["相手が「昇進が決まった」と、うれしそうに話してくれた", true], ["相手に「今は話しかけないで」と、きつく言われた", true]] as const;
for (const [happened] of EVENTS) {
  console.log(`出来事：${happened}`);
  for (const [name, p] of KIDS) {
    const t = temperamentOf(p);
    const runs = await Promise.all([0, 1, 2].map(async () => {
      const i = DEFAULT_INNER(); i.mind.valence = t.baseValence; i.mind.arousal = t.baseArousal; i.relation = { trust: 50, closeness: 50, comfort: 50 };
      const r = await appraise({ name: "ハル", profile: p, soul: SOULS.haru, inner: i, happened: `窓（本体）で相手と話した。${happened}`, withUser: true });
      return r ? { dv: r.inner.mind.valence - t.baseValence, label: r.label, why: r.why } : undefined;
    }));
    const ok = runs.filter((r): r is NonNullable<typeof r> => !!r);
    const avg = Math.round(ok.reduce((s, r) => s + r.dv, 0) / Math.max(1, ok.length));
    console.log(`  ${name} | 気分の変化 ${avg > 0 ? "+" : ""}${avg}（${t.baseValence} → ${t.baseValence + avg}）| ${ok.map((r) => r.label).join("／")} | ${ok[0]?.why.slice(0, 60)}`);
  }
}
