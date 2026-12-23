// GET /api/health — reports SQL storage engine status and current user session.
// ZERO global server LLM API keys are exposed or shared across public visitors.
import { getSessionFromRequest } from '../server/crypto';
import { getSqlEngineInfo, listUserApiKeyMetadata } from '../server/db';

const PROVIDERS = ['minimax', 'nvidia', 'reflection', 'amd', 'coarena'] as const;

// Report presence of required env vars by NAME only — never values or hints of values.
function envReadiness(): {
  hasDatabaseUrl: boolean;
  hasAppEncryptionSecret: boolean;
  runtime: 'vercel' | 'local';
  ready: boolean;
} {
  const hasDatabaseUrl = Boolean(
    process.env.DATABASE_URL_POOLED?.trim() ||
      process.env.DATABASE_URL?.trim() ||
      process.env.POSTGRES_URL?.trim(),
  );
  const secret = process.env.APP_ENCRYPTION_SECRET?.trim() ?? '';
  const hasAppEncryptionSecret = secret.length >= 16;
  const runtime: 'vercel' | 'local' = process.env.VERCEL ? 'vercel' : 'local';
  const ready = runtime === 'local' ? true : hasDatabaseUrl && hasAppEncryptionSecret;
  return { hasDatabaseUrl, hasAppEncryptionSecret, runtime, ready };
}

export async function GET(request: Request): Promise<Response> {
  const sqlInfo = getSqlEngineInfo();
  const env = envReadiness();
  const session = getSessionFromRequest(request);

  if (!session) {
    const emptyConfigured = Object.fromEntries(PROVIDERS.map((p) => [p, false]));
    return Response.json({
      ok: true,
      authenticated: false,
      user: null,
      sqlEngine: sqlInfo.engine,
      persistentCloudSql: sqlInfo.persistentCloudSql,
      env,
      configured: emptyConfigured,
      keyHints: {},
    });
  }

  const savedKeys = await listUserApiKeyMetadata(session.userId);
  const configured: Record<string, boolean> = Object.fromEntries(PROVIDERS.map((p) => [p, false]));
  const keyHints: Record<string, string> = {};
  const models: Record<string, string> = {};
  const baseUrls: Record<string, string> = {};

  for (const row of savedKeys) {
    configured[row.provider] = true;
    keyHints[row.provider] = row.key_hint;
    if (row.preferred_model) models[row.provider] = row.preferred_model;
    if (row.base_url) baseUrls[row.provider] = row.base_url;
  }

  return Response.json({
    ok: true,
    authenticated: true,
    user: session,
    sqlEngine: sqlInfo.engine,
    persistentCloudSql: sqlInfo.persistentCloudSql,
    env,
    configured,
    keyHints,
    models,
    baseUrls,
  });
}
