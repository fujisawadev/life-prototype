import type { Profile } from "./types";

type Core = NonNullable<Profile["core"]>;

/**
 * 性格は「芯」（4つの軸・型・こだわり）だけで決める（2026-12-18）。
 * 芯ができる前に作った子は、旧つまみ（やさしさ・ひっぱり度。1〜5）しか持っていないので、そこから芯の初めの値を作る。
 * 旧つまみ 3（ふつう）が軸 0。明るさ・落ち着きに当たる旧つまみは無いので 0。
 */
export function coreFromLegacy(p: Profile): Core {
  const ax = (v: number | undefined) => Math.max(-2, Math.min(2, Math.round((v ?? 3) - 3)));
  return {
    axes: { bright: 0, warm: ax(p.personality?.warmth), lead: ax(p.personality?.lead), steady: 0 },
    type: "",
    want: "",
    flaw: "",
    gap: "",
    lines: [],
    voiceDesc: "",
    voicePrompt: "",
  };
}

/** 芯のない子に、芯を持たせる（すでにある子は、そのまま） */
export function ensureCore(p: Profile): Profile {
  return p.core ? p : { ...p, core: coreFromLegacy(p) };
}
