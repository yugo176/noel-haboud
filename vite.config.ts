import { mkdirSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** En développement seulement : le vrai carnet de vœux, posé sur une base en mémoire. Elle se vide quand le serveur s'arrête. */
const wishes = (): Plugin => ({
  name: 'voeux',
  apply: 'serve',
  configureServer(server) {
    const load = async () => {
      const [{ createWishes }, { createStore }, { FakeRedis }] = await Promise.all(
        ['/lib/wishes/handlers.ts', '/lib/wishes/store.ts', '/tests/fake-redis.ts'].map((file) => server.ssrLoadModule(file)),
      );
      const base = new FakeRedis();
      const answer = createWishes({ store: createStore(base.client), secret: 'essai', ownerKey: 'cle-de-la-maison-pour-les-essais' });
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

/** L'aperçu du lien, quand on le partage. Les réseaux veulent des adresses entières : Vercel donne celle du site au moment de construire. */
const preview = (): Plugin => ({
  name: 'apercu',
  transformIndexHtml() {
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (!host) return;
    const site = `https://${host}/`;
    const tag = (property: string, content: string) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' as const });
    return [
      tag('og:type', 'website'),
      tag('og:locale', 'fr_FR'),
      tag('og:url', site),
      tag('og:title', 'Sous la glace, c’est déjà Noël'),
      tag('og:description', 'Au milieu d’un lac gelé, un sapin est éteint. Dans la glace, son reflet est déjà allumé.'),
      tag('og:image', `${site}partage.jpg`),
      tag('og:image:width', '1200'),
      tag('og:image:height', '630'),
      tag('og:image:alt', 'Un sapin éteint au milieu d’un lac gelé, la nuit. Dans la glace, son reflet est allumé.'),
      { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' as const },
    ];
  },
});

/** Le code de la scène n'est connu qu'une fois la page construite : on le demande dès le début, sans attendre que la vitre l'appelle. */
const early = (): Plugin => ({
  name: 'avance',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(_, { bundle }) {
      const main = Object.values(bundle ?? {}).find((file) => file.type === 'chunk' && file.facadeModuleId?.endsWith('/src/main.ts'));
      return main ? [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${main.fileName}` }, injectTo: 'head' as const }] : [];
    },
  },
});

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '.tmp/vite',
  plugins: [shots(), wishes(), preview(), early()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
  server: { watch: { ignored: ['**/.tmp/**', '**/sources/**', '**/tools/**', '**/api/**', '**/lib/**', '**/tests/**'] } },
});
