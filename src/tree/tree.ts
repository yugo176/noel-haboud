import * as T from 'three';
import { mesh, U } from '../render/shared';
import { loadTree, type TreeFile } from './data';
import { baubleGeometry, baubleMaterials, bulbGeometry, bulbMaterial, capGeometry, goldMaterial, PALETTES, starGeometry, wireGeometry } from './decor';
import { lightVolume } from './lightVolume';
import { needleGeometry, needleMaterials } from './needles';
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
  readonly needles: T.Mesh;
  readonly snow: T.Mesh;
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
    const gFew = needleGeometry(file, Math.min(options.mirrorNeedles, count));
    const gRibbon = ribbonGeometry(file);
    const gTrunk = trunkGeometry(file);
    const gWire = wireGeometry(file);
    const gSnow = snowGeometry(file);
    const gBulb = bulbGeometry(file.bulbs);
    const gBall = baubleGeometry(file.baubles, PALETTES[0]!, file.bulbs);
    const gCap = capGeometry(file.baubles);
    const gStar = starGeometry(file.height);

    this.needles = mesh(gNeedles, leaf.main, 3);
    this.snow = mesh(gSnow, frost.main, 1);
    this.real.add(
      this.snow,
      mesh(gBall, ball.main, 2),
      mesh(gCap, goldMaterial('cap', false), 2),
      mesh(gStar, goldMaterial('star', false, file.height + 0.135), 2),
      mesh(gBulb, bulbMaterial(false), 2),
      mesh(gTrunk, wood.trunk, 2),
      this.needles,
      mesh(gRibbon, wood.ribbon, 4),
      mesh(gWire, wood.ribbon, 4),
    );
    this.mirror.add(
      mesh(gBall, ball.mirror, 2),
      mesh(gStar, goldMaterial('star', true, file.height + 0.135), 2),
      mesh(gBulb, bulbMaterial(true), 2),
      mesh(gTrunk, wood.trunkMirror, 2),
      mesh(gFew, leaf.mirror, 3),
    );
    this.shadow.add(mesh(gNeedles, leaf.depth), mesh(gSnow, frost.depth));
    this.bare.add(mesh(gSnow, frost.main), mesh(gTrunk, wood.trunk), mesh(gFew, leaf.thick));
  }

  /**
   * Pendant un mouvement, on dessine moins d'aiguilles, un peu plus larges, et aucune derrière le tronc.
   * À l'arrêt, elles reviennent toutes.
   */
  detail(part: number) {
    const all = this.needles.geometry.index!.count;
    this.needles.geometry.setDrawRange(0, Math.floor((all * part) / 6) * 6);
    this.leaf.main.uniforms.uFat!.value = 1.15 / Math.pow(part, 0.7);
    this.leaf.main.uniforms.uCull!.value = part < 1 ? -0.3 : -9;
  }

  /** Carte d'ombre de la lune : la lune ne bouge pas, on ne la calcule qu'une fois. */
  bakeShadow(r: T.WebGLRenderer, size: number) {
    const target = new T.WebGLRenderTarget(size, size, { depthTexture: new T.DepthTexture(size, size, T.UnsignedIntType), minFilter: T.NearestFilter, magFilter: T.NearestFilter });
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
