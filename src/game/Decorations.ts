/**
 * S4WN v2 — Settlers IV Faction Decorations (Zierobjekte) — Pure Simulation
 *
 * Authentic BASE.md faction monuments built with Planks, Stone, and Gold to
 * adorn settlements and boost global Combat Strength (Kampfkraft).
 * Zero Babylon.js imports; fully unit-testable in Node/Jest.
 */

import { PlayableNation } from '../app/AssetManifest';
import { ResourceType } from '../economy/types';
import { Locale } from '../i18n/types';
import { Economy } from './Economy';
import { Map as GameMap } from './Map';
import { hasDecorationBuildingClearance } from './BuildCapabilities';

export type DecorationTier = 'small' | 'medium' | 'grand';

export type DecorationErrorCode =
  | 'outside_territory'
  | 'tile_blocked'
  | 'too_close_monument'
  | 'too_close_building'
  | 'insufficient_resources';

export interface DecorationSpec {
  tier: DecorationTier;
  nation: PlayableNation;
  names: Record<Locale, string>;
  cost: { planks: number; stone: number; gold: number };
  combatBonus: number;
}

export interface PlacedDecoration {
  id: number;
  tier: DecorationTier;
  nation: PlayableNation;
  x: number;
  y: number;
  ownerId: number;
  combatBonus: number;
}

export interface SerializedDecorationsState {
  nextId: number;
  items: PlacedDecoration[];
}

const TIER_COSTS: Record<DecorationTier, { planks: number; stone: number; gold: number; combatBonus: number }> = {
  small: { planks: 1, stone: 1, gold: 1, combatBonus: 1 },
  medium: { planks: 2, stone: 3, gold: 2, combatBonus: 2 },
  grand: { planks: 3, stone: 5, gold: 3, combatBonus: 3 },
};

const FACTION_NAMES: Record<PlayableNation, Record<DecorationTier, Record<Locale, string>>> = {
  romans: {
    small: { en: 'Marble Bust', de: 'Marmorbüste', fr: 'Buste en marbre', es: 'Busto de mármol' },
    medium: { en: 'Roman Obelisk', de: 'Römischer Obelisk', fr: 'Obélisque romain', es: 'Obelisco romano' },
    grand: { en: 'Triumphal Arch', de: 'Triumphbogen', fr: 'Arc de triomphe', es: 'Arco triunfal' },
  },
  vikings: {
    small: { en: 'Standing Stone', de: 'Runenstein', fr: 'Pierre runique', es: 'Piedra rúnica' },
    medium: { en: 'Axe Statue', de: 'Axtstatue', fr: 'Statue de hache', es: 'Estatua de hacha' },
    grand: { en: 'Dragon Ship Prow', de: 'Schiffsschnabel', fr: 'Proue de drakkar', es: 'Proa de drakkar' },
  },
  mayans: {
    small: { en: 'Carved Stela', de: 'Maya-Stele', fr: 'Stèle gravée', es: 'Estela maya' },
    medium: { en: 'Jaguar Statue', de: 'Jaguarstatue', fr: 'Statue de jaguar', es: 'Estatua de jaguar' },
    grand: { en: 'Golden Sun Wheel', de: 'Sonnenrad', fr: 'Roue solaire', es: 'Rueda solar' },
  },
  trojans: {
    small: { en: 'Marble Pillar', de: 'Marmorsäule', fr: 'Pilier de marbre', es: 'Pilar de mármol' },
    medium: { en: 'Trojan Horse', de: 'Trojanisches Pferd', fr: 'Cheval de Troie', es: 'Caballo de Troya' },
    grand: { en: 'Triumphal Arch', de: 'Triumphbogen', fr: 'Arc triomphal', es: 'Arco triunfal' },
  },
  dark: {
    small: { en: 'Dark Totem', de: 'Dunkles Totem', fr: 'Totem sombre', es: 'Tótem oscuro' },
    medium: { en: 'Obsidian Spire', de: 'Obsidian-Obelisk', fr: 'Flèche d’obsidienne', es: 'Aguja de obsidiana' },
    grand: { en: 'Shadow Gate', de: 'Schattentor', fr: 'Porte des ombres', es: 'Puerta sombría' },
  },
};

const TIERS: readonly DecorationTier[] = ['small', 'medium', 'grand'] as const;

export function getDecorationsForNation(nation: PlayableNation): DecorationSpec[] {
  const byTier = FACTION_NAMES[nation] ?? FACTION_NAMES.romans;
  return TIERS.map((tier) => ({
    tier,
    nation,
    names: byTier[tier],
    cost: {
      planks: TIER_COSTS[tier].planks,
      stone: TIER_COSTS[tier].stone,
      gold: TIER_COSTS[tier].gold,
    },
    combatBonus: TIER_COSTS[tier].combatBonus,
  }));
}

export function getDecorationSpec(nation: PlayableNation, tier: DecorationTier): DecorationSpec {
  const byTier = FACTION_NAMES[nation] ?? FACTION_NAMES.romans;
  return {
    tier,
    nation,
    names: byTier[tier],
    cost: {
      planks: TIER_COSTS[tier].planks,
      stone: TIER_COSTS[tier].stone,
      gold: TIER_COSTS[tier].gold,
    },
    combatBonus: TIER_COSTS[tier].combatBonus,
  };
}

export class DecorationManager {
  private items: PlacedDecoration[] = [];
  private nextId = 1;

  getDecorations(): PlacedDecoration[] {
    return [...this.items];
  }

  getTotalCombatBonus(ownerId = 1): number {
    let total = 0;
    for (const d of this.items) {
      if (d.ownerId === ownerId) total += d.combatBonus;
    }
    return total;
  }

  placeDecoration(
    tier: DecorationTier,
    nation: PlayableNation,
    x: number,
    y: number,
    ownerId: number,
    economy: Economy,
    map: GameMap,
  ): {
    ok: boolean;
    decoration?: PlacedDecoration;
    reason?: string;
    reasonCode?: DecorationErrorCode;
    cost?: { planks: number; stone: number; gold: number };
  } {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const tile = map.get(tx, ty);
    if (!tile || tile.territory !== ownerId) {
      return { ok: false, reason: 'Must place monument inside your territory', reasonCode: 'outside_territory' };
    }
    if (!map.isBuildable(tx, ty) || !map.isPassable(tx, ty)) {
      return { ok: false, reason: 'Tile is blocked or unbuildable', reasonCode: 'tile_blocked' };
    }
    if (this.items.some((d) => Math.hypot(d.x - tx, d.y - ty) < 2.0)) {
      return { ok: false, reason: 'Another monument is too close', reasonCode: 'too_close_monument' };
    }
    if (!hasDecorationBuildingClearance(tx, ty, economy.buildings, economy.blockedLandmark)) {
      return { ok: false, reason: 'Too close to an existing building', reasonCode: 'too_close_building' };
    }

    const spec = getDecorationSpec(nation, tier);
    if (
      economy.getResource(ResourceType.Planks, ownerId) < spec.cost.planks ||
      economy.getResource(ResourceType.Stone, ownerId) < spec.cost.stone ||
      economy.getResource(ResourceType.Gold, ownerId) < spec.cost.gold
    ) {
      return {
        ok: false,
        reason: `Need ${spec.cost.planks} Planks, ${spec.cost.stone} Stone, ${spec.cost.gold} Gold`,
        reasonCode: 'insufficient_resources',
        cost: { ...spec.cost },
      };
    }

    economy.removeResource(ResourceType.Planks, spec.cost.planks, ownerId);
    economy.removeResource(ResourceType.Stone, spec.cost.stone, ownerId);
    economy.removeResource(ResourceType.Gold, spec.cost.gold, ownerId);

    const decoration: PlacedDecoration = {
      id: this.nextId++,
      tier,
      nation,
      x: tx,
      y: ty,
      ownerId,
      combatBonus: spec.combatBonus,
    };
    this.items.push(decoration);
    economy.decorationCombatBonus = this.getTotalCombatBonus(ownerId);
    return { ok: true, decoration };
  }

  serialize(): SerializedDecorationsState {
    return {
      nextId: this.nextId,
      items: this.items.map((d) => ({ ...d })),
    };
  }

  deserialize(data?: SerializedDecorationsState): void {
    this.items = [];
    this.nextId = 1;
    if (!data || !Array.isArray(data.items)) return;
    this.nextId = Math.max(1, Number(data.nextId) || 1);
    for (const d of data.items) {
      const tier: DecorationTier = d.tier === 'medium' || d.tier === 'grand' ? d.tier : 'small';
      const nation: PlayableNation =
        d.nation === 'vikings' || d.nation === 'mayans' || d.nation === 'trojans'
          ? d.nation
          : 'romans';
      this.items.push({
        id: Number(d.id) || this.nextId++,
        tier,
        nation,
        x: Math.round(Number(d.x) || 0),
        y: Math.round(Number(d.y) || 0),
        ownerId: Number(d.ownerId) || 1,
        combatBonus: Number(d.combatBonus) || TIER_COSTS[tier].combatBonus,
      });
    }
  }
}
