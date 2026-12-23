/**
 * Repères du morceau, en secondes. La montée commence sur « We wish you… », et l'étoile s'allume sur la note finale
 * de « …and a happy new year ». Entre les deux, une mesure de valse dure trois temps.
 */
export const SCORE = { start: 3.1, star: 10.355, beat: 0.45 };

/** Durée de la montée, puis premier temps fort et durée d'une mesure, comptés depuis son début. */
export const CLIMB = SCORE.star - SCORE.start;
export const BAR = 3 * SCORE.beat;
export const FIRST = CLIMB - 5 * BAR;
/** L'œil part avec la lumière et passe derrière le sapin quand l'étoile s'allume : il reste un demi-tour, en six mesures, pour revenir devant. */
export const LAP = CLIMB + 6 * BAR;

/** Le morceau est en fa majeur, et la clochette sonne un quart de ton sous le fa : à cette vitesse, elle joue la note demandée (69 : le la du diapason). */
const tuned = (note: number) => (440 * 2 ** ((note - 69) / 12)) / 2715.7;
/** Le fa de l'étoile. */
export const STAR = tuned(101);
/** Cinq notes qui vont toujours ensemble, du fa au la le plus haut : chaque boule en joue une, grave en bas du sapin, aiguë près de l'étoile. */
const SCALE = [89, 91, 93, 96, 98, 101, 103, 105].map(tuned);
export const pitch = (high: number) => SCALE[Math.max(0, Math.min(SCALE.length - 1, Math.floor(high * SCALE.length)))]!;
