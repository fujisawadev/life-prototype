import type { Character, Profile, Settings } from "@cp/core";

export type { Character, Profile, Settings };

export type AppState = {
  characters: Character[];
  settings: Settings;
  user: { login: string; name: string; call_name: string };
  devices: Array<{ id: string; character_id: string | null; activation_code: string | null; activated_at: string | null; last_seen_at: string | null; online: boolean; pending_command: string | null; fw_version: string | null; fw_board: string | null }>;
  presets: Array<{ id: string; label: string; tagline: string; profile: Profile }>;
  voices: Array<{ name: string; label: string; styles: string[]; provider: "soniox" | "azure" | "elevenlabs" | "fish"; available: boolean }>;
  voiceWs: string;
  voiceTicket: string;
};

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.json !== undefined ? { "Content-Type": "application/json" } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      msg = ((await res.json()) as { message?: string }).message ?? msg;
    } catch {
      /* noop */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const voiceWsUrl = (fromState?: string) =>
  fromState || process.env.NEXT_PUBLIC_VOICE_WS || "ws://localhost:8787/browser";

/** 声の試聴。Azure がなければブラウザの読み上げで代わりに鳴らす */
export async function previewVoice(voice: Profile["voice"], text: string) {
  const res = await fetch("/api/voice-preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice, text }),
  });
  if (res.status === 200) {
    const blob = await res.blob();
    const audio = new Audio(URL.createObjectURL(blob));
    await audio.play();
    return "azure";
  }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ja-JP";
  u.rate = 1 + voice.rate / 100;
  u.pitch = 1 + voice.pitch / 50;
  speechSynthesis.speak(u);
  return "browser";
}
