// Lecture du fichier compact fabriqué par tools/tree/build.mjs.

export interface TreeFile {
  height: number;
  width: number;
  quant: { lo: [number, number, number]; size: number };
  /** Nombre d'aiguilles cumulé par lot : on peut n'en dessiner qu'une partie. */
  lots: number[];
  wires: number[];
  trunk: [number, number, number, number][];
  baubles: [number, number, number, number][];
  hooks: [number, number, number, number][];
  needlePos: Uint16Array;
  needleDir: Int8Array;
  needleMisc: Uint8Array;
  tubePos: Uint16Array;
  tubeCount: Uint8Array;
  tubeRad: Uint8Array;
  tubeSky: Uint8Array;
  snowPos: Uint16Array;
  snowNor: Int8Array;
  snowSky: Uint8Array;
  snowIdx: Uint32Array;
  bulbs: Float32Array;
}

const TYPES = { Uint8Array, Int8Array, Uint16Array, Int32Array } as const;

function undelta(a: Uint16Array, stride: number): Uint16Array {
  for (let i = stride; i < a.length; i++) a[i] = (a[i]! + a[i - stride]!) & 0xffff;
  return a;
}

export async function loadTree(url: string, onProgress?: (part: number) => void): Promise<TreeFile> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Sapin introuvable (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  let seen = 0;
  const count = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, out) {
      seen += chunk.byteLength;
      if (total) onProgress?.(Math.min(1, seen / total));
      out.enqueue(chunk);
    },
  });
  const raw = await new Response(res.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const view = new DataView(raw);
  if (view.getUint32(0, false) !== 0x5341504e) throw new Error('Fichier de sapin illisible');
  const n = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 8, n)));
  const start = 8 + n;
  const get = (name: string) => {
    const [offset, length, type] = head.sections[name] as [number, number, keyof typeof TYPES];
    return new TYPES[type](raw, start + offset, length);
  };
  const { lo, size } = head.quant;
  const bulbs = get('bulbs') as Uint16Array;
  const idx = get('snowIdx') as Int32Array;
  const snowIdx = new Uint32Array(idx.length);
  for (let i = 0, last = 0; i < idx.length; i++) snowIdx[i] = last += idx[i]!;
  return {
    ...head,
    needlePos: undelta(get('needlePos') as Uint16Array, 3),
    needleDir: get('needleDir') as Int8Array,
    needleMisc: get('needleMisc') as Uint8Array,
    tubePos: undelta(get('tubePos') as Uint16Array, 3),
    tubeCount: get('tubeCount') as Uint8Array,
    tubeRad: get('tubeRad') as Uint8Array,
    tubeSky: get('tubeSky') as Uint8Array,
    snowPos: undelta(get('snowPos') as Uint16Array, 3),
    snowNor: get('snowNor') as Int8Array,
    snowSky: get('snowSky') as Uint8Array,
    snowIdx,
    bulbs: Float32Array.from(bulbs, (v, i) => lo[i % 3]! + (v / 65535) * size),
  };
}
