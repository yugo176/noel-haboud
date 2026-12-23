// Un petit Redis en mémoire, branché derrière le vrai client d'Upstash : mêmes commandes, aucun réseau.
import { errors, Redis } from '@upstash/redis';

type Arg = string | number;
type Zset = Map<string, number>;

export class FakeRedis {
  /** L'horloge de tout le test ; on l'avance à la main. */
  now = Date.UTC(2026, 11, 24, 12);
  /** « panne » répond par une erreur bavarde, « muet » ne répond jamais. */
  mode: 'ok' | 'panne' | 'muet' = 'ok';
  /** Commandes facturées par Upstash : EVAL compte pour une, plus une par redis.call ; MULTI et EXEC aussi. */
  billed: string[] = [];
  readonly data = new Map<string, { value: string | Zset; end: number }>();
  readonly client = new Redis({ request: (req) => this.request(req) as Promise<never> });

  private async request({ path = [], body }: { path?: string[]; body?: unknown }): Promise<unknown> {
    if (this.mode === 'muet') return new Promise(() => {});
    if (this.mode === 'panne') throw new errors.UpstashError('ERR max requests limit exceeded, command was: secret-interne');
    await Promise.resolve();
    if (path[0] === undefined) return { result: this.run(body as Arg[]) };
    if (path[0] === 'multi-exec') this.billed.push('MULTI', 'EXEC');
    return (body as Arg[][]).map((command) => ({ result: this.run(command) }));
  }

  private live(key: Arg) {
    const entry = this.data.get(String(key));
    if (entry && entry.end <= this.now) this.data.delete(String(key));
    return this.data.get(String(key));
  }

  zset(key: Arg): Zset {
    const entry = this.live(key) ?? { value: new Map(), end: Infinity };
    this.data.set(String(key), entry);
    return entry.value as Zset;
  }

  private ranks(key: Arg, from: Arg, to: Arg, rev = false): string[] {
    const all = [...this.zset(key)].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([m]) => m);
    if (rev) all.reverse();
    const at = (i: Arg) => Math.max(0, Number(i) < 0 ? all.length + Number(i) : Number(i));
    // Un dernier rang avant le début ne désigne rien.
    return Number(to) < -all.length ? [] : all.slice(at(from), at(to) + 1);
  }

  run(command: Arg[]): unknown {
    const [name = '', key = '', ...rest] = command;
    const verb = String(name).toUpperCase();
    this.billed.push(verb);
    switch (verb) {
      case 'MGET':
        return [key, ...rest].map((k) => this.live(k)?.value ?? null);
      case 'SET': {
        const [value, , seconds] = rest;
        this.data.set(String(key), { value: String(value), end: seconds ? this.now + Number(seconds) * 1000 : Infinity });
        return 'OK';
      }
      case 'INCR': {
        const entry = this.live(key)!;
        entry.value = String(Number(entry.value) + 1);
        return Number(entry.value);
      }
      case 'TTL':
        return Math.round((this.live(key)!.end - this.now) / 1000);
      case 'ZADD':
        this.zset(key).set(String(rest[1]), Number(rest[0]));
        return 1;
      case 'ZREM':
        return Number(this.zset(key).delete(String(rest[0])));
      case 'ZCARD':
        return this.zset(key).size;
      case 'ZRANGE': {
        const [from = 0, to = -1, option] = rest;
        if (option !== 'byscore') return this.ranks(key, from, to, option === 'rev');
        return this.ranks(key, 0, -1).filter((m) => this.zset(key).get(m)! >= Number(from) && this.zset(key).get(m)! <= Number(to));
      }
      case 'ZREMRANGEBYRANK':
        return this.ranks(key, rest[0]!, rest[1]!).filter((m) => this.zset(key).delete(m)).length;
      case 'EVAL': {
        const [count = 0, ...args] = rest;
        return this.script(String(key), args.slice(0, Number(count)), args.slice(Number(count)));
      }
      default:
        throw new Error(`Commande inconnue : ${verb}`);
    }
  }

  /** Joue le vrai texte du script : son Lua tout simple se traduit mot à mot. En Lua, les listes commencent à 1. */
  private script(lua: string, keys: Arg[], args: Arg[]): unknown {
    const js = lua
      .replace(/\blocal\b/g, 'let')
      .replace(/\bfor (\w+) = (\d+), (\d+) do\b/g, 'for (let $1 = $2; $1 <= $3; $1++) {')
      .replace(/\bif (.+?) then\b/g, 'if ($1) {')
      .replace(/\belse\b/g, '} else {')
      .replace(/\bend\b/g, '}')
      .replace(/\bor\b/g, '||')
      .replace(/\breturn \{(.+?)\}/g, 'return [$1];');
    const call = (...command: Arg[]) => {
      const reply = this.run(command.map(String));
      return Array.isArray(reply) ? [null, ...reply] : reply;
    };
    return new Function('KEYS', 'ARGV', 'redis', 'tonumber', js)([null, ...keys], [null, ...args.map(String)], { call }, Number);
  }
}
