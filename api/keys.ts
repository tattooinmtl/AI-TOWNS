// GET & POST /api/keys — Manage the logged-in user's AES-256-GCM encrypted provider API keys in SQL.
// Keys are NEVER returned in plaintext to the browser; only masked hints (e.g. "sk-••••a91f") are returned.
import { encryptSecret, getSessionFromRequest, maskApiKey } from '../server/crypto';
import {
  deleteUserApiKey,
  listUserApiKeyMetadata,
  updateUserProviderPrefsOnly,
  upsertUserApiKey,
  type SupportedProvider,
} from '../server/db';

const VALID_PROVIDERS: SupportedProvider[] = ['minimax', 'nvidia', 'reflection', 'amd', 'coarena'];

function isValidProvider(p: string): p is SupportedProvider {
  return VALID_PROVIDERS.includes(p as SupportedProvider);
}

export async function GET(request: Request): Promise<Response> {
  const session = getSessionFromRequest(request);
  if (!session) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  const rows = await listUserApiKeyMetadata(session.userId);
  return Response.json({ ok: true, keys: rows });
}

export async function POST(request: Request): Promise<Response> {
  const session = getSessionFromRequest(request);
  if (!session) {
    return Response.json({ error: 'Sign in required to save encrypted API keys.' }, { status: 401 });
  }

  let body: {
    entries?: {
      provider: string;
      apiKey?: string;
      clearKey?: boolean;
      preferredModel?: string;
      baseUrl?: string;
    }[];
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!Array.isArray(body.entries)) {
    return Response.json({ error: 'entries array required' }, { status: 400 });
  }

  for (const item of body.entries) {
    const prov = (item.provider ?? '').toLowerCase();
    if (!isValidProvider(prov)) continue;

    if (item.clearKey) {
      await deleteUserApiKey(session.userId, prov);
      continue;
    }

    const rawKey = (item.apiKey ?? '').trim();
    const model = (item.preferredModel ?? '').trim().slice(0, 120);
    const baseUrl = (item.baseUrl ?? '').trim().slice(0, 255);

    if (rawKey.length > 0) {
      const encrypted = encryptSecret(rawKey);
      const hint = maskApiKey(rawKey);
      await upsertUserApiKey(session.userId, prov, encrypted, hint, model, baseUrl);
    } else if (model || baseUrl) {
      await updateUserProviderPrefsOnly(session.userId, prov, model, baseUrl);
    }
  }

  const updated = await listUserApiKeyMetadata(session.userId);
  return Response.json({ ok: true, keys: updated });
}
