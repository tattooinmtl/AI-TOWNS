// POST /api/llm — OpenAI-compatible chat relay for the 5 Town Mayor AI providers:
// minimax.io (MINIMAX), nvidia (NVIDIA), reflection.ai (REFLECTION), amd ai (AMD), coarena.ai (COARENA).
// Keys are read from env (or optional user-supplied session key header) and never echoed back.
// Body: { messages: [{role, content}], provider?, model?, strictProvider?, apiKey?, baseUrl?, max_tokens?, temperature? }

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const PROVIDERS = ['MINIMAX', 'NVIDIA', 'REFLECTION', 'AMD', 'COARENA'] as const;
type ProviderName = (typeof PROVIDERS)[number];

const DEFAULT_BASE: Record<ProviderName, string> = {
  MINIMAX: 'https://api.minimax.io/v1',
  NVIDIA: 'https://integrate.api.nvidia.com/v1',
  REFLECTION: 'https://api.reflection.ai/v1',
  AMD: 'https://api.amd.com/v1',
  COARENA: 'https://api.coarena.ai/v1',
};

const DEFAULT_MODEL: Record<ProviderName, string> = {
  MINIMAX: 'MiniMax-M3.1-Flash',
  NVIDIA: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  REFLECTION: 'Beam-1.0-501B-A23B',
  AMD: 'amd/Instella-3B-Instruct',
  COARENA: 'coarena-auto',
};

function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/?think>/gi, '')
    .replace(/thurght_error>\d+<\/thurght_error>/gi, '')
    .trim();
}

interface CallOverrides {
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

function cleanEnvKey(val: string | undefined): string {
  const t = val?.trim() ?? '';
  return t === 'PENDING_SYNC' ? '' : t;
}

async function callProvider(
  name: ProviderName,
  messages: ChatMessage[],
  maxTokens: number,
  temperature: number,
  signal: AbortSignal,
  overrides?: CallOverrides,
): Promise<{ text: string; modelUsed: string }> {
  const key = overrides?.apiKey?.trim() || cleanEnvKey(process.env[`${name}_API_KEY`]);
  if (!key) throw new Error('no key configured');
  const base = overrides?.baseUrl?.trim() || process.env[`${name}_BASE_URL`] || DEFAULT_BASE[name];
  if (!base) throw new Error('no base URL configured');
  const model = overrides?.model?.trim() || process.env[`${name}_MODEL`] || DEFAULT_MODEL[name];
  if (!model) throw new Error('no model configured');

  const res = await fetch(`${base.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature, stream: false }),
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('empty response');
  return { text: stripThinking(text), modelUsed: model };
}

export async function POST(request: Request): Promise<Response> {
  let body: {
    messages?: ChatMessage[];
    provider?: string;
    model?: string;
    strictProvider?: boolean;
    apiKey?: string;
    baseUrl?: string;
    max_tokens?: number;
    temperature?: number;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'invalid json body' }, { status: 400 });
  }

  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || !messages.every((m) => typeof m?.content === 'string')) {
    return Response.json({ error: 'messages: [{role, content}] required' }, { status: 400 });
  }
  const maxTokens = Math.min(Math.max(Number(body.max_tokens) || 180, 1), 600);
  const temperature = Math.min(Math.max(Number(body.temperature ?? 0.75), 0), 2);

  const requested = body.provider?.toUpperCase() as ProviderName | undefined;
  const validRequested = requested && PROVIDERS.includes(requested) ? requested : undefined;

  const order: ProviderName[] = validRequested
    ? body.strictProvider
      ? [validRequested]
      : [validRequested, ...PROVIDERS.filter((p) => p !== validRequested)]
    : [...PROVIDERS];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  const attempts: string[] = [];
  try {
    for (const name of order) {
      const isPrimary = name === validRequested;
      const hasKey = Boolean((isPrimary && body.apiKey?.trim()) || cleanEnvKey(process.env[`${name}_API_KEY`]));
      if (!hasKey) {
        attempts.push(`${name.toLowerCase()}: missing API key`);
        continue;
      }
      try {
        const { text, modelUsed } = await callProvider(
          name,
          messages,
          maxTokens,
          temperature,
          controller.signal,
          isPrimary ? { model: body.model, apiKey: body.apiKey, baseUrl: body.baseUrl } : undefined,
        );
        return Response.json({ text, provider: name.toLowerCase(), model: modelUsed });
      } catch (e) {
        attempts.push(`${name.toLowerCase()}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return Response.json({ error: 'no provider available', attempts }, { status: 503 });
  } finally {
    clearTimeout(timer);
  }
}
