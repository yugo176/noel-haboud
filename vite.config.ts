import { mkdirSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** En développement seulement : le vrai carnet de vœux, posé sur une base en mémoire. Elle se vide quand le serveur s'arrête. */
const wishes = (): Plugin => ({
  name: 'voeux',
  apply: 'serve',
  configureServer(server) {
    const load = async () => {
      const [{ createWishes }, { FakeRedis }] = await Promise.all([server.ssrLoadModule('/lib/wishes/handlers.ts'), server.ssrLoadModule('/tests/fake-redis.ts')]);
      const base = new FakeRedis();
      const answer = createWishes({ redis: base.client, secret: 'essai', ownerKey: 'cle-de-la-maison-pour-les-essais' });
      return (request: Request): Promise<Response> => {
        base.now = Date.now();
        return request.method === 'POST' ? answer.POST(request) : answer.GET(request);
      };
    };
    let ready: ReturnType<typeof load> | undefined;
    server.middlewares.use('/api/wishes', async (req, res) => {
      const parts: Buffer[] = [];
      for await (const part of req) parts.push(part as Buffer);
      const headers = new Headers({ 'x-real-ip': req.socket.remoteAddress ?? '' });
      for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
      const post = req.method === 'POST';
      const out = await (await (ready ??= load()))(new Request('http://localhost/api/wishes', post ? { method: 'POST', headers, body: Buffer.concat(parts) } : { headers }));
      res.writeHead(out.status, Object.fromEntries(out.headers));
      res.end(Buffer.from(await out.arrayBuffer()));
    });
  },
});

/** En développement seulement : la page peut enregistrer une image dans .tmp/shots pour la relire en pleine définition. */
const shots = (): Plugin => ({
  name: 'captures',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__shot', (req, res) => {
      const name = (new URL(req.url ?? '/', 'http://localhost').searchParams.get('name') ?? 'image').replace(/[^\w-]/g, '');
      const parts: Buffer[] = [];
      req.on('data', (p: Buffer) => parts.push(p));
      req.on('end', () => {
        mkdirSync('.tmp/shots', { recursive: true });
        writeFileSync(`.tmp/shots/${name}.jpg`, Buffer.concat(parts));
        res.end('ok');
      });
    });
  },
});

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '.tmp/vite',
  plugins: [shots(), wishes()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
  server: { watch: { ignored: ['**/.tmp/**', '**/sources/**', '**/tools/**', '**/api/**', '**/lib/**', '**/tests/**'] } },
});
