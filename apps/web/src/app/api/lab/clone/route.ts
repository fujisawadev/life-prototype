import { withUser } from "@/lib/auth";
import { eleven, fail } from "@/lib/eleven";

/** 録音から声を作る。録音は ElevenLabs に送られる。本人の同意がある声だけを使うこと */
export const POST = withUser(async (_userId, req: Request) => {
  const form = await req.formData();
  const file = form.get("file");
  const name = String(form.get("name") ?? "").trim() || "録音から作った声";
  if (!(file instanceof File) || file.size === 0) return Response.json({ message: "録音のファイルがありません" }, { status: 400 });
  if (file.size > 20 * 1024 * 1024) return Response.json({ message: "ファイルが大きすぎます（20MB まで）" }, { status: 400 });
  const out = new FormData();
  out.set("name", name);
  out.append("files", file, file.name || "voice.mp3");
  if (form.get("denoise") === "1") out.set("remove_background_noise", "true");
  const res = await eleven("/v1/voices/add", { method: "POST", body: out });
  if (!res.ok) return fail(res);
  const j = (await res.json()) as { voice_id: string };
  return Response.json({ name: `el:${j.voice_id}` });
});
