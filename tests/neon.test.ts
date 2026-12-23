// Le carnet dans Postgres : un vrai moteur en mémoire, derrière le vrai connecteur de Neon. Seul le réseau est remplacé.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, beforeEach, describe, mock, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createWishes } from '../lib/wishes/handlers.ts';
import { createNeonStore, type Run } from '../lib/wishes/neon.ts';
import type { Wish } from '../lib/wishes/store.ts';

const logs = mock.method(console, 'error', () => {}).mock;
mock.method(console, 'warn', () => {});
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const URL_ = 'https://exemple.test/api/wishes';

const db = new PGlite();
after(() => db.close());
beforeEach(async () => {
  logs.resetCalls();
  await db.exec('drop table if exists voeux_du_lac');
});

const run: Run = (steps) =>
  db.transaction(async (tx) => {
    const all: Record<string, unknown>[][] = [];
    for (const [text, values] of steps) all.push((await tx.query<Record<string, unknown>>(text, values)).rows);
    return all;
  });

type Reply = { status: number; headers: Headers; wishes: Wish[]; total: number; open: boolean; wish: Wish; error: string; message: string };

function open() {
  const clock = { now: Date.UTC(2026, 11, 24, 12) };
  const key = randomUUID();
  const { GET, POST } = createWishes({ store: createNeonStore(run), secret: randomUUID(), ownerKey: key, now: () => clock.now });
  const read = async (answer: Promise<Response>) => {
    const r = await answer;
    return { status: r.status, headers: r.headers, ...((await r.json()) as object) } as Reply;
  };
  const get = (headers: Record<string, string> = {}) => read(GET(new Request(URL_, { headers })));
  const post = (body: unknown, ip = '192.0.2.1', headers: Record<string, string> = {}) =>
    read(POST(new Request(URL_, { method: 'POST', body: JSON.stringify(body), headers: { 'x-real-ip': ip, ...headers } })));
  const say = (text: string, ip?: string) => post({ text }, ip);
  return { clock, key, get, post, say };
}
const wishNo = (i: number) => `Joyeux Noël numéro ${i}`;
const rows = async (what: string) => (await db.query<Record<string, unknown>>(`select ${what} from voeux_du_lac order by at`)).rows;

describe('lire et écrire', () => {
  test('une base toute neuve s’ouvre sans rien préparer, même pour plusieurs visiteurs à la fois', async () => {
    const [a, b] = [open(), open()];
    const lists = await Promise.all([a.get(), b.get(), a.get()]);
    for (const r of lists) assert.deepEqual([r.status, r.wishes, r.total, r.open], [200, [], 0, true]);
    assert.equal(logs.callCount(), 0);
  });

  test('le premier vœu crée lui aussi la table, et le plus récent vient en premier', async () => {
    const { clock, get, post, say } = open();
    const first = await post({ text: '  Paix  sur la\n terre ', name: ' Léa ' });
    assert.equal(first.status, 201);
    assert.deepEqual([first.wish.text, first.wish.name, first.wish.at], ['Paix sur la terre', 'Léa', clock.now]);
    clock.now += 1000;
    const second = await say("L'étoile ; drop table voeux_du_lac -- « 🎄 »");
    assert.equal(second.status, 201);
    const list = await get();
    assert.deepEqual([list.wishes, list.total], [[second.wish, first.wish], 2]);
  });

  test('150 vœux au plus dans une réponse, 2500 gardés', async () => {
    const { clock, get, say } = open();
    await get(); // crée la table
    await db.query(
      "insert into voeux_du_lac (id, text, name, at) select 'ancien-' || i, 'vœu ' || i, '', $1::bigint - 86400000 - i * 1000 from generate_series(1, 2600) as i",
      [clock.now],
    );
    clock.now += MINUTE;
    const last = await say('Le dernier');
    const list = await get();
    assert.deepEqual([list.wishes.length, list.total, list.wishes[0]!.id], [150, 2500, last.wish.id]);
  });
});

describe('les limites', () => {
  test('huit vœux en dix minutes par maison, puis une place se libère à la fois', async () => {
    const { clock, say } = open();
    for (let i = 0; i < 8; i++) {
      assert.equal((await say(wishNo(i))).status, 201);
      clock.now += 1000;
    }
    const refused = await say(wishNo(8));
    assert.deepEqual([refused.status, refused.error], [429, 'vite']);
    assert.equal(refused.headers.get('retry-after'), '592');
    assert.equal((await say('Bonjour du voisin', '192.0.2.2')).status, 201);
    clock.now += 592_000;
    assert.equal((await say(wishNo(8))).status, 201);
    assert.equal((await say(wishNo(9))).status, 429);
  });

  test('vingt-quatre par jour, les refus ne comptent pas, et tout repart le lendemain', async () => {
    const { clock, say } = open();
    for (let i = 0; i < 24; i++) {
      assert.equal((await say(wishNo(i))).status, 201, `vœu ${i}`);
      clock.now += 3 * MINUTE;
    }
    clock.now += 11 * MINUTE;
    const refused = await say('Un de trop');
    assert.equal(refused.status, 429);
    assert.match(refused.message, /demain/);
    assert.equal((await rows('id')).length, 24);
    clock.now += Number(refused.headers.get('retry-after')) * 1000;
    assert.equal((await say('Un de trop')).status, 201);
  });

  test('trente par minute et huit cents par jour pour tout le monde', async () => {
    const { clock, say } = open();
    for (let i = 0; i < 30; i++) assert.equal((await say(wishNo(i), `192.0.2.${i}`)).status, 201);
    const busy = await say('Trop de monde', '198.51.100.1');
    assert.deepEqual([busy.status, busy.headers.get('retry-after')], [429, '60']);
    await db.query("insert into voeux_du_lac (id, text, name, at) select 'autre-' || i, 'vœu', '', $1::bigint from generate_series(1, 770) as i", [clock.now]);
    clock.now += 2 * MINUTE;
    assert.match((await say('Trop de monde', '198.51.100.1')).message, /demain/);
  });

  test('douze envois au même instant : huit passent, pas un de plus', async () => {
    const { say } = open();
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => say(wishNo(i))));
    assert.equal(all.filter((r) => r.status === 201).length, 8);
    assert.equal((await rows('id')).length, 8);
  });
});

describe('doublons et vie privée', () => {
  test('un double clic ne crée qu’un vœu, même au changement de jour', async () => {
    const { clock, say } = open();
    clock.now = Date.UTC(2026, 11, 25, 3, 59);
    const [a, b] = await Promise.all([say('Encore toi'), say('Encore toi')]);
    clock.now += 2 * MINUTE;
    const c = await say('Encore toi');
    assert.deepEqual([a.status, b.status, c.status], [201, 201, 201]);
    assert.equal(new Set([a.wish.id, b.wish.id, c.wish.id]).size, 1);
    clock.now += DAY;
    assert.notEqual((await say('Encore toi')).wish.id, a.wish.id);
  });

  test('l’adresse n’est écrite nulle part, et les empreintes s’effacent après un jour', async () => {
    const { clock, say } = open();
    await say('Un secret');
    assert.ok(!JSON.stringify(await rows('*')).includes('192.0.2.1'));
    clock.now += DAY;
    await say('Le lendemain', '192.0.2.9');
    assert.deepEqual((await rows('visitor is null as v, mark is null as m')).map((r) => [r.v, r.m]), [[true, true], [false, false]]);
  });
});

test('cacher, retrouver, remontrer un vœu', async () => {
  const { key, get, post, say } = open();
  const { wish } = await say('À cacher');
  assert.equal((await post({ hide: wish.id })).status, 403);
  const owner = { 'x-cle': key };
  assert.deepEqual((await post({ hide: wish.id }, undefined, owner)).wish, { ...wish, hidden: true });
  assert.deepEqual([(await get()).wishes, (await get()).total], [[], 0]);
  assert.deepEqual((await get(owner)).wishes, [{ ...wish, hidden: true }]);
  assert.deepEqual((await post({ hide: wish.id, show: true }, undefined, owner)).wish, wish);
  assert.deepEqual((await get()).wishes, [wish]);
  assert.equal((await post({ hide: 'zzzzzzzz-00000000' }, undefined, owner)).status, 404);
});

describe('la vraie fonction, avec le vrai connecteur', () => {
  const realFetch = globalThis.fetch;
  const forget = () => ['DATABASE_URL', 'STORAGE_POSTGRES_URL', 'DATABASE_URL_UNPOOLED'].forEach((n) => delete process.env[n]);
  beforeEach(forget);
  afterEach(() => {
    forget();
    globalThis.fetch = realFetch;
  });
  const load = (env: Record<string, string>): Promise<typeof import('../api/wishes.ts')> => {
    Object.assign(process.env, env);
    return import(`../api/wishes.ts?essai=${randomUUID()}`);
  };
  const address = () => `postgresql://lac:${randomUUID()}@ep-essai-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`;

  /** Répond comme la porte HTTP de Neon : chaque requête du lot, puis les lignes en tableaux de textes. */
  const gate = (asked: unknown[] = []): typeof fetch => async (_, init) => {
    const { queries } = JSON.parse(String(init!.body)) as { queries: { query: string; params: unknown[] }[] };
    asked.push(...queries);
    try {
      const results = await db.transaction(async (tx) => {
        const all = [];
        for (const { query, params } of queries) {
          const r = await tx.query<unknown[]>(query, params, { rowMode: 'array' });
          all.push({
            command: 'SELECT',
            rowCount: r.rows.length,
            rowAsArray: true,
            fields: r.fields,
            rows: r.rows.map((row) => row.map((v) => (v === null ? null : typeof v === 'boolean' ? (v ? 't' : 'f') : String(v)))),
          });
        }
        return all;
      });
      return Response.json({ results });
    } catch (error) {
      const { message, code } = error as { message: string; code: string };
      return Response.json({ message, code, severity: 'ERROR' }, { status: 400 });
    }
  };

  for (const name of ['DATABASE_URL', 'STORAGE_POSTGRES_URL']) {
    test(`la variable ${name} ouvre le carnet, table comprise`, async () => {
      const asked: unknown[] = [];
      globalThis.fetch = gate(asked);
      const { GET, POST } = await load({ [name]: address() });
      assert.deepEqual(await (await GET(new Request(URL_))).json(), { wishes: [], total: 0, open: true });
      const answer = await POST(new Request(URL_, { method: 'POST', body: '{"text":"Joyeux Noël","name":"Zoé"}', headers: { 'x-real-ip': '192.0.2.1' } }));
      const { wish } = (await answer.json()) as Reply;
      assert.deepEqual([answer.status, wish.text, wish.name, typeof wish.at], [201, 'Joyeux Noël', 'Zoé', 'number']);
      assert.deepEqual(await (await GET(new Request(URL_))).json(), { wishes: [wish], total: 1, open: true });
      assert.ok(!JSON.stringify(asked).includes('192.0.2.1'));
    });
  }

  test('une coupure brève se répare toute seule, une vraie panne se dit sans rien révéler', async () => {
    let calls = 0;
    const open = gate();
    globalThis.fetch = (to, init) => (++calls === 1 ? Promise.reject(new TypeError('fetch failed')) : open(to, init));
    const secret = address();
    const lake = await load({ DATABASE_URL: secret });
    assert.equal(((await (await lake.GET(new Request(URL_))).json()) as Reply).open, true);
    globalThis.fetch = async () => Response.json({ message: `password authentication failed ${secret}`, code: '28P01' }, { status: 400 });
    const broken = await load({ DATABASE_URL: secret });
    assert.equal(((await (await broken.GET(new Request(URL_))).json()) as Reply).open, false);
    assert.equal((await broken.POST(new Request(URL_, { method: 'POST', body: '{"text":"Joyeux Noël"}' }))).status, 503);
    const said = logs.calls.map((c) => c.arguments.join(' ')).join('\n');
    assert.match(said, /28P01/);
    assert.ok(!said.includes('password') && !said.includes(secret));
  });

  test('une base endormie ne retient personne plus de 2,5 s', async () => {
    globalThis.fetch = (_, init) => new Promise((_ok, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
    const { GET } = await load({ DATABASE_URL: address() });
    const start = performance.now();
    assert.equal(((await (await GET(new Request(URL_))).json()) as Reply).open, false);
    assert.ok(performance.now() - start < 2900);
  });
});
