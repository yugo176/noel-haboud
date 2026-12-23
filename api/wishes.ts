// /api/wishes : la porte du carnet de vœux, une fonction Vercel sans framework.
//   GET                                      les 150 derniers vœux
//   POST { text, name? }                     en ajoute un, après le filtre
//   POST { hide: id } + en-tête x-cle        cache un vœu ; { hide: id, show: true } le remet
//   GET + en-tête x-cle                      montre aussi les vœux cachés
// Pour cacher un vœu : curl https://ADRESSE/api/wishes -H "x-cle: $VOEUX_CLE" -d '{"hide":"IDENTIFIANT"}'
import { Redis } from '@upstash/redis';
import { createWishes } from '../lib/wishes/handlers.ts';

/** Paris, une seule région : la base doit être créée tout près. */
export const config = { maxDuration: 10, regions: ['cdg1'] };

// Variables posées par Vercel quand la base Upstash est reliée au projet (deux noms possibles).
const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

/** Sans base, le carnet reste fermé ; une ligne dans les journaux de Vercel dit pourquoi, sans rien montrer de secret. */
function connect(): Redis | null {
  if (!url || !token) {
    const missing = [!url && 'KV_REST_API_URL', !token && 'KV_REST_API_TOKEN'].filter(Boolean).join(' et ');
    console.warn(`Carnet de vœux fermé : il manque ${missing}. La base est-elle reliée au projet, sans préfixe ?`);
    return null;
  }
  try {
    return new Redis({
      url,
      token,
      enableTelemetry: false,
      enableAutoPipelining: false,
      retry: { retries: 1, backoff: () => 100 },
      // Une fonction, et non un signal unique : sinon une attente trop longue passerait pour une réponse vide.
      signal: () => AbortSignal.timeout(2500),
    });
  } catch {
    console.warn('Carnet de vœux fermé : KV_REST_API_URL est mal copiée, elle devrait commencer par https://');
    return null;
  }
}

const wishes = createWishes({ redis: connect(), secret: token ?? '', ownerKey: process.env.VOEUX_CLE });

export function GET(request: Request): Promise<Response> {
  return wishes.GET(request);
}

export function POST(request: Request): Promise<Response> {
  return wishes.POST(request);
}
