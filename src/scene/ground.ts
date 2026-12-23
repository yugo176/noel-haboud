// Relief de l'îlot. Partagé avec la fabrication du sapin, pour que ses branches basses ne traversent pas la neige.

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x: number, y: number) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - i);
  const v = f(y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
};
const fbm = (x: number, y: number) => 0.55 * noise(x, y) + 0.28 * noise(x * 2.1 + 5, y * 2.1) + 0.17 * noise(x * 4.3, y * 4.3 + 8);

/** Hauteur de la neige : bosses, crêtes de vent, léger creux autour du tronc. Négative hors de l'îlot. */
export function ground(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const c = r ? x / r : 1;
  const s = r ? z / r : 0;
  const a = Math.atan2(s, c);
  const edge = 1.52 + 0.17 * Math.sin(2 * a + 0.6) + 0.1 * Math.sin(3 * a + 2) + 0.62 * (fbm(c * 1.9 + 7, s * 1.9) - 0.5) + 0.16 * (fbm(c * 7 + 3, s * 7 + 9) - 0.5);
  const q = 1 - r / edge;
  if (q <= 0) return -0.05;
  const soft = Math.min(1, q * 2.4);
  const dome = soft * soft * (3 - 2 * soft);
  const wind = 0.018 * Math.sin((x * 0.8 + z * 0.6 + 0.25 * fbm(x * 2, z * 2)) * 17) * Math.min(1, q * 5) * fbm(x * 1.5 + 3, z * 1.5);
  const y = 0.012 * Math.min(1, q * 14) + 0.17 * dome * (0.55 + 0.45 * q) + 0.24 * (fbm(x * 1.55 + 2, z * 1.55 + 4) - 0.42) * soft * soft + 0.05 * (fbm(x * 5 + 2, z * 5 + 4) - 0.45) * soft + wind * soft - 0.035 * Math.exp(-((r / 0.13) ** 2));
  return Math.max(y, 0.004, 0.075 * Math.min(1, q * 7) - 0.004);
}
