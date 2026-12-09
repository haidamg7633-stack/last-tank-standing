import type { MapId } from '../config/assetsManifest';
import {
  COLOR_PASSIVES,
  GAME_CONFIG,
  MAP_COLOR_MATRIX,
  VISUAL_SYNERGY_EFFECTS,
  type ColorPassiveConfig,
  type TankColorId,
  type VisualSynergyEffectConfig,
  type VisualSynergyState,
} from '../config/gameConfig';

/**
 * Pure combat multiplier bundle passed to Enemy & Boss logic constructors.
 * Zero Three.js dependencies.
 */
export interface EnemyMatchModifiers {
  readonly moveSpeedMult: number;
  readonly attackCooldownMult: number;
  readonly projectileSpeedMult: number;
  readonly telegraphDurationMult: number;
}

export const NEUTRAL_ENEMY_MODIFIERS: EnemyMatchModifiers = {
  moveSpeedMult: 1.0,
  attackCooldownMult: 1.0,
  projectileSpeedMult: 1.0,
  telegraphDurationMult: 1.0,
};

/**
 * Complete resolved 2-tier match modifiers (`COLOR_PASSIVES` × `VISUAL_SYNERGY_EFFECTS`).
 * Computed fresh once per match start/restart from base `GAME_CONFIG` values so stats
 * never compound across restarts or map/color switches.
 */
export interface MatchModifiers {
  readonly colorId: TankColorId;
  readonly mapId: MapId;
  readonly synergyState: VisualSynergyState;
  readonly passive: ColorPassiveConfig;
  readonly synergy: VisualSynergyEffectConfig;

  // Player Tier-1 + Tier-2 combined multipliers & resistances
  readonly playerMoveSpeedMult: number;
  readonly playerFireRateMult: number;
  readonly playerMaxHpMult: number;
  readonly playerDamageMult: number;
  readonly playerAttackRangeMult: number;
  readonly playerAoeRadiusMult: number;
  readonly playerExpPickupRangeMult: number;
  readonly playerHealOnUpgradePick: number;
  readonly playerTerrainSlowResist: number;

  // Enemy & Boss combined modifiers
  readonly enemy: EnemyMatchModifiers;

  // EXP gain multiplier (applied on normal & purple orb pickup)
  readonly expGainMult: number;
}

export interface ColorMapSynergyItem {
  readonly mapId: MapId;
  readonly mapShortName: string;
  readonly state: VisualSynergyState;
  readonly effect: VisualSynergyEffectConfig;
}

/**
 * Resolves the Visual Synergy State (`CAMOUFLAGE` / `NEUTRAL` / `CONTRAST`)
 * for a given tank paint color on a specific map from `MAP_COLOR_MATRIX`.
 */
export function getVisualSynergyState(
  colorId: TankColorId,
  mapId: MapId
): VisualSynergyState {
  const matrix = MAP_COLOR_MATRIX[mapId];
  if (!matrix) {
    return 'NEUTRAL';
  }
  if (matrix.CAMOUFLAGE.includes(colorId)) {
    return 'CAMOUFLAGE';
  }
  if (matrix.CONTRAST.includes(colorId)) {
    return 'CONTRAST';
  }
  return 'NEUTRAL';
}

/**
 * Computes the complete, pure 2-tier match modifiers for `(colorId, mapId)`.
 * Always derived cleanly from immutable `COLOR_PASSIVES` and `VISUAL_SYNERGY_EFFECTS`.
 */
export function getMatchModifiers(
  colorId: TankColorId,
  mapId: MapId
): MatchModifiers {
  const passive = COLOR_PASSIVES[colorId] ?? COLOR_PASSIVES['m-xanh-rung'];
  const synergyState = getVisualSynergyState(passive.id, mapId);
  const synergy = VISUAL_SYNERGY_EFFECTS[synergyState];

  return {
    colorId: passive.id,
    mapId,
    synergyState,
    passive,
    synergy,

    playerMoveSpeedMult: passive.moveSpeedMult * synergy.playerMoveSpeedMult,
    playerFireRateMult: passive.fireRateMult,
    playerMaxHpMult: passive.maxHpMult,
    playerDamageMult: passive.damageMult * synergy.playerDamageMult,
    playerAttackRangeMult: passive.attackRangeMult,
    playerAoeRadiusMult: passive.aoeRadiusMult,
    playerExpPickupRangeMult: passive.expPickupRangeMult,
    playerHealOnUpgradePick: passive.healOnUpgradePick,
    playerTerrainSlowResist: passive.terrainSlowResist,

    enemy: {
      moveSpeedMult: synergy.enemyMoveSpeedMult,
      attackCooldownMult: synergy.enemyAttackCooldownMult,
      projectileSpeedMult: passive.enemyProjectileSpeedMult,
      telegraphDurationMult: synergy.telegraphDurationMult,
    },

    expGainMult: synergy.expGainMult,
  };
}

/**
 * Returns the 3-map synergy summary for a given tank paint color
 * (displayed in Garage Coating Info box in canonical order: Mặt Trăng · Rừng Rậm · Sa Mạc).
 */
export function getColorMapSynergySummary(
  colorId: TankColorId
): ColorMapSynergyItem[] {
  const displayOrder: readonly MapId[] = ['mat-trang', 'rung-ram', 'sa-mac'];
  return displayOrder.map((mapId) => {
    const mapDef = GAME_CONFIG.mapSelect.maps.find((m) => m.id === mapId);
    const state = getVisualSynergyState(colorId, mapId);
    return {
      mapId,
      mapShortName: mapDef?.shortName ?? mapId,
      state,
      effect: VISUAL_SYNERGY_EFFECTS[state],
    };
  });
}

/**
 * Neutral default modifiers (all 1.0 multipliers, 0 resistances) for initial/reset state.
 */
export function createNeutralMatchModifiers(): MatchModifiers {
  const neutralPassive: ColorPassiveConfig = {
    id: 'm-xanh-rung',
    colorName: 'Xanh rừng',
    coatingName: 'Phủ Dã Chiến',
    shortDesc: '',
    moveSpeedMult: 1.0,
    terrainSlowResist: 0,
    fireRateMult: 1.0,
    maxHpMult: 1.0,
    healOnUpgradePick: 0,
    expPickupRangeMult: 1.0,
    enemyProjectileSpeedMult: 1.0,
    damageMult: 1.0,
    attackRangeMult: 1.0,
    aoeRadiusMult: 1.0,
  };
  const neutralSynergy: VisualSynergyEffectConfig = {
    id: 'NEUTRAL',
    label: 'TRUNG TÍNH',
    accentColor: '#38bdf8',
    accentBg: 'rgba(56, 189, 248, 0.16)',
    hint: '',
    enemyMoveSpeedMult: 1.0,
    telegraphDurationMult: 1.0,
    enemyAttackCooldownMult: 1.0,
    playerDamageMult: 1.0,
    playerMoveSpeedMult: 1.0,
    expGainMult: 1.0,
  };
  return {
    colorId: 'm-xanh-rung',
    mapId: GAME_CONFIG.mapSelect.defaultMapId,
    synergyState: 'NEUTRAL',
    passive: neutralPassive,
    synergy: neutralSynergy,
    playerMoveSpeedMult: 1.0,
    playerFireRateMult: 1.0,
    playerMaxHpMult: 1.0,
    playerDamageMult: 1.0,
    playerAttackRangeMult: 1.0,
    playerAoeRadiusMult: 1.0,
    playerExpPickupRangeMult: 1.0,
    playerHealOnUpgradePick: 0,
    playerTerrainSlowResist: 0,
    enemy: { ...NEUTRAL_ENEMY_MODIFIERS },
    expGainMult: 1.0,
  };
}
