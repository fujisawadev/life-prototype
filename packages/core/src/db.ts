import pg from "pg";
import { PRESETS } from "./presets";
import { WORLDS } from "./worlds";
import { coreFromLegacy } from "./coreOf";

let pool: pg.Pool | undefined;
let ready: Promise<void> | undefined;

export function pool_(): pg.Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL が設定されていません");
    pool = new pg.Pool({
      connectionString: url,
      ssl: process.env.PGSSL === "1" ? { rejectUnauthorized: false } : undefined,
      max: 5,
    });
  }
  return pool;
}

const SCHEMA = `
-- web と voice が同時に起動しても、テーブル作成が競合しないようにする。
select pg_advisory_xact_lock(hashtext('sotto.schema'));
create table if not exists app_user (
  id int primary key,
  name text not null default 'あなた',
  call_name text not null default '',
  created_at timestamptz default now()
);
create table if not exists characters (
  id text primary key,
  name text not null,
  preset text,
  profile jsonb not null,
  state jsonb not null default '{}',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists devices (
  id text primary key,
  character_id text references characters(id),
  activation_code text,
  activated_at timestamptz,
  last_seen_at timestamptz,
  info jsonb not null default '{}'
);
create table if not exists settings (
  key text primary key,
  value jsonb not null
);
create table if not exists sessions (
  id serial primary key,
  character_id text references characters(id),
  source text not null,
  started_at timestamptz default now(),
  ended_at timestamptz,
  summarized boolean not null default false
);
create table if not exists turns (
  id serial primary key,
  session_id int references sessions(id) on delete cascade,
  role text not null,
  text text not null,
  metrics jsonb,
  created_at timestamptz default now()
);
create table if not exists memories (
  id serial primary key,
  character_id text references characters(id),
  kind text not null,
  text text not null,
  session_id int,
  created_at timestamptz default now(),
  deleted_at timestamptz
);
create table if not exists worlds (
  id text primary key,
  name text not null,
  setting jsonb not null,
  time_offset_minutes int not null default 0,
  created_at timestamptz default now()
);
alter table characters add column if not exists world_id text references worlds(id);
alter table sessions add column if not exists delivered_at timestamptz;
alter table devices add column if not exists online boolean not null default false;
alter table devices add column if not exists pending_command text;
create table if not exists life_events (
  id serial primary key,
  world_id text references worlds(id),
  character_id text references characters(id),
  world_time timestamptz not null,
  kind text not null,
  text text not null,
  data jsonb,
  created_at timestamptz default now()
);
-- ログインと複数ユーザー（2026-12-10）。キャラは持ち主（owner_id）のもの。持ち主のいないキャラ（ひな形の初期データ）は起こさない
alter table app_user add column if not exists login text unique;
alter table app_user add column if not exists password_hash text;
alter table app_user add column if not exists active_character_id text;
alter table characters add column if not exists owner_id int references app_user(id);
create index if not exists life_events_char_time on life_events (character_id, world_time desc);
create table if not exists inner_history (
  id serial primary key,
  character_id text references characters(id),
  at timestamptz default now(),
  snapshot jsonb not null,
  cause text not null
);
create table if not exists notes (
  id serial primary key,
  character_id text references characters(id),
  kind text not null,
  title text not null,
  body text not null default '',
  status text not null default 'open',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
-- 相手からの頼まれごと（会話の記録係が拾う）。remind＝時刻に知らせる、research＝調べて伝える
create table if not exists requests (
  id serial primary key,
  character_id text references characters(id),
  kind text not null,
  what text not null,
  due_at timestamptz,
  status text not null default 'open',
  session_id int,
  result text,
  created_at timestamptz default now(),
  done_at timestamptz
);
-- 気がかり（2026-12-14）。出来事から生まれ、済んだら消える。source は出どころ（誰から聞いたか）
create table if not exists concerns (
  id serial primary key,
  character_id text references characters(id),
  about text not null,
  text text not null,
  origin text not null default '',
  source text not null default 'self',
  need text not null default 'connect',
  weight int not null default 2,
  ripe_at timestamptz,
  status text not null default 'open',
  outcome text,
  session_id int,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  settled_at timestamptz
);
create index if not exists concerns_char_open on concerns (character_id, status);
-- 相手（2026-12-15）。その子から見た「ほかの誰か」。持ち主（user）も、町の住人（character）も同じ形。関係の数字と、見立てを、相手ごとに持つ
create table if not exists others (
  id serial primary key,
  character_id text references characters(id),
  other_kind text not null,
  other_id text not null,
  relation jsonb not null,
  views jsonb not null default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (character_id, other_kind, other_id)
);
-- その子の部屋にある物（2026-12-14）。物が「できること」を出し、やりかけは state と progress に残る
create table if not exists things (
  id serial primary key,
  character_id text references characters(id),
  name text not null,
  about text not null default '',
  affords jsonb not null default '[]',
  hard real not null default 0.4,
  state text not null default '',
  progress int not null default 0,
  status text not null default 'here',
  used_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
-- 町（2026-12-15。試験中。SOTTO_TOWN=on のときだけ使う）。場所と、住人どうしの会話の記録
create table if not exists places (
  id text primary key,
  world_id text,
  name text not null,
  about text not null default '',
  home_of text references characters(id)
);
create table if not exists encounters (
  id serial primary key,
  place_id text,
  a text references characters(id),
  b text references characters(id),
  turns jsonb not null default '[]',
  created_at timestamptz default now()
);
-- 場所に置かれた物（誰の物でもない。character_id は null）
alter table things add column if not exists place_id text;
alter table things add column if not exists done_at timestamptz;
alter table things add column if not exists measures jsonb;
alter table others add column if not exists facts jsonb not null default '[]';
alter table others add column if not exists talks jsonb not null default '[]';
-- 体に残る、くり返しの記憶（2026-12-18）。その子が、何を何回やったか（上達）と、最近どれだけくり返したか（慣れ）。
-- 世界は覚えない。覚えているのは、やった本人の体
create table if not exists practice (
  character_id text not null,
  key text not null,
  n real not null default 0,
  recent real not null default 0,
  last_at timestamptz,
  primary key (character_id, key)
);
`;

export const DEFAULT_SETTINGS: Settings = {
  model: "claude-haiku-5-5",
  safetyMode: false,
  activeCharacterId: "haru",
  nameCall: "sometimes",
  openingFromMemory: true,
  dailyMinutesLimit: 60,
  addresseeCheck: true,
};

export type Settings = {
  model: "claude-haiku-5-5" | "claude-sonnet-5-5";
  safetyMode: boolean;
  activeCharacterId: string;
  nameCall: "often" | "sometimes" | "rarely";
  openingFromMemory: boolean;
  dailyMinutesLimit: number;
  /** 聞き取った文が自分への話しかけかを確かめ、違えば返事をしない（テレビ対策） */
  addresseeCheck: boolean;
  /** voice が起動時に書く、配っている最新のファーム（{ ボード: 版 }） */
  firmwareLatest?: Record<string, string>;
};

async function init(): Promise<void> {
  const p = pool_();
  await p.query(SCHEMA);
  await p.query(`insert into app_user (id) values (1) on conflict do nothing`);
  for (const preset of PRESETS) {
    await p.query(
      `insert into characters (id, name, preset, profile) values ($1, $2, $3, $4) on conflict do nothing`,
      [preset.id, preset.profile.identity.name, preset.id, JSON.stringify(preset.profile)],
    );
  }
  for (const w of WORLDS) {
    await p.query(`insert into worlds (id, name, setting) values ($1, $2, $3) on conflict do nothing`, [
      w.id,
      w.name,
      JSON.stringify(w.setting),
    ]);
    for (const cid of w.residents) {
      await p.query(`update characters set world_id = $2 where id = $1 and (world_id is null or world_id = 'hidamari')`, [cid, w.id]);
    }
  }
  // 架空の世界（ひだまりの丘）でつくった暮らしは、現実同期の設計と矛盾するので消す
  await p.query(`delete from life_events where world_id = 'hidamari'`);
  await p.query(`update characters set state = state - 'doing' - 'mood' - 'lifeUntil' where state ? 'lifeUntil' and not (state ? 'heartbeatAt')`);
  await p.query(`delete from worlds where id = 'hidamari' and not exists (select 1 from characters where world_id = 'hidamari')`);
  // ログイン導入前に話していたキャラは、最初のユーザー（id=1）のものにする。id=1 は最初に登録した人が引き継ぐ
  await p.query(
    `update characters set owner_id = 1 where owner_id is null and exists (select 1 from sessions s where s.character_id = characters.id)`,
  );
  // 性格は芯だけで決める（2026-12-18）。芯のない子に、旧つまみから芯を持たせる（何度実行しても同じ）
  const noCore = await p.query(`select id, profile from characters where profile->'core' is null`);
  for (const r of noCore.rows) {
    await p.query(`update characters set profile = jsonb_set(profile, '{core}', $2::jsonb) where id = $1 and profile->'core' is null`, [r.id, JSON.stringify(coreFromLegacy(r.profile))]);
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await p.query(`insert into settings (key, value) values ($1, $2) on conflict do nothing`, [
      key,
      JSON.stringify(value),
    ]);
  }
}

export function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = init().catch((e) => {
      ready = undefined;
      throw e;
    });
  }
  return ready;
}

/**
 * 時計のずれ（ミリ秒）。暮らしの試験（scripts/life-sim.mts）で日を進めるためだけに使う。
 * ふだんは 0 で、何も変わらない。
 */
let clockOffsetMs = 0;
export function setClockOffset(ms: number): void {
  clockOffsetMs = ms;
}

export async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  if (clockOffsetMs) sql = sql.replace(/\bnow\(\)/g, `(now() + interval '${Math.round(clockOffsetMs)} milliseconds')`);
  const r = await pool_().query(sql, params);
  return r.rows as T[];
}

export async function getSettings(): Promise<Settings> {
  const rows = await q<{ key: string; value: unknown }>(`select key, value from settings`);
  const s = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
  for (const r of rows) s[r.key] = r.value;
  // 返事のモデルは、環境変数で上書きできる（モデルの比較・切り替え用）
  if (process.env.SOTTO_REPLY_MODEL) s.model = process.env.SOTTO_REPLY_MODEL;
  return s as Settings;
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  await q(`insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = $2`, [
    key,
    JSON.stringify(value),
  ]);
}

/** キャラの持ち主（話し相手）の名前 */
export async function userOfCharacter(characterId: string): Promise<{ name: string; call_name: string }> {
  const rows = await q<{ name: string; call_name: string }>(
    `select u.name, u.call_name from app_user u join characters c on c.owner_id = u.id where c.id = $1`,
    [characterId],
  );
  return rows[0] ?? { name: "", call_name: "" };
}
