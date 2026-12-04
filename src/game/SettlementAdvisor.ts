/**
 * S4WN v2 — Settlement Bottleneck Advisor (Babylon-free)
 *
 * Detects the single most urgent actionable economy or workforce bottleneck
 * and returns a prioritized tip ID for the EconomyPanel Overview banner.
 */

export type AdvisorTipId =
  | 'no_carriers'
  | 'housing_full'
  | 'no_tools'
  | 'stalled_buildings'
  | 'no_weapons'
  | 'healthy';

export interface AdvisorContext {
  freeSettlers: number;
  population: number;
  housingCap: number;
  tools: number;
  weapons: number;
  stalledCount: number;
  hasBarracks: boolean;
}

export interface AdvisorResult {
  id: AdvisorTipId;
  severity: 'ok' | 'warn' | 'danger';
}

/**
 * Evaluate the most urgent settlement bottleneck in priority order:
 *   no_carriers > housing_full > no_tools > stalled_buildings > no_weapons > healthy
 */
export function evaluateSettlementAdvisor(ctx: AdvisorContext): AdvisorResult {
  if (ctx.freeSettlers <= 0) {
    return { id: 'no_carriers', severity: 'danger' };
  }
  if (ctx.housingCap > 0 && ctx.population >= ctx.housingCap) {
    return { id: 'housing_full', severity: 'warn' };
  }
  if (ctx.tools <= 0 && ctx.stalledCount > 0) {
    return { id: 'no_tools', severity: 'warn' };
  }
  if (ctx.stalledCount > 0) {
    return { id: 'stalled_buildings', severity: 'warn' };
  }
  if (ctx.hasBarracks && ctx.weapons <= 0) {
    return { id: 'no_weapons', severity: 'warn' };
  }
  return { id: 'healthy', severity: 'ok' };
}
