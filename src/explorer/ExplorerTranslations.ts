/**
 * S4WN v2 — Asset Explorer Multi-Language Name Resolver (EN / DE / FR / ES)
 *
 * Pure module (zero Babylon.js imports) that resolves all 4 localized names
 * for every building, unit, specialist, resource, sculpted nature prop, and
 * world prop shown in the Asset Explorer (?explorer=1).
 */

import { BuildingType, ResourceType } from '../economy/types';
import { Locale } from '../i18n/types';
import { tBuildingName, tResourceName } from '../i18n/gameNames';
import { PlayableNation } from '../app/AssetManifest';

export type ExplorerTranslationsMap = Record<Locale, string>;

const NATION_PREFIX: Record<PlayableNation, ExplorerTranslationsMap> = {
  romans: { en: 'Roman', de: 'Römisch', fr: 'Romain', es: 'Romano' },
  vikings: { en: 'Viking', de: 'Wikinger', fr: 'Viking', es: 'Vikingo' },
  mayans: { en: 'Mayan', de: 'Maya', fr: 'Maya', es: 'Maya' },
  trojans: { en: 'Trojan', de: 'Trojanisch', fr: 'Troyen', es: 'Troyano' },
  dark: { en: 'Dark', de: 'Dunkles Volk', fr: 'Tribu noire', es: 'Tribu oscura' },
};

const UNIT_NAMES: Record<string, ExplorerTranslationsMap> = {
  swordsman: { en: 'Swordsman', de: 'Schwertkämpfer', fr: 'Épéiste', es: 'Espadachín' },
  bowman: { en: 'Bowman', de: 'Bogenschütze', fr: 'Archer', es: 'Arquero' },
  settler: { en: 'Settler', de: 'Siedler', fr: 'Colon', es: 'Colono' },
  pioneer: { en: 'Pioneer', de: 'Pionier', fr: 'Pionnier', es: 'Pionero' },
  geologist: { en: 'Geologist', de: 'Geologe', fr: 'Géologue', es: 'Geólogo' },
  thief: { en: 'Thief', de: 'Dieb', fr: 'Voleur', es: 'Ladrón' },
  gardener: { en: 'Gardener', de: 'Gärtner', fr: 'Jardinier', es: 'Jardinero' },
};

const RESOURCE_KEY_TO_TYPE: Record<string, ResourceType> = {
  wood: ResourceType.Wood,
  planks: ResourceType.Planks,
  stone: ResourceType.Stone,
  coal: ResourceType.Coal,
  iron_ore: ResourceType.IronOre,
  iron_ingots: ResourceType.IronIngots,
  gold: ResourceType.Gold,
  sulfur: ResourceType.Sulfur,
  grain: ResourceType.Grain,
  flour: ResourceType.Flour,
  bread: ResourceType.Bread,
  fish: ResourceType.Fish,
  meat: ResourceType.Meat,
  water: ResourceType.Water,
  honey: ResourceType.Honey,
  mead: ResourceType.Mead,
  wine: ResourceType.Wine,
  tools: ResourceType.Tools,
  weapons: ResourceType.Weapons,
};

const BUILDING_KEY_TO_TYPE: Record<string, BuildingType> = {
  castle: BuildingType.Castle,
  guard_tower: BuildingType.GuardTower,
  barracks: BuildingType.Barracks,
  woodcutter: BuildingType.Woodcutter,
  forester: BuildingType.Forester,
  sawmill: BuildingType.Sawmill,
  farm: BuildingType.Farm,
  mill: BuildingType.Mill,
  bakery: BuildingType.Bakery,
  mine: BuildingType.Mine,
  smelter: BuildingType.Smelter,
  weaponsmith: BuildingType.Weaponsmith,
  storage_yard: BuildingType.StorageYard,
  residence: BuildingType.SmallResidence,
  apiary: BuildingType.Apiary,
  mead_maker: BuildingType.MeadMaker,
  agave_farm: BuildingType.AgaveFarm,
  distillery: BuildingType.Distillery,
  oil_press: BuildingType.OilPress,
  powder_mill: BuildingType.PowderMill,
  mushroom_farm: BuildingType.MushroomFarm,
  dark_garden: BuildingType.DarkGarden,
  dark_temple: BuildingType.DarkTemple,
};

const EXTRA_ITEM_TRANSLATIONS: Record<string, ExplorerTranslationsMap> = {
  'nature-pine_tree': { en: 'Sculpted Pine Tree', de: 'Nadelbaum (Kiefer)', fr: 'Pin sculpté', es: 'Pino esculpido' },
  'nature-oak_tree': { en: 'Sculpted Oak Tree', de: 'Laubbaum (Eiche)', fr: 'Chêne sculpté', es: 'Roble esculpido' },
  'nature-meadow_bush': { en: 'Sculpted Berry Bush', de: 'Beerenstrauch', fr: 'Buisson à baies', es: 'Arbusto de bayas' },
  'nature-mountain_boulder': { en: 'Alpine Granite Crags', de: 'Alpiner Granitfelsen', fr: 'Rocher de granit alpin', es: 'Peña de granito alpino' },
  'nature-stone_bridge': { en: 'Arched Stone Bridge', de: 'Steinerne Bogenbrücke', fr: 'Pont en pierre voûté', es: 'Puente de piedra arqueado' },
  'nature-desert_cactus': { en: 'Sculpted Saguaro Cactus', de: 'Wüstenkaktus (Saguaro)', fr: 'Cactus saguaro', es: 'Cactus saguaro' },
  'nature-shore_reeds': { en: 'Shoreline Cattail Reeds', de: 'Uferschilf & Rohrkolben', fr: 'Roseaux de rivage', es: 'Juncos de ribera' },
  'nature-fallen_log': { en: 'Mossy Fallen Oak Log', de: 'Bemooster Baumstamm', fr: 'Tronc moussu tombé', es: 'Tronco caído musgoso' },
  'nature-mushroom_ring': { en: 'Fairy Mushroom Ring', de: 'Fliegenpilz-Hexenring', fr: 'Cercle de champignons', es: 'Corro de setas' },
  'nature-ancient_ruin': { en: 'Ancient Roman Marble Ruin', de: 'Antike Marmorruine', fr: 'Ruine antique en marbre', es: 'Ruina antigua de mármol' },
  'nature-wheat_patch': { en: 'Golden Farm Wheat Patch', de: 'Goldenes Weizenfeld', fr: 'Champ de blé doré', es: 'Campo de trigo dorado' },
  'env-grass-tuft': { en: 'Meadow Grass Tuft', de: 'Wiesengrasbüschel', fr: 'Touffe d’herbe', es: 'Mata de hierba' },
  'env-woodland-fern': { en: 'Woodland Fern', de: 'Waldfarn', fr: 'Fougère des bois', es: 'Helecho del bosque' },
  'env-flower-yellow': { en: 'Wildflower (Buttercup)', de: 'Wildblume (Hahnenfuß)', fr: 'Fleur sauvage (Bouton d’or)', es: 'Flor silvestre (Ranúnculo)' },
  'env-flower-white': { en: 'Wildflower (Daisy)', de: 'Wildblume (Gänseblümchen)', fr: 'Fleur sauvage (Marguerite)', es: 'Flor silvestre (Margarita)' },
  'env-flower-red': { en: 'Wildflower (Poppy)', de: 'Wildblume (Klatschmohn)', fr: 'Fleur sauvage (Coquelicot)', es: 'Flor silvestre (Amapola)' },
  'env-sky-cloud': { en: 'Sky Cloud', de: 'Himmelswolke', fr: 'Nuage céleste', es: 'Nube del cielo' },
  'prop-resource-crates': { en: 'Resource Crate Stack', de: 'Warenstapel (Kisten)', fr: 'Pile de caisses', es: 'Pila de cajas de recursos' },
  'prop-scaffolding': { en: 'Construction Scaffolding', de: 'Baugerüst', fr: 'Échafaudage de chantier', es: 'Andamio de construcción' },
  'wildlife-bird': { en: 'Soaring Forest Bird', de: 'Waldtier (Vogel)', fr: 'Oiseau forestier', es: 'Ave del bosque' },
  'wildlife-butterfly': { en: 'Meadow Butterfly', de: 'Wiesenschmetterling', fr: 'Papillon des prés', es: 'Mariposa de pradera' },
  'wildlife-firefly': { en: 'Glowing Firefly', de: 'Glühwürmchen', fr: 'Luciole lumineuse', es: 'Luciérnaga brillante' },
  'wildlife-fish': { en: 'Silver Lake Fish', de: 'Silberfisch (See)', fr: 'Poisson argenté', es: 'Pez plateado de lago' },
  'ship-cargo_ship': { en: 'Merchant Cargo Caravel', de: 'Handels-Frachtkaravelle', fr: 'Caravelle marchande', es: 'Carabela mercante' },
  'ship-warship': { en: 'Twin-Masted War Galleon', de: 'Zweimast-Kriegsgaleone', fr: 'Galion de guerre', es: 'Galeón de guerra' },
  'ship-ferry_ship': { en: 'Troop Transport Ferry', de: 'Truppentransport-Fähre', fr: 'Ferry de transport', es: 'Barco de transporte' },
  'city-market_stall': { en: 'Medieval Market Stall', de: 'Mittelalterlicher Marktstand', fr: 'Étal de marché médiéval', es: 'Puesto de mercado medieval' },
  'city-barrel_cart': { en: 'Oak Barrel Handcart', de: 'Eichenfass-Handkarren', fr: 'Charrette à tonneaux', es: 'Carro de barriles de roble' },
  'city-street_lantern': { en: 'Cobblestone Street Lantern', de: 'Straßenlaterne', fr: 'Lanterne de rue', es: 'Farol callejero' },
  'city-timber_fence': { en: 'Timber Fence & Planter', de: 'Holzzaun & Blumenkasten', fr: 'Clôture en bois et jardinière', es: 'Valla de madera y jardinera' },
  'monument-romans-small': { en: 'Roman Marble Bust', de: 'Römische Marmorbüste', fr: 'Buste en marbre romain', es: 'Busto de mármol romano' },
  'monument-romans-medium': { en: 'Roman Obelisk', de: 'Römischer Obelisk', fr: 'Obélisque romain', es: 'Obelisco romano' },
  'monument-romans-grand': { en: 'Roman Triumphal Arch', de: 'Römischer Triumphbogen', fr: 'Arc de triomphe romain', es: 'Arco triunfal romano' },
  'monument-vikings-small': { en: 'Viking Standing Stone', de: 'Wikinger-Runenstein', fr: 'Pierre runique viking', es: 'Piedra rúnica vikinga' },
  'monument-vikings-medium': { en: 'Viking Axe Statue', de: 'Wikinger-Axtstatue', fr: 'Statue de hache viking', es: 'Estatua de hacha vikinga' },
  'monument-vikings-grand': { en: 'Viking Dragon Ship Prow', de: 'Wikinger-Schiffsschnabel', fr: 'Proue de drakkar viking', es: 'Proa de drakkar vikingo' },
  'monument-mayans-small': { en: 'Mayan Carved Stela', de: 'Maya-Stele', fr: 'Stèle gravée maya', es: 'Estela maya tallada' },
  'monument-mayans-medium': { en: 'Mayan Jaguar Statue', de: 'Maya-Jaguarstatue', fr: 'Statue de jaguar maya', es: 'Estatua de jaguar maya' },
  'monument-mayans-grand': { en: 'Mayan Golden Sun Wheel', de: 'Maya-Sonnenrad', fr: 'Roue solaire maya', es: 'Rueda solar maya' },
  'monument-trojans-small': { en: 'Trojan Marble Pillar', de: 'Trojanische Marmorsäule', fr: 'Pilier en marbre troyen', es: 'Pilar de mármol troyano' },
  'monument-trojans-medium': { en: 'Trojan Horse Monument', de: 'Trojanisches Pferd', fr: 'Cheval de Troie', es: 'Caballo de Troya' },
  'monument-trojans-grand': { en: 'Trojan Triumphal Arch', de: 'Trojanischer Triumphbogen', fr: 'Arc triomphal troyen', es: 'Arco triunfal troyano' },
  'monument-dark-small': { en: 'Dark Rune Totem', de: 'Dunkles Runentotem', fr: 'Totem runique sombre', es: 'Tótem rúnico oscuro' },
  'monument-dark-medium': { en: 'Dark Obsidian Spire', de: 'Dunkler Obsidian-Obelisk', fr: 'Flèche d’obsidienne', es: 'Aguja de obsidiana' },
  'monument-dark-grand': { en: 'Dark Shadow Gate', de: 'Dunkles Schattentor', fr: 'Porte des ombres', es: 'Puerta sombría' },
  'warmachine-romans': { en: 'Roman Catapult', de: 'Römisches Katapult', fr: 'Catapulte romaine', es: 'Catapulta romana' },
  'warmachine-vikings': { en: 'Viking Battering Ram', de: 'Wikinger-Rammbock', fr: 'Bélier viking', es: 'Ariete vikingo' },
  'warmachine-mayans': { en: 'Mayan Cannon', de: 'Maya-Kanone', fr: 'Canon maya', es: 'Cañón maya' },
  'warmachine-trojans': { en: 'Trojan Ballista', de: 'Trojanische Balliste', fr: 'Baliste troyenne', es: 'Balista troyana' },
  'warmachine-dark': { en: 'Dark Siege Engine', de: 'Dunkle Belagerungsmaschine', fr: 'Engin de siège sombre', es: 'Máquina de asedio oscura' },
  'specialist-donkey_cart': { en: 'Donkey Trade Cart', de: 'Eselskarren', fr: 'Charrette à âne', es: 'Carro de burro' },
  'specialist-shaman': { en: 'Dark Blight Shaman', de: 'Dunkler Schamane', fr: 'Chaman sombre', es: 'Chamán oscuro' },
};

const VARIANT_SUFFIX: Record<Locale, string> = {
  en: 'Var',
  de: 'Var.',
  fr: 'Var.',
  es: 'Var.',
};

/** Resolve BuildingType from an Explorer item id (or null if not a building). */
export function resolveExplorerBuildingType(id: string): BuildingType | null {
  const cleaned = id.toLowerCase().replace(/-v\d+$/, '');
  const dash = cleaned.indexOf('-');
  if (dash < 0) return null;
  const key = cleaned.slice(dash + 1);
  return BUILDING_KEY_TO_TYPE[key] ?? null;
}

/** Resolve PlayableNation from an Explorer item id (defaults to 'romans'). */
export function resolveExplorerNation(id: string): PlayableNation {
  const prefix = id.toLowerCase().split('-')[0];
  if (prefix === 'romans' || prefix === 'vikings' || prefix === 'mayans' || prefix === 'trojans' || prefix === 'dark') {
    return prefix;
  }
  return 'romans';
}

/** Return localized names across EN, DE, FR, and ES for any Asset Explorer model ID. */
export function getExplorerTranslations(id: string, fallbackLabel: string): ExplorerTranslationsMap {
  if (EXTRA_ITEM_TRANSLATIONS[id]) {
    return EXTRA_ITEM_TRANSLATIONS[id];
  }

  // Resources: resource-<key>
  if (id.startsWith('resource-')) {
    const key = id.slice('resource-'.length);
    const resType = RESOURCE_KEY_TO_TYPE[key];
    if (resType !== undefined) {
      return {
        en: tResourceName(resType, 'en'),
        de: tResourceName(resType, 'de'),
        fr: tResourceName(resType, 'fr'),
        es: tResourceName(resType, 'es'),
      };
    }
  }

  // Specialists: specialist-<key>
  if (id.startsWith('specialist-')) {
    const key = id.slice('specialist-'.length);
    if (UNIT_NAMES[key]) return UNIT_NAMES[key];
  }

  // Nation buildings & units: <nation>-<key> or <nation>-<key>-v2
  const variantMatch = id.match(/-v(\d+)$/);
  const variantNum = variantMatch ? Number(variantMatch[1]) : null;
  const stripped = id.replace(/-v\d+$/, '');
  const dash = stripped.indexOf('-');
  if (dash > 0) {
    const nationStr = stripped.slice(0, dash) as PlayableNation;
    const itemKey = stripped.slice(dash + 1);
    const nationPrefix = NATION_PREFIX[nationStr];

    if (nationPrefix && UNIT_NAMES[itemKey]) {
      const u = UNIT_NAMES[itemKey];
      return {
        en: `${nationPrefix.en} ${u.en}`,
        de: `${nationPrefix.de}: ${u.de}`,
        fr: `${u.fr} (${nationPrefix.fr})`,
        es: `${u.es} (${nationPrefix.es})`,
      };
    }

    const bType = BUILDING_KEY_TO_TYPE[itemKey];
    if (nationPrefix && bType !== undefined) {
      const suffix = (loc: Locale) => (variantNum ? ` (${VARIANT_SUFFIX[loc]} ${variantNum})` : '');
      if (nationStr === 'vikings' && itemKey === 'castle') {
        return {
          en: `Viking Great Hall${suffix('en')}`,
          de: `Wikinger-Langhalle${suffix('de')}`,
          fr: `Grande Halle viking${suffix('fr')}`,
          es: `Gran Salón vikingo${suffix('es')}`,
        };
      }
      return {
        en: `${nationPrefix.en} ${tBuildingName(bType, 'en')}${suffix('en')}`,
        de: `${nationPrefix.de}: ${tBuildingName(bType, 'de')}${suffix('de')}`,
        fr: `${tBuildingName(bType, 'fr')} (${nationPrefix.fr})${suffix('fr')}`,
        es: `${tBuildingName(bType, 'es')} (${nationPrefix.es})${suffix('es')}`,
      };
    }
  }

  return {
    en: fallbackLabel,
    de: fallbackLabel,
    fr: fallbackLabel,
    es: fallbackLabel,
  };
}
