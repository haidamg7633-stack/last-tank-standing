import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

export type RocketVisualTheme = 'player' | 'player_emerald' | 'boss_gold';

export interface BuiltRocketVisual {
  readonly group: THREE.Group;
  readonly jetGroup: THREE.Group;
  readonly bodyMat: THREE.MeshStandardMaterial;
  readonly noseMat: THREE.MeshStandardMaterial;
  /** Local -Z distance from missile center to nozzle exhaust exit */
  readonly nozzleOffsetZ: number;
  dispose(): void;
}

// ============================================================================
// Shared Static Rocket Geometries (Unit scale ~1.1m long along +Z, zero per-spawn alloc)
// ============================================================================
const sharedFuselageGeo = new THREE.CylinderGeometry(0.2, 0.21, 0.72, 16);
sharedFuselageGeo.rotateX(Math.PI / 2);

const sharedShoulderConeGeo = new THREE.CylinderGeometry(0.085, 0.2, 0.34, 16);
sharedShoulderConeGeo.rotateX(Math.PI / 2);

const sharedNoseTipGeo = new THREE.ConeGeometry(0.085, 0.2, 16);
sharedNoseTipGeo.rotateX(Math.PI / 2);

const sharedTrimBandGeo = new THREE.CylinderGeometry(0.218, 0.218, 0.1, 16);
sharedTrimBandGeo.rotateX(Math.PI / 2);

const sharedNozzleGeo = new THREE.CylinderGeometry(0.15, 0.19, 0.16, 14);
sharedNozzleGeo.rotateX(Math.PI / 2);

/** Swept trapezoidal tail fin lying in the YZ plane, extending outward along +Y and swept back to -Z */
function createSweptFinGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Local 2D: x -> +Z (forward), y -> radial outward
  shape.moveTo(0.16, 0.17);
  shape.lineTo(-0.22, 0.44);
  shape.lineTo(-0.34, 0.42);
  shape.lineTo(-0.24, 0.16);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: false,
  });
  // Center thickness on Z then rotate so shape X -> world Z and shape Y -> world Y
  extrude.translate(0, 0, -0.016);
  extrude.rotateY(-Math.PI / 2);
  return extrude;
}

const sharedFinGeo = createSweptFinGeometry();

// Supersonic jet flame crossed planes (canvas +X = hot nozzle exit -> +Z, -X = sharp tail -> -Z)
const JET_LENGTH = 1.65;
const JET_WIDTH = 0.62;
const sharedJetVertGeo = new THREE.PlaneGeometry(JET_LENGTH, JET_WIDTH);
sharedJetVertGeo.rotateY(-Math.PI / 2);
sharedJetVertGeo.translate(0, 0, -JET_LENGTH * 0.5);

const sharedJetHorizGeo = new THREE.PlaneGeometry(JET_LENGTH, JET_WIDTH);
sharedJetHorizGeo.rotateY(-Math.PI / 2);
sharedJetHorizGeo.rotateZ(Math.PI / 2);
sharedJetHorizGeo.translate(0, 0, -JET_LENGTH * 0.5);

const sharedJetCoreConeGeo = new THREE.ConeGeometry(0.15, 0.9, 12);
sharedJetCoreConeGeo.rotateX(-Math.PI / 2);
sharedJetCoreConeGeo.translate(0, 0, -0.45);

// ============================================================================
// Procedural Transparent Jet Plume Textures (Cached per Theme)
// ============================================================================
function createJetPlumeTexture(
  coreCss: string,
  midCss: string,
  outerCss: string
): THREE.CanvasTexture {
  const w = 256;
  const h = 96;
  const cy = h * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // 1. Outer soft fiery exhaust bloom (brightest at nozzle right x=w, tapering left x=0)
    const outerGrad = ctx.createLinearGradient(w * 0.96, cy, w * 0.04, cy);
    outerGrad.addColorStop(0.0, coreCss);
    outerGrad.addColorStop(0.28, midCss);
    outerGrad.addColorStop(0.68, outerCss);
    outerGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = outerGrad;
    ctx.shadowColor = outerCss;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(w * 0.98, cy - 12);
    ctx.quadraticCurveTo(w * 0.72, cy - 26, w * 0.36, cy - 14);
    ctx.lineTo(w * 0.03, cy);
    ctx.lineTo(w * 0.36, cy + 14);
    ctx.quadraticCurveTo(w * 0.72, cy + 26, w * 0.98, cy + 12);
    ctx.closePath();
    ctx.fill();

    // 2. Crisp white-hot supersonic mach diamond core spear
    const coreGrad = ctx.createLinearGradient(w * 0.98, cy, w * 0.2, cy);
    coreGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    coreGrad.addColorStop(0.45, 'rgba(255, 252, 224, 0.96)');
    coreGrad.addColorStop(0.82, midCss);
    coreGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = coreGrad;
    ctx.shadowColor = midCss;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(w * 0.98, cy - 7);
    ctx.quadraticCurveTo(w * 0.68, cy - 11, w * 0.18, cy);
    ctx.quadraticCurveTo(w * 0.68, cy + 11, w * 0.98, cy + 7);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const jetTextureCache = new Map<RocketVisualTheme, THREE.CanvasTexture>();

function getJetPlumeTexture(theme: RocketVisualTheme): THREE.CanvasTexture {
  let tex = jetTextureCache.get(theme);
  if (!tex) {
    if (theme === 'boss_gold') {
      tex = createJetPlumeTexture(
        'rgba(255, 255, 255, 1.0)',
        'rgba(254, 240, 138, 0.98)',
        'rgba(250, 204, 21, 0.85)'
      );
    } else if (theme === 'player_emerald') {
      tex = createJetPlumeTexture(
        'rgba(255, 255, 255, 1.0)',
        'rgba(187, 247, 208, 0.95)',
        'rgba(74, 222, 128, 0.85)'
      );
    } else {
      tex = createJetPlumeTexture(
        'rgba(255, 255, 255, 1.0)',
        'rgba(253, 224, 71, 0.96)',
        'rgba(249, 115, 22, 0.86)'
      );
    }
    jetTextureCache.set(theme, tex);
  }
  return tex;
}

/**
 * Builds a pointed military rocket mesh with 4 swept tail fins, rear thruster
 * nozzle bell, and sharp crossed supersonic jet flame (modeled after Ref Image 2).
 * Shared by Player `atk-02` missiles and Boss Attack 1 Giant Golden Homing Missiles.
 */
export function buildRocketVisual(theme: RocketVisualTheme): BuiltRocketVisual {
  const playerVis = GAME_CONFIG.upgrades.firepower2.visual;
  const bossCfg = GAME_CONFIG.boss.attack1HomingMissile;

  const isBossGold = theme === 'boss_gold';
  const isEmerald = theme === 'player_emerald';

  const bodyMat = new THREE.MeshStandardMaterial({
    color: isBossGold ? bossCfg.bodyColor : playerVis.bodyColor,
    emissive: isBossGold ? bossCfg.noseColor : 0x1e293b,
    emissiveIntensity: isBossGold ? 0.42 : 0.14,
    roughness: isBossGold ? 0.24 : 0.3,
    metalness: isBossGold ? 0.65 : 0.55,
  });

  const noseMat = new THREE.MeshStandardMaterial({
    color: isBossGold ? bossCfg.noseColor : playerVis.noseColor,
    emissive: isBossGold ? bossCfg.jetMidColor : playerVis.noseColor,
    emissiveIntensity: isBossGold ? 0.72 : 0.35,
    roughness: 0.22,
    metalness: 0.3,
  });

  const finMat = new THREE.MeshStandardMaterial({
    color: isBossGold ? bossCfg.finColor : playerVis.finColor,
    emissive: isBossGold ? bossCfg.noseColor : 0x0f172a,
    emissiveIntensity: isBossGold ? 0.25 : 0.08,
    roughness: 0.35,
    metalness: 0.5,
  });

  const nozzleMat = new THREE.MeshStandardMaterial({
    color: isBossGold ? 0x78350f : playerVis.nozzleColor,
    emissive: isBossGold ? bossCfg.jetOuterColor : playerVis.thrusterColor,
    emissiveIntensity: 0.48,
    roughness: 0.4,
    metalness: 0.5,
  });

  const trimMat = new THREE.MeshBasicMaterial({
    color: isBossGold ? bossCfg.jetMidColor : 0x94a3b8,
  });

  const jetPlumeMat = new THREE.MeshBasicMaterial({
    map: getJetPlumeTexture(theme),
    color: 0xffffff,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const jetCoreMat = new THREE.MeshBasicMaterial({
    color: isBossGold
      ? bossCfg.jetCoreColor
      : isEmerald
        ? 0xdcfce7
        : 0xfffbeb,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const group = new THREE.Group();

  // 1. Cylindrical metallic fuselage + nosecone + sharp tip
  const fuselage = new THREE.Mesh(sharedFuselageGeo, bodyMat);
  fuselage.castShadow = true;
  group.add(fuselage);

  const shoulder = new THREE.Mesh(sharedShoulderConeGeo, bodyMat);
  shoulder.position.z = 0.53;
  shoulder.castShadow = true;
  group.add(shoulder);

  const noseTip = new THREE.Mesh(sharedNoseTipGeo, noseMat);
  noseTip.position.z = 0.8;
  group.add(noseTip);

  // Accent collar band (bright gold ring on Boss missile, steel seam on Player missile)
  const trimBand = new THREE.Mesh(sharedTrimBandGeo, trimMat);
  trimBand.position.z = 0.28;
  group.add(trimBand);

  // 2. 4 Swept cruciform tail fins (X-orientation for crisp silhouette from 3/4 isometric view)
  for (let f = 0; f < 4; f++) {
    const fin = new THREE.Mesh(sharedFinGeo, finMat);
    fin.rotation.z = Math.PI * 0.25 + f * (Math.PI * 0.5);
    fin.position.z = -0.14;
    fin.castShadow = true;
    group.add(fin);
  }

  // 3. Flared rear thruster nozzle bell
  const nozzle = new THREE.Mesh(sharedNozzleGeo, nozzleMat);
  nozzle.position.z = -0.43;
  group.add(nozzle);

  // 4. Sharp supersonic jet exhaust flame attached right at nozzle exit (-Z)
  const jetGroup = new THREE.Group();
  jetGroup.position.z = -0.48;

  const jetHoriz = new THREE.Mesh(sharedJetHorizGeo, jetPlumeMat);
  jetHoriz.renderOrder = 6;
  const jetVert = new THREE.Mesh(sharedJetVertGeo, jetPlumeMat);
  jetVert.renderOrder = 6;
  const jetCore = new THREE.Mesh(sharedJetCoreConeGeo, jetCoreMat);
  jetCore.renderOrder = 7;

  jetGroup.add(jetHoriz, jetVert, jetCore);
  group.add(jetGroup);

  return {
    group,
    jetGroup,
    bodyMat,
    noseMat,
    nozzleOffsetZ: 0.56,
    dispose(): void {
      bodyMat.dispose();
      noseMat.dispose();
      finMat.dispose();
      nozzleMat.dispose();
      trimMat.dispose();
      jetPlumeMat.dispose();
      jetCoreMat.dispose();
    },
  };
}
