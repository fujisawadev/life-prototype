import { draftReply, q, type Profile } from "@cp/core";
import { withUser } from "@/lib/auth";

/** 保存していない下書きのキャラで、返事を1つ書く */
export const POST = withUser(async (userId, req: Request) => {
  const { profile, messages } = (await req.json()) as { profile: Profile; messages: Array<{ role: "user" | "assistant"; text: string }> };
  const u = await q<{ name: string; call_name: string }>(`select name, call_name from app_user where id = $1`, [userId]);
  const speech = await draftReply(profile, u[0]?.call_name || u[0]?.name || "", messages.slice(-12));
  return Response.json({ speech });
});
