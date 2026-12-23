import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, mock, test } from 'node:test';

// La vraie fonction, chargée comme sur Vercel ; seul le réseau est remplacé.
const NAMES = ['DATABASE_URL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'VOEUX_CLE'];
const load = (env: Record<string, string>): Promise<typeof import('../api/wishes.ts')> => {
  Object.assign(process.env, env);
  return import(`../api/wishes.ts?essai=${randomUUID()}`);
};
const visit = () => new Request('https://exemple.test/api/wishes');
const wish = () =>
  new Request('https://exemple.test/api/wishes', { method: 'POST', body: '{"text":"Joyeux Noël"}', headers: { 'x-real-ip': '192.0.2.1' } });

mock.method(console, 'error', () => {});
const advice = mock.method(console, 'warn', () => {}).mock;
const realFetch = globalThis.fetch;
const forget = () => NAMES.forEach((n) => delete process.env[n]);
beforeEach(() => {
  forget();
  advice.resetCalls();
});
afterEach(() => {
  forget();
  globalThis.fetch = realFetch;
});

test('sans variables, le carnet est fermé et rien ne part sur le réseau', async () => {
  globalThis.fetch = () => assert.fail('aucun appel attendu');
  const { GET, POST } = await load({});
  const list = await GET(visit());
  assert.deepEqual([list.status, await list.json()], [200, { wishes: [], total: 0, open: false }]);
  assert.equal((await POST(wish())).status, 503);
});

test('une adresse mal copiée ferme le carnet sans rien casser', async () => {
  const { GET, POST } = await load({ KV_REST_API_URL: 'pas une adresse', KV_REST_API_TOKEN: randomUUID() });
  assert.equal((await GET(visit())).status, 200);
  assert.equal((await POST(wish())).status, 503);
});

test('quand la base est mal reliée, les journaux disent pourquoi, sans rien montrer de secret', async () => {
  const [url, token] = [`${randomUUID()}.exemple.test`, randomUUID()];
  const cases: [Record<string, string>, RegExp][] = [
    [{}, /il manque DATABASE_URL\. .*reliée/],
    [{ DATABASE_URL: `postgresql://${url}` }, /base Neon est mal copiée/],
    [{ KV_REST_API_URL: `https://${url}` }, /il manque KV_REST_API_TOKEN\./],
    [{ KV_REST_API_TOKEN: token }, /il manque KV_REST_API_URL\./],
    [{ KV_REST_API_URL: url, KV_REST_API_TOKEN: token }, /KV_REST_API_URL est mal copiée.*https/],
  ];
  for (const [env, reason] of cases) {
    forget();
    advice.resetCalls();
    await load(env);
    const said = advice.calls.map((c) => c.arguments.join(' ')).join('\n');
    assert.match(said, reason);
    assert.ok(!said.includes(url) && !said.includes(token), said);
  }
});

for (const [url, token] of [
  ['KV_REST_API_URL', 'KV_REST_API_TOKEN'],
  ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
] as const) {
  test(`les variables ${url} et ${token} ouvrent le carnet`, async () => {
    const secret = randomUUID();
    const calls: [string, RequestInit][] = [];
    globalThis.fetch = async (to, init) => {
      calls.push([String(to), init!]);
      return Response.json([{ result: [] }, { result: 0 }]);
    };
    const { GET } = await load({ [url]: 'https://base.exemple.test', [token]: secret });
    assert.deepEqual(await (await GET(visit())).json(), { wishes: [], total: 0, open: true });
    assert.equal(calls.length, 1);
    const [to, init] = calls[0]!;
    assert.equal(to, 'https://base.exemple.test/pipeline');
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${secret}`);
    assert.deepEqual(JSON.parse(String(init.body)), [
      ['zrange', 'voeux:visibles', 0, 149, 'rev'],
      ['zcard', 'voeux:visibles'],
    ]);
  });
}

test('un vœu part en une seule requête, sans l’adresse du visiteur', async () => {
  const calls: string[] = [];
  globalThis.fetch = async (_, init) => {
    calls.push(String(init!.body));
    return Response.json({ result: ['ok', JSON.stringify({ id: 'abc', text: 'Joyeux Noël', name: '', at: 1 })] });
  };
  const { POST } = await load({ KV_REST_API_URL: 'https://base.exemple.test', KV_REST_API_TOKEN: randomUUID() });
  const answer = await POST(wish());
  assert.deepEqual([answer.status, await answer.json()], [201, { wish: { id: 'abc', text: 'Joyeux Noël', name: '', at: 1 } }]);
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0]!)[0], 'eval');
  assert.ok(!calls[0]!.includes('192.0.2.1'));
});

test('VOEUX_CLE montre les vœux cachés', async () => {
  const key = randomUUID();
  const hidden = { id: 'abc', text: 'Un vœu caché', name: '', at: 1 };
  globalThis.fetch = async () => Response.json([{ result: [] }, { result: 0 }, { result: [JSON.stringify(hidden)] }]);
  const { GET } = await load({ KV_REST_API_URL: 'https://base.exemple.test', KV_REST_API_TOKEN: randomUUID(), VOEUX_CLE: key });
  const list = await GET(new Request(visit(), { headers: { 'x-cle': key } }));
  assert.deepEqual(await list.json(), { wishes: [{ ...hidden, hidden: true }], total: 0, open: true });
});

test('une base qui ne répond pas ne retient personne plus de 2,5 s', async () => {
  let calls = 0;
  // Comme le vrai fetch : il n'abandonne que si le signal le demande.
  globalThis.fetch = (_, init) =>
    new Promise((_resolve, reject) => {
      calls++;
      init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason));
    });
  const { GET, POST } = await load({ KV_REST_API_URL: 'https://base.exemple.test', KV_REST_API_TOKEN: randomUUID() });
  const start = performance.now();
  const [list, answer] = await Promise.all([GET(visit()), POST(wish())]);
  const waited = performance.now() - start;
  assert.ok(waited > 2300 && waited < 2900, `${waited} ms`);
  assert.equal(((await list.json()) as { open: boolean }).open, false);
  assert.equal(answer.status, 503);
  assert.equal(calls, 2, 'aucun nouvel essai après une attente trop longue');
});

test('une coupure brève se répare toute seule', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    if (++calls === 1) throw new TypeError('fetch failed');
    return Response.json([{ result: [] }, { result: 0 }]);
  };
  const { GET } = await load({ KV_REST_API_URL: 'https://base.exemple.test', KV_REST_API_TOKEN: randomUUID() });
  assert.equal(((await (await GET(visit())).json()) as { open: boolean }).open, true);
  assert.equal(calls, 2);
});

test('une vraie coupure se dit vite, après un seul nouvel essai', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new TypeError('fetch failed');
  };
  const { POST } = await load({ KV_REST_API_URL: 'https://base.exemple.test', KV_REST_API_TOKEN: randomUUID() });
  const start = performance.now();
  assert.equal((await POST(wish())).status, 503);
  assert.equal(calls, 2);
  assert.ok(performance.now() - start < 1000);
});
