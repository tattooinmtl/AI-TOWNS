// GET /api/health — reports which of the 5 AI Mayor providers have keys configured (booleans + default models, never keys).
const PROVIDERS = ['MINIMAX', 'NVIDIA', 'REFLECTION', 'AMD', 'COARENA'] as const;

const DEFAULT_MODELS: Record<(typeof PROVIDERS)[number], string> = {
  MINIMAX: 'MiniMax-M3.1-Flash',
  NVIDIA: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  REFLECTION: 'Beam-1.0-501B-A23B',
  AMD: 'amd/Instella-3B-Instruct',
  COARENA: 'coarena-auto',
};

function hasRealKey(val: string | undefined): boolean {
  return Boolean(val && val.trim() && val.trim() !== 'PENDING_SYNC');
}

export function GET(): Response {
  const configured = Object.fromEntries(
    PROVIDERS.map((p) => [p.toLowerCase(), hasRealKey(process.env[`${p}_API_KEY`])]),
  );
  const models = Object.fromEntries(
    PROVIDERS.map((p) => [p.toLowerCase(), process.env[`${p}_MODEL`] || DEFAULT_MODELS[p]]),
  );
  return Response.json({ ok: true, configured, models });
}
