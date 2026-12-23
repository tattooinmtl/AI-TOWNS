# AI Towns — Specifications & Decisions

## Problem Statement
A browser-based 3D multi-town simulation where 5 AI Mayors (each powered by a distinct AI provider: **MiniMax.io**, **NVIDIA**, **Reflection.ai**, **AMD AI**, and **CoArena.ai**) govern 5 neighboring towns on a shared map across a **100-year historical horizon**, managing survival needs (eating, sleeping, health, hygiene), directing scripted worker NPCs, trading unique town resources at weekly central council summits, expanding housing (including cross-border territorial encroachment & disputes), and waging wars until **only 1 town remains** or **100 years elapse**—concluding with an interactive card-based chronicle recap.

## Architecture & Security (v0.4.0)
- **Zero Public Server API Keys (`api/llm.ts`, `api/health.ts`)**:
  - Global environment provider API keys are completely disabled so public website visitors can never spend server credits.
  - Guests play for free using the built-in Strategic AI Doctrines; `POST /api/llm` strictly requires a signed `HttpOnly` user session (`401 Unauthorized` otherwise) and only decrypts that logged-in user's own SQL-stored key.
- **SQL User Accounts, AES-256-GCM Key Vault & Past Simulations Profile (`server/db.ts`, `server/crypto.ts`, `api/auth.ts`, `api/keys.ts`, `api/simulations.ts`, `migrations/001_init_accounts_keys_simulations.sql`)**:
  - Dual-driver SQL layer supporting **Neon Serverless PostgreSQL** (`@neondatabase/serverless` via `DATABASE_URL` / `POSTGRES_URL`) in production and Node's built-in `node:sqlite` locally.
  - Passwords hashed with `scrypt` + random 16-byte salt; personal provider API keys encrypted at rest with **AES-256-GCM** (`APP_ENCRYPTION_SECRET`) and surfaced to the owner only as masked hints (`sk-••••9876`).
  - Completed 100-year or last-town-standing simulations are saved to `simulation_runs` in SQL so users can browse their profile history and re-open any past run's full interactive card-based recap.
- **Remade Procedural 3D Models & 5-Town Pentagon World (`src/models.ts`, `src/town.ts`)**:
  - 5 house styles (`cottage`, `timber`, `stone`, `loft`, `manor`), cookhouse hearths, growing farm plots, forage groves, wash stations + waste piles, barracks, territory dispute markers, 5 unique resource facilities, articulated characters with tools/weapons, and the Central Council Rotunda.
