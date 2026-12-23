// GET, POST & DELETE /api/simulations — Save and load past simulation runs in the logged-in user's SQL Profile.
import { getSessionFromRequest } from '../server/crypto';
import {
  deleteUserSimulationRun,
  getUserSimulationRunById,
  insertSimulationRun,
  listUserSimulationRuns,
} from '../server/db';

export async function GET(request: Request): Promise<Response> {
  const session = getSessionFromRequest(request);
  if (!session) {
    return Response.json({ error: 'Sign in required to view simulation history.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const idParam = url.searchParams.get('id');
  if (idParam) {
    const runId = Number(idParam);
    if (!Number.isFinite(runId) || runId <= 0) {
      return Response.json({ error: 'Invalid simulation id' }, { status: 400 });
    }
    const fullRun = await getUserSimulationRunById(session.userId, runId);
    if (!fullRun) {
      return Response.json({ error: 'Simulation run not found' }, { status: 404 });
    }
    return Response.json({ ok: true, run: fullRun });
  }

  const runs = await listUserSimulationRuns(session.userId, 30);
  return Response.json({ ok: true, runs });
}

export async function POST(request: Request): Promise<Response> {
  const session = getSessionFromRequest(request);
  if (!session) {
    return Response.json({ error: 'Sign in required to save simulation to your profile.' }, { status: 401 });
  }

  let body: {
    title?: string;
    endReason?: string;
    yearsElapsed?: number;
    weeksElapsed?: number;
    winnerTown?: string;
    winnerProvider?: string;
    survivingCount?: number;
    warsCount?: number;
    treatiesCount?: number;
    epilogue?: string;
    chronicle?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const chronicleJson = JSON.stringify(body.chronicle ?? {});
  if (chronicleJson.length > 600_000) {
    return Response.json({ error: 'Chronicle payload too large' }, { status: 413 });
  }

  const savedId = await insertSimulationRun({
    userId: session.userId,
    title: String(body.title ?? 'Era of the Five AI Realms').slice(0, 160),
    endReason: String(body.endReason ?? 'manual_conclude').slice(0, 40),
    yearsElapsed: Math.max(1, Number(body.yearsElapsed) || 1),
    weeksElapsed: Math.max(1, Number(body.weeksElapsed) || 1),
    winnerTown: String(body.winnerTown ?? 'contested').slice(0, 80),
    winnerProvider: String(body.winnerProvider ?? 'none').slice(0, 40),
    survivingCount: Math.max(0, Number(body.survivingCount) || 0),
    warsCount: Math.max(0, Number(body.warsCount) || 0),
    treatiesCount: Math.max(0, Number(body.treatiesCount) || 0),
    epilogue: String(body.epilogue ?? '').slice(0, 2000),
    chronicleJson,
  });

  return Response.json({ ok: true, id: savedId });
}

export async function DELETE(request: Request): Promise<Response> {
  const session = getSessionFromRequest(request);
  if (!session) {
    return Response.json({ error: 'Sign in required' }, { status: 401 });
  }

  const url = new URL(request.url);
  const runId = Number(url.searchParams.get('id'));
  if (!Number.isFinite(runId) || runId <= 0) {
    return Response.json({ error: 'Valid id query parameter required' }, { status: 400 });
  }

  await deleteUserSimulationRun(session.userId, runId);
  return Response.json({ ok: true });
}
