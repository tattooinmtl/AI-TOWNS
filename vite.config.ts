import { defineConfig, type Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Dev-only: serve api/*.ts handlers through Vite so `vercel dev` isn't required locally.
function apiDevMiddleware(): Plugin {
  return {
    name: 'api-dev-middleware',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        const route = req.url.split('?')[0].replace(/^\/api\//, '');
        try {
          const mod = await server.ssrLoadModule(`/api/${route}.ts`);
          const url = new URL(req.url, 'http://localhost');
          const body = await new Promise<string>((r) => {
            let d = '';
            req.on('data', (c) => (d += c));
            req.on('end', () => r(d));
          });
          const request = new Request(url, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
          });
          const handler = mod[req.method ?? 'GET'] ?? mod.default;
          const response: Response = await handler(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await response.text());
        } catch (e) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'not found', detail: String(e) }));
        }
      });
    },
  };
}

export default defineConfig({ plugins: [apiDevMiddleware()] });
