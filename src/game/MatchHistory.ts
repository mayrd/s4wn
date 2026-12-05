/**
 * S4WN v2 — Persistent Match History Log (Babylon-free)
 *
 * Records completed matches (victories & defeats) to localStorage (capped at 12)
 * and provides summary statistics for the Main Menu Match History drawer.
 */

const STORAGE_KEY = 's4wn_match_history';
export const MAX_MATCH_HISTORY = 12;

export interface MatchHistoryEntry {
  id: string;
  timestamp: number;
  outcome: 'victory' | 'defeat';
  nation: string;
  victoryMode: string;
  campaignMissionId: string | null;
  durationSec: number;
  peakPopulation: number;
  enemyUnitsDefeated: number;
}

export interface MatchHistorySummary {
  total: number;
  wins: number;
  losses: number;
  winRate: number;
}

export function loadMatchHistory(): MatchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_MATCH_HISTORY);
  } catch {
    return [];
  }
}

export function recordMatchHistory(
  entry: Omit<MatchHistoryEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: number },
): MatchHistoryEntry[] {
  const full: MatchHistoryEntry = {
    ...entry,
    id: entry.id ?? `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp ?? Date.now(),
  };
  const next = [full, ...loadMatchHistory()].slice(0, MAX_MATCH_HISTORY);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota / private mode errors
  }
  return next;
}

export function clearMatchHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function summarizeMatchHistory(entries: readonly MatchHistoryEntry[]): MatchHistorySummary {
  const total = entries.length;
  const wins = entries.filter((e) => e.outcome === 'victory').length;
  const losses = total - wins;
  const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;
  return { total, wins, losses, winRate };
}
