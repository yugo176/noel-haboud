import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, mock, test } from 'node:test';
import { createWishes, type Options } from '../lib/wishes/handlers.ts';
import { createStore, type Wish } from '../lib/wishes/store.ts';
import { FakeRedis } from './fake-redis.ts';

const logs = mock.method(console, 'error', () => {}).mock;
const advice = mock.method(console, 'warn', () => {}).mock;

const URL_ = 'https://exemple.test/api/wishes';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type Reply = { status: number; headers: Headers; wishes: Wish[]; total: number; open: boolean; wish: Wish; error: string; message: string };

/** Un carnet tout neuf. Les clés sont tirées au hasard : aucune n'est écrite dans un fichier. */
function open(options: Partial<Options> = {}) {
  const base = new FakeRedis();
  const key = randomUUID();
  const { GET, POST } = createWishes({ store: createStore(base.client), secret: randomUUID(), ownerKey: key, now: () => base.now, patience: 40, ...options });
  const read = async (answer: Promise<Response>): Promise<Reply> => {
    const r = await answer;
    return { status: r.status, headers: r.headers, ...((await r.json()) as object) } as Reply;
  };
  const get = (headers: Record<string, string> = {}) => read(GET(new Request(URL_, { headers })));
  const send = (body: NonNullable<RequestInit['body']>, ip = '192.0.2.1', headers: Record<string, string> = {}) =>
    read(POST(new Request(URL_, { method: 'POST', body, headers: { ...(ip && { 'x-real-ip': ip }), ...headers } })));
  const post = (body: unknown, ip?: string, headers?: Record<string, string>) => send(JSON.stringify(body), ip, headers);
  const say = (text: string, ip?: string) => post({ text }, ip);
  /** Les commandes facturées pendant une action. */
  const cost = async (action: () => Promise<unknown>) => {
    base.billed = [];
    await action();
    return base.billed.length;
  };
  return { base, key, get, send, post, say, cost };
}

/** Des vœux tous différents. */
const wishNo = (i: number) => `Joyeux Noël numéro ${i}`;

describe('lire et écrire', () => {
  test('un carnet vide est ouvert, et le cache de Vercel fait l’essentiel du travail', async () => {
    const { get } = open();
    const r = await get();
    assert.equal(r.status, 200);
    assert.deepEqual([r.wishes, r.total, r.open], [[], 0, true]);
    assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(r.headers.get('cache-control'), 'public, max-age=0, s-maxage=5, stale-while-revalidate=10');
    assert.equal(r.headers.get('vary'), 'x-cle');
  });

  test('un vœu accepté se voit tout de suite, le plus récent en premier', async () => {
    const { base, get, post, say } = open();
    await get(); // la liste vide est en mémoire
    const first = await post({ text: '  Paix  sur la\n terre ', name: ' Léa ' });
    assert.equal(first.status, 201);
    assert.equal(first.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(Object.keys(first.wish).sort(), ['at', 'id', 'name', 'text']);
    assert.deepEqual([first.wish.text, first.wish.name, first.wish.at], ['Paix sur la terre', 'Léa', base.now]);
    base.now += 1000;
    const second = await say('Un vélo rouge');
    assert.equal(second.wish.name, '');
    const list = await get();
    assert.deepEqual(list.wishes, [second.wish, first.wish]);
    assert.equal(list.total, 2);
  });

  test('150 vœux au plus dans une réponse, avec le vrai total', async () => {
    const { base, get } = open();
    for (let i = 0; i < 400; i++) {
      const at = base.now - i * 1000;
      base.zset('voeux:visibles').set(JSON.stringify({ id: `${at.toString(36)}-0000000${i % 10}`, text: wishNo(i), name: '', at }), at);
    }
    const { wishes, total } = await get();
    assert.deepEqual([wishes.length, total, wishes[0]!.text, wishes[149]!.text], [150, 400, wishNo(0), wishNo(149)]);
  });

  test('le carnet ne dépasse jamais 3000 vœux', async () => {
    const { base, get, say } = open();
    for (let i = 1; i <= 2500; i++) base.zset('voeux:visibles').set(JSON.stringify({ id: `vieux-${i}`, text: wishNo(i), name: '', at: i }), i);
    for (let i = 1; i <= 500; i++) base.zset('voeux:caches').set(`caché ${i}`, i);
    const { wish } = await say('Le petit dernier');
    assert.equal(base.zset('voeux:visibles').size + base.zset('voeux:caches').size, 3000);
    assert.ok(![...base.zset('voeux:visibles').values()].includes(1), 'le plus ancien laisse sa place');
    assert.equal((await get()).wishes[0]!.id, wish.id);
  });

  test('peu de commandes : c’est la monnaie de l’offre gratuite', async () => {
    const { base, key, get, say, post, cost } = open();
    assert.equal(await cost(get), 2);
    assert.equal(await cost(get), 0, 'quinze secondes de mémoire');
    base.now += 15_001;
    assert.equal(await cost(() => Promise.all([get(), get(), get()])), 2, 'une seule lecture pour tous');
    assert.equal(await cost(() => say('Un')), 0, 'refusé avant la base');
    assert.equal(await cost(() => say(wishNo(1))), 9);
    assert.equal(await cost(get), 2, 'un nouveau vœu fait relire la liste');
    for (let i = 2; i <= 7; i++) await say(wishNo(i));
    const { wish } = await say(wishNo(8));
    assert.equal(await cost(() => say(wishNo(9))), 3, 'trop vite');
    assert.equal(await cost(() => get({ 'x-cle': key })), 3);
    assert.equal(await cost(() => post({ hide: wish.id }, '', { 'x-cle': key })), 7);
  });

  test('un robot qui insiste ne coûte rien : ni ses doublons, ni ses refus', async () => {
    const { base, get, say, cost } = open();
    for (let i = 1; i <= 8; i++) await say(wishNo(i));
    await say(wishNo(9));
    await get();
    assert.equal(await cost(() => say(wishNo(1))), 0, 'doublon');
    assert.equal(await cost(() => say(wishNo(10))), 0, 'refus');
    assert.equal(await cost(get), 0, 'la liste n’est pas relue pour si peu');
    base.now += 1234;
    const r = await say(wishNo(10));
    assert.deepEqual([r.error, r.headers.get('retry-after')], ['vite', '599'], 'des secondes entières');
    assert.equal((await say(wishNo(10), '192.0.2.9')).status, 201, 'les autres n’attendent pas');
  });

  test('un doublon arrivé sur une autre instance est reconnu lui aussi', async () => {
    const secret = randomUUID();
    const { base, say, cost } = open({ secret });
    const other = open({ secret, store: createStore(base.client), now: () => base.now });
    const first = await say(wishNo(1));
    assert.equal(await cost(async () => assert.deepEqual((await other.say(wishNo(1))).wish, first.wish)), 2);
  });
});

describe('les refus', () => {
  test('chaque refus a son code, son statut et une phrase en français', async () => {
    const { base, say, post, send } = open();
    const cases: [string, number, Promise<Reply>][] = [
      ['vide', 422, say(' \n ')],
      ['long', 422, say('Joyeux Noël '.repeat(12))],
      ['long', 422, post({ text: 'Joyeux Noël', name: 'a b '.repeat(10) })],
      ['lien', 422, say('Venez sur example.com')],
      ['contact', 422, say('Écris-moi : lutin@example.com')],
      ['mot', 422, say('Espèce de connard')],
      ['bruit', 422, say('Noël 🎄🎄🎄🎄🎄')],
      ['format', 400, send('pas du JSON')],
      ['format', 400, send('')],
      ['format', 400, send('null')],
      ['format', 400, send('["Joyeux Noël"]')],
      ['format', 400, send(new Uint8Array([0x7b, 0xff, 0x7d]))],
      ['format', 400, post({})],
      ['format', 400, post({ text: 12 })],
      ['format', 400, post({ text: { length: 5 } })],
      ['format', 400, post({ text: 'Joyeux Noël', name: 3 })],
      ['long', 413, post({ text: 'Joyeux Noël', name: 'Léa', rien: 'x'.repeat(2048) })],
    ];
    for (const [code, status, reply] of cases) {
      const r = await reply;
      assert.deepEqual([r.error, r.status], [code, status]);
      assert.match(r.message, /^[A-ZÀ-Ý].{20,120}[.!]$/, r.message);
      assert.equal(r.headers.get('cache-control'), 'private, no-store');
    }
    assert.deepEqual(base.billed, [], 'aucun de ces refus ne touche la base');
  });

  test('un envoi trop gros est coupé en route, même sans longueur annoncée', async () => {
    const { base } = open();
    const { POST } = createWishes({ store: createStore(base.client), secret: randomUUID() });
    let sent = 0;
    const body = new ReadableStream({
      pull(c) {
        sent += 1000;
        c.enqueue(new Uint8Array(1000).fill(32));
      },
    });
    const r = await POST(new Request(URL_, { method: 'POST', body, duplex: 'half' } as RequestInit));
    assert.equal(r.status, 413);
    assert.ok(sent < 10_000, `${sent} octets lus`);
  });

  test('un envoi arrêté en chemin reçoit quand même une réponse', async () => {
    const { base } = open();
    const { POST } = createWishes({ store: createStore(base.client), secret: randomUUID(), patience: 40 });
    const body = new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"text":"Joy')) });
    const r = await POST(new Request(URL_, { method: 'POST', body, duplex: 'half' } as RequestInit));
    assert.deepEqual([r.status, ((await r.json()) as Reply).error, base.billed], [503, 'ferme', []]);
  });

  test('un autre site ne peut pas écrire à la place de ses visiteurs', async () => {
    const { base, post } = open();
    const r = await post({ text: 'Joyeux Noël' }, undefined, { 'sec-fetch-site': 'cross-site' });
    assert.deepEqual([r.status, r.error, base.billed], [403, 'format', []]);
    assert.equal((await post({ text: 'Joyeux Noël' }, undefined, { 'sec-fetch-site': 'same-origin' })).status, 201);
  });

  test('un prénom vide ou absent convient', async () => {
    const { post } = open();
    assert.equal((await post({ text: 'Joyeux Noël', name: '' })).status, 201);
    assert.equal((await post({ text: 'Bonne année', name: null })).status, 201);
  });

  test('à quelqu’un qui va mal, on répond avec douceur', async () => {
    const { say } = open();
    const r = await say('Je veux mourir');
    assert.equal(r.error, 'mot');
    assert.match(r.message, /3114/);
    assert.doesNotMatch((await say('connard')).message, /3114/);
  });
});

describe('les limites', () => {
  test('toute une famille autour du même écran : huit vœux en dix minutes', async () => {
    const { base, say, post } = open();
    for (const name of ['Mamie', 'Papa', 'Maman', 'Léo', 'Zoé', 'Tata', 'Tonton', 'Papi']) {
      const r = await post({ text: 'Joyeux Noël à tous', name });
      assert.deepEqual([r.status, r.wish.name], [201, name], 'le même texte, un autre prénom : un autre vœu');
      base.now += MINUTE;
    }
    const r = await say(wishNo(9));
    assert.deepEqual([r.status, r.error, r.headers.get('retry-after')], [429, 'vite', '540'], 'dix minutes après le dernier vœu');
    assert.match(r.message, /quelques minutes/);
    assert.equal((await say(wishNo(9), '192.0.2.2')).status, 201, 'la maison voisine n’attend pas');
    base.now += 9 * MINUTE - 1;
    assert.equal((await say(wishNo(9))).error, 'vite');
    base.now += 1;
    assert.equal((await say(wishNo(9))).status, 201);
  });

  test('un vœu ancien ne libère pas huit places d’un coup', async () => {
    const { base, say } = open();
    await say(wishNo(0));
    base.now += 597_000;
    for (let i = 1; i <= 7; i++) assert.equal((await say(wishNo(i))).status, 201);
    base.now += 3000;
    assert.equal((await say(wishNo(8))).error, 'vite');
  });

  /** L'instant où les limites du jour repartent à zéro : 4 h, temps universel, au matin de Noël. */
  const MORNING = Date.UTC(2026, 11, 25, 4);

  test('vingt-quatre par jour, et les refus ne comptent pas', async () => {
    const { base, say } = open();
    let accepted = 0;
    for (let i = 0; i < 50; i++) {
      if ((await say(wishNo(i))).status === 201) accepted++;
      if (i % 10 === 9) base.now += 10 * MINUTE;
    }
    assert.equal(accepted, 24);
    const r = await say('Encore un petit vœu');
    assert.deepEqual([r.error, Number(r.headers.get('retry-after'))], ['vite', (MORNING - base.now) / 1000]);
    assert.match(r.message, /demain/);
    base.now = MORNING - 5 * MINUTE;
    assert.match((await say('Encore un petit vœu')).message, /quelques minutes/, 'le jour suivant est tout proche');
    base.now = MORNING;
    assert.equal((await say('Encore un petit vœu')).status, 201);
  });

  test('huit cents par jour pour le monde entier, puis à demain', async () => {
    const { base, get, say, cost } = open();
    for (let i = 0; i < 800; i++) {
      assert.equal((await say(wishNo(i), `198.51.${100 + (i >> 8)}.${i & 255}`)).status, 201);
      if (i % 30 === 29) base.now += MINUTE;
    }
    const r = await say('Un de plus', '203.0.113.1');
    assert.deepEqual([r.status, r.error, Number(r.headers.get('retry-after'))], [429, 'vite', (MORNING - base.now) / 1000]);
    assert.match(r.message, /demain/);
    assert.equal(await cost(() => say('Et encore un', '203.0.113.2')), 0, 'la base n’est plus dérangée');
    assert.deepEqual([(await get()).open, (await get()).total], [true, 800], 'les vœux se lisent toujours');
    base.now = MORNING;
    assert.equal((await say('Un de plus', '203.0.113.1')).status, 201);
  });

  test('douze envois au même instant : huit passent, pas un de plus', async () => {
    const { say, get } = open();
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => say(wishNo(i))));
    assert.equal(all.filter((r) => r.status === 201).length, 8);
    assert.equal((await get()).total, 8);
  });

  test('trente vœux par minute pour tout le monde', async () => {
    const { base, say } = open();
    for (let i = 0; i < 30; i++) assert.equal((await say(wishNo(i), `198.51.100.${i}`)).status, 201);
    assert.equal((await say('Un de plus', '203.0.113.1')).error, 'vite');
    base.now += MINUTE;
    assert.equal((await say('Un de plus', '203.0.113.1')).status, 201);
  });

  test('sans adresse, un seul petit seau pour tous : trois en dix minutes, huit par jour', async () => {
    const { base, say } = open();
    const places = ['', 'pas une adresse'];
    let accepted = 0;
    for (let i = 0; i < 40; i++) {
      if ((await say(wishNo(i), places[i % 2])).status === 201) accepted++;
      if (i === 9) assert.equal(accepted, 3);
      if (i % 10 === 9) base.now += 10 * MINUTE;
    }
    assert.equal(accepted, 8);
  });

  test('une maison en IPv6 compte pour une', async () => {
    const { say } = open();
    const home = ['2001:db8:1:2:3:4:5:6', '2001:DB8:1:2::1', '2001:0db8:0001:0002:ffff::'];
    for (let i = 0; i < 8; i++) assert.equal((await say(wishNo(i), home[i % 3])).status, 201);
    assert.equal((await say(wishNo(8), '2001:db8:1:2::9')).error, 'vite');
    assert.equal((await say(wishNo(8), '2001:db8:1:3::9')).status, 201);
    for (let i = 0; i < 8; i++) assert.equal((await say(wishNo(i), i % 2 ? '192.0.2.7' : '::ffff:192.0.2.7')).status, 201);
    assert.equal((await say(wishNo(8), '::ffff:192.0.2.7')).error, 'vite');
  });

  test('l’empreinte d’un visiteur change chaque jour', async () => {
    const { base, say } = open();
    await say(wishNo(1));
    base.now += DAY;
    await say(wishNo(2));
    const days = [...base.data.keys()].filter((k) => k.startsWith('voeux:jour:'));
    assert.equal(new Set(days).size, 2);
  });

  test('l’adresse n’est écrite nulle part, et tout ce qui n’est pas un vœu s’efface', async () => {
    const { base, say } = open();
    await say(wishNo(1), '203.0.113.77');
    await say(wishNo(2), '2001:db8:77::1');
    for (const [key, { value, end }] of base.data) {
      assert.doesNotMatch(key + (typeof value === 'string' ? value : [...value.keys()].join()), /203\.0\.113|db8/);
      if (key !== 'voeux:visibles') assert.ok(end <= base.now + DAY, `${key} s’efface en un jour`);
    }
  });
});

describe('les doublons', () => {
  test('le même texte rend le premier vœu, sans bruit', async () => {
    const { base, post, say, get } = open();
    const first = await post({ text: 'Joyeux Noël à tous', name: 'Léa' });
    base.now += MINUTE;
    const again = await post({ text: ' Joyeux  Noël à tous ', name: 'Léa' });
    assert.deepEqual([again.status, again.wish], [201, first.wish]);
    assert.equal((await get()).total, 1);
    assert.equal((await say('Joyeux Noël à tous', '192.0.2.2')).status, 201);
    assert.equal((await get()).total, 2, 'un autre visiteur peut dire la même chose');
  });

  test('un double clic ne crée qu’un vœu', async () => {
    const { say, get } = open();
    const [a, b] = await Promise.all([say('Joyeux Noël'), say('Joyeux Noël')]);
    assert.deepEqual(a!.wish, b!.wish);
    assert.equal((await get()).total, 1);
  });

  test('même au changement de jour, et même quand la limite est atteinte', async () => {
    const { base, say, get } = open();
    base.now = Date.UTC(2026, 11, 25, 3, 59);
    const first = await say(wishNo(1));
    for (let i = 2; i <= 8; i++) await say(wishNo(i));
    assert.deepEqual((await say(wishNo(1))).wish, first.wish);
    base.now += 2 * MINUTE;
    assert.deepEqual((await say(wishNo(1))).wish, first.wish);
    assert.equal((await get()).total, 8);
    base.now += DAY;
    assert.notEqual((await say(wishNo(1))).wish.id, first.wish.id);
  });
});

describe('la clé de la maison', () => {
  test('cacher, retrouver, remontrer', async () => {
    const { base, key, get, post, say } = open();
    const { wish } = await say('Un vœu à cacher');
    base.now += 1000;
    const other = (await say('Un vœu à garder')).wish;
    const owner = { 'x-cle': key };

    const hidden = await post({ hide: wish.id }, '', owner);
    assert.deepEqual([hidden.status, hidden.wish], [200, { ...wish, hidden: true }]);
    const list = await get();
    assert.deepEqual([list.wishes, list.total], [[other], 1]);
    assert.equal((await post({ hide: wish.id }, '', owner)).status, 200, 'deux fois ne gêne pas');

    const all = await get(owner);
    assert.deepEqual(all.wishes, [other, { ...wish, hidden: true }]);
    assert.deepEqual([all.total, all.open, all.headers.get('cache-control')], [1, true, 'private, no-store']);

    const shown = await post({ hide: wish.id, show: true }, '', owner);
    assert.deepEqual([shown.status, shown.wish], [200, wish]);
    assert.deepEqual((await get()).wishes, [other, wish]);
  });

  test('sans la bonne clé, rien ne bouge et rien ne se voit', async () => {
    const { base, key, get, post, say, cost } = open();
    const { wish } = await say('Un vœu tranquille');
    await post({ hide: wish.id }, '', { 'x-cle': key });
    for (const headers of [{}, { 'x-cle': '' }, { 'x-cle': key.slice(1) }, { 'x-cle': `${key}0` }] as Record<string, string>[]) {
      assert.equal(await cost(() => post({ hide: wish.id, show: true }, '', headers)), 0);
      const r = await post({ hide: wish.id, show: true }, '', headers);
      assert.deepEqual([r.status, r.error], [403, 'format']);
      base.now += 16_000;
      assert.deepEqual((await get(headers)).wishes, []);
    }
    const nosy = await get({ 'x-cle': 'curieux' });
    assert.equal(nosy.headers.get('cache-control'), 'private, no-store', 'une clé, même fausse, ne remplit pas le cache commun');
  });

  test('sans VOEUX_CLE, personne ne peut cacher un vœu', async () => {
    for (const ownerKey of [undefined, '']) {
      const { post, say } = open({ ownerKey });
      const { wish } = await say('Un vœu tranquille');
      for (const key of ['', 'undefined', 'null']) assert.equal((await post({ hide: wish.id }, '', { 'x-cle': key })).status, 403);
    }
  });

  test('un vœu ancien, caché après beaucoup d’autres, peut toujours revenir', async () => {
    const { base, key, post, say } = open();
    const { wish } = await say('Un vœu ancien');
    for (let i = 1; i <= 100; i++) base.zset('voeux:caches').set(JSON.stringify({ id: `plus-recent-${i}` }), wish.at + i);
    for (const show of [false, true]) assert.equal((await post({ hide: wish.id, show }, '', { 'x-cle': key })).status, 200);
  });

  test('une clé collée avec un retour à la ligne fonctionne', async () => {
    const key = randomUUID();
    const { get } = open({ ownerKey: ` ${key}\n` });
    assert.equal((await get({ 'x-cle': key })).headers.get('cache-control'), 'private, no-store');
    const { post, say } = open({ ownerKey: `${key}\n` });
    const { wish } = await say('Un vœu à cacher');
    assert.equal((await post({ hide: wish.id }, '', { 'x-cle': key })).status, 200);
  });

  test('une clé trop courte ou accentuée est ignorée, et les journaux le disent sans la montrer', async () => {
    for (const ownerKey of [randomUUID().slice(0, 15), `é${randomUUID()}`, `œ${randomUUID()}`]) {
      advice.resetCalls();
      const { post, say } = open({ ownerKey });
      const { wish } = await say('Un vœu tranquille');
      const given = Buffer.from(ownerKey).toString('latin1');
      assert.equal((await post({ hide: wish.id }, '', { 'x-cle': given })).status, 403);
      const [said] = advice.calls.map((c) => String(c.arguments[0]));
      assert.match(said!, /^VOEUX_CLE est ignorée : .*16/);
      assert.ok(!said!.includes(ownerKey));
    }
  });

  test('après dix clés fausses, il faut patienter', async () => {
    const { base, key, post, say } = open();
    const { wish } = await say('Un vœu tranquille');
    const hide = async (cle: string, ip = '') => (await post({ hide: wish.id }, ip, { 'x-cle': cle })).status;
    for (let i = 0; i < 10; i++) assert.equal(await hide(`fausse-${i}`), 403);
    assert.equal(await hide(key), 403, 'même la bonne');
    assert.equal(await hide(key, '192.0.2.8'), 200, 'mais pas depuis une autre adresse');
    base.now += 10 * MINUTE;
    assert.equal(await hide(key), 200);
  });

  test('un identifiant inconnu ou mal formé est refusé poliment', async () => {
    const { key, post, say } = open();
    const { wish } = await say('Un vœu tranquille');
    const owner = { 'x-cle': key };
    const twin = wish.id.replace(/.$/, (c) => (c === '0' ? '1' : '0'));
    assert.equal((await post({ hide: twin }, '', owner)).status, 404);
    for (const hide of ['', 'abc', 12, null, '*', `${wish.id} `, 'zzzzzzzzzzzzzzzz-00000000']) assert.equal((await post({ hide }, '', owner)).status, 400);
    assert.equal((await post({ hide: wish.id, show: 'oui' }, '', owner)).status, 400);
  });
});

describe('quand la base manque', () => {
  const closed = async (get: () => Promise<Reply>, say: (t: string) => Promise<Reply>) => {
    const list = await get();
    assert.equal(list.status, 200);
    assert.deepEqual([list.wishes, list.total, list.open], [[], 0, false]);
    assert.equal(list.headers.get('cache-control'), 'public, max-age=0, s-maxage=2');
    const r = await say('Joyeux Noël');
    assert.deepEqual([r.status, r.error], [503, 'ferme']);
    assert.doesNotMatch(JSON.stringify([list, r]), /ERR|secret|interne|command/);
  };

  test('pas de base du tout', async () => {
    const { get, say, post, key } = open({ store: null });
    await closed(get, say);
    assert.equal((await post({ hide: 'x' }, '', { 'x-cle': key })).status, 503);
    assert.equal((await get({ 'x-cle': key })).open, false);
  });

  for (const mode of ['panne', 'muet'] as const) {
    test(`une base en mode « ${mode} », puis de retour`, async () => {
      const { base, key, get, say, post } = open();
      const { wish } = await say('Avant la tempête');
      base.mode = mode;
      logs.resetCalls();
      const start = performance.now();
      await closed(get, say);
      assert.ok(performance.now() - start < 1000, 'personne n’attend longtemps');
      assert.equal((await get({ 'x-cle': key })).open, false);
      assert.equal((await post({ hide: wish.id }, '', { 'x-cle': key })).status, 503);
      const name = mode === 'panne' ? 'UpstashError' : 'TimeoutError';
      assert.deepEqual(new Set(logs.calls.map((c) => c.arguments.join(' '))), new Set([`Carnet de vœux fermé : ${name}`]));
      base.mode = 'ok';
      base.now += 2001;
      assert.deepEqual((await get()).wishes, [wish]);
    });
  }
});
