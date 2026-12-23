import './card.css';
import { on } from '../state';

const $ = <E extends HTMLElement>(q: string) => document.querySelector<E>(q)!;

/** La carte d'identité du sapin, et ceux à qui la page doit quelque chose. before : ce qu'il faut ranger avant de l'ouvrir. */
export function card(before: () => void) {
  const link = $<HTMLButtonElement>('#sapin');
  const box = $<HTMLDialogElement>('#carte');
  let outside = false;

  link.addEventListener('click', () => {
    before();
    box.showModal();
  });
  // Un clic hors de la carte la referme, mais pas un texte sélectionné qui déborde.
  box.addEventListener('pointerdown', (e) => (outside = e.target === box));
  box.addEventListener('click', (e) => outside && e.target === box && box.close());
  box.addEventListener('close', () => link.focus({ preventScroll: true }));
  on('phase', (phase) => phase !== 'allume' && box.close());
  on('boules', (hung) => {
    $('#carte-boules').textContent = hung > 1 ? `et ${hung} de votre main` : hung ? 'et une de votre main' : 'et de la place pour les vôtres';
  });
}
