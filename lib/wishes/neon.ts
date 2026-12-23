// Le carnet de vœux dans Postgres (Neon) : une seule table, créée toute seule au premier vœu.
import { randomBytes } from 'node:crypto';
import { DAY, EVERYONE, HIDDEN_MAX, LIMITS, MINUTE, SHOWN, VISIBLE_MAX, type Store, type Wish } from './store.ts';

export type Step = [text: string, values?: unknown[]];
type Row = Record<string, unknown>;
/** Joue des requêtes l'une après l'autre, toutes ou aucune, et rend les lignes de chacune. */
export type Run = (steps: Step[]) => Promise<Row[][]>;

const TABLE: Step = [`
create table if not exists voeux_du_lac (
  id text primary key,
  text text not null,
  name text not null,
  at bigint not null,
  hidden boolean not null default false,
  visitor text,
  mark text
)`];

/** Un seul vœu s'écrit à la fois : personne ne passe entre la vérification et l'écriture. */
const LOCK: Step = ['select pg_advisory_xact_lock(2412)'];

/**
 * Tout est vérifié, puis écrit s'il le faut. Un refus n'écrit rien, donc personne n'épuise la limite commune en insistant.
 * $1 à $4 : identifiant, texte, prénom, date. $5 : empreinte du texte. $6, $7 : visiteur aujourd'hui, puis hier.
 * $8 : début de la journée. $9 à $12 : plafonds (jour de tous, jour, minute de tous, dix minutes).
 */
const ADD = `
with twin as (
  select id, text, name, at from voeux_du_lac
  where mark = $5::text and visitor in ($6::text, $7::text) and at > $4::bigint - ${DAY * 1000}
  order by at desc limit 1
), seen as (
  select
    count(*) filter (where at >= $8::bigint) as all_day,
    count(*) filter (where visitor = $6::text) as day,
    count(*) filter (where at > $4::bigint - ${MINUTE * 1000}) as all_minute,
    min(at) filter (where at > $4::bigint - ${MINUTE * 1000}) as minute_from,
    count(*) filter (where visitor = $6::text and at > $4::bigint - ${10 * MINUTE * 1000}) as ten,
    min(at) filter (where visitor = $6::text and at > $4::bigint - ${10 * MINUTE * 1000}) as ten_from
  from voeux_du_lac
), verdict as (
  select case
    when exists (select 1 from twin) then 'deja'
    when all_day >= $9::int or day >= $10::int then 'jour'
    when all_minute >= $11::int then 'minute'
    when ten >= $12::int then 'dix'
    else 'ok' end as state, minute_from, ten_from
  from seen
), made as (
  insert into voeux_du_lac (id, text, name, at, visitor, mark)
  select $1::text, $2::text, $3::text, $4::bigint, $6::text, $5::text from verdict where state = 'ok'
)
select state, minute_from::float8 as minute_from, ten_from::float8 as ten_from,
  twin.id, twin.text, twin.name, twin.at::float8 as at
from verdict left join twin on true`;

/** Après un jour, les empreintes ne servent plus à rien : elles s'effacent, il ne reste que les vœux. */
const FORGET = `update voeux_du_lac set visitor = null, mark = null where visitor is not null and at <= $1::bigint - ${DAY * 1000}`;

/** Le carnet ne grossit pas sans fin : les plus anciens laissent leur place. */
const PRUNE: Step = [`
delete from voeux_du_lac where id in (
  select id from (select id, hidden, row_number() over (partition by hidden order by at desc, id desc) as rank from voeux_du_lac) as ranked
  where rank > case when hidden then ${HIDDEN_MAX} else ${VISIBLE_MAX} end
)`];

const LIST = 'select id, text, name, at::float8 as at from voeux_du_lac where not hidden order by at desc, voeux_du_lac.id desc limit';
const COUNT: Step = ['select count(*)::int as total from voeux_du_lac where not hidden'];

const wishOf = (row: Row): Wish => ({ id: String(row.id), text: String(row.text), name: String(row.name), at: Number(row.at) });
const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code;

export function createNeonStore(query: Run): Store {
  /** Une base toute neuve n'a pas encore sa table : on la crée, puis on recommence. */
  async function run(...steps: Step[]): Promise<Row[][]> {
    try {
      return await query(steps);
    } catch (error) {
      if (codeOf(error) !== '42P01') throw error;
      // Deux visiteurs peuvent la créer au même instant : l'un des deux échoue, et ce n'est pas grave.
      await query([TABLE]).catch(() => {});
      return query(steps);
    }
  }

  return {
    async newest() {
      const [wishes = [], count = []] = await run([`${LIST} ${SHOWN}`], COUNT);
      return { wishes: wishes.map(wishOf), total: Number(count[0]?.total ?? 0) };
    },

    async everything() {
      const [wishes = [], count = [], hidden = []] = await run(
        [`${LIST} ${SHOWN}`],
        COUNT,
        ['select id, text, name, at::float8 as at from voeux_du_lac where hidden'],
      );
      const all = [...wishes.map(wishOf), ...hidden.map((row) => ({ ...wishOf(row), hidden: true as const }))];
      return { wishes: all.sort((a, b) => b.at - a.at), total: Number(count[0]?.total ?? 0) };
    },

    async add({ today, yesterday, known, left }, mark, text, name, at) {
      const wish: Wish = { id: `${at.toString(36)}-${randomBytes(4).toString('hex')}`, text, name, at };
      const [perDay, perTen] = LIMITS[known ? 'known' : 'unknown'];
      const dawn = at - (DAY - left) * 1000;
      const [, answer = []] = await run(
        LOCK,
        [ADD, [wish.id, text, name, at, mark, today, yesterday, dawn, EVERYONE[0], perDay, EVERYONE[1], perTen]],
        [FORGET, [at]],
        PRUNE,
      );
      const row = answer[0] ?? {};
      const until = (from: unknown, seconds: number) => (Number(from) - at) / 1000 + seconds;
      switch (row.state) {
        case 'ok':
          return ['ok', wish];
        case 'deja':
          return ['deja', wishOf(row)];
        case 'minute':
          return ['vite', until(row.minute_from, MINUTE), 'minute'];
        case 'dix':
          return ['vite', until(row.ten_from, 10 * MINUTE), 'dix'];
        case 'jour':
          return ['vite', left, 'jour'];
        default:
          throw new Error('réponse inattendue');
      }
    },

    async move(id, show) {
      const [rows = []] = await run([
        'update voeux_du_lac set hidden = $2::boolean where id = $1::text returning id, text, name, at::float8 as at',
        [id, !show],
      ]);
      return rows[0] ? wishOf(rows[0]) : null;
    },
  };
}
