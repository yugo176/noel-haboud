import './postcard.css';
import { firstName, linkTo, NAME } from '../gift';
import type { Stage } from '../stage';
import { get, on } from '../state';

const $ = <E extends HTMLElement>(q: string) => document.querySelector<E>(q)!;
const [W, H] = [1080, 1350]; // le format d'une carte, et celui que les réseaux affichent en entier
const ENOUGH = 3; // boules à partir desquelles on propose d'offrir le sapin

/** Écrit sur la glace, sous le sapin : les mots en givre, leur reflet déjà en or. */
function write(c: CanvasRenderingContext2D, name: string) {
  const base = name ? 1178 : 1236;
  const night = c.createLinearGradient(0, H - 430, 0, H);
  night.addColorStop(0, 'rgb(5 11 28 / 0)');
  night.addColorStop(0.55, 'rgb(5 11 28 / 0.62)');
  night.addColorStop(1, 'rgb(5 11 28 / 0.86)');
  c.fillStyle = night;
  c.fillRect(0, H - 430, W, 430);
  c.textAlign = 'center';
  c.font = '132px Basteleur, Georgia, serif';
  // Le reflet commence sous la ligne : les queues des lettres n'y remontent pas.
  c.save();
  c.beginPath();
  c.rect(0, base + 7, W, H);
  c.clip();
  c.translate(0, base * 2 + 14);
  c.scale(1, -1);
  const gold = c.createLinearGradient(0, base, 0, base - 74);
  gold.addColorStop(0, 'rgb(246 201 131 / 0.62)');
  gold.addColorStop(1, 'rgb(246 201 131 / 0)');
  c.fillStyle = gold;
  c.fillText('Joyeux Noël', W / 2, base);
  c.restore();
  c.shadowColor = 'rgb(4 9 24 / 0.8)';
  c.shadowBlur = 34;
  c.fillStyle = '#f1f5ff';
  c.fillText('Joyeux Noël', W / 2, base);
  c.shadowBlur = 0;
  if (!name) return;
  c.font = '500 38px Bricolage, system-ui, sans-serif';
  c.fillStyle = '#f6c983';
  c.fillText(`de la part de ${name}`.replace(/ de (?=[aeiouyhàâéèêëîïôûü])/i, ' d’'), W / 2, base + 128);
}

/** Offrir le sapin qu'on a décoré : une carte à garder, et un lien où le sapin attend, éteint, avec ses boules. */
export function postcard(stage: Stage) {
  const { body } = document;
  const [open, box, view, field, send, keep] = [$('#offrir'), $<HTMLDialogElement>('#cadeau'), $<HTMLCanvasElement>('#cadeau canvas'), $<HTMLInputElement>('#prenom'), $<HTMLButtonElement>('#envoyer'), $<HTMLButtonElement>('#garder')];
  const c = view.getContext('2d')!;
  const picture = document.createElement('canvas');
  Object.assign(view, { width: W, height: H });
  Object.assign(picture, { width: W, height: H });
  field.maxLength = NAME;
  const touch = matchMedia('(pointer: coarse)').matches;
  const share = touch && !!navigator.share;
  const label = share ? 'Envoyer le lien' : 'Copier le lien';
  let busy = false;
  let outside = false;
  let back = 0;

  const name = () => firstName(field.value).trim();
  const paint = () => {
    c.drawImage(picture, 0, 0);
    write(c, name());
  };
  const say = (text: string) => {
    send.textContent = text;
    clearTimeout(back);
    back = window.setTimeout(() => (send.textContent = label), 2600);
  };

  const shoot = async () => {
    if (busy) return;
    busy = true;
    keep.disabled = true;
    view.style.setProperty('--pose', '0');
    try {
      await document.fonts.load('132px Basteleur');
      await stage.photo(W, H, (seen, part) => {
        picture.getContext('2d')!.drawImage(seen, 0, 0);
        paint();
        view.style.setProperty('--pose', String(part));
      });
      keep.disabled = false;
    } finally {
      busy = false;
    }
  };

  open.addEventListener('click', () => {
    send.textContent = label;
    box.showModal();
    void shoot();
  });
  field.addEventListener('input', () => {
    const clean = firstName(field.value);
    if (clean !== field.value) field.value = clean;
    paint();
  });
  field.addEventListener('keydown', (e) => e.key === 'Enter' && send.click());

  send.addEventListener('click', async () => {
    const url = linkTo({ palette: get('palette'), balls: stage.hang.hung, from: field.value }, location.href);
    try {
      if (share) await navigator.share({ title: 'Un sapin pour vous', text: 'J’ai décoré ce sapin pour vous. Il est encore éteint.', url });
      else {
        await navigator.clipboard.writeText(url);
        say('Lien copié');
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') return; // le visiteur a refermé la fenêtre de partage
      prompt('Copiez ce lien :', url);
    }
  });

  keep.addEventListener('click', async () => {
    const blob = await new Promise<Blob | null>((done) => view.toBlob(done, 'image/jpeg', 0.93));
    if (!blob) return;
    const file = new File([blob], 'joyeux-noel.jpg', { type: 'image/jpeg' });
    if (touch && navigator.canShare?.({ files: [file] })) return void navigator.share({ files: [file] }).catch(() => {});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  });

  box.addEventListener('pointerdown', (e) => (outside = e.target === box));
  box.addEventListener('click', (e) => outside && e.target === box && box.close());
  box.addEventListener('close', () => open.focus({ preventScroll: true }));
  on('phase', (phase) => phase !== 'allume' && box.close());
  // Une boule de plus que tout à l'heure : c'est le visiteur qui décore, pas le sapin qu'on lui a offert.
  on('boules', (hung, before) => {
    if (hung >= ENOUGH && hung === before + 1) body.dataset.offre = '';
    else if (!hung) delete body.dataset.offre;
  });
}
