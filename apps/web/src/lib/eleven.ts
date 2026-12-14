/** ElevenLabs の声づくりの API を呼ぶ（キャラの実験台用）。キーは ELEVENLABS_API_KEY */
const BASE = "https://api.elevenlabs.io";

export const elevenReady = () => !!process.env.ELEVENLABS_API_KEY;

export async function eleven(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${BASE}${path}`, {
    ...init,
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "", ...(init.headers ?? {}) },
    cache: "no-store",
  });
}

/** 失敗したときに、ElevenLabs の言い分をそのまま画面に返す */
export async function fail(res: Response): Promise<Response> {
  let message = `ElevenLabs ${res.status}`;
  try {
    const j = (await res.json()) as { detail?: { message?: string; status?: string } | string };
    message = typeof j.detail === "string" ? j.detail : (j.detail?.message ?? message);
  } catch {
    /* noop */
  }
  return Response.json({ message }, { status: 502 });
}
