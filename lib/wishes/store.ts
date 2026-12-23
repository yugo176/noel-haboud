// Le carnet de vœux dans Redis : deux listes rangées par date, les visibles et les cachés.
import { randomBytes } from 'node:crypto';
import type { Redis } from '@upstash/redis';

export interface Wish {
  id: string;
  text: string;
  name: string;
  at: number;
  hidden?: true;
}

const VISIBLE = 'voeux:visibles';
const HIDDEN = 'voeux:caches';
/** 3000 vœux au plus, les deux listes comprises. */
export const [VISIBLE_MAX, HIDDEN_MAX] = [2500, 500];
const KEEP = { [VISIBLE]: VISIBLE_MAX, [HIDDEN]: HIDDEN_MAX };
export const SHOWN = 150;

export const MINUTE = 60;
export const DAY = 24 * 60 * MINUTE;
/** Tous visiteurs réunis, par jour puis par minute : assez pour une fête, trop peu pour un robot. */
export const EVERYONE = [800, 30] as const;
/** Par jour, puis en dix minutes : une famille entière partage la même adresse. Sans adresse, un seul petit seau pour tous. */
export const LIMITS = { known: [24, 8], unknown: [8, 3] } as const;

/**
 * Ajoute un vœu d'un seul geste : tout est vérifié, puis tout est écrit, sans que personne passe entre les deux.
 * Un refus n'écrit rien, donc personne ne peut épuiser la limite commune en insistant.
 * Les dix minutes d'un visiteur repartent à chacun de ses vœux ; les autres compteurs s'effacent à heure fixe.
 * KEYS : doublon d'aujourd'hui, doublon d'hier, compteurs (jour de tous, jour, minute de tous, dix minutes), vœux visibles.
 * ARGV : vœu, date, puis les plafonds et les durées des compteurs, durée du doublon, dernier rang à effacer.
 */
export const ADD = `
local vu = redis.call('MGET', KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5], KEYS[6])
if vu[1] or vu[2] then return {'deja', vu[1] or vu[2]} end
for i = 3, 6 do
  if tonumber(vu[i] or 0) >= tonumber(ARGV[i]) then return {'vite', redis.call('TTL', KEYS[i]), KEYS[i]} end
end
for i = 3, 5 do
  if vu[i] then redis.call('INCR', KEYS[i]) else redis.call('SET', KEYS[i], 1, 'EX', ARGV[i + 4]) end
end
redis.call('SET', KEYS[6], tonumber(vu[6] or 0) + 1, 'EX', ARGV[10])
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[11])
redis.call('ZADD', KEYS[7], ARGV[2], ARGV[1])
redis.call('ZREMRANGEBYRANK', KEYS[7], 0, ARGV[12])
return {'ok', ARGV[1]}`;

export interface Visitor {
  /** Empreintes d'aujourd'hui et d'hier ; jamais l'adresse elle-même. */
  today: string;
  yesterday: string;
  known: boolean;
  /** Secondes qui restent avant le jour suivant. */
  left: number;
}

/** Ce qu'un carnet sait faire, que la base soit Redis (Upstash) ou Postgres (Neon). */
export interface Store {
  /** Les plus récents d'abord, et le nombre de vœux visibles. */
  newest(): Promise<{ wishes: Wish[]; total: number }>;
  /** La même liste, avec les vœux cachés. */
  everything(): Promise<{ wishes: Wish[]; total: number }>;
  /** Ajoute un vœu, rend le premier si c'est un doublon, ou dit combien de secondes patienter et à cause de quelle limite. */
  add(visitor: Visitor, mark: string, text: string, name: string, at: number): Promise<['ok' | 'deja', Wish] | ['vite', number, string]>;
  /** Cache un vœu, ou le remet à sa place. Rend null s'il n'existe pas. */
  move(id: string, show: boolean): Promise<Wish | null>;
}

/** Une petite mémoire, vidée quand elle déborde. */
function remember<T>(memory: Map<string, T>, key: string, value: T) {
  if (memory.size >= 1000) memory.clear();
  memory.set(key, value);
}

/**
 * Commandes comptées par Upstash (500 000 par mois dans l'offre gratuite) :
 *   GET public 2, GET de la maison 3 ;
 *   POST accepté 9 (EVAL + 8), refusé par une limite 3, doublon 2 ; cacher ou remontrer 7.
 * Un doublon ou un refus que cette instance connaît déjà ne coûte rien : un robot qui insiste ne vide pas la réserve.
 */
export function createStore(redis: Redis): Store {
  const received = new Map<string, Wish>();
  /** Compteurs pleins, et l'heure où ils se videront. */
  const full = new Map<string, number>();
  return {
    async newest() {
      const [wishes, total] = await redis
        .pipeline()
        .zrange<Wish[]>(VISIBLE, 0, SHOWN - 1, { rev: true })
        .zcard(VISIBLE)
        .exec<[Wish[], number]>();
      return { wishes, total };
    },

    async everything() {
      const [seen, total, hidden] = await redis
        .pipeline()
        .zrange<Wish[]>(VISIBLE, 0, SHOWN - 1, { rev: true })
        .zcard(VISIBLE)
        .zrange<Wish[]>(HIDDEN, 0, -1, { rev: true })
        .exec<[Wish[], number, Wish[]]>();
      const wishes = [...seen, ...hidden.map((w) => ({ ...w, hidden: true as const }))].sort((a, b) => b.at - a.at);
      return { wishes, total };
    },

    async add({ today, yesterday, known, left }, mark, text, name, at) {
      const twins = [`voeux:deja:${today}:${mark}`, `voeux:deja:${yesterday}:${mark}`] as const;
      const twin = received.get(twins[0]) ?? received.get(twins[1]);
      if (twin && at - twin.at < DAY * 1000) return ['deja', twin];
      const counters = ['voeux:tous:jour', `voeux:jour:${today}`, 'voeux:tous:minute', `voeux:dix:${today}`];
      const busy = counters.find((key) => (full.get(key) ?? 0) > at);
      if (busy) return ['vite', (full.get(busy)! - at) / 1000, busy];

      // La date ouvre l'identifiant : on retrouve un vœu sans parcourir la liste.
      const wish: Wish = { id: `${at.toString(36)}-${randomBytes(4).toString('hex')}`, text, name, at };
      const [perDay, perTen] = LIMITS[known ? 'known' : 'unknown'];
      const answer: ['ok' | 'deja', Wish] | ['vite', number, string] = await redis.eval(
        ADD,
        [...twins, ...counters, VISIBLE],
        [wish, at, EVERYONE[0], perDay, EVERYONE[1], perTen, left, left, MINUTE, 10 * MINUTE, DAY, -KEEP[VISIBLE] - 1],
      );
      if (answer[0] === 'vite') remember(full, answer[2], at + answer[1] * 1000);
      else remember(received, twins[0], answer[1]);
      return answer;
    },

    async move(id, show) {
      const at = parseInt(id, 36);
      const [from, to] = show ? ([HIDDEN, VISIBLE] as const) : ([VISIBLE, HIDDEN] as const);
      const [here, there] = await redis
        .pipeline()
        .zrange<Wish[]>(from, at, at, { byScore: true })
        .zrange<Wish[]>(to, at, at, { byScore: true })
        .exec<[Wish[], Wish[]]>();
      const wish = here.find((w) => w.id === id);
      if (!wish) return there.find((w) => w.id === id) ?? null;
      await redis
        .multi()
        .zadd(to, { score: at, member: wish })
        .zrem(from, wish)
        .zremrangebyrank(to, 0, -KEEP[to] - 1)
        .exec();
      return wish;
    },
  };
}
