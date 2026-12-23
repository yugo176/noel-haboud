import { mkdirSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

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
  plugins: [shots()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
  server: { watch: { ignored: ['**/.tmp/**', '**/sources/**', '**/tools/**', '**/api/**', '**/lib/**', '**/tests/**'] } },
});
