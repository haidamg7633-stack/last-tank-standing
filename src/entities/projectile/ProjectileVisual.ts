import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';
import type { AssetLoader } from '../../utils/AssetLoader';
import type { ProjectileLogic } from './ProjectileLogic';

const tracerCfg = GAME_CONFIG.projectile.tracerVisual;
const rapidCfg = GAME_CONFIG.vfxEvolution.rapidAssault;

/**
 * Renders the supersonic fiery tracer streak on a strictly transparent Canvas2D
 * (`clearRect`, zero white background, `AdditiveBlending`) modeled after Ref Image 1:
 * - Razor-sharp forward spear tip (+X on canvas -> +Z in 3D world space)
 * - Blinding white-yellow inner core
 * - Jagged bright orange flame edges tearing backward
 * - Ultra-thin crimson-orange needle tail trailing far behind
 * - Soft translucent red-orange atmospheric glow halo wrapping around the streak
 */
function createFieryTracerTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 192;
  const cy = h * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // 1. Wide soft crimson-orange atmospheric halo around the streak (teardrop envelope)
    ctx.save();
    ctx.translate(w * 0.72, cy);
    ctx.scale(1.0, 0.42);
    const haloGrad = ctx.createRadialGradient(0, 0, 8, -28, 0, w * 0.34);
    haloGrad.addColorStop(0.0, 'rgba(255, 130, 40, 0.52)');
    haloGrad.addColorStop(0.32, 'rgba(239, 68, 68, 0.34)');
    haloGrad.addColorStop(0.68, 'rgba(220, 38, 38, 0.12)');
    haloGrad.addColorStop(1.0, 'rgba(185, 28, 28, 0.0)');
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(-28, 0, w * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Subtle aerodynamic red-orange wake wisps sweeping backward from the head
    const drawWakeArc = (sign: number): void => {
      const grad = ctx.createLinearGradient(w * 0.86, cy, w * 0.12, cy);
      grad.addColorStop(0.0, 'rgba(239, 68, 68, 0.0)');
      grad.addColorStop(0.24, 'rgba(239, 68, 68, 0.28)');
      grad.addColorStop(0.65, 'rgba(185, 28, 28, 0.14)');
      grad.addColorStop(1.0, 'rgba(185, 28, 28, 0.0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(w * 0.88, cy + sign * 4);
      ctx.bezierCurveTo(
        w * 0.72,
        cy + sign * 42,
        w * 0.46,
        cy + sign * 36,
        w * 0.14,
        cy + sign * 24
      );
      ctx.stroke();
    };
    drawWakeArc(-1);
    drawWakeArc(1);

    // 3. Long razor-thin crimson-orange needle tail trailing straight back to the far left
    const tailGrad = ctx.createLinearGradient(w * 0.72, cy, w * 0.02, cy);
    tailGrad.addColorStop(0.0, 'rgba(255, 245, 190, 0.96)');
    tailGrad.addColorStop(0.28, 'rgba(249, 115, 22, 0.88)');
    tailGrad.addColorStop(0.62, 'rgba(220, 38, 38, 0.55)');
    tailGrad.addColorStop(1.0, 'rgba(220, 38, 38, 0.0)');
    ctx.fillStyle = tailGrad;
    ctx.shadowColor = 'rgba(239, 68, 68, 0.85)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(w * 0.74, cy - 5.5);
    ctx.lineTo(w * 0.44, cy - 2.6);
    ctx.lineTo(w * 0.02, cy);
    ctx.lineTo(w * 0.44, cy + 2.6);
    ctx.lineTo(w * 0.74, cy + 5.5);
    ctx.closePath();
    ctx.fill();

    // 4. Jagged orange-red flame edges tearing sharply backward from the spearhead
    const flameGrad = ctx.createLinearGradient(w * 0.92, cy, w * 0.34, cy);
    flameGrad.addColorStop(0.0, 'rgba(255, 248, 200, 1.0)');
    flameGrad.addColorStop(0.26, 'rgba(253, 224, 71, 0.96)');
    flameGrad.addColorStop(0.6, 'rgba(249, 115, 22, 0.88)');
    flameGrad.addColorStop(1.0, 'rgba(220, 38, 38, 0.0)');
    ctx.fillStyle = flameGrad;
    ctx.shadowColor = '#f97316';
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(w * 0.93, cy); // Razor-sharp front nose tip
    ctx.lineTo(w * 0.83, cy - 11);
    ctx.lineTo(w * 0.86, cy - 14);
    ctx.lineTo(w * 0.72, cy - 21);
    ctx.lineTo(w * 0.54, cy - 26); // Upper swept flame barb
    ctx.lineTo(w * 0.66, cy - 14);
    ctx.lineTo(w * 0.46, cy - 16); // Inner upper barb
    ctx.lineTo(w * 0.60, cy - 7);
    ctx.lineTo(w * 0.36, cy); // Rear spine fade
    ctx.lineTo(w * 0.60, cy + 7);
    ctx.lineTo(w * 0.46, cy + 16); // Inner lower barb
    ctx.lineTo(w * 0.66, cy + 14);
    ctx.lineTo(w * 0.54, cy + 26); // Lower swept flame barb
    ctx.lineTo(w * 0.72, cy + 21);
    ctx.lineTo(w * 0.86, cy + 14);
    ctx.lineTo(w * 0.83, cy + 11);
    ctx.closePath();
    ctx.fill();

    // 5. Blinding pure-white -> bright-yellow spearhead core
    const coreGrad = ctx.createLinearGradient(w * 0.91, cy, w * 0.44, cy);
    coreGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    coreGrad.addColorStop(0.45, 'rgba(255, 254, 240, 0.98)');
    coreGrad.addColorStop(0.78, 'rgba(254, 240, 138, 0.88)');
    coreGrad.addColorStop(1.0, 'rgba(253, 224, 71, 0.0)');
    ctx.fillStyle = coreGrad;
    ctx.shadowColor = '#fde047';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(w * 0.915, cy);
    ctx.lineTo(w * 0.78, cy - 11);
    ctx.lineTo(w * 0.63, cy - 13.5);
    ctx.lineTo(w * 0.70, cy - 6.5);
    ctx.lineTo(w * 0.56, cy - 7);
    ctx.lineTo(w * 0.64, cy - 3);
    ctx.lineTo(w * 0.40, cy);
    ctx.lineTo(w * 0.64, cy + 3);
    ctx.lineTo(w * 0.56, cy + 7);
    ctx.lineTo(w * 0.70, cy + 6.5);
    ctx.lineTo(w * 0.63, cy + 13.5);
    ctx.lineTo(w * 0.78, cy + 11);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const sharedFieryTracerTex = createFieryTracerTexture();

// Orient PlaneGeometry so canvas +X (pointed spear tip) aligns strictly with +Z forward!
const sharedTracerVertGeo = new THREE.PlaneGeometry(tracerCfg.length, tracerCfg.width);
sharedTracerVertGeo.rotateY(-Math.PI / 2);
const sharedTracerHorizGeo = new THREE.PlaneGeometry(tracerCfg.length, tracerCfg.width);
sharedTracerHorizGeo.rotateY(-Math.PI / 2);
sharedTracerHorizGeo.rotateZ(Math.PI / 2);

const sharedTracerMat = new THREE.MeshBasicMaterial({
  map: sharedFieryTracerTex,
  color: 0xffffff,
  transparent: true,
  opacity: 0.98,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  depthWrite: false,
});

// Rapid Assault Circuit evolved energy needle + flat fading ribbon tail (shared static GPU resources)
const sharedNeedleCoreGeo = new THREE.CylinderGeometry(
  rapidCfg.needleCoreRadius * 0.28,
  rapidCfg.needleCoreRadius,
  rapidCfg.needleLength,
  8
);
sharedNeedleCoreGeo.rotateX(Math.PI / 2);

const sharedNeedleShellGeo = new THREE.CylinderGeometry(
  rapidCfg.needleShellRadius * 0.25,
  rapidCfg.needleShellRadius,
  rapidCfg.needleLength * 1.04,
  8
);
sharedNeedleShellGeo.rotateX(Math.PI / 2);

function createFadingTailTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(0.4, 'rgba(254, 240, 138, 0.55)');
    grad.addColorStop(1.0, 'rgba(254, 240, 138, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

const sharedNeedleCoreMat = new THREE.MeshBasicMaterial({
  color: rapidCfg.coreColor,
  transparent: true,
  opacity: 0.98,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

const sharedNeedleShellMat = new THREE.MeshBasicMaterial({
  color: rapidCfg.shellColor,
  transparent: true,
  opacity: 0.72,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

const sharedNeedleTailGeo = new THREE.PlaneGeometry(
  rapidCfg.tailWidth,
  rapidCfg.tailLength
);
sharedNeedleTailGeo.rotateX(-Math.PI / 2);

const sharedNeedleTailMat = new THREE.MeshBasicMaterial({
  color: rapidCfg.tailColor,
  map: createFadingTailTexture(),
  transparent: true,
  opacity: 0.78,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  depthWrite: false,
});

/**
 * Pure visual representation of a Primary Projectile:
 * - Default: supersonic pointed fiery tracer streak (crossed transparent AdditiveBlending
 *   planes with blazing white-yellow spear core, swept orange flame edges, razor-thin
 *   crimson-orange needle tail, and soft red-orange outer glow aligned along `+Z`).
 * - Rapid Assault Circuit (`isRapidAssault`): elongated white-core / amber-shell energy needle.
 */
export class ProjectileVisual {
  public readonly root = new THREE.Group();

  constructor(assetLoader: AssetLoader, isRapidAssault = false) {
    if (isRapidAssault) {
      this.root.add(this.createRapidNeedleMesh());
    } else {
      const model = assetLoader.createModelSync('projectile', () =>
        this.createPlaceholderMesh()
      );
      this.root.add(model);
    }
  }

  public createPlaceholderMesh(): THREE.Object3D {
    const group = new THREE.Group();
    // Shift backward along -Z so the blazing pointed spearhead sits right on the bullet's hitbox center
    const offsetZ = -(tracerCfg.length * 0.5 - tracerCfg.tipForwardOffset);

    const horizPlane = new THREE.Mesh(sharedTracerHorizGeo, sharedTracerMat);
    horizPlane.position.z = offsetZ;
    horizPlane.renderOrder = 6;

    const vertPlane = new THREE.Mesh(sharedTracerVertGeo, sharedTracerMat);
    vertPlane.position.z = offsetZ;
    vertPlane.renderOrder = 6;

    group.add(horizPlane, vertPlane);
    return group;
  }

  private createRapidNeedleMesh(): THREE.Object3D {
    const group = new THREE.Group();

    const core = new THREE.Mesh(sharedNeedleCoreGeo, sharedNeedleCoreMat);
    const shell = new THREE.Mesh(sharedNeedleShellGeo, sharedNeedleShellMat);

    // Horizontal + vertical crossed flat fading tail ribbons for visibility from isometric camera
    const tailH = new THREE.Mesh(sharedNeedleTailGeo, sharedNeedleTailMat);
    tailH.position.z = -(rapidCfg.needleLength * 0.46 + rapidCfg.tailLength * 0.48);

    const tailV = new THREE.Mesh(sharedNeedleTailGeo, sharedNeedleTailMat);
    tailV.rotation.z = Math.PI / 2;
    tailV.position.z = tailH.position.z;

    group.add(shell, core, tailH, tailV);
    return group;
  }

  public syncFromLogic(logic: ProjectileLogic): void {
    this.root.position.set(logic.x, GAME_CONFIG.projectile.flightHeight, logic.z);
    this.root.rotation.y = logic.rotationY;
  }

  public dispose(): void {
    // Shared static geometries & materials stay cached across projectile lifetimes
  }
}
