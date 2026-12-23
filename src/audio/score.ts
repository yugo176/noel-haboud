/**
 * Repères du morceau, en secondes. La montée commence sur « We wish you… », et l'étoile s'allume sur la note finale
 * de « …and a happy new year ». Entre les deux, une mesure de valse dure trois temps.
 */
export const SCORE = { start: 3.1, star: 10.355, beat: 0.45 };

/** Durée de la montée, puis premier temps fort et durée d'une mesure, comptés depuis son début. */
export const CLIMB = SCORE.star - SCORE.start;
export const BAR = 3 * SCORE.beat;
export const FIRST = CLIMB - 5 * BAR;
