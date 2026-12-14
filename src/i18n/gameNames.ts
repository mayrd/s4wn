import { BuildingType, ResourceType, buildingName, resourceName } from '../economy/types';
import type { BuildingHealthStatus } from '../game/BuildCapabilities';
import type { GameAlert } from '../game/AlertInbox';
import type { DecorationErrorCode } from '../game/Decorations';
import type { DemolishErrorCode } from '../game/Economy';
import { UnitKind, UnitState } from '../game/types';
import { Locale } from './types';
import { i18n } from './store';
import { TRANSLATIONS, type TranslationKey } from './translations';

const RESOURCE_NAMES: Record<Exclude<Locale, 'en'>, Partial<Record<ResourceType, string>>> = {
  de: {
    [ResourceType.Wood]: 'Holz',
    [ResourceType.Planks]: 'Bretter',
    [ResourceType.Stone]: 'Stein',
    [ResourceType.Coal]: 'Kohle',
    [ResourceType.IronOre]: 'Eisenerz',
    [ResourceType.IronIngots]: 'Eisenbarren',
    [ResourceType.Gold]: 'Gold',
    [ResourceType.Sulfur]: 'Schwefel',
    [ResourceType.Grain]: 'Getreide',
    [ResourceType.Flour]: 'Mehl',
    [ResourceType.Bread]: 'Brot',
    [ResourceType.Fish]: 'Fisch',
    [ResourceType.Meat]: 'Fleisch',
    [ResourceType.Water]: 'Wasser',
    [ResourceType.Honey]: 'Honig',
    [ResourceType.Mead]: 'Met',
    [ResourceType.Wine]: 'Wein',
    [ResourceType.Tools]: 'Werkzeuge',
    [ResourceType.Weapons]: 'Waffen',
  },
  fr: {
    [ResourceType.Wood]: 'Bois',
    [ResourceType.Planks]: 'Planches',
    [ResourceType.Stone]: 'Pierre',
    [ResourceType.Coal]: 'Charbon',
    [ResourceType.IronOre]: 'Minerai de fer',
    [ResourceType.IronIngots]: 'Lingots de fer',
    [ResourceType.Gold]: 'Or',
    [ResourceType.Sulfur]: 'Soufre',
    [ResourceType.Grain]: 'Blé',
    [ResourceType.Flour]: 'Farine',
    [ResourceType.Bread]: 'Pain',
    [ResourceType.Fish]: 'Poisson',
    [ResourceType.Meat]: 'Viande',
    [ResourceType.Water]: 'Eau',
    [ResourceType.Honey]: 'Miel',
    [ResourceType.Mead]: 'Hydromel',
    [ResourceType.Wine]: 'Vin',
    [ResourceType.Tools]: 'Outils',
    [ResourceType.Weapons]: 'Armes',
  },
  es: {
    [ResourceType.Wood]: 'Madera',
    [ResourceType.Planks]: 'Tablas',
    [ResourceType.Stone]: 'Piedra',
    [ResourceType.Coal]: 'Carbón',
    [ResourceType.IronOre]: 'Mineral hierro',
    [ResourceType.IronIngots]: 'Lingotes hierro',
    [ResourceType.Gold]: 'Oro',
    [ResourceType.Sulfur]: 'Azufre',
    [ResourceType.Grain]: 'Trigo',
    [ResourceType.Flour]: 'Harina',
    [ResourceType.Bread]: 'Pan',
    [ResourceType.Fish]: 'Pescado',
    [ResourceType.Meat]: 'Carne',
    [ResourceType.Water]: 'Agua',
    [ResourceType.Honey]: 'Miel',
    [ResourceType.Mead]: 'Hidromiel',
    [ResourceType.Wine]: 'Vino',
    [ResourceType.Tools]: 'Herramientas',
    [ResourceType.Weapons]: 'Armas',
  },
};

const BUILDING_NAMES: Record<Exclude<Locale, 'en'>, Partial<Record<BuildingType, string>>> = {
  de: {
    [BuildingType.Castle]: 'Burg',
    [BuildingType.Woodcutter]: 'Holzfällerhütte',
    [BuildingType.Forester]: 'Försterhütte',
    [BuildingType.Sawmill]: 'Sägewerk',
    [BuildingType.Stonecutter]: 'Steinmetzhütte',
    [BuildingType.StorageYard]: 'Lager',
    [BuildingType.SmallResidence]: 'Kleines Wohnhaus',
    [BuildingType.MediumResidence]: 'Mittleres Wohnhaus',
    [BuildingType.LargeResidence]: 'Großes Wohnhaus',
    [BuildingType.LandingDock]: 'Anlegestelle',
    [BuildingType.Shipyard]: 'Werft',
    [BuildingType.Farm]: 'Getreidefarm',
    [BuildingType.Mill]: 'Getreidemühle',
    [BuildingType.Bakery]: 'Bäckerei',
    [BuildingType.Fisherman]: 'Fischerhütte',
    [BuildingType.Mine]: 'Bergwerk',
    [BuildingType.CoalMine]: 'Kohlemine',
    [BuildingType.IronOreMine]: 'Eisenmine',
    [BuildingType.GoldMine]: 'Goldmine',
    [BuildingType.Smelter]: 'Schmelzwerk',
    [BuildingType.IronSmelter]: 'Eisenschmelze',
    [BuildingType.GoldSmelter]: 'Goldschmelze',
    [BuildingType.Toolsmith]: 'Werkzeugschmied',
    [BuildingType.Weaponsmith]: 'Waffenschmied',
    [BuildingType.Barracks]: 'Kaserne',
    [BuildingType.GuardTower]: 'Wachturm',
    [BuildingType.Fortress]: 'Festung',
    [BuildingType.SmallTemple]: 'Kleiner Tempel',
    [BuildingType.LargeTemple]: 'Großer Tempel',
    [BuildingType.DarkTemple]: 'Dunkler Tempel',
    [BuildingType.DarkGarden]: 'Dunkler Garten',
    [BuildingType.MushroomFarm]: 'Pilzfarm',
    [BuildingType.Healer]: 'Heiler',
    [BuildingType.Vineyard]: 'Weingut',
    [BuildingType.Apiary]: 'Imkerei',
    [BuildingType.MeadMaker]: 'Metbrauerei',
    [BuildingType.AgaveFarm]: 'Agavenfarm',
    [BuildingType.Distillery]: 'Destillerie',
    [BuildingType.TrojanFarm]: 'Trojanische Farm',
    [BuildingType.OilPress]: 'Ölpresse',
    [BuildingType.PowderMill]: 'Pulvermühle',
    [BuildingType.Waterworks]: 'Wasserwerk',
    [BuildingType.Butcher]: 'Metzgerei',
    [BuildingType.Slaughterhouse]: 'Schlachthof',
    [BuildingType.WeaponFoundry]: 'Waffengießerei',
    [BuildingType.Storehouse]: 'Lagerhaus',
    [BuildingType.Marketplace]: 'Marktplatz',
    [BuildingType.SulfurMine]: 'Schwefelmine',
  },
  fr: {
    [BuildingType.Castle]: 'Château',
    [BuildingType.Woodcutter]: 'Cabane de bûcheron',
    [BuildingType.Forester]: 'Maison de forestier',
    [BuildingType.Sawmill]: 'Scierie',
    [BuildingType.Stonecutter]: 'Tailleur de pierre',
    [BuildingType.StorageYard]: 'Entrepôt',
    [BuildingType.SmallResidence]: 'Petite maison',
    [BuildingType.MediumResidence]: 'Maison moyenne',
    [BuildingType.LargeResidence]: 'Grande maison',
    [BuildingType.LandingDock]: 'Port',
    [BuildingType.Shipyard]: 'Chantier naval',
    [BuildingType.Farm]: 'Ferme',
    [BuildingType.Mill]: 'Moulin',
    [BuildingType.Bakery]: 'Boulangerie',
    [BuildingType.Fisherman]: 'Cabane de pêcheur',
    [BuildingType.Mine]: 'Mine',
    [BuildingType.CoalMine]: 'Mine de charbon',
    [BuildingType.IronOreMine]: 'Mine de fer',
    [BuildingType.GoldMine]: 'Mine d’or',
    [BuildingType.Smelter]: 'Fonderie',
    [BuildingType.IronSmelter]: 'Fonderie de fer',
    [BuildingType.GoldSmelter]: 'Fonderie d’or',
    [BuildingType.Toolsmith]: 'Forgeron d’outils',
    [BuildingType.Weaponsmith]: 'Armurier',
    [BuildingType.Barracks]: 'Caserne',
    [BuildingType.GuardTower]: 'Tour de garde',
    [BuildingType.Fortress]: 'Forteresse',
    [BuildingType.SmallTemple]: 'Petit temple',
    [BuildingType.LargeTemple]: 'Grand temple',
    [BuildingType.DarkTemple]: 'Temple noir',
    [BuildingType.DarkGarden]: 'Jardin noir',
    [BuildingType.MushroomFarm]: 'Champignonnière',
    [BuildingType.Healer]: 'Guérisseur',
    [BuildingType.Vineyard]: 'Vignoble',
    [BuildingType.Apiary]: 'Rucher',
    [BuildingType.MeadMaker]: 'Hydromellerie',
    [BuildingType.AgaveFarm]: 'Ferme d’agave',
    [BuildingType.Distillery]: 'Distillerie',
    [BuildingType.TrojanFarm]: 'Ferme troyenne',
    [BuildingType.OilPress]: 'Pressoir à huile',
    [BuildingType.PowderMill]: 'Poudrerie',
    [BuildingType.Waterworks]: 'Station de pompage',
    [BuildingType.Butcher]: 'Boucherie',
    [BuildingType.Slaughterhouse]: 'Abattoir',
    [BuildingType.WeaponFoundry]: "Fonderie d'armes",
    [BuildingType.Storehouse]: 'Entrepôt',
    [BuildingType.Marketplace]: 'Marché',
    [BuildingType.SulfurMine]: 'Mine de soufre',
  },
  es: {
    [BuildingType.Castle]: 'Castillo',
    [BuildingType.Woodcutter]: 'Cabaña de leñador',
    [BuildingType.Forester]: 'Cabaña de guardabosques',
    [BuildingType.Sawmill]: 'Aserradero',
    [BuildingType.Stonecutter]: 'Cantero',
    [BuildingType.StorageYard]: 'Almacén',
    [BuildingType.SmallResidence]: 'Residencia pequeña',
    [BuildingType.MediumResidence]: 'Residencia mediana',
    [BuildingType.LargeResidence]: 'Residencia grande',
    [BuildingType.LandingDock]: 'Muelle',
    [BuildingType.Shipyard]: 'Astillero',
    [BuildingType.Farm]: 'Granja',
    [BuildingType.Mill]: 'Molino',
    [BuildingType.Bakery]: 'Panadería',
    [BuildingType.Fisherman]: 'Pescador',
    [BuildingType.Mine]: 'Mina',
    [BuildingType.CoalMine]: 'Mina de carbón',
    [BuildingType.IronOreMine]: 'Mina de hierro',
    [BuildingType.GoldMine]: 'Mina de oro',
    [BuildingType.Smelter]: 'Fundición',
    [BuildingType.IronSmelter]: 'Fundición hierro',
    [BuildingType.GoldSmelter]: 'Fundición oro',
    [BuildingType.Toolsmith]: 'Herrero de herramientas',
    [BuildingType.Weaponsmith]: 'Armero',
    [BuildingType.Barracks]: 'Cuartel',
    [BuildingType.GuardTower]: 'Torre de guardia',
    [BuildingType.Fortress]: 'Fortaleza',
    [BuildingType.SmallTemple]: 'Templo pequeño',
    [BuildingType.LargeTemple]: 'Gran templo',
    [BuildingType.DarkTemple]: 'Templo oscuro',
    [BuildingType.DarkGarden]: 'Jardín oscuro',
    [BuildingType.MushroomFarm]: 'Granja de hongos',
    [BuildingType.Healer]: 'Sanador',
    [BuildingType.Vineyard]: 'Viñedo',
    [BuildingType.Apiary]: 'Colmenar',
    [BuildingType.MeadMaker]: 'Fábrica de hidromiel',
    [BuildingType.AgaveFarm]: 'Granja de agave',
    [BuildingType.Distillery]: 'Destilería',
    [BuildingType.TrojanFarm]: 'Granja troyana',
    [BuildingType.OilPress]: 'Prensa de aceite',
    [BuildingType.PowderMill]: 'Molino de pólvora',
    [BuildingType.Waterworks]: 'Acueducto',
    [BuildingType.Butcher]: 'Carnicería',
    [BuildingType.Slaughterhouse]: 'Matadero',
    [BuildingType.WeaponFoundry]: 'Fundición de armas',
    [BuildingType.Storehouse]: 'Almacén',
    [BuildingType.Marketplace]: 'Mercado',
    [BuildingType.SulfurMine]: 'Mina de azufre',
  },
};

export function tResourceName(res: ResourceType, locale: Locale = i18n.getLocale()): string {
  if (locale === 'en') return resourceName(res);
  return RESOURCE_NAMES[locale][res] ?? resourceName(res);
}

export function tBuildingName(kind: BuildingType, locale: Locale = i18n.getLocale()): string {
  if (locale === 'en') return buildingName(kind);
  return BUILDING_NAMES[locale][kind] ?? buildingName(kind);
}

const BUILDING_STATUS_KEYS: Record<BuildingHealthStatus, TranslationKey> = {
  building: 'eco.status.building',
  paused: 'eco.status.paused',
  target_met: 'eco.status.targetMet',
  no_tool: 'eco.status.noTool',
  no_worker: 'eco.status.noWorker',
  no_garrison: 'eco.status.noGarrison',
  full: 'eco.status.full',
  no_inputs: 'eco.status.noInputs',
  working: 'eco.status.working',
};

export function tBuildingStatus(
  status: BuildingHealthStatus,
  locale: Locale = i18n.getLocale(),
): string {
  const key = BUILDING_STATUS_KEYS[status];
  return TRANSLATIONS[locale]?.[key] ?? TRANSLATIONS.en[key];
}

const UNIT_NAMES: Record<Locale, Record<UnitKind, string>> = {
  en: {
    [UnitKind.Settler]: 'Settler',
    [UnitKind.Swordsman]: 'Swordsman',
    [UnitKind.Bowman]: 'Bowman',
    [UnitKind.Worker]: 'Worker',
    [UnitKind.Pioneer]: 'Pioneer',
    [UnitKind.Geologist]: 'Geologist',
    [UnitKind.Thief]: 'Thief',
    [UnitKind.Gardener]: 'Gardener',
    [UnitKind.Shaman]: 'Shaman',
    [UnitKind.SquadLeader]: 'Squad Leader',
    [UnitKind.WarMachine]: 'War Machine',
    [UnitKind.DonkeyCart]: 'Donkey Cart',
  },
  de: {
    [UnitKind.Settler]: 'Siedler',
    [UnitKind.Swordsman]: 'Schwertkämpfer',
    [UnitKind.Bowman]: 'Bogenschütze',
    [UnitKind.Worker]: 'Arbeiter',
    [UnitKind.Pioneer]: 'Pionier',
    [UnitKind.Geologist]: 'Geologe',
    [UnitKind.Thief]: 'Dieb',
    [UnitKind.Gardener]: 'Gärtner',
    [UnitKind.Shaman]: 'Schamane',
    [UnitKind.SquadLeader]: 'Hauptmann',
    [UnitKind.WarMachine]: 'Kriegsmaschine',
    [UnitKind.DonkeyCart]: 'Eselskarren',
  },
  fr: {
    [UnitKind.Settler]: 'Colon',
    [UnitKind.Swordsman]: 'Épéiste',
    [UnitKind.Bowman]: 'Archer',
    [UnitKind.Worker]: 'Ouvrier',
    [UnitKind.Pioneer]: 'Pionnier',
    [UnitKind.Geologist]: 'Géologue',
    [UnitKind.Thief]: 'Voleur',
    [UnitKind.Gardener]: 'Jardinier',
    [UnitKind.Shaman]: 'Chaman',
    [UnitKind.SquadLeader]: 'Chef d’escouade',
    [UnitKind.WarMachine]: 'Machine de guerre',
    [UnitKind.DonkeyCart]: 'Charrette à âne',
  },
  es: {
    [UnitKind.Settler]: 'Colono',
    [UnitKind.Swordsman]: 'Espadachín',
    [UnitKind.Bowman]: 'Arquero',
    [UnitKind.Worker]: 'Obrero',
    [UnitKind.Pioneer]: 'Pionero',
    [UnitKind.Geologist]: 'Geólogo',
    [UnitKind.Thief]: 'Ladrón',
    [UnitKind.Gardener]: 'Jardinero',
    [UnitKind.Shaman]: 'Chamán',
    [UnitKind.SquadLeader]: 'Jefe de escuadra',
    [UnitKind.WarMachine]: 'Máquina de guerra',
    [UnitKind.DonkeyCart]: 'Carro de burro',
  },
};

const UNIT_ROLES: Record<Locale, Record<string, string>> = {
  en: {
    Carrier: 'Carrier',
    Digger: 'Digger',
    Builder: 'Builder',
    Worker: 'Worker',
    Pioneer: 'Pioneer',
    Soldier: 'Soldier',
    Idle: 'Idle',
  },
  de: {
    Carrier: 'Träger',
    Digger: 'Planierer',
    Builder: 'Bauarbeiter',
    Worker: 'Arbeiter',
    Pioneer: 'Pionier',
    Soldier: 'Soldat',
    Idle: 'Frei',
  },
  fr: {
    Carrier: 'Porteur',
    Digger: 'Terrassier',
    Builder: 'Bâtisseur',
    Worker: 'Ouvrier',
    Pioneer: 'Pionnier',
    Soldier: 'Soldat',
    Idle: 'Libre',
  },
  es: {
    Carrier: 'Portador',
    Digger: 'Excavador',
    Builder: 'Constructor',
    Worker: 'Obrero',
    Pioneer: 'Pionero',
    Soldier: 'Soldado',
    Idle: 'Libre',
  },
};

const UNIT_STATES: Record<Locale, Record<UnitState, string>> = {
  en: {
    [UnitState.Idle]: 'Idle',
    [UnitState.Moving]: 'Moving',
    [UnitState.Working]: 'Working',
    [UnitState.Fighting]: 'Fighting',
    [UnitState.Dead]: 'Dead',
  },
  de: {
    [UnitState.Idle]: 'Bereit',
    [UnitState.Moving]: 'Unterwegs',
    [UnitState.Working]: 'Arbeitet',
    [UnitState.Fighting]: 'Kämpft',
    [UnitState.Dead]: 'Gefallen',
  },
  fr: {
    [UnitState.Idle]: 'Inactif',
    [UnitState.Moving]: 'En marche',
    [UnitState.Working]: 'Travaille',
    [UnitState.Fighting]: 'Combat',
    [UnitState.Dead]: 'Mort',
  },
  es: {
    [UnitState.Idle]: 'Inactivo',
    [UnitState.Moving]: 'En marcha',
    [UnitState.Working]: 'Trabajando',
    [UnitState.Fighting]: 'Combatiendo',
    [UnitState.Dead]: 'Muerto',
  },
};

export function tUnitName(kind: UnitKind, locale: Locale = i18n.getLocale()): string {
  return UNIT_NAMES[locale][kind] ?? UnitKind[kind] ?? String(kind);
}

export function tUnitRole(role: string, locale: Locale = i18n.getLocale()): string {
  return UNIT_ROLES[locale][role] ?? role;
}

export function tUnitState(state: UnitState, locale: Locale = i18n.getLocale()): string {
  return UNIT_STATES[locale][state] ?? UnitState[state] ?? String(state);
}

function tLocale(
  locale: Locale,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  let text = TRANSLATIONS[locale]?.[key] ?? TRANSLATIONS.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export function tGameAlert(
  alert: GameAlert,
  locale: Locale = i18n.getLocale(),
): { title: string; detail: string } {
  const code = alert.code;
  if (!code) {
    return { title: alert.title, detail: alert.detail };
  }
  const p = alert.params ?? {};
  const x = p.x ?? Math.round(alert.x);
  const y = p.y ?? Math.round(alert.y);
  const building = tBuildingName(p.buildingKind ?? BuildingType.Castle, locale);
  const tower = tBuildingName(p.buildingKind ?? BuildingType.GuardTower, locale);
  const resource = tResourceName(p.resourceKind ?? ResourceType.IronOre, locale);

  switch (code) {
    case 'mine_depleted':
      return {
        title: tLocale(locale, 'alert.mineDepleted.title'),
        detail: tLocale(locale, 'alert.mineDepleted.detail', { x, y }),
      };
    case 'enemy_raid':
      return {
        title: tLocale(locale, 'alert.enemyRaid.title'),
        detail: tLocale(locale, 'alert.enemyRaid.detail', { count: p.count ?? 0 }),
      };
    case 'ceasefire_expired':
      return {
        title: tLocale(locale, 'alert.ceasefireExpired.title'),
        detail: tLocale(locale, 'alert.ceasefireExpired.detail'),
      };
    case 'building_complete':
      return {
        title: tLocale(locale, 'alert.buildingComplete.title', { building }),
        detail: tLocale(locale, 'alert.buildingComplete.detail', { x, y }),
      };
    case 'building_under_attack':
      return {
        title: tLocale(locale, 'alert.buildingUnderAttack.title', { building }),
        detail: tLocale(locale, 'alert.buildingUnderAttack.detail', {
          hp: p.hp ?? 0,
          maxHp: p.maxHp ?? 0,
        }),
      };
    case 'output_full':
      return {
        title: tLocale(locale, 'alert.outputFull.title', {
          building,
          max: p.max ?? 8,
        }),
        detail: tLocale(locale, 'alert.outputFull.detail'),
      };
    case 'vein_discovered':
      return {
        title: tLocale(locale, 'alert.veinDiscovered.title', { resource }),
        detail: tLocale(locale, 'alert.veinDiscovered.detail', { x, y }),
      };
    case 'tower_captured':
      return {
        title: tLocale(locale, 'alert.towerCaptured.title'),
        detail: tLocale(locale, 'alert.towerCaptured.detail', { building: tower, x, y }),
      };
    case 'tower_lost':
      return {
        title: tLocale(locale, 'alert.towerLost.title'),
        detail: tLocale(locale, 'alert.towerLost.detail', { building: tower, x, y }),
      };
  }
}

export function tDecorationError(
  reasonCode: DecorationErrorCode | undefined,
  cost: { planks: number; stone: number; gold: number } | undefined,
  fallback: string,
  locale: Locale = i18n.getLocale(),
): string {
  switch (reasonCode) {
    case 'outside_territory':
      return tLocale(locale, 'm.toast.decorOutsideTerritory');
    case 'tile_blocked':
      return tLocale(locale, 'm.toast.decorTileBlocked');
    case 'too_close_monument':
      return tLocale(locale, 'm.toast.decorTooCloseMonument');
    case 'too_close_building':
      return tLocale(locale, 'm.toast.decorTooCloseBuilding');
    case 'insufficient_resources':
      return tLocale(locale, 'm.toast.decorNeedResources', {
        planks: cost?.planks ?? 0,
        stone: cost?.stone ?? 0,
        gold: cost?.gold ?? 0,
      });
    default:
      return fallback;
  }
}

export function tDemolishError(
  reasonCode: DemolishErrorCode | undefined,
  fallback: string,
  locale: Locale = i18n.getLocale(),
): string {
  switch (reasonCode) {
    case 'not_found':
      return tLocale(locale, 'm.toast.demolishNotFound');
    case 'last_castle':
      return tLocale(locale, 'm.toast.demolishLastCastle');
    default:
      return fallback;
  }
}

export function tMultiplayerError(
  rawMessage: string,
  locale: Locale = i18n.getLocale(),
): string {
  const connMatch = rawMessage.match(/^Cannot connect to couch relay \((.+)\)$/);
  if (connMatch) {
    return tLocale(locale, 'm.toast.mpCannotConnect', { url: connMatch[1] });
  }
  const notFoundMatch = rawMessage.match(/^Room "([^"]+)" not found\.$/);
  if (notFoundMatch) {
    return tLocale(locale, 'm.toast.mpRoomNotFound', { code: notFoundMatch[1] });
  }
  const inProgMatch = rawMessage.match(/^Room "([^"]+)" is already in progress\.$/);
  if (inProgMatch) {
    return tLocale(locale, 'm.toast.mpRoomInProgress', { code: inProgMatch[1] });
  }
  const fullMatch = rawMessage.match(/^Room "([^"]+)" is full \(4\/4 players\)\.$/);
  if (fullMatch) {
    return tLocale(locale, 'm.toast.mpRoomFull', { code: fullMatch[1] });
  }
  return rawMessage;
}
