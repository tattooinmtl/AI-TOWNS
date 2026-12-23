// GET & POST /api/auth — SQL-backed User Registration, Login, Logout & Session inspection.
import {
  createSessionToken,
  getSessionFromRequest,
  hashPassword,
  makeClearSessionCookieHeader,
  makeSessionCookieHeader,
  verifyPassword,
} from '../server/crypto';
import { createUser, findUserByUsername, getSqlEngineInfo } from '../server/db';

export async function GET(request: Request): Promise<Response> {
  const session = getSessionFromRequest(request);
  const sqlInfo = getSqlEngineInfo();
  return Response.json({
    authenticated: Boolean(session),
    user: session,
    sqlEngine: sqlInfo.engine,
    persistentCloudSql: sqlInfo.persistentCloudSql,
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: { action?: 'register' | 'login' | 'logout'; username?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (body.action === 'logout') {
    return Response.json(
      { ok: true, authenticated: false },
      { headers: { 'set-cookie': makeClearSessionCookieHeader(request.url) } },
    );
  }

  const username = (body.username ?? '').trim();
  const password = body.password ?? '';

  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    return Response.json(
      { error: 'Username must be 3–32 characters (letters, numbers, _, ., -).' },
      { status: 400 },
    );
  }
  if (password.length < 6 || password.length > 128) {
    return Response.json({ error: 'Password must be between 6 and 128 characters.' }, { status: 400 });
  }

  try {
    if (body.action === 'register') {
      const existing = await findUserByUsername(username);
      if (existing) {
        return Response.json({ error: 'Username is already taken.' }, { status: 409 });
      }
      const pwHash = hashPassword(password);
      const created = await createUser(username, pwHash);
      const sessionUser = { userId: created.id, username: created.username };
      const token = createSessionToken(sessionUser);
      return Response.json(
        { ok: true, authenticated: true, user: sessionUser },
        { headers: { 'set-cookie': makeSessionCookieHeader(token, request.url) } },
      );
    }

    if (body.action === 'login') {
      const existing = await findUserByUsername(username);
      if (!existing || !verifyPassword(password, existing.password_hash)) {
        return Response.json({ error: 'Invalid username or password.' }, { status: 401 });
      }
      const sessionUser = { userId: existing.id, username: existing.username };
      const token = createSessionToken(sessionUser);
      return Response.json(
        { ok: true, authenticated: true, user: sessionUser },
        { headers: { 'set-cookie': makeSessionCookieHeader(token, request.url) } },
      );
    }

    return Response.json({ error: 'Unsupported auth action.' }, { status: 400 });
  } catch (err) {
    return Response.json(
      { error: `Auth SQL error: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 },
    );
  }
}
