import { BuildingType, ResourceType, buildingName, resourceName } from '../economy/types';
import type { BuildingHealthStatus } from '../game/BuildCapabilities';
import type { GameAlert } from '../game/AlertInbox';
import type { DecorationErrorCode } from '../game/Decorations';
import type { DemolishErrorCode } from '../game/Economy';
import type { SettlerProfessionKey, UnitActivityDescriptor } from '../game/UnitInspector';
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
    [ResourceType.Livestock]: 'Vieh',
    [ResourceType.Meat]: 'Fleisch',
    [ResourceType.Water]: 'Wasser',
    [ResourceType.Honey]: 'Honig',
    [ResourceType.Mead]: 'Met',
    [ResourceType.Wine]: 'Wein',
    [ResourceType.Tools]: 'Werkzeuge',
    [ResourceType.Weapons]: 'Waffen',
    [ResourceType.Beer]: 'Bier',
    [ResourceType.Agave]: 'Agave',
    [ResourceType.Tequila]: 'Tequila',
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
    [ResourceType.Livestock]: 'Bétail',
    [ResourceType.Meat]: 'Viande',
    [ResourceType.Water]: 'Eau',
    [ResourceType.Honey]: 'Miel',
    [ResourceType.Mead]: 'Hydromel',
    [ResourceType.Wine]: 'Vin',
    [ResourceType.Tools]: 'Outils',
    [ResourceType.Weapons]: 'Armes',
    [ResourceType.Beer]: 'Bière',
    [ResourceType.Agave]: 'Agave',
    [ResourceType.Tequila]: 'Tequila',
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
    [ResourceType.Livestock]: 'Ganado',
    [ResourceType.Meat]: 'Carne',
    [ResourceType.Water]: 'Agua',
    [ResourceType.Honey]: 'Miel',
    [ResourceType.Mead]: 'Hidromiel',
    [ResourceType.Wine]: 'Vino',
    [ResourceType.Tools]: 'Herramientas',
    [ResourceType.Weapons]: 'Armas',
    [ResourceType.Beer]: 'Cerveza',
    [ResourceType.Agave]: 'Agave',
    [ResourceType.Tequila]: 'Tequila',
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
    [BuildingType.Vineyard]: 'Winzer',
    [BuildingType.Apiary]: 'Imkerei',
    [BuildingType.MeadMaker]: 'Metbrauerei',
    [BuildingType.AgaveFarm]: 'Agavenfarm',
    [BuildingType.Distillery]: 'Tequilabrennerei',
    [BuildingType.TrojanFarm]: 'Trojanische Farm',
    [BuildingType.OilPress]: 'Ölpresse',
    [BuildingType.PowderMill]: 'Pulvermühle',
    [BuildingType.Waterworks]: 'Wasserwerk',
    [BuildingType.Butcher]: 'Metzgerei',
    [BuildingType.Slaughterhouse]: 'Schlachthof',
    [BuildingType.SheepRanch]: 'Schafzucht',
    [BuildingType.PigRanch]: 'Schweinezucht',
    [BuildingType.GoatRanch]: 'Ziegenzucht',
    [BuildingType.GooseRanch]: 'Gänsezucht',
    [BuildingType.DonkeyRanch]: 'Eselzucht',
    [BuildingType.WeaponFoundry]: 'Waffengießerei',
    [BuildingType.Storehouse]: 'Lagerhaus',
    [BuildingType.Marketplace]: 'Marktplatz',
    [BuildingType.SulfurMine]: 'Schwefelmine',
    [BuildingType.Brewery]: 'Brauerei',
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
    [BuildingType.SheepRanch]: 'Bergerie',
    [BuildingType.PigRanch]: 'Porcherie',
    [BuildingType.GoatRanch]: 'Chèvrerie',
    [BuildingType.GooseRanch]: 'Élevage d’oies',
    [BuildingType.DonkeyRanch]: 'Élevage d’ânes',
    [BuildingType.WeaponFoundry]: "Fonderie d'armes",
    [BuildingType.Storehouse]: 'Entrepôt',
    [BuildingType.Marketplace]: 'Marché',
    [BuildingType.SulfurMine]: 'Mine de soufre',
    [BuildingType.Brewery]: 'Brasserie',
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
    [BuildingType.SheepRanch]: 'Granja de ovejas',
    [BuildingType.PigRanch]: 'Granja de cerdos',
    [BuildingType.GoatRanch]: 'Granja de cabras',
    [BuildingType.GooseRanch]: 'Granja de gansos',
    [BuildingType.DonkeyRanch]: 'Granja de burros',
    [BuildingType.WeaponFoundry]: 'Fundición de armas',
    [BuildingType.Storehouse]: 'Almacén',
    [BuildingType.Marketplace]: 'Mercado',
    [BuildingType.SulfurMine]: 'Mina de azufre',
    [BuildingType.Brewery]: 'Cervecería',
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
    [UnitKind.Scout]: 'Scout',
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
    [UnitKind.Scout]: 'Erkunder',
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
    [UnitKind.Scout]: 'Éclaireur',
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
    [UnitKind.Scout]: 'Explorador',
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

const SETTLER_PROFESSION_NAMES: Record<Locale, Record<SettlerProfessionKey, string>> = {
  en: {
    settler: 'Settler',
    carrier: 'Carrier',
    builder: 'Builder',
    digger: 'Digger',
    woodcutter: 'Woodcutter',
    forester: 'Forester',
    sawmiller: 'Sawmiller',
    stonecutter: 'Stonecutter',
    miner: 'Miner',
    fisherman: 'Fisherman',
    waterworker: 'Water Carrier',
    farmer: 'Farmer',
    miller: 'Miller',
    baker: 'Baker',
    butcher: 'Butcher',
    breeder: 'Animal Breeder',
    brewer: 'Brewer',
    smelter: 'Smelter',
    toolsmith: 'Toolsmith',
    weaponsmith: 'Weaponsmith',
    healer: 'Healer',
    worker: 'Worker',
    geologist: 'Geologist',
    scout: 'Scout',
    thief: 'Thief',
    gardener: 'Gardener',
    swordsman: 'Swordsman',
    archer: 'Archer',
    squad_leader: 'Squad Leader',
    shaman: 'Shaman',
    war_machine: 'War Machine',
    donkey_cart: 'Donkey Cart',
  },
  de: {
    settler: 'Siedler',
    carrier: 'Träger',
    builder: 'Bauarbeiter',
    digger: 'Planierer',
    woodcutter: 'Holzfäller',
    forester: 'Förster',
    sawmiller: 'Sägemüller',
    stonecutter: 'Steinmetz',
    miner: 'Bergarbeiter',
    fisherman: 'Fischer',
    waterworker: 'Wasserträger',
    farmer: 'Bauer',
    miller: 'Müller',
    baker: 'Bäcker',
    butcher: 'Metzger',
    breeder: 'Tierzüchter',
    brewer: 'Brauer',
    smelter: 'Schmelzer',
    toolsmith: 'Werkzeugschmied',
    weaponsmith: 'Waffenschmied',
    healer: 'Heiler',
    worker: 'Arbeiter',
    geologist: 'Geologe',
    scout: 'Erkunder',
    thief: 'Dieb',
    gardener: 'Gärtner',
    swordsman: 'Schwertkämpfer',
    archer: 'Bogenschütze',
    squad_leader: 'Hauptmann',
    shaman: 'Schamane',
    war_machine: 'Kriegsmaschine',
    donkey_cart: 'Eselskarren',
  },
  fr: {
    settler: 'Colon',
    carrier: 'Porteur',
    builder: 'Bâtisseur',
    digger: 'Terrassier',
    woodcutter: 'Bûcheron',
    forester: 'Forestier',
    sawmiller: 'Scieur',
    stonecutter: 'Tailleur de pierre',
    miner: 'Mineur',
    fisherman: 'Pêcheur',
    waterworker: 'Porteur d’eau',
    farmer: 'Fermier',
    miller: 'Meunier',
    baker: 'Boulanger',
    butcher: 'Boucher',
    breeder: 'Éleveur',
    brewer: 'Brasseur',
    smelter: 'Fondeur',
    toolsmith: 'Forgeron d’outils',
    weaponsmith: 'Armurier',
    healer: 'Guérisseur',
    worker: 'Ouvrier',
    geologist: 'Géologue',
    scout: 'Éclaireur',
    thief: 'Voleur',
    gardener: 'Jardinier',
    swordsman: 'Épéiste',
    archer: 'Archer',
    squad_leader: 'Capitaine',
    shaman: 'Chaman',
    war_machine: 'Machine de siège',
    donkey_cart: 'Charrette',
  },
  es: {
    settler: 'Colono',
    carrier: 'Porteador',
    builder: 'Constructor',
    digger: 'Nivelador',
    woodcutter: 'Leñador',
    forester: 'Guardabosques',
    sawmiller: 'Aserrador',
    stonecutter: 'Cantero',
    miner: 'Minero',
    fisherman: 'Pescador',
    waterworker: 'Aguador',
    farmer: 'Granjero',
    miller: 'Molinero',
    baker: 'Panadero',
    butcher: 'Carnicero',
    breeder: 'Ganadero',
    brewer: 'Cervecero',
    smelter: 'Fundidor',
    toolsmith: 'Herrero de herramientas',
    weaponsmith: 'Armero',
    healer: 'Sanador',
    worker: 'Trabajador',
    geologist: 'Geólogo',
    scout: 'Explorador',
    thief: 'Ladrón',
    gardener: 'Jardinero',
    swordsman: 'Espadachín',
    archer: 'Arquero',
    squad_leader: 'Capitán',
    shaman: 'Chamán',
    war_machine: 'Máquina de asedio',
    donkey_cart: 'Carreta',
  },
};

export function tSettlerProfession(
  profession: SettlerProfessionKey,
  locale: Locale = i18n.getLocale(),
): string {
  return SETTLER_PROFESSION_NAMES[locale][profession];
}

const DE_FEMININE_BUILDINGS = new Set<BuildingType>([
  BuildingType.Castle,
  BuildingType.Woodcutter,
  BuildingType.Forester,
  BuildingType.Stonecutter,
  BuildingType.LandingDock,
  BuildingType.Shipyard,
  BuildingType.Farm,
  BuildingType.Mill,
  BuildingType.Bakery,
  BuildingType.Fisherman,
  BuildingType.CoalMine,
  BuildingType.IronOreMine,
  BuildingType.GoldMine,
  BuildingType.SulfurMine,
  BuildingType.IronSmelter,
  BuildingType.GoldSmelter,
  BuildingType.Barracks,
  BuildingType.Fortress,
  BuildingType.MushroomFarm,
  BuildingType.Apiary,
  BuildingType.MeadMaker,
  BuildingType.AgaveFarm,
  BuildingType.Distillery,
  BuildingType.TrojanFarm,
  BuildingType.OilPress,
  BuildingType.PowderMill,
  BuildingType.Butcher,
  BuildingType.SheepRanch,
  BuildingType.PigRanch,
  BuildingType.GoatRanch,
  BuildingType.GooseRanch,
  BuildingType.DonkeyRanch,
  BuildingType.WeaponFoundry,
]);

const DE_DATIVE_BUILDINGS: Partial<Record<BuildingType, string>> = {
  [BuildingType.SmallResidence]: 'Kleinen Wohnhaus',
  [BuildingType.MediumResidence]: 'Mittleren Wohnhaus',
  [BuildingType.LargeResidence]: 'Großen Wohnhaus',
  [BuildingType.SmallTemple]: 'Kleinen Tempel',
  [BuildingType.LargeTemple]: 'Großen Tempel',
  [BuildingType.DarkTemple]: 'Dunklen Tempel',
  [BuildingType.DarkGarden]: 'Dunklen Garten',
  [BuildingType.TrojanFarm]: 'Trojanischen Farm',
};

function deToBuilding(kind: BuildingType): string {
  const name = DE_DATIVE_BUILDINGS[kind] ?? tBuildingName(kind, 'de');
  const prep = DE_FEMININE_BUILDINGS.has(kind) ? 'zur' : 'zum';
  return `${prep} ${name}`;
}

export function tUnitActivity(
  activity: UnitActivityDescriptor,
  locale: Locale = i18n.getLocale(),
): string {
  const b = activity.buildingKind !== undefined ? tBuildingName(activity.buildingKind, locale) : null;
  const r = activity.resource !== undefined ? tResourceName(activity.resource, locale) : null;

  if (locale === 'de') {
    const toB = activity.buildingKind !== undefined ? deToBuilding(activity.buildingKind) : null;
    switch (activity.code) {
      case 'building_site':
        return b ? `Baut ${b}` : 'Baut Gebäude';
      case 'going_to_build':
        return toB ? `Geht ${toB} (Bau)` : 'Geht zur Baustelle';
      case 'digging_site':
        return b ? `Planiert Baugrund (${b})` : 'Planiert Baugrund';
      case 'going_to_dig':
        return toB ? `Geht ${toB} (Planieren)` : 'Geht zum Planieren';
      case 'delivering_to_site':
        return r && toB ? `Bringt ${r} ${toB}` : r ? `Bringt ${r} zur Baustelle` : 'Liefert Baumaterial';
      case 'delivering_to_building':
        return r && toB ? `Bringt ${r} ${toB}` : r ? `Liefert ${r}` : 'Liefert Ware';
      case 'fetching_for_building':
        return r && b ? `Holt ${r} für ${b}` : r ? `Holt ${r}` : 'Holt Ware';
      case 'fetching_resource':
        return r ? `Holt ${r}` : 'Holt Ware';
      case 'fetching_input':
        return r ? `Holt ${r}` : b ? `Holt Material (${b})` : 'Holt Material';
      case 'chopping_tree':
        return 'Fällt Baum';
      case 'planting_tree':
        return 'Pflanzt Setzling';
      case 'quarrying_stone':
        return 'Baut Stein ab';
      case 'harvesting_grain':
        return 'Erntet Getreide';
      case 'fishing':
        return 'Angelt';
      case 'drawing_water':
        return 'Schöpft Wasser';
      case 'mining_ore':
        return 'Baut Erz ab';
      case 'working_in_building':
        return b ? `Arbeitet: ${b}` : 'Arbeitet';
      case 'going_to_work_site':
        return toB ? `Geht zur Arbeit (${b})` : 'Geht zur Arbeit';
      case 'going_to_station':
        return b ? `Geht zum Arbeitsplatz (${b})` : 'Geht zum Arbeitsplatz';
      case 'returning_to_building':
        return toB ? `Kehrt ${toB} zurück` : 'Kehrt zurück';
      case 'going_to_building':
        return toB ? `Geht ${toB}` : 'Unterwegs';
      case 'resting_in_building':
        return b ? `In: ${b}` : 'Im Gebäude';
      case 'waiting_at_building':
        return b ? `Wartet bei ${b}` : 'Wartet';
      case 'surveying_mountain':
        return 'Untersucht Gestein';
      case 'exploring_mountain':
        return 'Erkundet Gebirge';
      case 'idle_geologist':
        return 'Bereit zur Gebirgssuche';
      case 'scouting_border':
        return 'Erkundet Grenzland';
      case 'returning_to_castle':
        return 'Kehrt zur Burg zurück';
      case 'fighting':
        return 'Kämpft';
      case 'attacking_building':
        return b ? `Greift ${b} an` : 'Greift Gebäude an';
      case 'engaging_enemy':
        return 'Greift Gegner an';
      case 'going_to_garrison':
        return toB ? `Besetzt ${b}` : 'Geht auf Wache';
      case 'patrolling':
        return 'Patrouilliert';
      case 'attack_moving':
        return 'Angriffsmarsch';
      case 'marching':
        return 'Marschiert';
      case 'standing_guard':
        return 'Wacht';
      case 'walking':
        return 'Unterwegs';
      case 'waiting_for_work':
        return 'Wartet auf Arbeit';
    }
  }

  if (locale === 'fr') {
    switch (activity.code) {
      case 'building_site':
        return b ? `Construit : ${b}` : 'Construit';
      case 'going_to_build':
        return b ? `Va construire : ${b}` : 'Va au chantier';
      case 'digging_site':
        return b ? `Nivelle (${b})` : 'Nivelle le terrain';
      case 'going_to_dig':
        return b ? `Va niveler (${b})` : 'Va niveler';
      case 'delivering_to_site':
        return r && b ? `Apporte ${r} (${b})` : r ? `Apporte ${r}` : 'Livre matériaux';
      case 'delivering_to_building':
        return r && b ? `Apporte ${r} (${b})` : r ? `Livre ${r}` : 'Livre marchandise';
      case 'fetching_for_building':
        return r && b ? `Cherche ${r} (${b})` : r ? `Cherche ${r}` : 'Cherche marchandise';
      case 'fetching_resource':
        return r ? `Cherche ${r}` : 'Cherche marchandise';
      case 'fetching_input':
        return r ? `Prend ${r}` : 'Prend matériaux';
      case 'chopping_tree':
        return 'Coupe un arbre';
      case 'planting_tree':
        return 'Plante un arbre';
      case 'quarrying_stone':
        return 'Extrait la pierre';
      case 'harvesting_grain':
        return 'Récolte du blé';
      case 'fishing':
        return 'Pêche';
      case 'drawing_water':
        return 'Puise de l’eau';
      case 'mining_ore':
        return 'Extrait du minerai';
      case 'working_in_building':
        return b ? `Travaille (${b})` : 'Travaille';
      case 'going_to_work_site':
        return b ? `Va travailler (${b})` : 'Va au travail';
      case 'going_to_station':
        return b ? `Va au poste (${b})` : 'Va au poste';
      case 'returning_to_building':
        return b ? `Retourne à : ${b}` : 'Retourne';
      case 'going_to_building':
        return b ? `Va vers : ${b}` : 'En route';
      case 'resting_in_building':
        return b ? `Dans : ${b}` : 'À l’intérieur';
      case 'waiting_at_building':
        return b ? `Attend (${b})` : 'Attend';
      case 'surveying_mountain':
        return 'Sonde la roche';
      case 'exploring_mountain':
        return 'Explore la montagne';
      case 'idle_geologist':
        return 'Prêt à explorer';
      case 'scouting_border':
        return 'Explore la frontière';
      case 'returning_to_castle':
        return 'Retourne au château';
      case 'fighting':
        return 'Combat';
      case 'attacking_building':
        return b ? `Attaque : ${b}` : 'Attaque bâtiment';
      case 'engaging_enemy':
        return 'Attaque l’ennemi';
      case 'going_to_garrison':
        return b ? `Garnison : ${b}` : 'Va en garnison';
      case 'patrolling':
        return 'Patrouille';
      case 'attack_moving':
        return 'Marche d’assaut';
      case 'marching':
        return 'En marche';
      case 'standing_guard':
        return 'De garde';
      case 'walking':
        return 'En route';
      case 'waiting_for_work':
        return 'En attente de travail';
    }
  }

  if (locale === 'es') {
    switch (activity.code) {
      case 'building_site':
        return b ? `Construye ${b}` : 'Construyendo';
      case 'going_to_build':
        return b ? `Va a construir ${b}` : 'Va a la obra';
      case 'digging_site':
        return b ? `Nivela (${b})` : 'Nivelando terreno';
      case 'going_to_dig':
        return b ? `Va a nivelar (${b})` : 'Va a nivelar';
      case 'delivering_to_site':
        return r && b ? `Lleva ${r} a ${b}` : r ? `Lleva ${r}` : 'Lleva material';
      case 'delivering_to_building':
        return r && b ? `Lleva ${r} a ${b}` : r ? `Entrega ${r}` : 'Entrega carga';
      case 'fetching_for_building':
        return r && b ? `Busca ${r} para ${b}` : r ? `Busca ${r}` : 'Busca carga';
      case 'fetching_resource':
        return r ? `Busca ${r}` : 'Busca carga';
      case 'fetching_input':
        return r ? `Recoge ${r}` : 'Recoge material';
      case 'chopping_tree':
        return 'Tala un árbol';
      case 'planting_tree':
        return 'Planta un árbol';
      case 'quarrying_stone':
        return 'Corta piedra';
      case 'harvesting_grain':
        return 'Cosecha trigo';
      case 'fishing':
        return 'Pesca';
      case 'drawing_water':
        return 'Saca agua';
      case 'mining_ore':
        return 'Extrae mineral';
      case 'working_in_building':
        return b ? `Trabaja en ${b}` : 'Trabajando';
      case 'going_to_work_site':
        return b ? `Va a trabajar (${b})` : 'Va a trabajar';
      case 'going_to_station':
        return b ? `Va al puesto (${b})` : 'Va al puesto';
      case 'returning_to_building':
        return b ? `Regresa a ${b}` : 'Regresando';
      case 'going_to_building':
        return b ? `Va a ${b}` : 'En camino';
      case 'resting_in_building':
        return b ? `Dentro de ${b}` : 'En el edificio';
      case 'waiting_at_building':
        return b ? `Espera en ${b}` : 'Esperando';
      case 'surveying_mountain':
        return 'Examina la roca';
      case 'exploring_mountain':
        return 'Explora montaña';
      case 'idle_geologist':
        return 'Listo para explorar';
      case 'scouting_border':
        return 'Explora la frontera';
      case 'returning_to_castle':
        return 'Regresa al castillo';
      case 'fighting':
        return 'Luchando';
      case 'attacking_building':
        return b ? `Ataca ${b}` : 'Ataca edificio';
      case 'engaging_enemy':
        return 'Ataca enemigo';
      case 'going_to_garrison':
        return b ? `Guarnición: ${b}` : 'Va a guarnecer';
      case 'patrolling':
        return 'Patrullando';
      case 'attack_moving':
        return 'Marcha de ataque';
      case 'marching':
        return 'Marchando';
      case 'standing_guard':
        return 'De guardia';
      case 'walking':
        return 'En camino';
      case 'waiting_for_work':
        return 'Esperando trabajo';
    }
  }

  switch (activity.code) {
    case 'building_site':
      return b ? `Building ${b}` : 'Building';
    case 'going_to_build':
      return b ? `Going to build ${b}` : 'Going to site';
    case 'digging_site':
      return b ? `Leveling ${b}` : 'Leveling ground';
    case 'going_to_dig':
      return b ? `Going to level ${b}` : 'Going to level';
    case 'delivering_to_site':
      return r && b ? `Carrying ${r} to ${b}` : r ? `Carrying ${r}` : 'Delivering materials';
    case 'delivering_to_building':
      return r && b ? `Carrying ${r} to ${b}` : r ? `Delivering ${r}` : 'Delivering ware';
    case 'fetching_for_building':
      return r && b ? `Fetching ${r} for ${b}` : r ? `Fetching ${r}` : 'Fetching ware';
    case 'fetching_resource':
      return r ? `Fetching ${r}` : 'Fetching ware';
    case 'fetching_input':
      return r ? `Picking up ${r}` : b ? `Fetching input (${b})` : 'Fetching input';
    case 'chopping_tree':
      return 'Chopping tree';
    case 'planting_tree':
      return 'Planting sapling';
    case 'quarrying_stone':
      return 'Quarrying stone';
    case 'harvesting_grain':
      return 'Harvesting grain';
    case 'fishing':
      return 'Fishing';
    case 'drawing_water':
      return 'Drawing water';
    case 'mining_ore':
      return 'Mining ore';
    case 'working_in_building':
      return b ? `Working in ${b}` : 'Working';
    case 'going_to_work_site':
      return b ? `Going to work (${b})` : 'Going to work';
    case 'going_to_station':
      return b ? `Going to station (${b})` : 'Going to station';
    case 'returning_to_building':
      return b ? `Returning to ${b}` : 'Returning';
    case 'going_to_building':
      return b ? `Going to ${b}` : 'Walking';
    case 'resting_in_building':
      return b ? `Inside ${b}` : 'Inside building';
    case 'waiting_at_building':
      return b ? `Waiting at ${b}` : 'Waiting';
    case 'surveying_mountain':
      return 'Surveying rock';
    case 'exploring_mountain':
      return 'Exploring mountain';
    case 'idle_geologist':
      return 'Ready to survey';
    case 'scouting_border':
      return 'Scouting borderland';
    case 'returning_to_castle':
      return 'Returning to Castle';
    case 'fighting':
      return 'Fighting';
    case 'attacking_building':
      return b ? `Attacking ${b}` : 'Attacking building';
    case 'engaging_enemy':
      return 'Engaging enemy';
    case 'going_to_garrison':
      return b ? `Garrisoning ${b}` : 'Going to garrison';
    case 'patrolling':
      return 'Patrolling';
    case 'attack_moving':
      return 'Attack-moving';
    case 'marching':
      return 'Marching';
    case 'standing_guard':
      return 'On guard';
    case 'walking':
      return 'Walking';
    case 'waiting_for_work':
      return 'Waiting for work';
  }
}

const SOLDIER_RANK_NAMES: Record<Locale, readonly [string, string, string, string, string]> = {
  en: ['Recruit', 'Private', 'Sergeant', 'Captain', 'General'],
  de: ['Rekrut', 'Gefreiter', 'Unteroffizier', 'Hauptmann', 'General'],
  fr: ['Recrue', 'Soldat', 'Sergent', 'Capitaine', 'Général'],
  es: ['Recluta', 'Soldado', 'Sargento', 'Capitán', 'General'],
};

export function tSoldierRank(rank: number, locale: Locale = i18n.getLocale()): string {
  const idx = Math.max(0, Math.min(4, Math.floor(rank)));
  return SOLDIER_RANK_NAMES[locale][idx];
}

const SOLDIER_RANK_ABILITIES: Record<
  Locale,
  {
    sw: readonly [string, string, string, string, string];
    bw: readonly [string, string, string, string, string];
  }
> = {
  en: {
    sw: [
      '140 HP · 22 DMG · Basic shield',
      '185 HP · 29 DMG · Bronze armor 10%',
      '240 HP · 38 DMG · Armor 18% · 15% Crit',
      '310 HP · 48 DMG · Armor 24% · 25% Crit · +12% Aura',
      '400 HP · 62 DMG · Armor 30% · 35% Crit · +15% Aura · +30 HP Heal',
    ],
    bw: [
      '95 HP · 16 DMG · Tower volley',
      '125 HP · 21 DMG · Armor 5% · +0.6 Range',
      '160 HP · 28 DMG · Armor 10% · 15% Crit',
      '205 HP · 36 DMG · 25% Crit · 15% Double Shot · +12% Aura',
      '265 HP · 46 DMG · 35% Crit · 35% Double Shot · +15% Aura',
    ],
  },
  de: {
    sw: [
      '140 LP · 22 Schaden · Grundschutz',
      '185 LP · 29 Schaden · Bronze-Rüstung 10%',
      '240 LP · 38 Schaden · Rüstung 18% · 15% Krit',
      '310 LP · 48 Schaden · Rüstung 24% · 25% Krit · +12% Aura',
      '400 LP · 62 Schaden · Rüstung 30% · 35% Krit · +15% Aura · +30 LP Siegheilung',
    ],
    bw: [
      '95 LP · 16 Schaden · Turmschuss',
      '125 LP · 21 Schaden · Rüstung 5% · +0,6 Reichweite',
      '160 LP · 28 Schaden · Rüstung 10% · 15% Krit',
      '205 LP · 36 Schaden · 25% Krit · 15% Doppelschuss · +12% Aura',
      '265 LP · 46 Schaden · 35% Krit · 35% Doppelschuss · +15% Aura',
    ],
  },
  fr: {
    sw: [
      '140 PV · 22 DGT · Bouclier de base',
      '185 PV · 29 DGT · Armure bronze 10%',
      '240 PV · 38 DGT · Armure 18% · 15% Crit',
      '310 PV · 48 DGT · Armure 24% · 25% Crit · +12% Aura',
      '400 PV · 62 DGT · Armure 30% · 35% Crit · +15% Aura · +30 PV Soin',
    ],
    bw: [
      '95 PV · 16 DGT · Tir de tour',
      '125 PV · 21 DGT · Armure 5% · +0,6 Portée',
      '160 PV · 28 DGT · Armure 10% · 15% Crit',
      '205 PV · 36 DGT · 25% Crit · 15% Double tir · +12% Aura',
      '265 PV · 46 DGT · 35% Crit · 35% Double tir · +15% Aura',
    ],
  },
  es: {
    sw: [
      '140 PV · 22 DAÑO · Escudo básico',
      '185 PV · 29 DAÑO · Armadura bronce 10%',
      '240 PV · 38 DAÑO · Armadura 18% · 15% Crít',
      '310 PV · 48 DAÑO · Armadura 24% · 25% Crít · +12% Aura',
      '400 PV · 62 DAÑO · Armadura 30% · 35% Crít · +15% Aura · +30 PV Cura',
    ],
    bw: [
      '95 PV · 16 DAÑO · Salva de torre',
      '125 PV · 21 DAÑO · Armadura 5% · +0,6 Alcance',
      '160 PV · 28 DAÑO · Armadura 10% · 15% Crít',
      '205 PV · 36 DAÑO · 25% Crít · 15% Doble tiro · +12% Aura',
      '265 PV · 46 DAÑO · 35% Crít · 35% Doble tiro · +15% Aura',
    ],
  },
};

export function tSoldierRankAbility(
  rank: number,
  kind: UnitKind,
  locale: Locale = i18n.getLocale(),
): string {
  const idx = Math.max(0, Math.min(4, Math.floor(rank)));
  return kind === UnitKind.Bowman
    ? SOLDIER_RANK_ABILITIES[locale].bw[idx]
    : SOLDIER_RANK_ABILITIES[locale].sw[idx];
}

