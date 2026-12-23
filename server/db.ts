import { neon } from '@neondatabase/serverless';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export type SupportedProvider = 'minimax' | 'nvidia' | 'reflection' | 'amd' | 'coarena';

export interface DbUserRow {
  id: number;
  username: string;
  password_hash: string;
  created_at: string;
}

export interface DbUserApiKeyMeta {
  provider: SupportedProvider;
  key_hint: string;
  preferred_model: string;
  base_url: string;
  updated_at: string;
}

export interface DbUserApiKeySecret extends DbUserApiKeyMeta {
  encrypted_key: string;
}

export interface DbSimRunSummary {
  id: number;
  title: string;
  end_reason: string;
  years_elapsed: number;
  weeks_elapsed: number;
  winner_town: string;
  winner_provider: string;
  surviving_count: number;
  wars_count: number;
  treaties_count: number;
  epilogue: string;
  created_at: string;
}

export interface DbSimRunFull extends DbSimRunSummary {
  chronicle_json: string;
}

export interface InsertSimRunInput {
  userId: number;
  title: string;
  endReason: string;
  yearsElapsed: number;
  weeksElapsed: number;
  winnerTown: string;
  winnerProvider: string;
  survivingCount: number;
  warsCount: number;
  treatiesCount: number;
  epilogue: string;
  chronicleJson: string;
}

interface SqliteStatementLike {
  run(...params: unknown[]): { lastInsertRowid: number | bigint; changes: number };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
}

function getPostgresUrl(): string | null {
  const url =
    process.env.DATABASE_URL_POOLED?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    '';
  return url.length > 0 ? url : null;
}

export function getSqlEngineInfo(): { engine: 'postgres' | 'sqlite'; persistentCloudSql: boolean } {
  const pg = getPostgresUrl();
  if (pg) return { engine: 'postgres', persistentCloudSql: true };
  return { engine: 'sqlite', persistentCloudSql: !process.env.VERCEL };
}

// Lazy singleton clients (safe at build time per vercel-storage guidelines)
let pgSchemaReady = false;
let sqliteDb: SqliteDatabaseLike | null = null;

async function getPgClient() {
  const url = getPostgresUrl();
  if (!url) throw new Error('DATABASE_URL not configured');
  const sql = neon(url);

  if (!pgSchemaReady) {
    await sql`
      CREATE TABLE IF NOT EXISTS users (
        id              BIGSERIAL PRIMARY KEY,
        username        VARCHAR(40) NOT NULL UNIQUE,
        password_hash   TEXT NOT NULL,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username))`;
    await sql`
      CREATE TABLE IF NOT EXISTS user_api_keys (
        user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider        VARCHAR(20) NOT NULL,
        encrypted_key   TEXT NOT NULL,
        key_hint        VARCHAR(24) NOT NULL,
        preferred_model VARCHAR(120) NOT NULL DEFAULT '',
        base_url        VARCHAR(255) NOT NULL DEFAULT '',
        updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, provider)
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_user_api_keys_user_id ON user_api_keys (user_id)`;
    await sql`
      CREATE TABLE IF NOT EXISTS simulation_runs (
        id              BIGSERIAL PRIMARY KEY,
        user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title           VARCHAR(160) NOT NULL,
        end_reason      VARCHAR(40) NOT NULL,
        years_elapsed   INTEGER NOT NULL,
        weeks_elapsed   INTEGER NOT NULL,
        winner_town     VARCHAR(80) NOT NULL,
        winner_provider VARCHAR(40) NOT NULL,
        surviving_count INTEGER NOT NULL,
        wars_count      INTEGER NOT NULL,
        treaties_count  INTEGER NOT NULL,
        epilogue        TEXT NOT NULL,
        chronicle_json  TEXT NOT NULL,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_simulation_runs_user_created ON simulation_runs (user_id, created_at DESC)`;
    pgSchemaReady = true;
  }

  return sql;
}

async function getSqliteClient(): Promise<SqliteDatabaseLike> {
  if (sqliteDb) return sqliteDb;

  if (process.env.VERCEL) {
    throw new Error(
      'DATABASE_URL is not configured. Vercel serverless functions cannot use node:sqlite; ' +
        'set DATABASE_URL (or POSTGRES_URL / DATABASE_URL_POOLED) in the Vercel project env to a Neon/Postgres connection string.',
    );
  }

  const sqliteMod = (await import('node:sqlite')) as unknown as {
    DatabaseSync: new (path: string) => SqliteDatabaseLike;
  };
  const dir = process.env.VERCEL ? '/tmp' : join(process.cwd(), '.data');
  mkdirSync(dir, { recursive: true });
  const dbPath = join(dir, 'ai-towns.sqlite');

  const db = new sqliteMod.DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      username        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash   TEXT NOT NULL,
      created_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_api_keys (
      user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider        TEXT NOT NULL,
      encrypted_key   TEXT NOT NULL,
      key_hint        TEXT NOT NULL,
      preferred_model TEXT NOT NULL DEFAULT '',
      base_url        TEXT NOT NULL DEFAULT '',
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, provider)
    );

    CREATE INDEX IF NOT EXISTS idx_user_api_keys_user_id ON user_api_keys (user_id);

    CREATE TABLE IF NOT EXISTS simulation_runs (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title           TEXT NOT NULL,
      end_reason      TEXT NOT NULL,
      years_elapsed   INTEGER NOT NULL,
      weeks_elapsed   INTEGER NOT NULL,
      winner_town     TEXT NOT NULL,
      winner_provider TEXT NOT NULL,
      surviving_count INTEGER NOT NULL,
      wars_count      INTEGER NOT NULL,
      treaties_count  INTEGER NOT NULL,
      epilogue        TEXT NOT NULL,
      chronicle_json  TEXT NOT NULL,
      created_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_simulation_runs_user_created ON simulation_runs (user_id, created_at DESC);
  `);

  sqliteDb = db;
  return db;
}

// ============================================================================
// Parameterized SQL Repository Operations (Explicit Columns, Zero SELECT *)
// ============================================================================

export async function findUserByUsername(username: string): Promise<DbUserRow | null> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    const rows = await sql`
      SELECT id, username, password_hash, created_at
      FROM users
      WHERE LOWER(username) = LOWER(${username})
      LIMIT 1
    `;
    if (!rows[0]) return null;
    return {
      id: Number(rows[0].id),
      username: String(rows[0].username),
      password_hash: String(rows[0].password_hash),
      created_at: String(rows[0].created_at),
    };
  }

  const db = await getSqliteClient();
  const row = db
    .prepare('SELECT id, username, password_hash, created_at FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1')
    .get(username);
  if (!row) return null;
  return {
    id: Number(row.id),
    username: String(row.username),
    password_hash: String(row.password_hash),
    created_at: String(row.created_at),
  };
}

export async function createUser(username: string, passwordHash: string): Promise<{ id: number; username: string }> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    const rows = await sql`
      INSERT INTO users (username, password_hash)
      VALUES (${username}, ${passwordHash})
      RETURNING id, username
    `;
    return { id: Number(rows[0].id), username: String(rows[0].username) };
  }

  const db = await getSqliteClient();
  const res = db
    .prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)')
    .run(username, passwordHash);
  return { id: Number(res.lastInsertRowid), username };
}

export async function listUserApiKeyMetadata(userId: number): Promise<DbUserApiKeyMeta[]> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    const rows = await sql`
      SELECT provider, key_hint, preferred_model, base_url, updated_at
      FROM user_api_keys
      WHERE user_id = ${userId}
      ORDER BY provider ASC
    `;
    return rows.map((r) => ({
      provider: r.provider as SupportedProvider,
      key_hint: String(r.key_hint),
      preferred_model: String(r.preferred_model),
      base_url: String(r.base_url),
      updated_at: String(r.updated_at),
    }));
  }

  const db = await getSqliteClient();
  const rows = db
    .prepare(
      'SELECT provider, key_hint, preferred_model, base_url, updated_at FROM user_api_keys WHERE user_id = ? ORDER BY provider ASC',
    )
    .all(userId);
  return rows.map((r) => ({
    provider: r.provider as SupportedProvider,
    key_hint: String(r.key_hint),
    preferred_model: String(r.preferred_model),
    base_url: String(r.base_url),
    updated_at: String(r.updated_at),
  }));
}

export async function getUserEncryptedApiKey(
  userId: number,
  provider: SupportedProvider,
): Promise<DbUserApiKeySecret | null> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    const rows = await sql`
      SELECT provider, encrypted_key, key_hint, preferred_model, base_url, updated_at
      FROM user_api_keys
      WHERE user_id = ${userId} AND provider = ${provider}
      LIMIT 1
    `;
    if (!rows[0]) return null;
    return {
      provider: rows[0].provider as SupportedProvider,
      encrypted_key: String(rows[0].encrypted_key),
      key_hint: String(rows[0].key_hint),
      preferred_model: String(rows[0].preferred_model),
      base_url: String(rows[0].base_url),
      updated_at: String(rows[0].updated_at),
    };
  }

  const db = await getSqliteClient();
  const row = db
    .prepare(
      'SELECT provider, encrypted_key, key_hint, preferred_model, base_url, updated_at FROM user_api_keys WHERE user_id = ? AND provider = ? LIMIT 1',
    )
    .get(userId, provider);
  if (!row) return null;
  return {
    provider: row.provider as SupportedProvider,
    encrypted_key: String(row.encrypted_key),
    key_hint: String(row.key_hint),
    preferred_model: String(row.preferred_model),
    base_url: String(row.base_url),
    updated_at: String(row.updated_at),
  };
}

export async function upsertUserApiKey(
  userId: number,
  provider: SupportedProvider,
  encryptedKey: string,
  keyHint: string,
  preferredModel: string,
  baseUrl: string,
): Promise<void> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    await sql`
      INSERT INTO user_api_keys (user_id, provider, encrypted_key, key_hint, preferred_model, base_url, updated_at)
      VALUES (${userId}, ${provider}, ${encryptedKey}, ${keyHint}, ${preferredModel}, ${baseUrl}, NOW())
      ON CONFLICT (user_id, provider)
      DO UPDATE SET
        encrypted_key = EXCLUDED.encrypted_key,
        key_hint = EXCLUDED.key_hint,
        preferred_model = EXCLUDED.preferred_model,
        base_url = EXCLUDED.base_url,
        updated_at = NOW()
    `;
    return;
  }

  const db = await getSqliteClient();
  db.prepare(
    `INSERT INTO user_api_keys (user_id, provider, encrypted_key, key_hint, preferred_model, base_url, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT (user_id, provider)
     DO UPDATE SET
       encrypted_key = excluded.encrypted_key,
       key_hint = excluded.key_hint,
       preferred_model = excluded.preferred_model,
       base_url = excluded.base_url,
       updated_at = datetime('now')`,
  ).run(userId, provider, encryptedKey, keyHint, preferredModel, baseUrl);
}

export async function updateUserProviderPrefsOnly(
  userId: number,
  provider: SupportedProvider,
  preferredModel: string,
  baseUrl: string,
): Promise<void> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    await sql`
      UPDATE user_api_keys
      SET preferred_model = ${preferredModel}, base_url = ${baseUrl}, updated_at = NOW()
      WHERE user_id = ${userId} AND provider = ${provider}
    `;
    return;
  }

  const db = await getSqliteClient();
  db.prepare(
    `UPDATE user_api_keys
     SET preferred_model = ?, base_url = ?, updated_at = datetime('now')
     WHERE user_id = ? AND provider = ?`,
  ).run(preferredModel, baseUrl, userId, provider);
}

export async function deleteUserApiKey(userId: number, provider: SupportedProvider): Promise<void> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    await sql`DELETE FROM user_api_keys WHERE user_id = ${userId} AND provider = ${provider}`;
    return;
  }

  const db = await getSqliteClient();
  db.prepare('DELETE FROM user_api_keys WHERE user_id = ? AND provider = ?').run(userId, provider);
}

export async function insertSimulationRun(input: InsertSimRunInput): Promise<number> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    const rows = await sql`
      INSERT INTO simulation_runs (
        user_id, title, end_reason, years_elapsed, weeks_elapsed,
        winner_town, winner_provider, surviving_count, wars_count, treaties_count,
        epilogue, chronicle_json
      )
      VALUES (
        ${input.userId}, ${input.title}, ${input.endReason}, ${input.yearsElapsed}, ${input.weeksElapsed},
        ${input.winnerTown}, ${input.winnerProvider}, ${input.survivingCount}, ${input.warsCount}, ${input.treatiesCount},
        ${input.epilogue}, ${input.chronicleJson}
      )
      RETURNING id
    `;
    return Number(rows[0].id);
  }

  const db = await getSqliteClient();
  const res = db
    .prepare(
      `INSERT INTO simulation_runs (
        user_id, title, end_reason, years_elapsed, weeks_elapsed,
        winner_town, winner_provider, surviving_count, wars_count, treaties_count,
        epilogue, chronicle_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.userId,
      input.title,
      input.endReason,
      input.yearsElapsed,
      input.weeksElapsed,
      input.winnerTown,
      input.winnerProvider,
      input.survivingCount,
      input.warsCount,
      input.treatiesCount,
      input.epilogue,
      input.chronicleJson,
    );
  return Number(res.lastInsertRowid);
}

export async function listUserSimulationRuns(userId: number, limit = 30): Promise<DbSimRunSummary[]> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    const rows = await sql`
      SELECT
        id, title, end_reason, years_elapsed, weeks_elapsed,
        winner_town, winner_provider, surviving_count, wars_count, treaties_count,
        epilogue, created_at
      FROM simulation_runs
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
      LIMIT ${limit}
    `;
    return rows.map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      end_reason: String(r.end_reason),
      years_elapsed: Number(r.years_elapsed),
      weeks_elapsed: Number(r.weeks_elapsed),
      winner_town: String(r.winner_town),
      winner_provider: String(r.winner_provider),
      surviving_count: Number(r.surviving_count),
      wars_count: Number(r.wars_count),
      treaties_count: Number(r.treaties_count),
      epilogue: String(r.epilogue),
      created_at: String(r.created_at),
    }));
  }

  const db = await getSqliteClient();
  const rows = db
    .prepare(
      `SELECT
        id, title, end_reason, years_elapsed, weeks_elapsed,
        winner_town, winner_provider, surviving_count, wars_count, treaties_count,
        epilogue, created_at
       FROM simulation_runs
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT ?`,
    )
    .all(userId, limit);

  return rows.map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    end_reason: String(r.end_reason),
    years_elapsed: Number(r.years_elapsed),
    weeks_elapsed: Number(r.weeks_elapsed),
    winner_town: String(r.winner_town),
    winner_provider: String(r.winner_provider),
    surviving_count: Number(r.surviving_count),
    wars_count: Number(r.wars_count),
    treaties_count: Number(r.treaties_count),
    epilogue: String(r.epilogue),
    created_at: String(r.created_at),
  }));
}

export async function getUserSimulationRunById(userId: number, runId: number): Promise<DbSimRunFull | null> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    const rows = await sql`
      SELECT
        id, title, end_reason, years_elapsed, weeks_elapsed,
        winner_town, winner_provider, surviving_count, wars_count, treaties_count,
        epilogue, chronicle_json, created_at
      FROM simulation_runs
      WHERE id = ${runId} AND user_id = ${userId}
      LIMIT 1
    `;
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: Number(r.id),
      title: String(r.title),
      end_reason: String(r.end_reason),
      years_elapsed: Number(r.years_elapsed),
      weeks_elapsed: Number(r.weeks_elapsed),
      winner_town: String(r.winner_town),
      winner_provider: String(r.winner_provider),
      surviving_count: Number(r.surviving_count),
      wars_count: Number(r.wars_count),
      treaties_count: Number(r.treaties_count),
      epilogue: String(r.epilogue),
      chronicle_json: String(r.chronicle_json),
      created_at: String(r.created_at),
    };
  }

  const db = await getSqliteClient();
  const r = db
    .prepare(
      `SELECT
        id, title, end_reason, years_elapsed, weeks_elapsed,
        winner_town, winner_provider, surviving_count, wars_count, treaties_count,
        epilogue, chronicle_json, created_at
       FROM simulation_runs
       WHERE id = ? AND user_id = ?
       LIMIT 1`,
    )
    .get(runId, userId);
  if (!r) return null;
  return {
    id: Number(r.id),
    title: String(r.title),
    end_reason: String(r.end_reason),
    years_elapsed: Number(r.years_elapsed),
    weeks_elapsed: Number(r.weeks_elapsed),
    winner_town: String(r.winner_town),
    winner_provider: String(r.winner_provider),
    surviving_count: Number(r.surviving_count),
    wars_count: Number(r.wars_count),
    treaties_count: Number(r.treaties_count),
    epilogue: String(r.epilogue),
    chronicle_json: String(r.chronicle_json),
    created_at: String(r.created_at),
  };
}

export async function deleteUserSimulationRun(userId: number, runId: number): Promise<void> {
  if (getPostgresUrl()) {
    const sql = await getPgClient();
    await sql`DELETE FROM simulation_runs WHERE id = ${runId} AND user_id = ${userId}`;
    return;
  }

  const db = await getSqliteClient();
  db.prepare('DELETE FROM simulation_runs WHERE id = ? AND user_id = ?').run(runId, userId);
}
