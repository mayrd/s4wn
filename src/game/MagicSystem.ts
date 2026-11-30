/**
 * S4WN v2 — Pure-Logic Magic & Divine System (Milestone 10, Babylon-free)
 *
 * Implements Settlers IV Temples, Mana generation, Healer's Hut aura,
 * and 4 iconic Divine Spells with faction-flavored names.
 */

import { Economy } from './Economy';
import { UnitManager } from './UnitManager';
import { BuildingType, ResourceType } from '../economy/types';
import { SkirmishNation, PLAYER_ID, ENEMY_ID } from './SkirmishSetup';

export type SpellId = 'forest_blessing' | 'divine_heal' | 'golden_harvest' | 'wrath_of_gods';

export interface SpellDefinition {
  id: SpellId;
  name: string;
  description: string;
  manaCost: number;
}

export interface SpellCastResult {
  ok: boolean;
  message: string;
  targetX?: number;
  targetY?: number;
}

const TEMPLE_TYPES = new Set<BuildingType>([
  BuildingType.SmallTemple,
  BuildingType.LargeTemple,
  BuildingType.TempleOfBacchus,
  BuildingType.TempleOfChac,
  BuildingType.DarkTemple,
]);

const FACTION_SPELL_NAMES: Record<SkirmishNation, Record<SpellId, string>> = {
  romans: {
    forest_blessing: 'Gift of Jupiter',
    divine_heal: 'Blessing of Minerva',
    golden_harvest: 'Bounty of Bacchus',
    wrath_of_gods: 'Wrath of Vulcan',
  },
  vikings: {
    forest_blessing: 'Forest of Freya',
    divine_heal: 'Baldur’s Mending',
    golden_harvest: 'Feast of Valhalla',
    wrath_of_gods: 'Thor’s Lightning',
  },
  mayans: {
    forest_blessing: 'Jungle Bloom',
    divine_heal: 'Tears of Chac',
    golden_harvest: 'Gold of Kukulkan',
    wrath_of_gods: 'Sun’s Fury',
  },
  trojans: {
    forest_blessing: 'Grove of Artemis',
    divine_heal: 'Grace of Apollo',
    golden_harvest: 'Favor of Demeter',
    wrath_of_gods: 'Zeus’s Bolt',
  },
  dark: {
    forest_blessing: 'Dark Timber',
    divine_heal: 'Shadow Mend',
    golden_harvest: 'Plunder Ritual',
    wrath_of_gods: 'Morbus’s Curse',
  },
};

export function getSpellsForNation(nation: SkirmishNation): SpellDefinition[] {
  const names = FACTION_SPELL_NAMES[nation] ?? FACTION_SPELL_NAMES.romans;
  return [
    {
      id: 'forest_blessing',
      name: names.forest_blessing,
      description: '+10 Wood & +6 Planks',
      manaCost: 25,
    },
    {
      id: 'divine_heal',
      name: names.divine_heal,
      description: 'Heal all units (+45 HP)',
      manaCost: 35,
    },
    {
      id: 'golden_harvest',
      name: names.golden_harvest,
      description: '+8 Stone, +6 Bread, +4 Weapons',
      manaCost: 45,
    },
    {
      id: 'wrath_of_gods',
      name: names.wrath_of_gods,
      description: 'Strike enemy (-55 HP)',
      manaCost: 65,
    },
  ];
}

export class MagicSystem {
  public mana = 30;
  public readonly maxMana = 100;
  private tickCount = 0;

  /** Compute mana gained per second based on completed player Temples. */
  getManaPerSecond(economy: Economy): number {
    let temples = 0;
    for (const b of economy.buildings) {
      if (b.ownerId === PLAYER_ID && b.hp > 0 && b.constructionProgress >= 1.0 && TEMPLE_TYPES.has(b.kind)) {
        temples += b.kind === BuildingType.LargeTemple ? 2 : 1;
      }
    }
    return 0.4 + temples * 1.2;
  }

  /** Called once per simulation tick (10 TPS). */
  tick(economy: Economy, unitManager: UnitManager): void {
    this.tickCount++;
    const rate = this.getManaPerSecond(economy);
    this.mana = Math.min(this.maxMana, this.mana + rate * 0.1);

    // Healer's Hut passive aura: heals nearby wounded friendly units every 20 ticks
    if (this.tickCount % 20 === 0) {
      const healers = economy.buildings.filter(
        b => b.ownerId === PLAYER_ID && b.hp > 0 && b.constructionProgress >= 1.0 && b.kind === BuildingType.Healer,
      );
      if (healers.length > 0) {
        const friendlies = unitManager.getAliveUnits().filter(u => u.ownerId === PLAYER_ID && u.hp < u.getMaxHp());
        for (const h of healers) {
          for (const u of friendlies) {
            if (Math.hypot(u.x - h.x, u.y - h.y) <= 10) {
              u.hp = Math.min(u.getMaxHp(), u.hp + 6);
            }
          }
        }
      }
    }
  }

  castSpell(
    spellId: SpellId,
    nation: SkirmishNation,
    economy: Economy,
    unitManager: UnitManager,
  ): SpellCastResult {
    const def = getSpellsForNation(nation).find(s => s.id === spellId);
    if (!def) return { ok: false, message: 'Unknown spell' };
    if (this.mana < def.manaCost) {
      return { ok: false, message: `Need ${def.manaCost} Mana (have ${Math.floor(this.mana)})` };
    }

    const castle = economy.buildings.find(b => b.ownerId === PLAYER_ID && b.hp > 0);
    const fxX = castle?.x ?? 22;
    const fxY = castle?.y ?? 22;

    if (spellId === 'forest_blessing') {
      this.mana -= def.manaCost;
      economy.resources[ResourceType.Wood] = (economy.resources[ResourceType.Wood] ?? 0) + 10;
      economy.resources[ResourceType.Planks] = (economy.resources[ResourceType.Planks] ?? 0) + 6;
      return { ok: true, message: `${def.name}: +10 Wood & +6 Planks!`, targetX: fxX, targetY: fxY };
    }

    if (spellId === 'divine_heal') {
      this.mana -= def.manaCost;
      const healAmt = nation === 'trojans' ? 65 : 45;
      let healed = 0;
      for (const u of unitManager.getAliveUnits()) {
        if (u.ownerId === PLAYER_ID) {
          u.hp = Math.min(u.getMaxHp(), u.hp + healAmt);
          healed++;
        }
      }
      return {
        ok: true,
        message: `${def.name}: Restored ${healed} units (+${healAmt} HP)!`,
        targetX: fxX,
        targetY: fxY,
      };
    }

    if (spellId === 'golden_harvest') {
      this.mana -= def.manaCost;
      economy.resources[ResourceType.Stone] = (economy.resources[ResourceType.Stone] ?? 0) + 8;
      economy.resources[ResourceType.Bread] = (economy.resources[ResourceType.Bread] ?? 0) + 6;
      economy.resources[ResourceType.Weapons] = (economy.resources[ResourceType.Weapons] ?? 0) + 4;
      const goldBonus = nation === 'mayans' ? 10 : 4;
      economy.resources[ResourceType.Gold] = (economy.resources[ResourceType.Gold] ?? 0) + goldBonus;
      if (nation === 'romans') {
        economy.resources[ResourceType.Wine] = (economy.resources[ResourceType.Wine] ?? 0) + 4;
      }
      return { ok: true, message: `${def.name}: Treasury & armory blessed!`, targetX: fxX, targetY: fxY };
    }

    if (spellId === 'wrath_of_gods') {
      const dmg = nation === 'vikings' ? 75 : 55;
      const enemyUnit = unitManager.getAliveUnits().find(u => u.ownerId === ENEMY_ID);
      if (enemyUnit) {
        this.mana -= def.manaCost;
        enemyUnit.takeDamage(dmg);
        return {
          ok: true,
          message: `${def.name} struck an enemy unit (-${dmg} HP)!`,
          targetX: enemyUnit.x,
          targetY: enemyUnit.y,
        };
      }
      const enemyBld = economy.buildings.find(b => b.ownerId === ENEMY_ID && b.hp > 0);
      if (enemyBld) {
        this.mana -= def.manaCost;
        enemyBld.hp = Math.max(0, enemyBld.hp - dmg);
        return {
          ok: true,
          message: `${def.name} struck an enemy structure (-${dmg} HP)!`,
          targetX: enemyBld.x,
          targetY: enemyBld.y,
        };
      }
      return { ok: false, message: 'No enemy targets remaining!' };
    }

    return { ok: false, message: 'Spell failed' };
  }
}
