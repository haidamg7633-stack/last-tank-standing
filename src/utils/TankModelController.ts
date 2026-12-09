import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { TankColorId } from '../core/SettingsManager';
import type { ModuleId } from '../systems/UpgradeSystem';

export type TankModulePrefix =
  | 'atk-01'
  | 'atk-02'
  | 'atk-03'
  | 'def-01'
  | 'def-02'
  | 'def-03'
  | 'spd-02'
  | 'spd-03';

export const ALL_MODULE_PREFIXES: readonly TankModulePrefix[] = [
  'atk-01',
  'atk-02',
  'atk-03',
  'def-01',
  'def-02',
  'def-03',
  'spd-02',
  'spd-03',
];

/**
 * Maps gameplay ModuleId unlocks to their corresponding 3D node prefix inside player_full.glb.
 * Assault 1 (`assault_1`) has no mesh module and activates pooled ground track marks (`TankTrackMarksVfx`).
 */
export const MODULE_ID_TO_PREFIX: Partial<Record<ModuleId, TankModulePrefix>> = {
  firepower_1: 'atk-01',
  firepower_2: 'atk-02',
  firepower_3: 'atk-03',
  armor_1: 'def-01',
  armor_2: 'def-02',
  armor_3: 'def-03',
  assault_2: 'spd-02',
  assault_3: 'spd-03',
};

const ALL_COLOR_IDS: readonly TankColorId[] = GAME_CONFIG.garage.tankColors.map(
  (c) => c.id
);

const COLOR_MATERIAL_MAP: ReadonlyArray<{ id: TankColorId; prefixes: readonly string[] }> = [
  { id: 'm-xanh-rung', prefixes: ['aimau_xanh_rung'] },
  { id: 'm-xanh-duong', prefixes: ['aimau_xanh_thep', 'aimau_xanh_duong'] },
  { id: 'm-vang', prefixes: ['aimau_vang'] },
  { id: 'm-do', prefixes: ['aimau_do'] },
  { id: 'm-den', prefixes: ['aimau_den'] },
  { id: 'm-bac', prefixes: ['aimau_bac'] },
];

interface IndexedNode {
  readonly object: THREE.Object3D;
  readonly normalizedName: string;
}

function normalizeName(raw: string): string {
  return raw.trim().toLowerCase().replace(/_/g, '-');
}

function isDescendantOrSelf(
  target: THREE.Object3D,
  ancestor: THREE.Object3D | null
): boolean {
  if (!ancestor) {
    return false;
  }
  let current: THREE.Object3D | null = target;
  while (current) {
    if (current === ancestor) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function countMeshesInSubtree(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      count += 1;
    }
  });
  return count;
}

function setSubtreeVisible(root: THREE.Object3D, visible: boolean): void {
  root.visible = visible;
  root.traverse((child) => {
    if (child !== root) {
      child.visible = visible;
    }
  });
}

function detectColorFromMaterial(mesh: THREE.Mesh): TankColorId | null {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const mat of mats) {
    if (!mat?.name) {
      continue;
    }
    const lower = mat.name.trim().toLowerCase();
    for (const entry of COLOR_MATERIAL_MAP) {
      if (entry.prefixes.some((p) => lower.startsWith(p))) {
        return entry.id;
      }
    }
  }
  return null;
}

/**
 * Mutually-exclusive color & module visibility controller for `player_full.glb`,
 * shared between `GarageVisual` and `PlayerVisual`.
 *
 * - Indexes every `m-*` color node across both `p-tren` and `p-duoi`.
 * - Detects and permanently hides duplicate orphan color-material meshes sitting
 *   outside `m-*` groups (e.g. stray `aiMau_xanh_rung` meshes left in `p-duoi`)
 *   so they can never overlap or z-fight with any selected paint color.
 * - Indexes all 8 upgrade module groups (`atk-01..03`, `def-01..03`, `spd-02..03`)
 *   across both `p-tren` and `p-duoi`.
 */
export class TankModelController {
  private readonly colorGroups = new Map<TankColorId, THREE.Object3D[]>();
  private readonly orphanDuplicateMeshes: THREE.Mesh[] = [];
  private readonly moduleNodes: IndexedNode[] = [];
  private currentColor: TankColorId;

  constructor(
    modelRoot: THREE.Object3D,
    initialColor: TankColorId = 'm-xanh-rung',
    contextLabel = 'Tank'
  ) {
    this.currentColor = initialColor;

    for (const colorId of ALL_COLOR_IDS) {
      this.colorGroups.set(colorId, []);
    }

    let pTrenNode: THREE.Object3D | null = null;
    let pDuoiNode: THREE.Object3D | null = null;

    modelRoot.traverse((obj) => {
      if (!obj.name) {
        return;
      }
      const norm = normalizeName(obj.name);
      if (!pTrenNode && norm === 'p-tren') {
        pTrenNode = obj;
      } else if (!pDuoiNode && norm === 'p-duoi') {
        pDuoiNode = obj;
      }
    });

    const allColorNodeObjects: THREE.Object3D[] = [];
    const pTrenSummary = { colorNodes: [] as string[], moduleNodes: [] as string[] };
    const pDuoiSummary = { colorNodes: [] as string[], moduleNodes: [] as string[] };

    // Pass 1: Index all `m-*` color nodes and `atk/def/spd` module nodes
    modelRoot.traverse((obj) => {
      if (!obj.name) {
        return;
      }
      const norm = normalizeName(obj.name);

      if (norm.startsWith('m-')) {
        const matchedColor = ALL_COLOR_IDS.find((id) => norm.startsWith(id));
        if (matchedColor) {
          this.colorGroups.get(matchedColor)!.push(obj);
          allColorNodeObjects.push(obj);

          if (isDescendantOrSelf(obj, pTrenNode)) {
            pTrenSummary.colorNodes.push(obj.name);
          } else if (isDescendantOrSelf(obj, pDuoiNode)) {
            pDuoiSummary.colorNodes.push(obj.name);
          }
        }
        return;
      }

      for (let i = 0; i < ALL_MODULE_PREFIXES.length; i++) {
        if (norm.startsWith(ALL_MODULE_PREFIXES[i])) {
          this.moduleNodes.push({ object: obj, normalizedName: norm });
          if (isDescendantOrSelf(obj, pTrenNode)) {
            pTrenSummary.moduleNodes.push(obj.name);
          } else if (isDescendantOrSelf(obj, pDuoiNode)) {
            pDuoiSummary.moduleNodes.push(obj.name);
          }
          break;
        }
      }
    });

    // Pass 2: Catch any orphan color-material meshes outside `m-*` groups (e.g. duplicate
    // base green `aiMau_xanh_rung` meshes left in `p-duoi`). If the color already has proper
    // `m-*` groups, hide these duplicates permanently so they never z-fight or bleed through.
    modelRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) {
        return;
      }
      const insideColorGroup = allColorNodeObjects.some((group) =>
        isDescendantOrSelf(obj, group)
      );
      if (insideColorGroup) {
        return;
      }

      const matColor = detectColorFromMaterial(obj);
      if (!matColor) {
        return;
      }

      const properGroups = this.colorGroups.get(matColor)!;
      if (properGroups.length > 0) {
        obj.visible = false;
        this.orphanDuplicateMeshes.push(obj);
      } else {
        properGroups.push(obj);
      }
    });

    // Enforce clean initial state: all 8 modules hidden, only selected color visible
    this.hideAllModules();
    this.setTankColor(initialColor);

    const meshCountsByColor: Record<string, number> = {};
    for (const colorId of ALL_COLOR_IDS) {
      const nodes = this.colorGroups.get(colorId)!;
      let total = 0;
      for (const n of nodes) {
        total += countMeshesInSubtree(n);
      }
      meshCountsByColor[colorId] = total;
    }

    console.log(`[TankModelController:${contextLabel}] player_full.glb summary:`, {
      activeColor: this.currentColor,
      meshCountsByColor,
      hiddenDuplicateOrphanMeshes: this.orphanDuplicateMeshes.length,
      'p-tren': pTrenSummary,
      'p-duoi': pDuoiSummary,
    });
  }

  public getTankColor(): TankColorId {
    return this.currentColor;
  }

  /**
   * Mutually-exclusive color switch: hides ALL meshes of the other 5 color sets
   * (plus any duplicate orphan color meshes) and reveals ONLY `colorPrefix`.
   */
  public setTankColor(colorPrefix: TankColorId): void {
    this.currentColor = colorPrefix;

    // Keep stray duplicate color meshes permanently hidden
    for (let i = 0; i < this.orphanDuplicateMeshes.length; i++) {
      this.orphanDuplicateMeshes[i].visible = false;
    }

    // Explicitly hide all non-selected color groups first, then show the active one
    for (const [colorId, nodes] of this.colorGroups.entries()) {
      const isSelected = colorId === colorPrefix;
      for (let i = 0; i < nodes.length; i++) {
        setSubtreeVisible(nodes[i], isSelected);
      }
    }
  }

  /**
   * Hides ALL 8 module groups (`atk-01..03`, `def-01..03`, `spd-02..03`)
   * across both `p-tren` and `p-duoi`.
   */
  public hideAllModules(): void {
    for (let i = 0; i < this.moduleNodes.length; i++) {
      setSubtreeVisible(this.moduleNodes[i].object, false);
    }
  }

  /**
   * Shows or hides ALL nodes matching `modulePrefix` synchronously across both
   * `p-tren` and `p-duoi` (e.g. `def-01` toggles both `def-01-tren` and `def-01-duoi`).
   */
  public setModuleVisible(modulePrefix: TankModulePrefix, isVisible: boolean): void {
    const targetPrefix = normalizeName(modulePrefix);

    for (let i = 0; i < this.moduleNodes.length; i++) {
      const entry = this.moduleNodes[i];
      if (entry.normalizedName.startsWith(targetPrefix)) {
        setSubtreeVisible(entry.object, isVisible);
      }
    }
  }
}
