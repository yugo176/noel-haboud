// Les réponses de /api/wishes. La base, l'heure et les clés sont fournies de l'extérieur : tout se teste sans réseau.
import { createHash, timingSafeEqual } from 'node:crypto';
import { check, NAME_MAX, TEXT_MAX, type Code } from './filter.ts';
import { needsCare } from './rude.ts';
import type { Store, Wish } from './store.ts';
import { markOf, visitorOf } from './visitor.ts';

type Refusal = Code | 'vite' | 'ferme' | 'format';

/** Ces phrases s'affichent telles quelles sur la page, où l'on confie son vœu au lac. */
const REFUSALS: Record<Refusal, [status: number, message: string]> = {
  vide: [422, 'Il manque encore quelques lettres à ce vœu.'],
  long: [422, `Ce vœu est un peu long : ${TEXT_MAX} signes pour le texte, ${NAME_MAX} pour le prénom.`],
  lien: [422, 'Les liens ne passent pas sous la glace : ici, on ne confie que des mots.'],
  contact: [422, 'Pour protéger tout le monde, pas d’adresse, de pseudo ni de numéro dans un vœu.'],
  mot: [422, 'Le lac ne peut pas garder ces mots-là. D’autres, plus doux, seront les bienvenus.'],
  bruit: [422, 'Ce vœu est difficile à lire. Des mots simples et quatre émojis au plus, ce sera parfait.'],
  vite: [429, 'Doucement, la neige aussi prend son temps. Un nouveau vœu sera possible dans quelques minutes.'],
  ferme: [503, 'Le lac se repose un instant. Ce vœu pourra lui être confié très bientôt.'],
  format: [400, 'Ce vœu est arrivé tout froissé. Un nouvel essai devrait suffire.'],
};
const TOMORROW = 'Assez de vœux pour aujourd’hui, merci ! Le lac attendra les prochains demain.';
const CARE =
  'Ces mots comptent. Si c’est difficile en ce moment, une voix douce répond au 3114, jour et nuit, gratuitement.';

const MAX_BODY = 2048;
/**
 * Une instance relit la base toutes les 15 s au plus, et après chaque nouveau vœu. Au pire, jour et nuit pendant un mois :
 * 345 600 commandes pour lire, et 264 000 pour 800 vœux par jour (9 commandes, puis 2 pour relire).
 * Seul un robot tenace viderait donc la réserve du mois.
 */
const MEMORY = 15_000;
const MEMORY_CLOSED = 2_000;
const TEN_MINUTES = 600_000;
/** Une clé longue ne se devine pas ; sans accent, elle arrive intacte quel que soit l'outil qui l'envoie. */
const STRONG = /^[!-~]{16,}$/;
/** Clés fausses permises à un visiteur en dix minutes. */
const MISTAKES = 10;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });

const refuse = (error: Refusal, message = REFUSALS[error][1], status = REFUSALS[error][0], headers = {}) =>
  json({ error, message }, status, headers);

/** Une trace dans les journaux de Vercel : le nom de l'erreur suffit, son message contiendrait le vœu. */
const trace = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  // Un code de base de données (« 28P01 ») dit d'où vient la panne sans rien révéler.
  const safe = typeof code === 'string' && /^[0-9A-Z_]{1,24}$/.test(code) ? ` ${code}` : '';
  console.error('Carnet de vœux fermé :', (error instanceof Error ? error.name : 'erreur') + safe);
};

const hash = (s: string) => createHash('sha256').update(s).digest();

interface List {
  wishes: Wish[];
  total: number;
  open: boolean;
}
const CLOSED: List = { wishes: [], total: 0, open: false };

export interface Options {
  /** Sans base, le carnet reste fermé, sans erreur. */
  store: Store | null;
  /** Clé des empreintes d'adresses. */
  secret: string;
  /** Clé de la maison (VOEUX_CLE), 16 signes au moins ; sans elle, personne ne peut cacher un vœu. */
  ownerKey?: string | undefined;
  now?: () => number;
  /** Attente maximale de la base. */
  patience?: number;
}

export function createWishes({ store, secret, ownerKey, now = Date.now, patience = 2500 }: Options) {
  let memory = { until: 0, list: Promise.resolve(CLOSED) };
  let mistakes = { slot: 0, count: new Map<string, number>() };
  const key = ownerKey?.trim() ?? '';
  const lock = STRONG.test(key) ? hash(key) : null;
  if (key && !lock) console.warn('VOEUX_CLE est ignorée : il lui faut au moins 16 lettres ou chiffres, sans espace ni accent.');

  /** Une base endormie, ou un envoi arrêté en chemin, ne fait attendre personne. */
  function soon<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DOMException('trop lent', 'TimeoutError')), patience);
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }

  function visible(): Promise<List> {
    if (!store) return Promise.resolve(CLOSED);
    if (now() >= memory.until) {
      const fresh = { until: now() + MEMORY, list: Promise.resolve(CLOSED) };
      fresh.list = soon(store.newest()).then(
        (list) => ({ ...list, open: true }),
        (error) => {
          trace(error);
          fresh.until = now() + MEMORY_CLOSED;
          return CLOSED;
        },
      );
      memory = fresh;
    }
    return memory.list;
  }

  /** Comparaison en temps constant : la durée de la réponse ne dit rien de la clé. Trop d'erreurs, et il faut patienter. */
  function isOwner(request: Request): boolean {
    const given = request.headers.get('x-cle');
    if (!lock || !given) return false;
    const at = now();
    const slot = Math.floor(at / TEN_MINUTES);
    if (slot !== mistakes.slot) mistakes = { slot, count: new Map() };
    const visitor = visitorOf(request, secret, at).today;
    const n = mistakes.count.get(visitor) ?? 0;
    if (n < MISTAKES && timingSafeEqual(hash(given), lock)) return true;
    mistakes.count.set(visitor, n + 1);
    return false;
  }

  /** Plus de dix minutes d'attente : c'est la limite du jour qui est atteinte. */
  function tooFast(seconds: number): Response {
    const wait = Math.max(1, Math.ceil(seconds));
    return refuse('vite', wait > 600 ? TOMORROW : undefined, undefined, { 'retry-after': String(wait) });
  }

  async function GET(request: Request): Promise<Response> {
    if (store && isOwner(request)) return json({ ...(await soon(store.everything())), open: true });
    const list = await visible();
    // Une demande qui porte une clé ne doit ni lire ni remplir le cache commun.
    if (request.headers.has('x-cle')) return json(list);
    const cache = list.open ? 'public, max-age=0, s-maxage=5, stale-while-revalidate=10' : 'public, max-age=0, s-maxage=2';
    return json(list, 200, { 'cache-control': cache, vary: 'x-cle' });
  }

  async function POST(request: Request): Promise<Response> {
    // Un autre site ne peut pas faire écrire ses visiteurs ici, à leur insu.
    if (request.headers.get('sec-fetch-site') === 'cross-site') return refuse('format', 'Un vœu s’écrit depuis la page du sapin.', 403);
    if (!store) return refuse('ferme');
    const body = await soon(read(request));
    if (body === 'long') return refuse('long', undefined, 413);
    if (body === 'format') return refuse('format');

    if ('hide' in body) {
      if (!isOwner(request)) return refuse('format', 'Seule la maison peut cacher un vœu.', 403);
      const { hide, show = false } = body;
      if (typeof hide !== 'string' || !/^[0-9a-z]{6,10}-[0-9a-f]{8}$/.test(hide) || typeof show !== 'boolean') return refuse('format');
      const wish = await soon(store.move(hide, show));
      memory.until = 0;
      if (!wish) return refuse('format', 'Ce vœu est introuvable.', 404);
      return json({ wish: show ? wish : { ...wish, hidden: true } });
    }

    const { text } = body;
    const name = body.name ?? '';
    if (typeof text !== 'string' || typeof name !== 'string') return refuse('format');
    const kept = check(text, name);
    if (!kept.ok) return refuse(kept.code, kept.code === 'mot' && needsCare(text) ? CARE : undefined);

    const at = now();
    // Dans une même maison, le même texte signé de deux prénoms fait deux vœux.
    const mark = markOf(`${kept.text}\n${kept.name}`, secret);
    const [state, value] = await soon(store.add(visitorOf(request, secret, at), mark, kept.text, kept.name, at));
    if (state === 'vite') return tooFast(value);
    if (state === 'ok') memory.until = 0; // un nouveau vœu se voit tout de suite
    return json({ wish: value }, 201);
  }

  /** Quoi qu'il arrive, une réponse propre. */
  const calm = (answer: (request: Request) => Promise<Response>, closed: () => Response) => (request: Request) =>
    answer(request).catch((error) => {
      trace(error);
      return closed();
    });
  return { GET: calm(GET, () => json(CLOSED)), POST: calm(POST, () => refuse('ferme')) };
}

/** Lit au plus 2 Ko, puis s'arrête : un gros envoi n'est jamais chargé en entier. */
async function read(request: Request): Promise<Record<string, unknown> | 'long' | 'format'> {
  if (Number(request.headers.get('content-length')) > MAX_BODY) return 'long';
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > MAX_BODY) return 'long';
    parts.push(part);
  }
  try {
    const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : 'format';
  } catch {
    return 'format';
  }
}
