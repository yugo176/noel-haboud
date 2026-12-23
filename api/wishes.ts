// /api/wishes : la porte du carnet de vœux, une fonction Vercel sans framework.
//   GET                                      les 150 derniers vœux
//   POST { text, name? }                     en ajoute un, après le filtre
//   POST { hide: id } + en-tête x-cle        cache un vœu ; { hide: id, show: true } le remet
//   GET + en-tête x-cle                      montre aussi les vœux cachés
// Pour cacher un vœu : curl https://ADRESSE/api/wishes -H "x-cle: $VOEUX_CLE" -d '{"hide":"IDENTIFIANT"}'
import { neon } from '@neondatabase/serverless';
import { Redis } from '@upstash/redis';
import { createWishes } from '../lib/wishes/handlers.ts';
import { createNeonStore, type Run } from '../lib/wishes/neon.ts';
import { createStore, type Store } from '../lib/wishes/store.ts';

/** Paris, une seule région : la base doit être créée tout près. */
export const config = { maxDuration: 10, regions: ['cdg1'] };

const { env } = process;
/** Au-delà, la base est trop lente : la page se passe d'elle. Un signal neuf à chaque requête. */
const signal = () => AbortSignal.timeout(2500);

/** L'adresse Postgres posée par Vercel quand la base Neon est reliée au projet, même si on lui a donné un préfixe. */
function postgres(): string | undefined {
  const names = Object.keys(env).filter((name) => /(^|_)(DATABASE|POSTGRES)_URL$/.test(name) && /^postgres(ql)?:\/\//.test(env[name]!));
  return env[names.find((name) => name === 'DATABASE_URL') ?? names[0] ?? ''];
}

function openNeon(url: string): Store {
  // Le connecteur accepte une adresse incomplète et n'échoue qu'au premier visiteur : autant le voir tout de suite.
  const { username, password, hostname, pathname } = new URL(url);
  if (!username || !password || !hostname || pathname.length < 2) throw new Error('adresse incomplète');
  const sql = neon(url);
  const once: Run = (steps) =>
    sql.transaction(
      steps.map(([text, values]) => sql.query(text, values)),
      // Chaque requête doit voir ce que le visiteur d'avant vient d'écrire : c'est ce qui rend le verrou utile.
      { isolationLevel: 'ReadCommitted', fetchOptions: { signal: signal() } },
    ) as ReturnType<Run>;
  return createNeonStore((steps) =>
    once(steps).catch(async (error: { sourceError?: unknown }) => {
      // Une coupure brève : on réessaie une fois. Un vœu déjà écrit sera reconnu comme un doublon.
      if (!(error.sourceError instanceof TypeError)) throw error;
      await new Promise((done) => setTimeout(done, 100));
      return once(steps);
    }),
  );
}

/** Sans base, le carnet reste fermé ; une ligne dans les journaux de Vercel dit pourquoi, sans rien montrer de secret. */
function connect(): { store: Store | null; secret: string } {
  const closed = (reason: string) => {
    console.warn(`Carnet de vœux fermé : ${reason}`);
    return { store: null, secret: '' };
  };
  const base = postgres();
  if (base) {
    try {
      return { store: openNeon(base), secret: base };
    } catch {
      return closed('l’adresse de la base Neon est mal copiée.');
    }
  }
  // Une base Upstash convient aussi (deux noms possibles).
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url && !token) return closed('il manque DATABASE_URL. La base Neon est-elle reliée au projet, et le site republié depuis ?');
  if (!url || !token) return closed(`il manque ${url ? 'KV_REST_API_TOKEN' : 'KV_REST_API_URL'}. La base est-elle reliée au projet, sans préfixe ?`);
  try {
    const redis = new Redis({ url, token, enableTelemetry: false, enableAutoPipelining: false, retry: { retries: 1, backoff: () => 100 }, signal });
    return { store: createStore(redis), secret: token };
  } catch {
    return closed('KV_REST_API_URL est mal copiée, elle devrait commencer par https://');
  }
}

const wishes = createWishes({ ...connect(), ownerKey: env.VOEUX_CLE });

export function GET(request: Request): Promise<Response> {
  return wishes.GET(request);
}

export function POST(request: Request): Promise<Response> {
  return wishes.POST(request);
}
