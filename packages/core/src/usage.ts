/** 試験用：LLM の利用量を数える（費用の見積もりのため）。本番の動きには関わらない */
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125],
  "claude-sonnet-5-5": [2, 10, 0.1, 2.5],
};
type U = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
const totals: Record<string, { calls: number; usd: number }> = {};

export function tally(what: string, model: string, u: U | undefined | null): void {
  const p = PRICES[Object.keys(PRICES).find((k) => model.startsWith(k)) ?? ""] ?? [0, 0, 0, 0];
  const usd = ((u?.input_tokens ?? 0) * p[0] + (u?.output_tokens ?? 0) * p[1] + (u?.cache_read_input_tokens ?? 0) * p[2] + (u?.cache_creation_input_tokens ?? 0) * p[3]) / 1e6;
  const t = (totals[what] ??= { calls: 0, usd: 0 });
  t.calls++;
  t.usd += usd;
}
export const usageTotals = () => structuredClone(totals);
