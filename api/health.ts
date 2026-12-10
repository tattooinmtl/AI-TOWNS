// GET /api/health — reports which providers have keys configured (booleans only, never values).
const PROVIDERS = ['MINIMAX', 'COARENA', 'NVIDIA', 'AGNES', 'REFLECTION'] as const;

export function GET(): Response {
  const configured = Object.fromEntries(
    PROVIDERS.map((p) => [p.toLowerCase(), Boolean(process.env[`${p}_API_KEY`])]),
  );
  return Response.json({ ok: true, configured });
}
