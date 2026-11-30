/**
 * S4WN v2 — Pure Match Statistics & Timeline Tracker (Babylon-free)
 *
 * Tracks cumulative economy, military, exploration, and blight metrics plus a
 * bounded rolling timeline for the Settlers IV Post-Game Victory/Defeat Summary.
 */

export interface MatchTimelinePoint {
  gameTime: number;
  population: number;
  military: number;
  territoryTiles: number;
  stockpileTotal: number;
}

export interface MatchStatsData {
  buildingsConstructed: number;
  buildingsLost: number;
  enemyBuildingsDestroyed: number;
  unitsTrained: number;
  unitsLost: number;
  enemyUnitsDefeated: number;
  resourcesProduced: number;
  veinsDiscovered: number;
  tilesPurified: number;
  stoneRoadsBuilt: number;
  spellsCast: number;
  peakPopulation: number;
  peakMilitary: number;
  territoryPercent: number;
  timeline: MatchTimelinePoint[];
}

export class MatchStatsTracker {
  public static readonly MAX_TIMELINE_POINTS = 40;

  public buildingsConstructed = 0;
  public buildingsLost = 0;
  public enemyBuildingsDestroyed = 0;
  public unitsTrained = 0;
  public unitsLost = 0;
  public enemyUnitsDefeated = 0;
  public resourcesProduced = 0;
  public veinsDiscovered = 0;
  public tilesPurified = 0;
  public stoneRoadsBuilt = 0;
  public spellsCast = 0;
  public peakPopulation = 0;
  public peakMilitary = 0;
  public territoryPercent = 0;
  public timeline: MatchTimelinePoint[] = [];

  recordBuildingConstructed(count = 1): void {
    this.buildingsConstructed += Math.max(0, count);
  }

  recordBuildingLost(count = 1): void {
    this.buildingsLost += Math.max(0, count);
  }

  recordEnemyBuildingDestroyed(count = 1): void {
    this.enemyBuildingsDestroyed += Math.max(0, count);
  }

  recordUnitTrained(count = 1): void {
    this.unitsTrained += Math.max(0, count);
  }

  recordUnitLost(count = 1): void {
    this.unitsLost += Math.max(0, count);
  }

  recordEnemyUnitDefeated(count = 1): void {
    this.enemyUnitsDefeated += Math.max(0, count);
  }

  recordResourcesProduced(amount = 1): void {
    this.resourcesProduced += Math.max(0, amount);
  }

  recordVeinDiscovered(count = 1): void {
    this.veinsDiscovered += Math.max(0, count);
  }

  recordTilePurified(count = 1): void {
    this.tilesPurified += Math.max(0, count);
  }

  recordStoneRoadBuilt(count = 1): void {
    this.stoneRoadsBuilt += Math.max(0, count);
  }

  recordSpellCast(count = 1): void {
    this.spellsCast += Math.max(0, count);
  }

  /**
   * Sample a point along the match timeline and update peaks + territory percentage.
   * When points exceed MAX_TIMELINE_POINTS, decimates alternating interior points so
   * the full match duration (from t=0 to endgame) remains visible.
   */
  sampleTimeline(
    gameTime: number,
    population: number,
    military: number,
    territoryTiles: number,
    totalMapTiles: number,
    stockpileTotal: number,
  ): void {
    if (population > this.peakPopulation) this.peakPopulation = population;
    if (military > this.peakMilitary) this.peakMilitary = military;
    this.territoryPercent =
      totalMapTiles > 0 ? Math.min(100, Math.round((territoryTiles / totalMapTiles) * 1000) / 10) : 0;

    this.timeline.push({
      gameTime: Math.round(gameTime),
      population,
      military,
      territoryTiles,
      stockpileTotal,
    });

    if (this.timeline.length > MatchStatsTracker.MAX_TIMELINE_POINTS) {
      // Keep first point, every second interior point, and always the latest point
      const compacted: MatchTimelinePoint[] = [this.timeline[0]];
      const lastIdx = this.timeline.length - 1;
      for (let i = 1; i < lastIdx; i++) {
        if (i % 2 === 0 || compacted.length < MatchStatsTracker.MAX_TIMELINE_POINTS - 2) {
          compacted.push(this.timeline[i]);
        }
      }
      // Ensure we never exceed MAX_TIMELINE_POINTS - 1 before pushing the latest
      while (compacted.length >= MatchStatsTracker.MAX_TIMELINE_POINTS) {
        compacted.splice(1, 1);
      }
      compacted.push(this.timeline[lastIdx]);
      this.timeline = compacted;
    }
  }

  serialize(): MatchStatsData {
    return {
      buildingsConstructed: this.buildingsConstructed,
      buildingsLost: this.buildingsLost,
      enemyBuildingsDestroyed: this.enemyBuildingsDestroyed,
      unitsTrained: this.unitsTrained,
      unitsLost: this.unitsLost,
      enemyUnitsDefeated: this.enemyUnitsDefeated,
      resourcesProduced: this.resourcesProduced,
      veinsDiscovered: this.veinsDiscovered,
      tilesPurified: this.tilesPurified,
      stoneRoadsBuilt: this.stoneRoadsBuilt,
      spellsCast: this.spellsCast,
      peakPopulation: this.peakPopulation,
      peakMilitary: this.peakMilitary,
      territoryPercent: this.territoryPercent,
      timeline: this.timeline.map((p) => ({ ...p })),
    };
  }

  deserialize(data?: Partial<MatchStatsData>): void {
    this.buildingsConstructed = data?.buildingsConstructed ?? 0;
    this.buildingsLost = data?.buildingsLost ?? 0;
    this.enemyBuildingsDestroyed = data?.enemyBuildingsDestroyed ?? 0;
    this.unitsTrained = data?.unitsTrained ?? 0;
    this.unitsLost = data?.unitsLost ?? 0;
    this.enemyUnitsDefeated = data?.enemyUnitsDefeated ?? 0;
    this.resourcesProduced = data?.resourcesProduced ?? 0;
    this.veinsDiscovered = data?.veinsDiscovered ?? 0;
    this.tilesPurified = data?.tilesPurified ?? 0;
    this.stoneRoadsBuilt = data?.stoneRoadsBuilt ?? 0;
    this.spellsCast = data?.spellsCast ?? 0;
    this.peakPopulation = data?.peakPopulation ?? 0;
    this.peakMilitary = data?.peakMilitary ?? 0;
    this.territoryPercent = data?.territoryPercent ?? 0;
    this.timeline = Array.isArray(data?.timeline)
      ? data!.timeline.slice(0, MatchStatsTracker.MAX_TIMELINE_POINTS).map((p) => ({
          gameTime: Number(p.gameTime) || 0,
          population: Number(p.population) || 0,
          military: Number(p.military) || 0,
          territoryTiles: Number(p.territoryTiles) || 0,
          stockpileTotal: Number(p.stockpileTotal) || 0,
        }))
      : [];
  }
}
