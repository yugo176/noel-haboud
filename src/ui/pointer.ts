/** Ce que la scène veut savoir des gestes. Les distances sont en part de la hauteur de l'écran. */
export interface Gestures {
  /** Le doigt vient de se poser, puis de se lever, sans avoir glissé. */
  press(x: number, y: number): void;
  release(tap: boolean, x: number, y: number): void;
  /** Le doigt a glissé : ce n'était pas un appui. */
  cancel(): void;
  turn(dx: number, dy: number): void;
  hold(active: boolean): void;
  zoom(k: number): void;
}

const SLIP = 9; // pixels avant de considérer que le doigt glisse

/** Souris, doigt et clavier, réunis dans les mêmes gestes. */
export function gestures(el: HTMLElement, to: Gestures) {
  const down = new Map<number, { x: number; y: number }>();
  let start = { x: 0, y: 0, t: 0 };
  let slid = false;
  let gap = 0;

  const spread = () => {
    const [a, b] = [...down.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Le doigt s'est déjà levé : rien à suivre.
    }
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.size === 1) {
      start = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      slid = false;
      to.hold(true);
      to.press(e.clientX, e.clientY);
    } else {
      gap = spread();
      if (!slid) to.cancel();
      slid = true;
    }
  });
  el.addEventListener('pointermove', (e) => {
    const p = down.get(e.pointerId);
    if (!p) return;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    p.x = e.clientX;
    p.y = e.clientY;
    if (down.size > 1) {
      const now = spread();
      if (gap && now) to.zoom(now / gap);
      gap = now;
      return;
    }
    if (!slid && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLIP) {
      slid = true;
      to.cancel();
    }
    if (slid) to.turn(dx / innerHeight, dy / innerHeight);
  });
  const up = (e: PointerEvent, valid: boolean) => {
    if (!down.delete(e.pointerId) || down.size) return;
    to.hold(false);
    if (slid) return;
    if (valid) to.release(e.timeStamp - start.t < 350, e.clientX, e.clientY);
    else to.cancel();
  };
  el.addEventListener('pointerup', (e) => up(e, true));
  el.addEventListener('pointercancel', (e) => up(e, false));
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    to.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.03 : 0.0012)));
  }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  // Clavier : les flèches tournent, plus et moins approchent, la barre d'espace remplace le doigt.
  const held = new Set<string>();
  el.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!held.has('go')) to.press(innerWidth / 2, innerHeight * 0.8);
      held.add('go');
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      to.turn(e.key === 'ArrowLeft' ? 0.02 : e.key === 'ArrowRight' ? -0.02 : 0, e.key === 'ArrowUp' ? 0.02 : e.key === 'ArrowDown' ? -0.02 : 0);
    } else if (e.key === '+' || e.key === '=') to.zoom(1.12);
    else if (e.key === '-') to.zoom(1 / 1.12);
  });
  el.addEventListener('keyup', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && held.delete('go')) to.release(false, innerWidth / 2, innerHeight * 0.8);
  });
  el.addEventListener('blur', () => {
    if (held.delete('go')) to.cancel();
  });
}
