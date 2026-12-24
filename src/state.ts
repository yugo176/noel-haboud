/** Un vœu confié au lac. */
export interface Wish {
  id: string;
  text: string;
  name?: string;
  at: number;
}

/**
 * Les étapes de l'histoire.
 * arrivee : on découvre le reflet qui brille, puis l'œil remonte vers la surface. ouverture : le sapin est éteint, son reflet brille. appel : le doigt est posé, la lumière remonte vers la surface.
 * silence : une seconde où plus rien ne bouge. montee : la lumière grimpe dans le vrai sapin. allume : la fête est là.
 * panne : le navigateur ne sait pas dessiner la scène, il ne reste que l'image fixe.
 */
export type Phase = 'panne' | 'chargement' | 'arrivee' | 'ouverture' | 'appel' | 'silence' | 'montee' | 'allume';

/** Tout ce que la scène, l'interface et le son se disent. */
export interface State {
  phase: Phase;
  /** Avancement du chargement, de 0 à 1. */
  chargement: number;
  /** Part du geste accomplie tant que le doigt reste posé, de 0 à 1. */
  geste: number;
  /** Vrai si le dernier appui sur la glace a été trop court. */
  hatif: boolean;
  /** Hauteur atteinte par la lumière dans le vrai sapin, de 0 à 1. */
  montee: number;
  /** Vrai si le sapin s'est allumé tout seul, faute de geste : le premier geste rejouera la scène. */
  seul: boolean;
  /** Vrai pendant que l'œil fait tout seul le tour du sapin qui s'allume : l'image reste nue. */
  tour: boolean;
  /** Vrai quand on s'est approché du sapin : les mots s'effacent. */
  pres: boolean;
  /** Vrai quand on regarde depuis l'autre côté de la glace. La page le demande, la scène fait la bascule : `passage` est vrai tant qu'elle dure. */
  dessous: boolean;
  passage: boolean;
  /** Nombre d'étoiles filantes passées depuis l'arrivée sur la page : chacune invite à faire un vœu. */
  filante: number;
  /** Ce que le visiteur est en train de faire : accrocher des boules, ou rien de particulier. */
  outil: 'decorer' | null;
  /** Numéro de la palette choisie, dans PALETTES. */
  palette: number;
  /** Nombre de boules accrochées par le visiteur. */
  boules: number;
  /** Prénom de qui a offert ce sapin, vide s'il n'est pas signé. Rien si personne ne l'a offert. */
  offert: string | null;
  /** Vœux reçus, puis celui qu'on est en train de lire. */
  voeux: Wish[];
  voeu: Wish | null;
  /** Le vœu que le visiteur vient d'écrire : la scène le fait descendre sous la glace. */
  confie: Wish | null;
  /** Le visiteur veut-il du son ? Et y a-t-il quelque chose à entendre ? */
  son: boolean;
  audible: boolean;
}

type Listener<K extends keyof State> = (value: State[K], before: State[K]) => void;

const state: State = {
  phase: 'chargement',
  chargement: 0,
  geste: 0,
  hatif: false,
  montee: 0,
  seul: false,
  tour: false,
  pres: false,
  dessous: false,
  passage: false,
  filante: 0,
  outil: null,
  palette: 0,
  boules: 0,
  offert: null,
  voeux: [],
  voeu: null,
  confie: null,
  son: true,
  audible: false,
};
const listeners = new Map<keyof State, Set<Listener<never>>>();

export const get = <K extends keyof State>(key: K): State[K] => state[key];

export function set<K extends keyof State>(key: K, value: State[K]) {
  const before = state[key];
  if (Object.is(before, value)) return;
  state[key] = value;
  listeners.get(key)?.forEach((fn) => (fn as Listener<K>)(value, before));
}

/** Écoute une valeur, et la reçoit tout de suite. Renvoie de quoi arrêter. */
export function on<K extends keyof State>(key: K, fn: Listener<K>): () => void {
  let all = listeners.get(key);
  if (!all) listeners.set(key, (all = new Set()));
  all.add(fn as Listener<never>);
  fn(state[key], state[key]);
  return () => all.delete(fn as Listener<never>);
}
