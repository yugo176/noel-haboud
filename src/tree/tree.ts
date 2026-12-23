import * as T from 'three';
import { mesh, U } from '../render/shared';
import { baubleMaterials, Baubles, capMaterial, socketGeometry } from './baubles';
import { loadTree, type TreeFile } from './data';
import { bulbGeometry, bulbMaterial, STAR_LIFT, starGeometry, starMaterial, wireGeometry } from './decor';
import { lightVolume } from './lightVolume';
import { fewNeedles, lightNeedles, needleGeometry, needleMaterials } from './needles';
import { PALETTES } from './palettes';
import { snowGeometry, snowMaterials } from './snow';
import { ribbonGeometry, trunkGeometry, woodMaterials } from './wood';

export interface TreeOptions {
  /** Nombre d'aiguilles du vrai sapin, puis de son reflet. */
  needles: number;
  mirrorNeedles: number;
  shadow: number;
}

/** Le sapin, sa neige, ses décorations, et leur double sous la glace. */
export class Tree {
  readonly real = new T.Scene();
  readonly mirror = new T.Scene();
  readonly shadow = new T.Scene();
  /** Le sapin nu et enneigé, sans décorations : il sert de modèle à toute la forêt. */
  readonly bare = new T.Scene();
  readonly file: TreeFile;
  readonly baubles: Baubles;
  readonly needles: T.Mesh;
  /** Aiguilles allégées, montrées pendant un mouvement : le vrai sapin, puis son reflet. */
  private readonly quick: [T.Mesh, T.Mesh];
  private readonly calm: [T.Mesh, T.Mesh];
  /** Sa neige, puis la même vue à travers la glace, depuis l'autre côté. */
  readonly snow: T.Mesh;
  readonly frozen: T.Mesh;
  private readonly leaf: ReturnType<typeof needleMaterials>;

  static async load(url: string, options: TreeOptions, onProgress?: (part: number) => void) {
    return new Tree(await loadTree(url, onProgress), options);
  }

  private constructor(file: TreeFile, options: TreeOptions) {
    this.file = file;
    const count = Math.min(options.needles, file.needleMisc.length / 5);
    U.uL.value = lightVolume(file, file.bulbs, count);

    const leaf = (this.leaf = needleMaterials(file));
    const wood = woodMaterials();
    const frost = snowMaterials(file);
    const ball = baubleMaterials();
    const gNeedles = needleGeometry(file, count);
    const gFew = fewNeedles(gNeedles, Math.min(options.mirrorNeedles, count));
    const gRibbon = ribbonGeometry(file);
    const gTrunk = trunkGeometry(file);
    const gWire = wireGeometry(file);
    const gSnow = snowGeometry(file);
    const gBulb = bulbGeometry(file.bulbs);
    const balls = (this.baubles = new Baubles([...file.baubles, ...file.hooks], file.baubles.length, file.bulbs, PALETTES[0]!));
    const gilt = capMaterial();
    const gStar = starGeometry(file.height);

    this.needles = mesh(gNeedles, leaf.main, 3);
    this.snow = mesh(gSnow, frost.main, 1);
    this.frozen = mesh(gSnow, frost.mirror, 1);
    const few = mesh(gFew, leaf.mirror, 3);
    this.calm = [this.needles, few];
    this.quick = [mesh(lightNeedles(gNeedles, count), leaf.main, 3), mesh(lightNeedles(gFew, Math.min(options.mirrorNeedles, count)), leaf.mirror, 3)];
    this.real.add(
      this.snow,
      mesh(balls.real, ball.main, 2),
      mesh(balls.caps, gilt, 2),
      mesh(socketGeometry(file.height), gilt, 2),
      mesh(gStar, starMaterial(false, file.height + STAR_LIFT), 2),
      mesh(gBulb, bulbMaterial(false), 2),
      mesh(gTrunk, wood.trunk, 2),
      this.needles,
      this.quick[0],
      mesh(gRibbon, wood.ribbon, 4),
      mesh(gWire, wood.ribbon, 4),
    );
    this.mirror.add(
      this.frozen,
      mesh(balls.mirror, ball.mirror, 2),
      mesh(gStar, starMaterial(true, file.height + STAR_LIFT), 2),
      mesh(gBulb, bulbMaterial(true), 2),
      mesh(gTrunk, wood.trunkMirror, 2),
      few,
      this.quick[1],
    );
    this.detail(1);
    this.turn(0);
    this.shadow.add(mesh(gNeedles, leaf.depth), mesh(gSnow, frost.depth));
    this.bare.add(mesh(gSnow, frost.main), mesh(gTrunk, wood.trunk), mesh(gFew, leaf.thick));
  }

  /**
   * Pendant un mouvement, on dessine moins d'aiguilles, un peu plus larges, et aucune derrière le tronc.
   * À l'arrêt, elles reviennent toutes.
   */
  detail(part: number) {
    const light = part < 1;
    this.calm.forEach((m) => (m.visible = !light));
    this.quick.forEach((m, i) => {
      m.visible = light;
      m.geometry.setDrawRange(0, Math.floor((m.geometry.index!.count * (i ? 1 : part)) / 3) * 3);
    });
    this.leaf.main.uniforms.uFat!.value = light ? 1.5 / Math.pow(part, 0.7) : 1.15;
    this.leaf.main.uniforms.uCull!.value = light ? -0.18 : -9;
    // Le reflet n'a ni neige ni aiguilles serrées : on en garde plus loin derrière, sinon la nuit se voit à travers.
    this.leaf.mirror.uniforms.uCull!.value = light ? -0.5 : -9;
    this.leaf.mirror.uniforms.uFat!.value = light ? 3.9 : 3.1;
  }

  /** Côté lac, le sapin porte la neige ; de l'autre côté, il est vert, et c'est son double qui la porte. */
  turn(side: number) {
    this.snow.visible = !side;
    this.frozen.visible = !!side;
  }

  /** Carte d'ombre de la lune : la lune ne bouge pas, on ne la calcule qu'une fois. */
  bakeShadow(r: T.WebGLRenderer, size: number) {
    const target = new T.WebGLRenderTarget(size, size, { depthTexture: new T.DepthTexture(size, size, T.UnsignedIntType), format: T.RedFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
    const cam = new T.OrthographicCamera(-1.9, 1.9, 1.9, -1.9, 0.1, 12);
    cam.position.copy(U.uMoonL.value).multiplyScalar(6).add(new T.Vector3(0, 1.35, 0));
    cam.lookAt(0, 1.35, 0);
    cam.updateMatrixWorld();
    U.uM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const eye = U.uEye.value.clone();
    const vp = U.uVP.value.clone();
    U.uEye.value.copy(cam.position);
    U.uVP.value.copy(U.uM.value);
    U.uSh.value = null;
    r.setRenderTarget(target);
    r.setClearColor(0, 1);
    r.clear(true, true, false);
    r.render(this.shadow, cam);
    U.uEye.value.copy(eye);
    U.uVP.value.copy(vp);
    U.uSh.value = target.depthTexture;
  }
}
