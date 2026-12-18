import { q } from "./db";

/**
 * 相手：その子から見た「ほかの誰か」。持ち主も、町の住人も、同じ形で扱う（2026-12-15）。
 *
 * ねらい：
 * - いままでは、相手は持ち主1人だけで、関係の数字も1組しかなかった。住人どうしが関わるには、相手ごとに持つ必要がある。
 * - 相手ごとに「見立て」を持つ。その相手をどう読んだか、というその子の解釈。事実ではなく、外れることがあり、相手の反応で書き換わる。
 *   その子が何かする → 相手の反応が返る → その子が解釈する → 相手への見方が変わる → 次の振る舞いが変わる、の回路の置き場所。
 *
 * 決まり：
 * - 振る舞いの型（からかう、頼む、誘う など）は、その子に先に渡さない。その子は自由に話し、会話のあとの受け止めが、見立てを残す。
 * - 「反応が悪かったら、やめる」のような規則は置かない。見立てを読んで、どうするかは、その子が決める。
 */

export type OtherRef = { kind: "user" | "character"; id: string };
export type Relation = { trust: number; closeness: number; comfort: number };
export type View = { id: number; text: string; at: string };

export const DEFAULT_RELATION = (): Relation => ({ trust: 25, closeness: 15, comfort: 25 });
/** 見立ては、相手ごとに、この数まで。増えたら古いものから消える */
const MAX_VIEWS = 6;

/** その子の持ち主（いなければ undefined。町の住人には、持ち主がいない） */
export async function ownerRef(characterId: string): Promise<OtherRef | undefined> {
  const rows = await q<{ owner_id: number | null }>(`select owner_id from characters where id = $1`, [characterId]);
  const id = rows[0]?.owner_id;
  return id == null ? undefined : { kind: "user", id: String(id) };
}

type Row = { relation: Relation; views: View[] };

export async function loadOther(characterId: string, other: OtherRef): Promise<Row> {
  const rows = await q<Row>(`select relation, views from others where character_id = $1 and other_kind = $2 and other_id = $3`, [characterId, other.kind, other.id]);
  if (rows[0]) return { relation: rows[0].relation, views: rows[0].views ?? [] };
  // はじめて：持ち主との関係は、これまで内側の状態に持っていた数字を引き継ぐ
  let relation = DEFAULT_RELATION();
  if (other.kind === "user") {
    const old = await q<{ r: Relation | null }>(`select state->'inner'->'relation' as r from characters where id = $1`, [characterId]);
    if (old[0]?.r) relation = old[0].r;
  }
  await q(
    `insert into others (character_id, other_kind, other_id, relation) values ($1, $2, $3, $4) on conflict (character_id, other_kind, other_id) do nothing`,
    [characterId, other.kind, other.id, JSON.stringify(relation)],
  );
  return { relation, views: [] };
}

export async function saveRelation(characterId: string, other: OtherRef, relation: Relation): Promise<void> {
  await loadOther(characterId, other);
  await q(`update others set relation = $4, updated_at = now() where character_id = $1 and other_kind = $2 and other_id = $3`, [
    characterId,
    other.kind,
    other.id,
    JSON.stringify(relation),
  ]);
}

/** 見立てを書き換える。足す文と、外す番号。変わったものを返す */
export async function updateViews(characterId: string, other: OtherRef, change: { add?: string[]; drop?: number[] }): Promise<{ added: string[]; dropped: string[] }> {
  const cur = (await loadOther(characterId, other)).views;
  const drop = new Set(change.drop ?? []);
  const dropped = cur.filter((v) => drop.has(v.id)).map((v) => v.text);
  let next = cur.filter((v) => !drop.has(v.id));
  let nextId = Math.max(0, ...cur.map((v) => v.id)) + 1;
  const added: string[] = [];
  for (const t of (change.add ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 2)) {
    if (next.some((v) => v.text === t)) continue;
    next.push({ id: nextId++, text: t.slice(0, 120), at: new Date().toISOString() });
    added.push(t);
  }
  next = next.slice(-MAX_VIEWS);
  if (!added.length && !dropped.length) return { added, dropped };
  await q(`update others set views = $4, updated_at = now() where character_id = $1 and other_kind = $2 and other_id = $3`, [
    characterId,
    other.kind,
    other.id,
    JSON.stringify(next),
  ]);
  return { added, dropped };
}

/** その子に渡す文。見立ては、その子自身の解釈として渡す */
export function describeViews(views: View[], numbered = false): string {
  if (!views.length) return "";
  return `相手という人についての、あなたの見立て（あなたがそう読んでいる、というだけ。外れているかもしれない。相手の反応を見て、変わってよい）：\n${views
    .map((v) => `- ${numbered ? `(${v.id}) ` : ""}${v.text}`)
    .join("\n")}`;
}
