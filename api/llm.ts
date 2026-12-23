// POST /api/llm — Authenticated Per-User OpenAI-compatible chat relay.
// SECURITY: ZERO global/public server API keys are used here!
// Only an authenticated logged-in user can call /api/llm, and it ONLY decrypts that user's own
// AES-256-GCM encrypted API key stored in SQL (`user_api_keys`).

import { decryptSecret, getSessionFromRequest } from '../server/crypto';
import { getUserEncryptedApiKey, type SupportedProvider } from '../server/db';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const PROVIDERS: SupportedProvider[] = ['minimax', 'nvidia', 'reflection', 'amd', 'coarena'];

const DEFAULT_BASE: Record<SupportedProvider, string> = {
  minimax: 'https://api.minimax.io/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  reflection: 'https://api.reflection.ai/v1',
  amd: 'https://api.amd.com/v1',
  coarena: 'https://api.coarena.ai/v1',
};

const DEFAULT_MODEL: Record<SupportedProvider, string> = {
  minimax: 'MiniMax-M3.1-Flash',
  nvidia: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  reflection: 'Beam-1.0-501B-A23B',
  amd: 'amd/Instella-3B-Instruct',
  coarena: 'coarena-auto',
};

function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/?think>/gi, '')
    .replace(/thurght_error>\d+<\/thurght_error>/gi, '')
    .trim();
}

export async function POST(request: Request): Promise<Response> {
  // 1. Require authenticated user session — public visitors cannot burn anyone's keys!
  const session = getSessionFromRequest(request);
  if (!session) {
    return Response.json(
      { error: 'Sign in required. Log in to use your personal SQL-stored AI provider keys.' },
      { status: 401 },
    );
  }

  let body: {
    messages?: ChatMessage[];
    provider?: string;
    model?: string;
    strictProvider?: boolean;
    baseUrl?: string;
    max_tokens?: number;
    temperature?: number;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || !messages.every((m) => typeof m?.content === 'string')) {
    return Response.json({ error: 'messages: [{role, content}] required' }, { status: 400 });
  }

  const maxTokens = Math.min(Math.max(Number(body.max_tokens) || 180, 1), 600);
  const temperature = Math.min(Math.max(Number(body.temperature ?? 0.75), 0), 2);

  const reqProv = body.provider?.toLowerCase() as SupportedProvider | undefined;
  const validRequested = reqProv && PROVIDERS.includes(reqProv) ? reqProv : undefined;

  const order: SupportedProvider[] = validRequested
    ? body.strictProvider
      ? [validRequested]
      : [validRequested, ...PROVIDERS.filter((p) => p !== validRequested)]
    : [...PROVIDERS];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  const attempts: string[] = [];

  try {
    for (const provider of order) {
      const row = await getUserEncryptedApiKey(session.userId, provider);
      if (!row) {
        attempts.push(`${provider}: no personal key saved in user vault`);
        continue;
      }

      let apiKey: string;
      try {
        apiKey = decryptSecret(row.encrypted_key);
      } catch {
        attempts.push(`${provider}: key decryption failed (re-save key in profile)`);
        continue;
      }

      const isPrimary = provider === validRequested;
      const base =
        (isPrimary ? body.baseUrl?.trim() : '') ||
        row.base_url?.trim() ||
        DEFAULT_BASE[provider];
      const model =
        (isPrimary ? body.model?.trim() : '') ||
        row.preferred_model?.trim() ||
        DEFAULT_MODEL[provider];

      try {
        const res = await fetch(`${base.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages,
            max_tokens: maxTokens,
            temperature,
            stream: false,
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        }
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const text = data?.choices?.[0]?.message?.content;
        if (typeof text !== 'string' || !text.trim()) {
          throw new Error('Empty response from provider');
        }
        return Response.json({
          text: stripThinking(text),
          provider,
          model,
        });
      } catch (err) {
        attempts.push(`${provider}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return Response.json({ error: 'No personal provider key available', attempts }, { status: 503 });
  } finally {
    clearTimeout(timer);
  }
}
