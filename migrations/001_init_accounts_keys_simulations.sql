-- migrations/001_init_accounts_keys_simulations.sql
-- PostgreSQL schema for AI Towns user accounts, AES-256-GCM encrypted API keys, and past simulation chronicles.

CREATE TABLE IF NOT EXISTS users (
    id              BIGSERIAL PRIMARY KEY,
    username        VARCHAR(40) NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS user_api_keys (
    user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider        VARCHAR(20) NOT NULL CHECK (provider IN ('minimax', 'nvidia', 'reflection', 'amd', 'coarena')),
    encrypted_key   TEXT NOT NULL,
    key_hint        VARCHAR(24) NOT NULL,
    preferred_model VARCHAR(120) NOT NULL DEFAULT '',
    base_url        VARCHAR(255) NOT NULL DEFAULT '',
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_user_api_keys_user_id ON user_api_keys (user_id);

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
);

CREATE INDEX IF NOT EXISTS idx_simulation_runs_user_created ON simulation_runs (user_id, created_at DESC);
