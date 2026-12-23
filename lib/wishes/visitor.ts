// Reconnaître un visiteur sans jamais garder son adresse.
import { createHmac } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import type { Visitor } from './store.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Une maison entière partage son adresse IPv4, ou les quatre premiers blocs (/64) de son IPv6. */
function household(ip: string): string {
  if (isIPv4(ip)) return ip;
  const mapped = /^::ffff:([\d.]+)$/i.exec(ip)?.[1];
  if (mapped) return mapped;
  const [head = '', tail] = ip.split('::');
  const left = head.split(':').filter(Boolean);
  const right = (tail ?? '').split(':').filter(Boolean);
  const gap = tail === undefined ? 0 : 8 - left.length - right.length;
  const blocks = [...left, ...Array<string>(gap).fill('0'), ...right];
  return blocks.slice(0, 4).map((b) => parseInt(b, 16).toString(16)).join(':');
}

/**
 * Empreinte à clé (HMAC) de l'adresse et du jour : elle change chaque matin, et l'adresse ne peut pas être retrouvée
 * sans la clé. La clé est l'adresse secrète de la base (ou son jeton), déjà présent dans les variables d'environnement de Vercel :
 * rien de plus à régler, et rien à écrire dans le code.
 */
export function visitorOf(request: Request, secret: string, at: number): Visitor {
  // Sur Vercel, ces en-têtes sont posés par la plateforme : un visiteur ne peut pas les inventer.
  const given = (request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim();
  const known = isIPv4(given) || isIPv6(given);
  const who = known ? household(given) : 'sans adresse';
  // La journée tourne à 4 h (temps universel), quand presque tout le monde dort en France : les limites repartent alors à zéro.
  const clock = at - 4 * HOUR;
  const day = Math.floor(clock / DAY);
  const print = (d: number) => createHmac('sha256', secret).update(`voeux|${d}|${who}`).digest('base64url').slice(0, 22);
  return { today: print(day), yesterday: print(day - 1), known, left: Math.ceil((DAY - (clock % DAY)) / 1000) };
}

/** Empreinte courte d'un texte, pour reconnaître un vœu envoyé deux fois. */
export const markOf = (text: string, secret: string) =>
  createHmac('sha256', secret).update(`texte|${text}`).digest('base64url').slice(0, 16);
