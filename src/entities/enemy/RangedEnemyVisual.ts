import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';
import type { AssetLoader } from '../../utils/AssetLoader';
import type { BaseEnemyLogic } from './EnemyLogic';
import { RangedEnemyLogic } from './RangedEnemyLogic';
import { EnemyDeathFadeController } from '../../vfx/EnemyDeathFadeHelper';
import { EnemyHitFlashController } from '../../vfx/EnemyHitFlashHelper';
import { RangedChargeMuzzleVfx } from '../../vfx/RangedChargeMuzzleVfx';

/**
 * Pure visual representation of RangedEnemy (`quai-02.glb`, normalized to 0.6x Player):
 * - Zero primitive placeholder geometry.
 * - During the 1.0s charge-up: subtly crouches/leans forward while inward swirling purple
 *   particles, radial energy sparks, and a growing purple-white core build at the barrel tip.
 * - On firing: triggers a single crisp subtle pitch-up (`~8.5 deg`) + light kickback (`0.08s`),
 *   then smoothly eases back to upright stance (`0.22s`, strictly monotonic with zero bounce),
 *   paired with a quick muzzle flash pop.
 */
export class RangedEnemyVisual {
  public readonly root = new THREE.Group();
  private readonly animGroup = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly muzzleChargeVfx = new RangedChargeMuzzleVfx();

  private readonly hitFlash = new EnemyHitFlashController();
  private readonly deathFade = new EnemyDeathFadeController();

  private lastRecoilCounter = 0;
  private recoilElapsed = 0;
  private recoilActive = false;

  constructor(assetLoader: AssetLoader) {
    const cfg = GAME_CONFIG.rangedEnemy;

    const model = assetLoader.createNormalizedModelSync('rangedEnemy');
    this.modelSlot.add(model);
    this.animGroup.add(this.modelSlot);
    this.hitFlash.bindModel(this.modelSlot);

    this.muzzleChargeVfx.root.position.set(0, cfg.muzzleHeight, cfg.muzzleForwardOffset);
    this.animGroup.add(this.muzzleChargeVfx.root);

    this.root.add(this.animGroup);
  }

  public syncFromLogic(logic: BaseEnemyLogic, dt = 0): void {
    this.root.position.set(logic.x, 0, logic.z);
    this.root.rotation.y = logic.rotationY;
    this.hitFlash.setFlashing(logic.hitFlashTimer > 0);

    if (!(logic instanceof RangedEnemyLogic)) {
      return;
    }

    const cfg = GAME_CONFIG.rangedEnemy;
    const chargeCfg = cfg.chargeAnim;
    const recoilCfg = cfg.recoilAnim;

    // Trigger exactly ONE clean recoil + muzzle pop flash when firing starts
    if (logic.fireRecoilCounter !== this.lastRecoilCounter) {
      this.lastRecoilCounter = logic.fireRecoilCounter;
      this.recoilActive = true;
      this.recoilElapsed = 0;
      this.muzzleChargeVfx.triggerFireBurst();
    }

    // 1. Charge-up posture (subtle crouch + forward lean) & upgraded inward-suction muzzle VFX
    let pitchX = 0;
    let kickZ = 0;
    let scaleY = 1;
    let scaleXZ = 1;

    if (logic.isCharging && logic.isAlive) {
      const p = logic.chargeProgress;
      const easeP = 1 - Math.pow(1 - p, 2);
      scaleY = 1 - (1 - chargeCfg.squatScaleY) * easeP;
      scaleXZ = 1 + (chargeCfg.squatScaleXZ - 1) * easeP;
      pitchX += chargeCfg.forwardPitchRad * easeP;
    }

    this.muzzleChargeVfx.sync(logic.isCharging && logic.isAlive, logic.chargeProgress, dt);

    // 2. Single clean pitch-up recoil (~8.5 deg over 0.08s) + smooth non-bouncing return (0.22s)
    if (this.recoilActive) {
      this.recoilElapsed += dt;
      const kickDur = Math.max(0.02, recoilCfg.kickDuration);
      const recDur = Math.max(0.05, recoilCfg.recoverDuration);
      const totalDur = kickDur + recDur;

      if (this.recoilElapsed >= totalDur) {
        this.recoilActive = false;
      } else {
        let factor = 0;
        if (this.recoilElapsed < kickDur) {
          // Crisp ease-out kick into subtle backward pitch-up
          const t = this.recoilElapsed / kickDur;
          factor = 1 - Math.pow(1 - t, 3);
        } else {
          // Pure monotonic ease-out return: zero overshoot, zero bounce
          const t = (this.recoilElapsed - kickDur) / recDur;
          factor = Math.pow(1 - t, 2.2);
        }

        const pitchUpRad = THREE.MathUtils.degToRad(recoilCfg.pitchUpDeg);
        pitchX -= pitchUpRad * factor;
        kickZ -= recoilCfg.kickbackDistance * factor;
      }
    }

    this.animGroup.position.set(0, 0, kickZ);
    this.animGroup.rotation.set(pitchX, 0, 0);
    this.animGroup.scale.set(scaleXZ, scaleY, scaleXZ);
  }

  public beginDeathFade(): void {
    this.muzzleChargeVfx.hideImmediately();
    this.recoilActive = false;
    this.animGroup.position.set(0, 0, 0);
    this.animGroup.rotation.set(0, 0, 0);
    this.animGroup.scale.set(1, 1, 1);
    this.hitFlash.restore();
    this.deathFade.beginFade(this.modelSlot);
  }

  public setFadeOpacity(remainingRatio: number): void {
    this.deathFade.setRemainingRatio(remainingRatio);
  }

  public dispose(): void {
    this.hitFlash.restore();
    this.deathFade.dispose();
    this.muzzleChargeVfx.dispose();
  }
}
