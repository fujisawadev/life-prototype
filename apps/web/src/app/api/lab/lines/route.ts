import { generateCoreExtras, type Profile } from "@cp/core";
import { withUser } from "@/lib/auth";

/** キャラの芯から、台詞の見本と、性格に合う声の説明を作る */
export const POST = withUser(async (_userId, req: Request) => {
  const { profile } = (await req.json()) as { profile: Profile };
  if (!profile.core) return Response.json({ message: "芯がありません" }, { status: 400 });
  return Response.json(await generateCoreExtras(profile));
});
