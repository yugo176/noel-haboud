// Prépare les sons de la page à partir des fichiers déposés dans sources/audio, sans jamais y toucher.
//   node tools/audio/prepare.mjs [dossier des originaux] [dossier de sortie]
// Chaque fichier est reconnu à son nom, mis au bon volume, puis écrit en .m4a dans public/audio.
// liste.json dit à la page ce qui existe : un son absent reste simplement muet.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const FROM = path.resolve(process.argv[2] ?? path.join(root, 'sources/audio'));
const TO = path.resolve(process.argv[3] ?? path.join(root, 'public/audio'));

const LONG = 60; // secondes : au-delà, un fichier au nom inconnu est la musique
const PEAK = -1.5; // crête maximale, en décibels
const SQUEEZE = 6; // décibels de crêtes qu'on accepte de raboter ; au-delà, on préfère un son plus doux

/** Pour chaque son : les mots à proposer, ceux qui le trahissent, le volume visé (LUFS), le débit, et les secondes gardées. */
const KINDS = {
  musique: { hint: ['musique', 'music'], words: /musi(que|c)/, level: -16, rate: '160k' },
  vent: { hint: ['vent', 'wind'], words: /\bvents?\b|wind(?!ow|ing| ?chime)/, level: -30, rate: '96k', keep: 24 },
  glace: { hint: ['glace', 'ice', 'crack'], words: /\bglace|\bice(?!land)|(?<!nut ?)crack(?!l)|craqu/, level: -20, rate: '96k', keep: 1.5 },
  // Le fichier est un verre qui éclate : on ne garde que les derniers éclats, clairs et légers. Le fracas ferait croire qu'une boule se casse.
  verre: { hint: ['verre', 'glass'], words: /verre|glass/, level: -24, rate: '96k', at: [0.785, 1.81], filter: 'highpass=f=1800' },
  goutte: { hint: ['goutte', 'drip'], words: /\bgouttes?\b|\bdrips?\b|\bdrops?\b/, level: -20, rate: '96k', at: [15.955, 16.4] },
  clochette: { hint: ['clochette', 'bell'], words: /cloch|chime|bell(?![aeiouy])/, level: -20, rate: '96k', keep: 5 },
};
const NAMES = Object.keys(KINDS);

/** Des sons tirés d'un autre fichier : un seul craquement net, et un seul tintement, sans le battement de la clochette qu'on agite. */
const PIECES = {
  perce: { from: 'glace', level: -20, rate: '96k', at: [1.315, 1.56] },
  tinte: { from: 'clochette', level: -20, rate: '96k', at: [0.275, 2.1] },
};

/* ---------- outils ---------- */
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const run = (tool, args) => {
  const r = spawnSync(tool, args, { maxBuffer: 2 ** 30, windowsHide: true });
  if (r.error) stop(r.error.code === 'ENOENT' ? `${tool} est introuvable : il faut installer ffmpeg.` : r.error.message);
  return { ok: r.status === 0, out: r.stdout, err: r.stderr.toString() };
};
const db = (x) => 10 ** (x / 20);
const fr = (x, digits = 1) => x.toFixed(digits).replace('.', ',');
const clock = (s) => (s < 60 ? `${fr(s)} s` : `${Math.floor(s / 60)} min ${String(Math.floor(s % 60)).padStart(2, '0')}`);
const either = (words) => [words.slice(0, -1).join(', '), words.at(-1)].filter(Boolean).join(' ou ');
const quote = (s) => `« ${s} »`;

/** Durée d'un fichier en secondes, ou rien si ce n'est pas un son. On le lit en entier : la durée que certains annoncent est fausse. */
const duration = (file) => run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']).out.length / 16000 || null;

/** Volume ressenti et crête, mesurés par loudnorm. Une seconde de silence en plus : il ne sait pas mesurer un son trop bref. */
function measure(file, filters = 'anull') {
  const { err } = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', `${filters},apad=pad_dur=1,loudnorm=print_format=json`, '-f', 'null', '-']);
  const { input_i, input_tp } = JSON.parse(err.slice(err.lastIndexOf('{'), err.lastIndexOf('}') + 1) || '{}');
  return { level: Number(input_i), peak: Number(input_tp) };
}

/** Le passage à garder : sans le silence du début, et un seul coup pour les sons brefs. */
function cut(file, name, length) {
  const { keep } = KINDS[name];
  // Le milieu d'un enregistrement de vent est plus régulier que ses bords. La page le raccorde ensuite en boucle.
  if (name === 'vent') return length > keep ? { start: (length - keep) / 2, end: (length + keep) / 2 } : { start: 0, end: length };

  const { out } = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '2', '-ar', '32000', '-f', 's16le', '-']);
  const pcm = new Int16Array(new Uint8Array(out).buffer);
  const step = 320; // 5 ms, deux voies
  const loud = Array.from({ length: Math.ceil(pcm.length / step) }, (_, i) => pcm.subarray(i * step, (i + 1) * step).reduce((m, x) => Math.max(m, Math.abs(x)), 0));
  const top = loud.reduce((m, x) => Math.max(m, x), 0);
  if (!top) return null;
  if (name === 'musique') return { start: Math.max(0, loud.findIndex((x) => x > top * db(-60)) * 0.005 - 0.05), end: length };

  // Dans une longue prise, on garde le coup le plus fort, en remontant jusqu'à son attaque.
  const long = length > keep * 3;
  const hit = loud.indexOf(top);
  let first = long ? hit : loud.findIndex((x) => x > top * db(-35));
  while (long && first > 0 && first > hit - 40 && loud[first - 1] > top * db(-30)) first--;
  const start = Math.max(0, first * 0.005 - 0.005);
  // On s'arrête quand le son s'est éteint, ou juste avant un autre coup. Des grelots qu'on secoue sonnent plus vite que ça : ils restent entiers.
  const strikes = (i) => loud[i] > top * db(-14) && loud[i] > 4 * Math.max(...loud.slice(i - 12, i - 1));
  const shaken = loud.some((_, i) => i > first + 14 && i < first + 120 && strikes(i));
  let last = first;
  let next = false;
  for (let quiet = 0; last < loud.length && last * 0.005 < start + keep && quiet < 50 && !next; last++) {
    quiet = loud[last] < top * db(-46) ? quiet + 1 : 0;
    next = !shaken && last >= first + 120 && strikes(last);
  }
  return { start, end: Math.min(length, start + keep, (last - (next ? 2 : 0)) * 0.005), single: long || next };
}

/** Convertit un fichier. Renvoie ce qu'il faut en dire, ou l'erreur rencontrée. */
function convert({ file, length }, name) {
  const { level, rate, at, filter } = KINDS[name] ?? PIECES[name];
  const part = at ? { start: at[0], end: Math.min(at[1], length) } : cut(file, name, length);
  if (!part) return { error: 'il ne contient que du silence' };
  const { start, end } = part;
  const filters = [`atrim=start=${start}:end=${end}`, 'asetpts=PTS-STARTPTS', 'aformat=channel_layouts=stereo'];
  if (filter) filters.push(filter);
  if (name !== 'musique' && name !== 'vent') {
    const fade = at ? (end - start) * 0.5 : Math.min(0.4, (end - start) * 0.3);
    filters.push('afade=t=in:d=0.004', `afade=t=out:st=${end - start - fade}:d=${fade}`);
  }
  const before = measure(file, filters.join());
  if (!Number.isFinite(before.level)) return { error: 'il est trop faible pour être mesuré' };
  // Un gain fixe calculé sur la mesure de loudnorm. Laissé seul, il remonterait les passages doux, et la montée du morceau disparaîtrait.
  const gain = Math.min(level - before.level, PEAK - before.peak + SQUEEZE);
  filters.push(`volume=${gain}dB`, 'aresample=192000', `alimiter=limit=${db(PEAK)}:attack=5:release=80:level=0:latency=1`, 'aresample=48000');

  fs.mkdirSync(TO, { recursive: true });
  const target = path.join(TO, `${name}.m4a`);
  const draft = path.join(TO, `${name}.en-cours.m4a`);
  // Le sommaire du fichier est placé au début : la page peut jouer la musique avant d'avoir tout reçu.
  const { ok, err } = run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-map', '0:a:0', '-af', filters.join(), '-c:a', 'aac', '-b:a', rate, '-movflags', '+faststart', draft]);
  try {
    if (!ok) throw new Error(err.trim().split('\n').at(-1));
    fs.renameSync(draft, target);
  } catch (e) {
    fs.rmSync(draft, { force: true });
    return { error: e.message };
  }
  return { ...part, target, ...measure(target) };
}

/* ---------- reconnaître les fichiers ---------- */
for (const p of [FROM, TO]) if (fs.existsSync(p) && !fs.statSync(p).isDirectory()) stop(`${p} est un fichier : il faut indiquer un dossier.`);
const inside = path.relative(FROM, TO);
if (!inside || !(inside.startsWith('..') || path.isAbsolute(inside))) stop('Le dossier de sortie ne peut pas être dans celui des originaux.');

/** Le nom en mots simples : sans accents, sans le numéro et l'auteur que Freesound met devant. */
const plain = (file) =>
  path.parse(file).name.replace(/^\d+__.+?__/, '').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();

/** Ce qu'un fichier peut être, le plus probable d'abord. */
function guess(name, length) {
  if (NAMES.includes(name)) return [name];
  const kinds = NAMES.filter((k) => KINDS[k].words.test(name));
  // Un son bref n'est pas la musique, même s'il vient d'une « music box ».
  if (kinds.length > 1 && kinds[0] === 'musique' && length < LONG / 2) return kinds.slice(1);
  // Un long fichier est la musique si rien ne dit le contraire. Une cloche ou un verre dans un titre ne dit pas le contraire.
  if (length >= LONG && kinds.every((k) => k === 'verre' || k === 'clochette')) return ['musique', ...kinds];
  return kinds;
}

const sounds = [];
const notes = [];
for (const f of fs.existsSync(FROM) ? fs.readdirSync(FROM, { recursive: true, withFileTypes: true }) : []) {
  if (!f.isFile() || /^(\..*|desktop\.ini|thumbs\.db)$/i.test(f.name)) continue;
  const file = path.join(f.parentPath, f.name);
  const show = quote(path.relative(FROM, file));
  const length = duration(file);
  const name = plain(file);
  if (length === null) notes.push(`${show} n'est pas un son lisible : ignoré.`);
  else sounds.push({ file, show, length, exact: NAMES.includes(name), kinds: guess(name, length), date: fs.statSync(file).mtimeMs });
}

// Les noms les plus clairs choisissent d'abord, puis les sons brefs, puis les fichiers les plus récents.
sounds.sort((a, b) => b.exact - a.exact || a.kinds.length - b.kinds.length || (a.length >= LONG) - (b.length >= LONG) || b.date - a.date);
const found = {};
for (const s of sounds) {
  const as = (k) => quote(k + path.extname(s.file).toLowerCase());
  const kind = s.kinds.find((k) => !found[k]);
  const [taken] = s.kinds;
  if (kind) {
    found[kind] = s;
    const rest = s.kinds.filter((k) => k !== kind);
    if (rest.length) notes.push(`${s.show} peut être ${either(s.kinds)} : pris pour ${kind}. Sinon, le renommer ${either(rest.map(as))}.`);
  } else if (taken) {
    notes.push(`${s.show} est en trop pour ${taken} : ${found[taken].show} est gardé. Pour l'inverse, le renommer ${as(taken)}${found[taken].exact ? " et retirer l'autre" : ''}.`);
  } else notes.push(`${s.show} (${clock(s.length)}) a un nom inconnu : ignoré. Le renommer ${either(NAMES)} si c'en est un.`);
}

/* ---------- convertir et raconter ---------- */
console.log(`\nOriginaux : ${FROM}`);
if (!sounds.length) console.log(fs.existsSync(FROM) ? 'Aucun son à préparer.' : "Ce dossier n'existe pas.");
for (const [name, { from }] of Object.entries(PIECES)) if (found[from]) found[name] = found[from];
const ALL = [...NAMES, ...Object.keys(PIECES)];
for (const name of ALL.filter((k) => found[k])) {
  const { show } = found[name];
  process.stdout.write(`  ${`${name}.m4a`.padEnd(15)}`);
  const r = convert(found[name], name);
  if (r.error) {
    console.log('échec');
    notes.push(`${show} n'a pas pu être converti : ${r.error}.`);
    continue;
  }
  const size = `${fr(fs.statSync(r.target).size / 1e6, 2)} Mo`;
  console.log(`${clock(duration(r.target)).padEnd(10)}${size.padEnd(10)}volume ${fr(r.level).padEnd(8)}crête ${fr(r.peak).padEnd(8)}${show}`);
  if (r.single) notes.push(`${name} : un seul coup gardé, celui de ${clock(r.start)}, dans ${show}.`);
  else if (r.start > 0.2 && name !== 'vent' && !(KINDS[name] ?? PIECES[name]).at) notes.push(`${name} : ${clock(r.start)} de silence en moins au début de ${show}.`);
  if (name === 'musique' && KINDS.musique.level - r.level > 1) notes.push(`musique : laissée plus douce que prévu (${fr(r.level)} au lieu de ${KINDS.musique.level}), pour ne pas écraser ses notes fortes.`);
}

// Un son préparé une fois précédente reste valable : la liste dit ce qui est vraiment dans le dossier.
const ready = {};
for (const name of ALL) {
  const file = path.join(TO, `${name}.m4a`);
  if (!fs.existsSync(file)) continue;
  const length = duration(file);
  if (length) ready[name] = +length.toFixed(2);
  else notes.push(`${name}.m4a, déjà dans le dossier de sortie, n'est pas un son lisible : la page l'ignorera. Le mieux est de l'effacer.`);
}
for (const name of NAMES.filter((k) => !found[k])) {
  if (ready[name]) {
    notes.push(`${name} : pas d'original cette fois, la version déjà préparée est gardée. Pour l'enlever, effacer ${name}.m4a du dossier de sortie, puis relancer.`);
    continue;
  }
  const long = name === 'musique' && sounds.find((s) => s.length >= LONG);
  const maybe = long ? ` Si c'est ${long.show}, le renommer ${quote(name + path.extname(long.file).toLowerCase())}.` : '';
  notes.push(`Il manque ${name} : déposer un fichier dont le nom contient ${either(KINDS[name].hint.map(quote))}.${maybe}`);
}
// Le dernier son retiré, la liste est vidée : sinon la page le chercherait encore.
const list = path.join(TO, 'liste.json');
const any = Object.keys(ready).length > 0;
if (any || fs.existsSync(list)) {
  fs.writeFileSync(list, JSON.stringify(ready, null, 2) + '\n');
  console.log(`${any ? 'Sons prêts dans' : 'Plus aucun son dans'} : ${TO}`);
}
if (notes.length) console.log(`\nÀ savoir :\n${notes.map((n) => `  - ${n}`).join('\n')}`);
