import { get, on, set, type Phase } from '../state';
import { pitch, SCORE, STAR } from './score';

const FOLDER = '/audio/';
const FILES = ['musique', 'glace', 'clochette', 'tinte', 'perce', 'goutte', 'verre', 'vent'];
const MEMORY = 'sapin-son';
const OPEN = 20_000; // hertz : tout passe
const ICE = 320; // sous la glace, avant que la lumière monte
const UNDER = 500; // quand on regarde depuis l'autre côté
const TAIL = 2; // secondes de fondu au bout du fichier : assez court pour ne pas manger le dernier accord
const OUT = 0.8; // le limiteur remonte tout d'un cinquième : on baisse d'autant avant lui
const VOICES = 6; // sons brefs en même temps
const GAP = 0.06; // secondes entre deux fois le même son

/** glace : la grande fissure. perce : un seul craquement net. verre : de petits éclats. goutte : une goutte d'eau. clochette : celle qu'on agite. tinte : une seule note. */
export type Effect = 'glace' | 'perce' | 'verre' | 'goutte' | 'clochette' | 'tinte';

/** Force (1 : tel quel), vitesse (1 : à sa hauteur), côté (-1 : à gauche, 1 : à droite), attente en secondes. */
export interface Hit {
  level?: number;
  rate?: number;
  pan?: number;
  after?: number;
}

interface Voice {
  name: Effect;
  at: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const plays = (phase: Phase) => phase === 'montee' || phase === 'allume';

/** Fréquence que la glace laisse passer : elle s'ouvre peu à peu, et tout à fait quand l'étoile s'allume. */
export const cutoff = (montee: number) => ICE * (OPEN / ICE) ** clamp(montee);

/** La même en centièmes de demi-ton, comme l'oreille compte : un filtre glisse alors aussi vite dans les graves que dans les aigus. */
export const cents = (hertz: number) => 1200 * Math.log2(hertz / OPEN);

/** Ce qu'on doit entendre à chaque moment : le vent tant que le sapin est éteint, et rien d'autre que la glace pendant le silence. */
export function mix(phase: Phase, montee: number) {
  const up = phase === 'allume' ? 1 : clamp(montee);
  return {
    music: plays(phase) ? 0.6 + 0.4 * up : 0,
    hertz: cutoff(up),
    wind: plays(phase) ? 0.45 : phase === 'ouverture' || phase === 'appel' ? 0.9 : 0,
  };
}

/** Mène un réglage ailleurs en `time` secondes, à 2 % près, en partant d'où il en est : jamais de saut, donc jamais de clic. */
export function ramp(param: Pick<AudioParam, 'cancelScheduledValues' | 'setTargetAtTime'>, to: number, at: number, time: number) {
  param.cancelScheduledValues(at);
  param.setTargetAtTime(to, at, time / 4);
}

/**
 * La place d'un son de plus : des gestes rapides ne doivent pas s'empiler. Trop près du même son, il n'est pas joué.
 * Sinon, combien d'anciens éteindre, et la part de volume qui lui reste : six sons ensemble ne sont pas plus forts qu'un seul.
 */
export function room(voices: readonly Pick<Voice, 'name' | 'at'>[], name: Effect, at: number) {
  if (voices.some((v) => v.name === name && Math.abs(at - v.at) < GAP)) return null;
  const count = Math.min(VOICES, voices.length + 1);
  return { drop: voices.length + 1 - count, share: 1 / Math.sqrt(count) };
}

/** Fond la fin d'un son dans son début, sur `n` valeurs. Renvoie où boucler pour qu'on n'entende pas le raccord. */
export function seam(data: Float32Array, n: number) {
  const end = data.length - n;
  for (let i = 0; i < n; i++) data[i] = data[i]! * Math.sqrt(i / n) + data[end + i]! * Math.sqrt(1 - i / n);
  return end;
}

/** En navigation privée, la mémoire du navigateur peut être fermée : on fait sans. */
const safely = <R>(fn: () => R) => {
  try {
    return fn();
  } catch {
    return null;
  }
};

/** Branche la table de mixage : la musique sous sa glace, le vent et les sons brefs, puis l'autre côté, la sortie et un limiteur. */
function plug(music: HTMLAudioElement) {
  // iPhone en mode silencieux : Safari tairait la glace, puis laisserait passer la musique. Ici tout s'entend, comme une vidéo ; 'ambient' ferait tout taire.
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
  if (audioSession) audioSession.type = 'playback';
  const ctx = new AudioContext({ latencyHint: 'balanced' }); // un peu de réserve : le dessin occupe déjà la machine
  const veil = (hertz: number) => new BiquadFilterNode(ctx, { type: 'lowpass', Q: -3, frequency: OPEN, detune: cents(hertz) });
  const mute = () => new GainNode(ctx, { gain: 0 });
  const [tape, level, wind] = [mute(), mute(), mute()];
  const ice = veil(mix(get('phase'), get('montee')).hertz);
  const under = veil(get('dessous') ? UNDER : OPEN);
  const out = new GainNode(ctx, { gain: OUT });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.2 });
  ctx.createMediaElementSource(music).connect(tape).connect(ice).connect(level).connect(under);
  wind.connect(under).connect(out).connect(limiter).connect(ctx.destination);
  return { ctx, tape, level, wind, ice, under, out };
}

/** Le son de la page : il suit l'histoire tout seul, et reste muet pour chaque fichier qui manque. */
export class Sound {
  // La musique est jouée au fil du téléchargement. Dépliée en mémoire, elle prendrait plus de 50 Mo sur un téléphone, et il faudrait l'avoir reçue en entier.
  private music = new Audio();
  private sounds = new Map<string, AudioBuffer>();
  private voices: Voice[] = [];
  private desk: ReturnType<typeof plug> | null = null;
  private awake = false;
  private list?: Promise<Record<string, number>>;
  private asked = false;
  private blessed = false;
  // Une seule attente à la fois : avant de s'endormir, ou pour vérifier qu'on est bien réveillé.
  private later?: ReturnType<typeof setTimeout>;
  // Dernier geste reçu alors que le son n'était encore jamais parti. Infini : aucun geste pour l'instant.
  private opened = Infinity;
  // Secondes de montée déjà parcourues par la lumière, et la dernière fois qu'elle a bougé.
  private lit = 0;
  private moved = 0;

  constructor() {
    if (safely(() => localStorage.getItem(MEMORY)) === 'non') set('son', false);
    on('phase', (phase, before) => {
      this.load();
      if (phase === before) return;
      // Le silence tombe d'un coup ; quand l'histoire recommence, tout s'éloigne doucement.
      this.follow(phase === 'silence' ? 0.15 : phase === 'ouverture' ? 2 : 0.3);
      if (phase === 'silence') this.crack();
      else if (phase === 'montee') {
        this.lit = 0;
        this.moved = performance.now();
        this.music.pause();
        this.tend();
      } else if (phase === 'allume') {
        // La clochette, sur la note de la musique, puis deux gouttes de lumière dans le même accord.
        this.hit('clochette', { level: 0.5, rate: STAR, pan: -0.15 });
        this.hit('tinte', { level: 0.16, rate: pitch(0.99), pan: 0.3, after: 0.45 });
        this.hit('tinte', { level: 0.12, rate: pitch(0.7), pan: -0.35, after: 0.9 });
      }
    });
    on('montee', () => {
      if (get('phase') !== 'montee') return;
      const now = performance.now();
      // La lumière suit la musique. Sans elle, elle avance image par image, de 50 ms au plus : onglet caché, elle s'arrête.
      this.lit = this.since ?? this.lit + Math.min(now - this.moved, 50) / 1000;
      this.moved = now;
      this.follow(0.25);
    });
    on('dessous', (under) => this.slide(this.desk?.under.detune, under ? cents(UNDER) : 0, 1.5));
    on('son', (son, before) => {
      if (son === before) return;
      // Le sapin s'est allumé en silence, et le premier appui est pour ce bouton. Doigt levé, la musique part ; le clic qui suit aussitôt ne doit pas la couper.
      if (!son && plays(get('phase')) && performance.now() - this.opened < 700) return queueMicrotask(() => set('son', true));
      safely(() => localStorage.setItem(MEMORY, son ? 'oui' : 'non'));
      if (!son) return this.sleep();
      this.load();
      this.unlock();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.sleep();
      else if (get('son')) this.wake();
    });
    // Pause demandée depuis le téléphone ou les écouteurs : elle vaut le bouton de la page. Sinon, le geste suivant relancerait la musique.
    navigator.mediaSession?.setActionHandler('pause', () => set('son', false));
    navigator.mediaSession?.setActionHandler('play', () => {
      if (document.hidden) return;
      set('son', true);
      this.unlock();
    });
    this.music.addEventListener('ended', () => this.tend());
    this.music.addEventListener('timeupdate', () => {
      const left = this.music.duration - this.music.currentTime;
      if (left < TAIL) this.slide(this.desk?.tape.gain, 0, Math.max(left, 0.05));
    });
  }

  /**
   * À appeler à chaque fin de geste : doigt levé, touche relâchée, clic. Les navigateurs n'acceptent le son que là, et un iPhone
   * peut le reprendre à tout moment (appel, écran verrouillé) : chaque geste vérifie donc que tout tourne encore.
   */
  unlock() {
    if (!get('son')) return;
    const first = !this.desk;
    const { ctx } = (this.desk ??= plug(this.music));
    // Chrome fait parfois avancer l'horloge dès la création : le premier geste compte donc toujours.
    if (first || !ctx.currentTime) this.opened = performance.now();
    if (this.awake && ctx.state === 'running') this.tend();
    else this.wake();
    if (!this.blessed) this.bless();
    if (first && get('phase') === 'silence') this.crack();
  }

  /** Temps écoulé depuis le début de la montée, tel qu'on l'entend. Rien si la musique ne joue pas : la lumière monte alors seule. */
  get since(): number | null {
    if (!this.desk || !this.awake || this.desk.ctx.state !== 'running' || this.music.paused || this.music.readyState < 3) return null;
    return this.music.currentTime - SCORE.start - (this.desk.ctx.outputLatency || 0);
  }

  /** Un son bref pour un geste du visiteur, par exemple une boule qu'on accroche. */
  play(name: Effect, hit?: Hit) {
    if (get('phase') !== 'silence') this.hit(name, hit);
  }

  /** Quelque chose traverse la glace : un craquement, et quelques éclats qui retombent. */
  pierce(level: number, pan = 0) {
    this.play('perce', { level, rate: 0.9 + Math.random() * 0.3, pan });
    this.play('verre', { level: level * 0.55, rate: 1 + Math.random() * 0.25, pan, after: 0.03 });
  }

  /** Une goutte d'eau : claire pour ce qui sort du lac, plus grave pour ce qui y retombe. */
  drip(level: number, out: boolean, pan = 0) {
    this.play('goutte', { level, rate: (out ? 1 : 0.62) * (0.92 + Math.random() * 0.2), pan, after: out ? 0.05 : 0 });
  }

  /** Une note claire, toujours juste avec la musique. high : de 0, grave, à 1, aiguë. */
  chime(high: number, level: number, pan = 0) {
    this.play('tinte', { level, rate: pitch(high), pan });
  }

  /** Rien n'est demandé avant que la page soit prête. Son coupé, on ne lit que la liste : sans elle, pas de bouton pour le remettre. */
  private async load() {
    if (get('phase') === 'chargement') return;
    this.list ??= fetch(`${FOLDER}liste.json`).then((r) => (r.status === 404 ? {} : r.json())).catch(() => {
      this.list = undefined; // réseau coupé : on redemandera à l'étape suivante
      return {};
    });
    const list = await this.list;
    const files = FILES.filter((name) => list[name]);
    set('audible', files.length > 0);
    if (!files.length || this.asked || !get('son')) return;
    this.asked = true;
    const decoder = new OfflineAudioContext(2, 1, 48_000);
    for (const name of files) {
      const url = `${FOLDER}${name}.m4a`;
      if (name === 'musique') {
        this.music.src = url;
        this.music.currentTime = this.cue; // le navigateur commence par ce passage : il est prêt quand la lumière part
        this.tend();
        continue;
      }
      fetch(url).then((r) => r.arrayBuffer()).then((file) => decoder.decodeAudioData(file)).then((buffer) => {
        this.sounds.set(name, buffer);
        this.blow();
      }).catch(() => {});
    }
  }

  private wake() {
    if (!this.desk) return;
    this.awake = true;
    this.desk.ctx.resume().catch(() => {});
    this.slide(this.desk.out.gain, OUT, 1);
    this.blow();
    this.follow(this.rise);
    this.tend();
  }

  /** Baisse tout, puis laisse la machine se reposer. */
  private sleep() {
    if (!this.desk) return;
    const { ctx, out } = this.desk;
    this.awake = false;
    this.slide(out.gain, 0, 0.3);
    clearTimeout(this.later);
    this.later = setTimeout(() => {
      this.music.pause();
      ctx.suspend().catch(() => {});
    }, 500);
  }

  /** Secondes pour faire venir la musique : vite quand la lumière monte, doucement si la fête a déjà commencé. */
  private get rise() {
    return get('phase') === 'allume' ? 3 : 0.3;
  }

  /** Où en est la lumière dans le morceau : l'étoile doit s'allumer sur sa note. */
  private get cue() {
    return SCORE.start + this.lit;
  }

  /** Veille à ce que tout tourne. La musique joue seulement quand on doit l'entendre : arrivée au bout, ou arrêtée par le téléphone, elle repart. */
  private tend() {
    if (!this.desk || !this.awake) return;
    const { ctx } = this.desk;
    const at = ctx.currentTime;
    clearTimeout(this.later);
    this.later = setTimeout(() => {
      // Après un appel ou l'écran verrouillé, un iPhone peut dire que le son tourne alors que son horloge est arrêtée : l'éteindre vraiment le relance.
      if (ctx.state !== 'suspended' && ctx.currentTime === at) ctx.suspend().then(() => ctx.resume()).catch(() => {});
    }, 400);
    if (this.music.error) this.music.load(); // le réseau a lâché en route : on redemande le morceau
    if (!plays(get('phase')) || !this.music.paused) return;
    // Pendant la montée, elle rejoint la lumière. Déjà au bon endroit, on n'y touche pas : tout saut la fait attendre.
    if (get('phase') === 'montee' && Math.abs(this.music.currentTime - this.cue) > 0.05) this.music.currentTime = this.cue;
    this.music.play().then(() => this.slide(this.desk?.tape.gain, 1, this.rise)).catch(() => {});
  }

  /** Safari ne laisse jouer plus tard que ce qui a déjà démarré pendant un geste : on lance la musique et on l'arrête aussitôt. */
  private bless() {
    if (!this.music.paused) {
      this.blessed = true;
      return;
    }
    const started = this.music.play();
    this.music.pause();
    started.then(() => (this.blessed = true), (e: DOMException) => (this.blessed = e.name !== 'NotAllowedError'));
  }

  /** Règle la musique, sa glace et le vent d'après l'histoire. */
  private follow(time: number) {
    const { music, hertz, wind } = mix(get('phase'), get('montee'));
    this.slide(this.desk?.level.gain, music, time);
    this.slide(this.desk?.ice.detune, cents(hertz), time);
    this.slide(this.desk?.wind.gain, wind, wind ? 4 : time);
  }

  private slide(param: AudioParam | undefined, to: number, time: number) {
    if (param && this.desk) ramp(param, to, this.desk.ctx.currentTime, time);
  }

  /** Lance le vent une fois pour toutes, en boucle : ensuite, seul son volume change. */
  private blow() {
    const buffer = this.sounds.get('vent');
    if (!buffer || !this.desk) return;
    this.sounds.delete('vent');
    const n = Math.floor(Math.min(3, buffer.duration / 3) * buffer.sampleRate);
    let end = 0;
    for (let c = 0; c < buffer.numberOfChannels; c++) end = seam(buffer.getChannelData(c), n);
    const source = new AudioBufferSourceNode(this.desk.ctx, { buffer, loop: true, loopEnd: end / buffer.sampleRate });
    source.connect(this.desk.wind);
    source.start();
  }

  /** Un seul craquement, court et sec, même si le fichier en contient plusieurs. */
  private crack() {
    this.hit('glace', { level: 0.8 }, 0.8);
  }

  private async hit(name: Effect, { level = 1, rate = 1, pan = 0, after = 0 }: Hit = {}, length = 0) {
    const { desk } = this;
    const buffer = this.sounds.get(name);
    if (!desk || !buffer || !this.awake) return;
    const { ctx, under } = desk;
    if (ctx.state !== 'running') {
      // Au premier geste, le son met un instant à partir. S'il tarde trop, le moment est passé : mieux vaut se taire.
      const asked = performance.now();
      const ready = await ctx.resume().then(() => performance.now() - asked < 600, () => false);
      if (!ready) return;
    }
    const at = ctx.currentTime + after;
    const place = room(this.voices, name, at);
    if (!place) return;
    for (const old of this.voices.splice(0, place.drop)) {
      ramp(old.gain.gain, 0, ctx.currentTime, 0.08);
      old.source.stop(ctx.currentTime + 0.1);
    }
    const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
    const gain = new GainNode(ctx, { gain: level * place.share });
    source.connect(gain).connect(new StereoPannerNode(ctx, { pan })).connect(under);
    source.start(at);
    if (length) {
      ramp(gain.gain, 0, at + length - 0.3, 0.3);
      source.stop(at + length);
    }
    const voice = { name, at, source, gain };
    this.voices.push(voice);
    source.onended = () => (this.voices = this.voices.filter((v) => v !== voice));
  }
}
