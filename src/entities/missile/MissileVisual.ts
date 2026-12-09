import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';
import type { AssetLoader } from '../../utils/AssetLoader';
import {
  buildRocketVisual,
  type BuiltRocketVisual,
} from '../../vfx/MissileRocketBuilder';
import { StylizedElectricSpriteCluster } from '../../vfx/StylizedElectricVfx';
import type { MissileLogic } from './MissileLogic';

export type MissileVisualVariant =
  | 'default'
  | 'breakthrough'
  | 'missile_storm'
  | 'thunder_retaliation';

const evoCfg = GAME_CONFIG.vfxEvolution.missile;

/**
 * Pure visual representation of a Firepower 2 (`atk-02`) Homing Missile:
 * - Pointed metallic warhead fuselage, red nose tip, 4 swept tail fins, rear thruster nozzle,
 *   and roaring white-yellow-orange supersonic jet flame (modeled after Ref Image 2).
 * - Continuously emits billowing dark charcoal-grey smoke + glowing ember sparks along flight path.
 * - `missile_storm`: bright emerald jet flame (`#4ade80`).
 * - `thunder_retaliation`: stylized cyan electric arcs wrapping the missile body.
 */
export class MissileVisual {
  public readonly root = new THREE.Group();
  public readonly variant: MissileVisualVariant;

  private readonly rocket: BuiltRocketVisual | null = null;
  private readonly thunderArcs: StylizedElectricSpriteCluster | null = null;
  private thunderTimer = 0;
  private trailTimer = 0;
  private elapsed = 0;

  constructor(
    assetLoader: AssetLoader,
    variant: MissileVisualVariant = 'default'
  ) {
    this.variant = variant;

    let builtRocket: BuiltRocketVisual | null = null;
    const model = assetLoader.createModelSync('missile', () => {
      builtRocket = buildRocketVisual(
        variant === 'missile_storm' ? 'player_emerald' : 'player'
      );
      return builtRocket.group;
    });
    this.rocket = builtRocket;
    this.root.add(model);

    if (variant === 'thunder_retaliation') {
      this.thunderArcs = new StylizedElectricSpriteCluster({
        count: 2,
        glowColor: evoCfg.thunderBoltColor,
        coreColor: 0xffffff,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        renderOrder: 7,
      });
      this.root.add(this.thunderArcs.root);
      this.refreshThunderBolts();
    }
  }

  private refreshThunderBolts(): void {
    if (!this.thunderArcs) {
      return;
    }
    this.thunderArcs.randomizeFrames();
    for (let i = 0; i < this.thunderArcs.slots.length; i++) {
      const slot = this.thunderArcs.slots[i];
      const ang = i * Math.PI + Math.random() * 1.1;
      const sz = 0.72 + Math.random() * 0.25;
      const flipX = Math.random() < 0.5 ? -1 : 1;
      slot.mesh.position.set(
        Math.cos(ang) * 0.24,
        Math.sin(ang) * 0.2,
        (Math.random() - 0.5) * 0.55
      );
      slot.mesh.rotation.set(
        (Math.random() - 0.5) * 0.9,
        ang,
        Math.random() * Math.PI * 2
      );
      slot.mesh.scale.set(sz * flipX, sz, 1);
    }
  }

  /**
   * Syncs missile transform, animates supersonic jet flame flicker, refreshes electric arcs,
   * and signals billowing dark smoke + floating ember trail spawns on every Player missile.
   */
  public syncFromLogic(
    logic: MissileLogic,
    dt = 0
  ): { emitTrail: boolean; x: number; y: number; z: number; fireColor: number } {
    this.elapsed += dt;

    const cfg = GAME_CONFIG.upgrades.firepower2;
    const descendT =
      cfg.launchDescendDuration > 0
        ? Math.min(1, logic.age / cfg.launchDescendDuration)
        : 1;
    const eased = 1 - (1 - descendT) * (1 - descendT);
    const y =
      cfg.launchOrigin.heightOffset +
      (cfg.flightHeight - cfg.launchOrigin.heightOffset) * eased;

    this.root.position.set(logic.x, y, logic.z);
    this.root.rotation.y = logic.rotationY;

    if (this.rocket) {
      const pulseZ = 0.88 + 0.26 * Math.sin(this.elapsed * 42 + logic.id * 1.7);
      const pulseW = 0.94 + 0.1 * Math.cos(this.elapsed * 34 + logic.id);
      this.rocket.jetGroup.scale.set(pulseW, pulseW, pulseZ);
    }

    if (this.thunderArcs && dt > 0) {
      this.thunderTimer -= dt;
      if (this.thunderTimer <= 0) {
        this.thunderTimer = evoCfg.thunderRefreshInterval;
        this.refreshThunderBolts();
      }
    }

    let emitTrail = false;
    if (dt > 0) {
      this.trailTimer -= dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = evoCfg.trailInterval;
        emitTrail = true;
      }
    }

    const tailBack = (this.rocket?.nozzleOffsetZ ?? 0.58) * this.root.scale.z + 0.28;
    return {
      emitTrail,
      x: logic.x - Math.sin(logic.rotationY) * tailBack,
      y,
      z: logic.z - Math.cos(logic.rotationY) * tailBack,
      fireColor:
        this.variant === 'missile_storm'
          ? evoCfg.emeraldColor
          : evoCfg.defaultFireColor,
    };
  }

  public dispose(): void {
    this.rocket?.dispose();
    this.thunderArcs?.dispose();
  }
}
