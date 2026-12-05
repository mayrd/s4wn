/**
 * S4WN v2 — Settlement Overview Building Status Filters (Babylon-free)
 *
 * Pure filter and issue-counting helpers for the EconomyPanel Overview tab.
 */

import { BuildingHealthStatus } from './BuildCapabilities';
import { BuildingType } from '../economy/types';

export type OverviewFilterId = 'all' | 'issues' | 'working' | 'paused';

const ISSUE_STATUSES = new Set<BuildingHealthStatus>([
  'no_inputs',
  'no_worker',
  'no_tool',
  'no_garrison',
  'full',
]);

/** Returns true when a building status indicates a stall or actionable issue. */
export function isIssueStatus(status: BuildingHealthStatus): boolean {
  return ISSUE_STATUSES.has(status);
}

/** Count how many buildings currently have an actionable stall/issue status. */
export function countBuildingIssues(
  entries: readonly { status: BuildingHealthStatus }[],
): number {
  let count = 0;
  for (const e of entries) {
    if (isIssueStatus(e.status)) count++;
  }
  return count;
}

/** Tally owned settlement buildings by BuildingType for BuildPanel count badges. */
export function countBuildingsByKind(
  entries: readonly { kind: BuildingType }[],
): Partial<Record<BuildingType, number>> {
  const counts: Partial<Record<BuildingType, number>> = {};
  for (const e of entries) {
    counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  }
  return counts;
}

/** Filter settlement building overview entries by status category. */
export function filterBuildingOverview<T extends { status: BuildingHealthStatus }>(
  entries: readonly T[],
  filter: OverviewFilterId,
): T[] {
  if (filter === 'all') return [...entries];
  if (filter === 'issues') return entries.filter((e) => isIssueStatus(e.status));
  if (filter === 'working') {
    return entries.filter((e) => e.status === 'working' || e.status === 'building' || e.status === 'target_met');
  }
  return entries.filter((e) => e.status === 'paused');
}
