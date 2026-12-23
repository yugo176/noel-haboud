import { get, on, set, type Wish } from '../state';

const PATH = '/api/wishes';
const WAIT = 6000; // au-delà, le serveur ne répondra plus
const PAUSE = 45_000; // temps minimal entre deux lectures du lac
const MANY = 200;
const SILENCE = 'Le lac ne répond pas. Votre vœu est toujours ici, réessayez dans un instant.';

/** Longueurs permises. Elles doivent rester celles du serveur : TEXT_MAX et NAME_MAX, dans lib/wishes/filter.ts. */
export const LIMITS = { text: 140, name: 24 };

/** Peut-on confier un vœu en ce moment, et combien le lac en garde-t-il ? */
export interface Lake {
  open: boolean;
  total: number;
}

export type Sent = { ok: true; wish: Wish } | { ok: false; message: string };

let lake: Lake = { open: false, total: 0 };
/** Vœux confiés pendant cette visite : une liste relue trop tôt peut ne pas encore les contenir. */
const mine: Wish[] = [];

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** Un texte sur une seule ligne, coupé à la bonne longueur. Ce qui n'est pas du texte devient vide. */
const tidy = (x: unknown, max: number): string =>
  typeof x === 'string' ? [...x.replace(/[ \p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim()].slice(0, max).join('').trim() : '';

/** Un vœu venu du réseau : on ne garde que ce qu'on sait lire. */
function readWish(x: unknown): Wish | null {
  if (!isRecord(x)) return null;
  const { id, at } = x;
  const text = tidy(x.text, LIMITS.text);
  const name = tidy(x.name, LIMITS.name);
  if (typeof id !== 'string' || !id || id.length > 100 || typeof at !== 'number' || !(at > 0) || !text) return null;
  // Si l'horloge du visiteur retarde, un vœu ne vient pas pour autant du futur.
  const wish = { id, text, at: Math.min(at, Date.now()) };
  return name ? { ...wish, name } : wish;
}

/** Range les vœux sans doublon, les premiers d'abord. La scène n'est prévenue que si la liste a changé. */
function keep(all: Wish[]) {
  const now = get('voeux');
  const next = all.filter((w, i) => all.findIndex((o) => o.id === w.id) === i).slice(0, MANY);
  if (next.length !== now.length || next.some((w, i) => w.id !== now[i]?.id)) set('voeux', next);
}

/** Parle au serveur sans jamais lever d'erreur : null s'il se tait trop longtemps ou répond autre chose que prévu. */
async function ask(init: RequestInit, stop?: AbortSignal) {
  if (stop?.aborted) return null;
  const cut = new AbortController();
  const end = () => cut.abort();
  const timer = setTimeout(end, WAIT);
  stop?.addEventListener('abort', end);
  try {
    const res = await fetch(PATH, { ...init, signal: cut.signal });
    const body: unknown = await res.json();
    return isRecord(body) ? { ok: res.ok, body } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    stop?.removeEventListener('abort', end);
  }
}

/**
 * Relit le lac. Si le serveur se tait, les vœux déjà là restent, et l'on ne propose plus d'en confier.
 * Un lac fermé et vide est aussi un silence : c'est ce que le serveur répond quand sa base ne marche plus.
 */
export async function loadWishes(stop?: AbortSignal): Promise<Lake> {
  const answer = await ask({}, stop);
  const body = answer?.ok ? answer.body : null;
  if (!body || !Array.isArray(body.wishes) || (body.open !== true && !body.wishes.length)) return (lake = { ...lake, open: false });
  const list = body.wishes.slice(0, MANY).map(readWish).filter((w) => w !== null);
  keep([...mine.filter((m) => !list.some((w) => w.id === m.id)), ...list]);
  const total = typeof body.total === 'number' && Number.isSafeInteger(body.total) ? body.total : 0;
  return (lake = { open: body.open === true, total: Math.max(total, get('voeux').length) });
}

/** Confie un vœu. Le résultat dit toujours quoi montrer, même quand personne ne répond. */
export async function sendWish(text: string, name = ''): Promise<Sent> {
  const said = tidy(text, LIMITS.text);
  if (!said) return { ok: false, message: 'Écrivez d’abord votre vœu.' };
  const answer = await ask({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: said, name: tidy(name, LIMITS.name) || undefined }),
    keepalive: true, // le vœu part même si l'on ferme la page aussitôt
  });
  const wish = answer?.ok ? readWish(answer.body.wish) : null;
  if (!wish) return { ok: false, message: tidy(answer?.body.message, 200) || SILENCE };
  mine.unshift(wish);
  keep([wish, ...get('voeux')]);
  return { ok: true, wish };
}

/**
 * Relit le lac toutes les 45 secondes au plus, seulement quand la fête est là et que quelqu'un regarde.
 * Renvoie de quoi arrêter.
 */
export function watchWishes(tell: (lake: Lake) => void): () => void {
  const end = new AbortController();
  let next = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const plan = () => {
    clearTimeout(timer);
    if (document.hidden || get('phase') !== 'allume') return;
    timer = setTimeout(read, Math.max(0, next - performance.now()));
  };
  const read = async () => {
    next = performance.now() + PAUSE;
    const now = await loadWishes(end.signal);
    if (end.signal.aborted) return;
    tell(now);
    plan();
  };
  const off = on('phase', plan);
  document.addEventListener('visibilitychange', plan, { signal: end.signal });
  return () => {
    off();
    clearTimeout(timer);
    end.abort();
  };
}
