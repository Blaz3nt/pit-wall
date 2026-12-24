import { History, SessionMode, SessionRecord, SessionResult } from '../app-settings';

// Saved sessions are capped, so storage stays small on phones; the oldest go first.
export const MAX_SESSIONS = 200;

export function createSessionId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Adds a session, or replaces the saved one with the same ID (a session may be
// saved before it finished, and again once it has).
export function saveSession(history: History, record: SessionRecord): History {
  const sessions = history.sessions.filter(s => s.id != record.id);
  sessions.push(record);
  sessions.sort((a, b) => a.date - b.date);
  return Object.assign(new History(), history, {
    sessions: sessions.slice(Math.max(0, sessions.length - MAX_SESSIONS))
  });
}

export function removeSession(history: History, id: string): History {
  return Object.assign(new History(), history, {
    sessions: history.sessions.filter(s => s.id != id)
  });
}

export function findSession(history: History, id: string): SessionRecord {
  if (id == 'latest') {
    return history.sessions[history.sessions.length - 1];
  }
  return history.sessions.find(s => s.id == id);
}

// The most recent completed qualifying, preferring one on the given track.
export function findQualifying(history: History, track?: string): SessionRecord {
  const sessions = history.sessions.filter(s => s.mode == 'qualifying' && s.results.some(r => r.laps > 0));
  const sameTrack = track ? sessions.filter(s => s.track == track) : [];
  const candidates = sameTrack.length ? sameTrack : sessions;
  return candidates[candidates.length - 1];
}

// Lap times in milliseconds, first lap first.
export function getLapTimes(result: SessionResult): number[] {
  const laps = [];
  for (let i = 1; i < result.times.length; ++i) {
    laps.push(result.times[i][0] - result.times[i - 1][0]);
  }
  return laps;
}

// A lap whose time was deleted, e.g. a car pushed past the line by hand. It
// still counts as a lap, but its time doesn't count for bests or records.
export function isDeletedLap(result: SessionResult, lap: number) {
  return !!result.deleted?.includes(lap);
}

// The best lap and best sectors from the laps whose times still count, in the
// same form as SessionResult.best.
export function getBestTimes(result: SessionResult): number[] {
  const laps = getLapTimes(result);
  const sectors = getSectorTimes(result);
  const best: number[] = [];
  laps.forEach((time, i) => {
    if (isDeletedLap(result, i + 1)) {
      return;
    }
    best[0] = Math.min(time, best[0] ?? Infinity);
    sectors[i].forEach((t, k) => {
      if (t != null && t > 0) {
        best[k + 1] = Math.min(t, best[k + 1] ?? Infinity);
      }
    });
  });
  return Array.from({length: Math.max(best.length, result.best.length)}, (_, k) => best[k]);
}

// Sector times per lap; empty rows when no sector sensors were used.
export function getSectorTimes(result: SessionResult): number[][] {
  const sectors = [];
  for (let i = 1; i < result.times.length; ++i) {
    const row = result.times[i - 1];
    const next = result.times[i];
    const lap = [];
    if (row.length > 1) {
      for (let k = 1; k < row.length; ++k) {
        lap.push(row[k] !== undefined && row[k - 1] !== undefined ? row[k] - row[k - 1] : null);
      }
      lap.push(row[row.length - 1] !== undefined ? next[0] - row[row.length - 1] : null);
    }
    sectors.push(lap);
  }
  return sectors;
}

function median(values: number[]) {
  if (!values.length) {
    return undefined;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface LapStats {
  laps: number;
  best?: number;
  average?: number;  // all laps
  median?: number;
  clean: number;  // laps without a pit stop or an off
  cleanAverage?: number;
  consistency?: number;  // standard deviation of clean laps
  theoretical?: number;  // sum of best sectors
  bestSectors: number[];
  top: {lap: number, time: number}[];  // fastest five laps, lap numbers from 1
}

// A lap counts as clean if the car didn't stop in the pit lane and wasn't much
// slower than its usual pace, i.e. probably no crash or de-slot. `pits` holds
// the laps completed when the car entered the pit lane, so a stop entered with
// n laps done happens on lap n + 1; a slow out-lap is caught by its time.
export const OFF_FACTOR = 1.3;

export function isCleanLap(time: number, lap: number, result: SessionResult, typical: number) {
  return !result.pits.includes(lap - 1) && time <= typical * OFF_FACTOR;
}

export function getLapStats(result: SessionResult): LapStats {
  const all = getLapTimes(result);
  // deleted lap times still count as laps, but not as times
  const timed = all.map((time, i) => ({lap: i + 1, time})).filter(t => !isDeletedLap(result, t.lap));
  const laps = timed.map(t => t.time);
  const typical = median(laps);
  const clean = timed.filter(t => isCleanLap(t.time, t.lap, result, typical)).map(t => t.time);
  const stats: LapStats = {
    laps: all.length,
    clean: clean.length,
    bestSectors: [],
    top: [...timed].sort((a, b) => a.time - b.time).slice(0, 5)
  };
  if (laps.length) {
    stats.best = Math.min(...laps);
    stats.average = laps.reduce((a, b) => a + b, 0) / laps.length;
    stats.median = typical;
  }
  if (clean.length) {
    const mean = clean.reduce((a, b) => a + b, 0) / clean.length;
    stats.cleanAverage = mean;
    if (clean.length >= 2) {
      const variance = clean.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (clean.length - 1);
      stats.consistency = Math.sqrt(variance);
    }
  }
  const sectors = getSectorTimes(result).filter((_, i) => !isDeletedLap(result, i + 1));
  const n = Math.max(0, ...sectors.map(s => s.length));
  for (let k = 0; k < n; ++k) {
    const values = sectors.map(s => s[k]).filter(v => v != null && v > 0);
    stats.bestSectors.push(values.length ? Math.min(...values) : undefined);
  }
  if (n && stats.bestSectors.every(v => v !== undefined)) {
    stats.theoretical = stats.bestSectors.reduce((a, b) => a + b, 0);
  }
  return stats;
}

// Race position of each car as it crossed the line on each lap: index 0 is the
// starting grid (if known), index n the order cars completed lap n in.
export function getPositionsByLap(record: SessionRecord): Map<number, (number | null)[]> {
  const positions = new Map<number, (number | null)[]>();
  const maxLaps = Math.max(0, ...record.results.map(r => r.times.length - 1));
  for (const r of record.results) {
    positions.set(r.id, [r.grid !== undefined ? r.grid + 1 : null]);
  }
  for (let lap = 1; lap <= maxLaps; ++lap) {
    const crossed = record.results
      .filter(r => r.times.length > lap)
      .sort((a, b) => a.times[lap][0] - b.times[lap][0]);
    for (const r of record.results) {
      const index = crossed.indexOf(r);
      positions.get(r.id).push(index >= 0 ? index + 1 : null);
    }
  }
  return positions;
}

// Time behind the leader at the line on each lap, in milliseconds.
export function getGapsByLap(record: SessionRecord): Map<number, (number | null)[]> {
  const gaps = new Map<number, (number | null)[]>();
  const maxLaps = Math.max(0, ...record.results.map(r => r.times.length - 1));
  for (const r of record.results) {
    gaps.set(r.id, [0]);
  }
  for (let lap = 1; lap <= maxLaps; ++lap) {
    const leader = Math.min(...record.results.filter(r => r.times.length > lap).map(r => r.times[lap][0]));
    for (const r of record.results) {
      gaps.get(r.id).push(r.times.length > lap ? r.times[lap][0] - leader : null);
    }
  }
  return gaps;
}

// Total race time from the first crossing of the line, for the classification.
export function getRaceTime(result: SessionResult): number {
  const n = result.times.length;
  return n >= 2 ? result.times[n - 1][0] - result.times[0][0] : undefined;
}

export function getModeName(mode: SessionMode) {
  switch (mode) {
    case 'practice': return 'Free Practice';
    case 'qualifying': return 'Qualifying';
    default: return 'Race';
  }
}
