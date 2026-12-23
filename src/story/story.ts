import { BAR, CLIMB, FIRST } from '../audio/score';
import { get, set } from '../state';

const TOP = 3.02; // hauteur de la pointe de l'étoile
const ease = (x: number) => x * x * (3 - 2 * x);
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Durées, en secondes. */
export const TEMPO = { appel: 2.4, retour: 0.9, silence: 1.0, etoile: 0.24, seul: 15 };

/** Part de hauteur atteinte à chaque temps fort : un étage de branches par mesure, puis l'étoile. */
const STEPS = [0.02, 0.2, 0.375, 0.55, 0.715, 0.862];

/** Le fil de l'histoire : il ne connaît ni la caméra ni le dessin, seulement des hauteurs et des durées. */
export class Story {
  /** Hauteur éclairée dans le vrai sapin, puis profondeur éclairée dans le reflet. */
  front = -1;
  depth = 3.4;
  /** Lueur du bord qui monte, éclat de l'étoile quand elle s'allume, vitesse de la neige. */
  spark = 0;
  flash = 0;
  snow = 1;
  /** Secondes écoulées depuis l'étoile, ou rien avant elle : le lac lui répond. */
  since = 0;
  /** Fissure : longueur et éclat. */
  grow = 0;
  gold = 0;
  /** De quel côté de la glace on est, et part de la traversée accomplie. */
  side = 0;
  turn = 0;
  /** Transparence de la glace pendant qu'on la traverse, et noir quand on passe sans demi-tour. */
  open = 0;
  veil = 0;
  /** Temps de la montée tel qu'on l'entend, ou rien si la musique se tait. */
  clock: () => number | null = () => null;
  /** Changement de couleurs : la lumière redescend sous la glace, on rhabille le sapin dans le noir, elle remonte. */
  private dip: { t: number; from: number; swap: (() => void) | null } | null = null;
  /** La traversée : la lumière passe d'un sapin à l'autre à travers la glace, et le monde fait un demi-tour. */
  private trip: { t: number; back: boolean; calm: boolean; from: number } | null = null;
  private held = false;
  private t = 0;
  private idle = 0;

  /** Est-on en train de revenir vers la neige ? */
  get back() {
    return !!this.trip?.back;
  }

  /** Peut-on (re)jouer l'allumage ? Oui à l'ouverture, ou s'il s'est joué sans personne. */
  get ready() {
    const phase = get('phase');
    return phase === 'arrivee' || phase === 'ouverture' || (phase === 'allume' && get('seul'));
  }

  press() {
    this.held = true;
    this.idle = 0;
    set('hatif', false);
    if (get('phase') === 'arrivee') set('phase', 'ouverture');
    // Le sapin s'allumait seul : le visiteur prend la main.
    if (get('phase') === 'appel') set('seul', false);
    if (!this.ready) return;
    if (get('phase') === 'allume') {
      set('seul', false);
      set('geste', 0);
      set('montee', 0);
    }
    set('phase', 'appel');
  }

  /** slid : le doigt a glissé pour tourner autour du sapin, ce n'était pas un appui trop court. */
  release(slid = false) {
    this.held = false;
    this.idle = 0;
    if (get('phase') !== 'appel') return;
    if (get('geste') >= 1) this.begin('silence');
    else set('hatif', !slid);
  }

  /** Quelqu'un regarde ou tourne : on n'allume pas à sa place. */
  touch() {
    this.idle = 0;
  }

  /** Reprend une histoire déjà jouée : le sapin est allumé. */
  resume() {
    this.front = this.depth = 9;
    this.snow = 1;
    set('montee', 1);
    set('phase', 'allume');
  }

  /** Part de l'autre côté de la glace, ou en revient. calm : sans demi-tour, pour qui ne supporte pas les mouvements. */
  leave(calm = false) {
    if (this.trip || get('phase') !== 'allume') return;
    this.dip?.swap?.();
    this.dip = null;
    this.trip = { t: 0, back: this.side === 1, calm, from: Math.min(this.front, TOP + 0.1) };
    this.turn = 0;
    set('seul', false);
    set('passage', true);
  }

  /** Avance la traversée. */
  private voyage(dt: number) {
    const trip = this.trip!;
    const { back, calm } = trip;
    const t = (trip.t += dt);
    if (calm) return this.fade(t, back, dt);
    const k = clamp((t - (back ? 0.1 : 0.5)) / 3.8);
    this.turn = k * k * k * (k * (k * 6 - 15) + 10);
    this.open = ease(clamp((Math.min(this.turn, 1 - this.turn) - 0.07) / 0.37));
    if (this.turn >= 0.5) this.side = back ? 0 : 1;
    let done = k >= 1;
    const left = this.flash * Math.exp(-dt * 3.5);
    this.spark = this.flash = 0;
    if (this.side) {
      // Le sapin vert est allumé ; sous la glace, l'autre dort dans la neige.
      this.front = 9;
      this.depth = -0.25;
      if (!back) this.flash = clamp((k - 0.92) / 0.08);
    } else if (!back) {
      // La lumière quitte le sapin enneigé et descend dans son reflet.
      const down = clamp(t / 1.05);
      this.front = down < 1 ? lerp(trip.from, -0.2, down ** 1.7) : -1;
      this.spark = down < 1 ? 0.5 * (1 - down) : 0;
      this.depth = Math.min(9, this.depth + dt * 3.5);
    } else {
      // De retour : elle remonte dans la neige, comme la première fois.
      const up = clamp((t - 2.5) / 1.9);
      this.front = up > 0 ? -0.2 + (TOP + 0.35) * (0.5 * ease(up) + 0.5 * (1 - (1 - up) ** 2)) : -1;
      this.spark = 0.8 * clamp(up * 6) * (1 - up * up);
      this.flash = clamp(up * 5 - 4);
      this.depth = 9;
      done = up >= 1;
    }
    this.flash = Math.max(this.flash, left > 0.01 ? left : 0);
    // Les flocons tombent, s'arrêtent dans l'épaisseur de la glace ; de l'autre côté, la poussière d'or monte.
    this.snow = (this.side ? -0.55 : 1) * Math.abs(Math.cos(Math.PI * this.turn));
    if (done) this.arrive();
  }

  /** La même traversée pour qui ne supporte pas les mouvements : la page s'éteint, puis se rallume de l'autre côté. */
  private fade(t: number, back: boolean, dt: number) {
    this.veil = t < 0.75 ? ease(clamp(t / 0.6)) : 1 - ease(clamp((t - 0.75) / 0.9));
    this.spark = 0;
    this.flash *= t < 0.7 ? Math.exp(-dt * 3.5) : 0;
    if (t < 0.7) return;
    this.turn = 1;
    this.side = back ? 0 : 1;
    this.front = 9;
    this.depth = back ? 9 : -0.25;
    if (t <= 1.7) return;
    this.arrive();
    this.t = 9; // l'éclat de l'arrivée est déjà passé : rien ne clignote
  }

  /** On est passé. */
  private arrive() {
    this.trip = null;
    this.turn = this.open = this.veil = this.t = 0;
    if (!this.side) this.front = 9;
    set('passage', false);
  }

  /** Change les couleurs du sapin. Il est allumé : la lumière va les chercher sous la glace. */
  change(swap: () => void) {
    if (get('phase') !== 'allume' || this.trip) return swap();
    if (this.dip?.swap) this.dip.swap = swap;
    else this.dip = { t: 0, from: Math.min(this.front, TOP + 0.1), swap };
  }

  /** Vrai pendant un changement de couleurs. */
  get recoloring() {
    return !!this.dip;
  }

  /** Avance le changement de couleurs. Renvoie faux quand il est fini. */
  private recolor(dt: number) {
    const d = this.dip!;
    this.gold = Math.max(0, this.gold - dt * 2);
    if (d.swap) {
      d.t += dt / (0.25 + (0.45 * d.from) / TOP);
      this.front = lerp(d.from, -0.2, clamp(d.t) ** 1.7);
      this.spark = 0.5 * (1 - clamp(d.t));
      if (d.t >= 1) {
        d.swap();
        d.swap = null;
        d.t = -0.4 / 1.7;
      }
    } else {
      d.t += dt / 1.7;
      const k = clamp(d.t);
      this.front = -0.2 + (TOP + 0.35) * (0.5 * ease(k) + 0.5 * (1 - (1 - k) ** 2));
      this.spark = 0.8 * clamp(k * 6) * (1 - k * k);
    }
    this.depth = this.side ? -0.25 : this.front;
    const left = this.flash * Math.exp(-dt * 3.5);
    this.flash = Math.max(d.swap ? 0 : clamp(d.t * 5 - 4), left > 0.01 ? left : 0);
    if (d.swap || d.t < 1) return;
    this.dip = null;
    this.front = 9;
    if (!this.side) this.depth = 9;
    this.t = 0;
  }

  /** Rejoue l'histoire depuis le début. */
  again() {
    this.front = -1;
    this.depth = 3.4;
    this.spark = this.flash = this.grow = this.gold = this.idle = 0;
    this.snow = 1;
    set('seul', false);
    set('geste', 0);
    set('montee', 0);
    set('phase', 'ouverture');
  }

  /** La lumière du vrai sapin redescend vers la glace, et ce qui restait de l'éclat de l'étoile s'éteint. */
  private sink(dt: number) {
    this.flash = this.flash > 0.01 ? this.flash * Math.exp(-dt * 3.5) : 0;
    if (this.front <= -1) return;
    this.front = Math.min(this.front, TOP) - dt * 3.4;
    this.spark = 0.6;
    if (this.front < -0.15) {
      this.front = -1;
      this.spark = 0;
    }
  }

  private begin(phase: 'silence' | 'montee' | 'allume') {
    this.t = 0;
    set('phase', phase);
  }

  /** Avance d'une image. Renvoie vrai si la lumière a changé. */
  update(dt: number): boolean {
    const before = [this.front, this.depth, this.spark, this.flash].join();
    const phase = get('phase');
    this.t += dt;
    if (phase === 'ouverture' || phase === 'appel') this.sink(dt);
    if (phase === 'ouverture') {
      this.idle += dt;
      this.gold = Math.max(0, this.gold - dt * 2);
      if (this.idle > TEMPO.seul) {
        this.press();
        set('seul', true);
      }
    } else if (phase === 'appel') {
      const g = clamp(get('geste') + (this.held ? dt / TEMPO.appel : -dt / TEMPO.retour));
      set('geste', g);
      this.grow = ease(g) * 1.3;
      this.gold = Math.min(1, g * 6);
      this.depth = 3.4 - 3.65 * ease(g);
      if (g <= 0 && !this.held) set('phase', 'ouverture');
      if (g >= 1 && get('seul')) this.release();
    } else if (phase === 'silence') {
      this.snow = Math.max(0, 1 - this.t * 5);
      this.gold = Math.max(0.3, 1 - this.t * 1.6);
      this.front = -1;
      this.depth = -0.25;
      if (this.t >= TEMPO.silence) this.begin('montee');
    } else if (phase === 'montee') {
      // L'étoile doit tomber sur la dernière note. Une image a tardé : on rattrape la musique. Elle démarre tard : on l'attend un peu.
      const late = (this.clock() ?? this.t) - this.t;
      if (late > 0) this.t += Math.min(late, dt * 2);
      else if (late > -1) this.t -= Math.min(-late, dt * 0.6);
      const bar = (this.t - FIRST) / BAR;
      const k = Math.max(0, Math.min(4, Math.floor(bar)));
      const f = clamp(bar - k);
      // La lumière bondit d'un étage à chaque temps fort, puis ralentit sans jamais s'arrêter.
      const up = 0.45 * f + 0.55 * (1 - (1 - f) ** 3);
      const star = ease(clamp((this.t - CLIMB) / TEMPO.etoile));
      const h = bar < 0 ? STEPS[0]! * ease(clamp(this.t / FIRST)) : lerp(lerp(STEPS[k]!, STEPS[k + 1]!, up), 1, star);
      this.front = -0.12 + (TOP + 0.12) * h;
      this.depth = this.front;
      this.spark = ease(clamp(this.t * 3)) * (0.55 + 0.6 * Math.exp(-f * 3.2)) * (1 - star);
      this.snow = ease(clamp((this.t - 0.4) / 2.6));
      this.gold = 0.3 + 0.7 * Math.exp(-Math.abs(this.t - 0.1) * 2.4) * clamp(this.t * 12);
      this.flash = star;
      set('montee', h);
      if (star >= 1) {
        this.front = this.depth = 9;
        this.begin('allume');
      }
    } else if (phase === 'allume' && this.trip) {
      this.voyage(dt);
    } else if (phase === 'allume' && this.dip) {
      this.recolor(dt);
    } else if (phase === 'allume') {
      this.snow = this.side ? -0.55 : 1;
      this.spark = 0;
      this.flash = Math.exp(-this.t * 0.9) * 0.999;
      if (this.flash < 0.004) this.flash = 0;
      this.since = this.t;
      // La fissure du visiteur reste sur le lac, comme une cicatrice d'or.
      this.gold = this.grow > 0 ? 0.3 + 0.5 * Math.exp(-this.t * 0.7) : 0;
    }
    if (phase !== 'allume') this.dip = null;
    if (phase !== 'allume') this.since = 0;
    // On repart avant que l'onde dorée ait fini sa course : elle se dépêche, au lieu de disparaître.
    else if ((this.dip || this.trip) && this.since) this.since += dt * 4;
    return before !== [this.front, this.depth, this.spark, this.flash].join();
  }
}
