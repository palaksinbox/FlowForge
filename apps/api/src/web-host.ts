/**
 * Serves the built web app from the API process (single-service deployment).
 * Hashed files under /assets are cached for a year; every other path that is not /api returns index.html,
 * so client-side routes such as /workflows/<id> survive a reload.
 */
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export async function serveWebApp(app: FastifyInstance, distDir: string) {
  if (!existsSync(join(distDir, 'index.html'))) {
    throw new Error(`WEB_DIST=${distDir} has no index.html. Build the web app first (npm run build).`);
  }

  await app.register(fastifyStatic, {
    root: distDir,
    wildcard: false,
    cacheControl: false, // the plugin's default would overwrite the headers set below
    setHeaders(reply, path) {
      const hashed = path.startsWith(join(distDir, 'assets'));
      reply.header('cache-control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });

  app.setNotFoundHandler((req, reply) => {
    const isPage = req.method === 'GET' && !req.url.startsWith('/api/') && req.headers.accept?.includes('text/html');
    if (isPage) return reply.header('cache-control', 'no-cache').sendFile('index.html');
    return reply.code(404).send({ error: 'Not found.' });
  });
}
