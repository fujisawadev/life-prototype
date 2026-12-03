import { getSettings, setSetting, type Settings } from "@cp/core";

export async function PUT(req: Request) {
  const patch = (await req.json()) as Partial<Settings>;
  for (const [k, v] of Object.entries(patch)) {
    await setSetting(k as keyof Settings, v as never);
  }
  return Response.json(await getSettings());
}
