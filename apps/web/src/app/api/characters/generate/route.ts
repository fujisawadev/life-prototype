import { generateProfile } from "@cp/core";

/** 言葉からキャラの設定を作る（保存はしない。確かめてから /api/characters で保存する） */
export async function POST(req: Request) {
  const { description } = (await req.json()) as { description?: string };
  if (!description?.trim()) return Response.json({ message: "どんな子にしたいかを書いてください" }, { status: 400 });
  try {
    return Response.json(await generateProfile(description.slice(0, 600)));
  } catch (e) {
    return Response.json({ message: e instanceof Error ? e.message : "作れませんでした" }, { status: 500 });
  }
}
