import './panel.css';
import { get, on, set, type Wish } from '../state';
import { LIMITS, sendWish } from './client';

/** Les trois visages du panneau : écrire son vœu, savoir qu'il est parti, lire celui d'un autre. */
type Face = 'ecrire' | 'fait' | 'lire';

const LABELS: Record<Face, string> = { ecrire: 'Confier un vœu', fait: 'Vœu confié', lire: 'Un vœu confié au lac' };
const GO = 'Le confier au lac';
const SENT = 'Votre vœu a rejoint les autres.';
const NEAR = 20; // lettres restantes à partir desquelles on prévient
const STAY = 6000; // millisecondes avant de rendre le lac à celui qui vient de confier son vœu
const EARLY = 400; // millisecondes pendant lesquelles un clic visait encore ce qu'il y avait avant
const finger = matchMedia('(pointer: coarse)');

/** Fabrique un élément. Le texte passe toujours par textContent : un vœu ne peut rien glisser dans la page. */
function make<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Record<string, string>, inside: string | Node[] = '') {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  if (typeof inside === 'string') el.textContent = inside;
  else el.append(...inside);
  return el;
}

/** Mémoire de l'onglet : le brouillon survit si la page se recharge. Un navigateur peut la refuser, on s'en passe alors. */
const memory = (() => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
})();

/** Garde la ponctuation avec son mot : un point d'exclamation ne passe jamais seul à la ligne. */
const tie = (text: string) => text.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');

const soft = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);

/** Une date douce : « à l’instant », « il y a 3 heures », « hier ». */
export function since(at: number, now = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 2) return 'à l’instant';
  if (minutes < 60) return soft.format(-minutes, 'minute');
  // Dans la même soirée on compte en heures, même passé minuit ; ensuite, en jours du calendrier.
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  if (days < 1 || minutes < 360) return soft.format(-Math.floor(minutes / 60), 'hour');
  if (days < 7) return soft.format(-days, 'day');
  if (days < 30) return soft.format(-Math.floor(days / 7), 'week');
  if (days < 365) return soft.format(-Math.floor(days / 30), 'month');
  return soft.format(-Math.floor(days / 365), 'year');
}

/** Le panneau des vœux : une seule plaque de glace, pour confier le sien et lire ceux des autres. */
export class WishPanel {
  private face: Face | null = null;
  private from: HTMLElement | null = null;
  private busy = false;
  private shown = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private text = make('textarea', {
    class: 'voeu-texte',
    id: 'voeu-texte',
    rows: '4',
    maxlength: String(LIMITS.text),
    placeholder: 'Je souhaite…',
    dir: 'auto',
    enterkeyhint: 'next',
    'aria-describedby': 'voeu-souci voeu-note',
  });
  private name = make('input', {
    class: 'voeu-prenom',
    id: 'voeu-prenom',
    maxlength: String(LIMITS.name),
    placeholder: 'votre prénom, si vous voulez',
    dir: 'auto',
    autocomplete: 'given-name',
    autocapitalize: 'words',
    spellcheck: 'false',
    enterkeyhint: 'send',
  });
  private room = make('p', { class: 'voeu-reste', 'aria-hidden': 'true' });
  private trouble = make('p', { class: 'voeu-souci', id: 'voeu-souci', role: 'alert' });
  private peek = make('button', { class: 'voeu-ailleurs', type: 'button' }, 'Lire ceux des autres');
  private go = make('button', { class: 'voeu-confier', type: 'submit' }, GO);
  private shut = make('button', { class: 'voeu-fermer', type: 'button', 'aria-label': 'Fermer' });
  private before = make('button', { class: 'voeu-avant', type: 'button', 'aria-label': 'Le vœu précédent' });
  private after = make('button', { class: 'voeu-autre', type: 'button' }, 'Un autre vœu');
  private page = make('div', { class: 'voeu-page', id: 'voeu-page', 'aria-live': 'polite', tabindex: '-1' });
  private others = make('div', { class: 'voeu-suite' }, [this.before, this.after]);
  private faces = {
    ecrire: make('form', { class: 'voeu-ecrire', novalidate: '' }, [
      make('h2', { class: 'voeu-titre' }, [make('label', { for: 'voeu-texte' }, 'Confiez un vœu au lac.')]),
      this.text,
      make('div', { class: 'voeu-sous' }, [this.trouble, this.peek, this.room]),
      make('div', { class: 'voeu-pied' }, [
        make('div', { class: 'voeu-signe' }, [make('label', { for: 'voeu-prenom' }, 'Signé'), this.name]),
        make('p', { class: 'voeu-note', id: 'voeu-note' }, 'Votre vœu sera visible par tous.'),
        this.go,
      ]),
    ]),
    fait: make('div', { class: 'voeu-fait' }, [make('p', {}, SENT)]),
    lire: make('div', { class: 'voeu-lire' }, [this.page, this.others]),
  };
  /** Ligne invisible, lue à voix haute par les lecteurs d'écran. */
  private voice = make('p', { class: 'voeu-voix', role: 'status' });
  private box = make('div', { class: 'voeu-panneau', role: 'dialog', 'aria-modal': 'true' }, [this.shut, ...Object.values(this.faces), this.voice]);
  private zone = make('div', { class: 'voeu-zone' }, [this.box]);

  /** onSent : appelé dès qu'un vœu est accepté, pour que la scène le fasse descendre sous la glace. */
  constructor(host: HTMLElement, private onSent: (wish: Wish) => void = () => {}) {
    host.append(this.zone);
    for (const field of [this.text, this.name]) {
      field.value = memory?.getItem(field.id) ?? '';
      field.addEventListener('input', () => {
        this.trouble.textContent = '';
        this.count();
        memory?.setItem(field.id, field.value);
      });
    }
    this.count();
    this.faces.ecrire.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const inText = e.target === this.text;
      // Un vœu tient d'un seul trait : dans le texte, Entrée n'écrit rien. Et garder la touche enfoncée n'envoie rien.
      if (inText || e.repeat) e.preventDefault();
      // Au clavier d'un téléphone, elle dit « suivant » et mène au prénom. Là, elle dit « envoyer » : un double appui n'y suffit pas.
      if (inText && finger.matches) {
        this.name.focus();
        this.shown = performance.now();
      }
    });
    this.faces.ecrire.addEventListener('submit', (e) => {
      e.preventDefault();
      this.send();
    });
    this.shut.addEventListener('click', () => this.close());
    this.peek.addEventListener('click', () => set('voeu', get('voeux')[0] ?? null));
    this.before.addEventListener('click', () => this.turn(-1));
    this.after.addEventListener('click', () => this.turn(1));
    // Sur un téléphone, un clic suit de près le doigt qui a touché un vœu, au même endroit : il ne doit pas tomber sur nos boutons.
    // Deux secondes après, tout passe : un navigateur qui date mal ses clics ne doit pas bloquer les boutons pour toujours.
    this.box.addEventListener('click', (e) => {
      if (e.timeStamp - this.shown > EARLY || performance.now() - this.shown > 2000) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    on('voeux', () => this.around());
    on('voeu', (wish) => {
      if (wish) this.read(wish);
      else if (this.face === 'lire') this.close();
    });
    // Quand l'histoire recommence, le lac s'éteint et ses vœux avec lui.
    on('phase', (phase) => {
      if (phase !== 'allume') this.close();
    });
  }

  /** Vrai s'il est ouvert, et qu'on n'y lit pas le vœu d'un autre. */
  get writing() {
    return !!this.face && this.face !== 'lire';
  }

  /**
   * Ouvre l'écriture, mais seulement quand la fête est là : rien ne passe devant la lumière qui monte.
   * from : le bouton touché, à qui l'on rendra la main (Safari ne le retient pas de lui-même).
   */
  open(from?: HTMLElement) {
    if (get('phase') !== 'allume') return;
    if (from) this.from = from;
    this.show('ecrire', this.text);
    set('voeu', null);
  }

  /** Referme le panneau. Ce qui était écrit y reste. */
  close() {
    if (!this.face) return;
    this.face = null;
    clearTimeout(this.timer);
    this.trouble.textContent = this.voice.textContent = ''; // déjà lus : ils ne reviendront pas à la prochaine ouverture
    this.zone.classList.remove('voeu-ouvert');
    document.removeEventListener('keydown', this.keys);
    visualViewport?.removeEventListener('resize', this.fit);
    visualViewport?.removeEventListener('scroll', this.fit);
    // Si le visiteur est déjà passé à autre chose, on ne lui reprend pas la main.
    const now = document.activeElement as HTMLElement | null;
    if (now === document.body || this.box.contains(now)) {
      now?.blur();
      this.from?.focus({ preventScroll: true });
      // Si le lac s'est fermé entre-temps, son bouton a disparu : la scène prend la main.
      if (document.activeElement !== this.from) document.querySelector<HTMLElement>('#scene')?.focus({ preventScroll: true });
    }
    this.from = null;
    set('voeu', null);
  }

  private show(face: Face, focus: HTMLElement) {
    clearTimeout(this.timer);
    if (!this.face) {
      this.from ??= document.activeElement as HTMLElement | null;
      document.addEventListener('keydown', this.keys);
      visualViewport?.addEventListener('resize', this.fit);
      visualViewport?.addEventListener('scroll', this.fit);
      this.fit();
    }
    this.face = face;
    this.shown = performance.now();
    for (const [name, el] of Object.entries(this.faces)) el.hidden = name !== face;
    this.box.setAttribute('aria-label', LABELS[face]);
    this.box.setAttribute('aria-describedby', face === 'lire' ? this.page.id : '');
    this.zone.classList.add('voeu-ouvert');
    focus.focus({ preventScroll: true });
  }

  private read(wish: Wish) {
    const words = make('p', { class: 'voeu-mots', dir: 'auto' }, tie(wish.text));
    words.style.setProperty('--voeu-lettres', String(wish.text.length));
    const time = make('time', { datetime: new Date(wish.at).toISOString() }, since(wish.at));
    const name = wish.name ? [make('span', { class: 'voeu-qui', dir: 'auto' }, wish.name)] : [];
    this.page.replaceChildren(words, make('p', { class: 'voeu-de' }, [...name, time]));
    this.page.scrollTop = 0;
    this.around();
    if (this.face !== 'lire') this.show('lire', this.others.hidden ? this.shut : this.after);
  }

  /** Les boutons de lecture n'ont de sens que s'il y a d'autres vœux à lire. */
  private around() {
    this.peek.hidden = !get('voeux').length;
    const id = get('voeu')?.id;
    this.others.hidden = !get('voeux').some((w) => w.id !== id);
  }

  private turn(way: 1 | -1) {
    const all = get('voeux');
    const i = all.findIndex((w) => w.id === get('voeu')?.id);
    set('voeu', all[(i + way + all.length) % all.length] ?? null);
  }

  private count() {
    const left = LIMITS.text - this.text.value.length;
    const quiet = !this.room.textContent;
    this.room.textContent = left > NEAR ? '' : left > 1 ? `Encore ${left} lettres` : left === 1 ? 'Encore une lettre' : 'Il n’y a plus de place';
    // Dit à voix haute quand la fin approche, puis à la fin : pas à chaque lettre.
    if (quiet || left < 1) this.voice.textContent = this.room.textContent;
  }

  /** Pendant l'envoi, les champs ne bougent plus : ce qu'on y ajouterait ne partirait pas. */
  private wait(busy: boolean) {
    this.busy = this.text.readOnly = this.name.readOnly = busy;
    this.go.setAttribute('aria-disabled', String(busy));
    this.go.textContent = busy ? 'Un instant…' : GO;
  }

  private async send() {
    if (this.busy) return;
    this.trouble.textContent = '';
    this.wait(true);
    const sent = await sendWish(this.text.value, this.name.value);
    this.wait(false);
    if (!sent.ok) {
      // Parti voir ailleurs, le visiteur croirait son vœu confié : on revient lui dire que non.
      // Si la lumière monte, le panneau reste fermé et le message attend la prochaine ouverture.
      if (this.face !== 'ecrire' || !this.text.value.trim()) this.open();
      this.trouble.textContent = tie(sent.message);
      return;
    }
    this.text.value = '';
    this.count();
    memory?.removeItem(this.text.id);
    if (this.face === 'ecrire') this.thank();
    this.onSent(sent.wish);
  }

  /** Dit que le vœu est parti, puis laisse voir le lac. Au clavier d'un ordinateur, on attend que le visiteur referme lui-même. */
  private thank() {
    this.show('fait', this.shut);
    this.voice.textContent = SENT;
    this.timer = setTimeout(() => {
      if (finger.matches || !this.shut.matches(':focus-visible')) this.close();
    }, STAY);
  }

  /** Échap referme, Tab tourne à l'intérieur. On conduit Tab nous-mêmes, car Safari saute les boutons. */
  private keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      this.close();
    }
    if (e.key !== 'Tab') return;
    e.preventDefault();
    // Dans une petite fenêtre, on s'arrête aussi sur un vœu trop haut : les flèches le font alors défiler.
    const tall = this.page.scrollHeight > this.page.clientHeight;
    const stops = [...this.box.querySelectorAll<HTMLElement>('button, textarea, input, .voeu-page')].filter((el) => el.offsetParent && (el !== this.page || tall));
    const i = stops.findIndex((el) => el === document.activeElement);
    // focusVisible : après un clic, Safari cacherait l'anneau.
    stops[e.shiftKey ? (i > 0 ? i : stops.length) - 1 : (i + 1) % stops.length]?.focus({ focusVisible: true });
  };

  /** Mesure la partie visible de la page : le clavier d'un téléphone la recouvre sans la prévenir. */
  private fit = () => {
    const view = visualViewport;
    if (!view || view.scale > 1.01) return; // page agrandie avec deux doigts : le panneau reste à sa place
    const covered = document.documentElement.clientHeight - view.offsetTop - view.height;
    this.zone.style.setProperty('--voeu-haut', `${view.height}px`);
    this.zone.style.setProperty('--voeu-decale', `${view.offsetTop}px`);
    this.zone.style.setProperty('--voeu-couvert', `${Math.max(0, covered)}px`);
  };
}
