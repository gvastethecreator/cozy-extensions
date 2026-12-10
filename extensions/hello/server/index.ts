// The hello sample's server: one route that counts visits in the extension's own data folder, and
// one agent tool. Studio runs it in its own Bun process and proxies /api/ext/example.hello/*.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { defineServer, defineTool } from '@cozy-extensions/sdk';

export default defineServer((ctx) => {
  const visitsFile = ctx.storage.file('visits.json');
  const readVisits = () =>
    existsSync(visitsFile) ? (JSON.parse(readFileSync(visitsFile, 'utf8')) as { count: number }).count : 0;

  return {
    routes: {
      fetch(request) {
        const url = new URL(request.url);
        if (request.method === 'GET' && url.pathname === '/hello') {
          const count = readVisits() + 1;
          writeFileSync(visitsFile, JSON.stringify({ count }));
          return Response.json({
            id: ctx.id,
            version: ctx.version,
            apiVersion: ctx.apiVersion,
            build: process.env.COZY_BUILD_ID ?? null,
            visits: count,
          });
        }
        return Response.json({ error: 'Not found' }, { status: 404 });
      },
    },
    tools: {
      hello_greet: defineTool<{ name?: unknown }>(({ name }) => {
        if (typeof name !== 'string' || name.trim() === '' || name.length > 80)
          throw new Error('name must be a string of 1 to 80 characters');
        return { greeting: `Hello, ${name.trim()}!` };
      }),
    },
    start() {
      ctx.log.info('hello started');
    },
  };
});
