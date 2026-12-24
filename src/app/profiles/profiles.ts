import { Championships, History, SessionMode, Tracks } from '../app-settings';
import { getStandings } from '../championship/championship';
import { getLapStats } from '../history/history';

export interface TrackBest {
  track: string;
  trackName: string;
  mode: SessionMode;  // the type of session it was set in
  time: number;  // personal best lap, in any session on this track
  date: number;
  sessionId: string;
  sessions: number;  // sessions driven on this track
  bestSectors: number[];  // best of each sector over all those sessions
  ideal?: number;  // best sectors combined
  record?: number;  // the track's record
  recordHolder?: string;
  isRecord: boolean;  // this driver holds it
}

export interface FormEntry {
  sessionId: string;
  position: number;  // 1-based
  date: number;
  trackName?: string;
}

export interface Rival {
  key: string;
  name: string;
  color?: string;
  ahead: number;  // races finished ahead of this rival
  behind: number;
}

export interface Profile {
  key: string;
  name: string;
  color?: string;
  code?: string;
  car?: number;  // most used car, 0-based
  sessions: number;
  races: number;
  wins: number;
  podiums: number;
  poles: number;
  fastestLaps: number;  // fastest lap of a race
  laps: number;
  avgFinish?: number;
  bestFinish?: number;
  titles: {name: string, date: number}[];
  recordsHeld: number;  // tracks where this driver holds the outright record
  form: FormEntry[];  // last five races, most recent first
  tracks: TrackBest[];  // personal best on each track
  rivals: Rival[];
  firstSeen: number;
  lastSeen: number;
}

export function profileKey(name: string) {
  return (name || '').trim().toLowerCase();
}

// Profiles for every named driver in the session history. Unnamed cars
// ("Driver 1") aren't people, so they don't get one.
export function getProfiles(history: History, tracks: Tracks, championships: Championships): Profile[] {
  const profiles = new Map<string, Profile>();
  const carCounts = new Map<string, number[]>();
  const bests = new Map<string, Map<string, TrackBest & {sectorLists: number[][]}>>();
  const rivals = new Map<string, Map<string, Rival>>();

  const get = (name: string, color?: string, code?: string) => {
    const key = profileKey(name);
    let p = profiles.get(key);
    if (!p) {
      p = {
        key, name: name.trim(), sessions: 0, races: 0, wins: 0, podiums: 0, poles: 0, fastestLaps: 0, laps: 0,
        titles: [], recordsHeld: 0, form: [], tracks: [], rivals: [], firstSeen: Infinity, lastSeen: 0
      };
      profiles.set(key, p);
      carCounts.set(key, []);
      bests.set(key, new Map());
      rivals.set(key, new Map());
    }
    // the latest name spelling, colour and code win
    p.name = name.trim();
    p.color = color || p.color;
    p.code = code || p.code;
    return p;
  };

  const finishes = new Map<string, number[]>();

  for (const session of history.sessions) {
    const results = session.results.filter(r => r.id < 6 && r.name && r.laps > 0);
    const stats = new Map(results.map(r => [r, getLapStats(r)]));
    const fastest = Math.min(...results.map(r => stats.get(r).best || Infinity));
    for (const r of results) {
      const p = get(r.name, r.color, r.code);
      const s = stats.get(r);
      p.sessions += 1;
      p.laps += r.laps;
      p.firstSeen = Math.min(p.firstSeen, session.date);
      p.lastSeen = Math.max(p.lastSeen, session.date);
      const counts = carCounts.get(p.key);
      counts[r.id] = (counts[r.id] || 0) + 1;
      if (session.complete && session.mode == 'race') {
        const position = session.results.indexOf(r) + 1;
        p.races += 1;
        p.wins += position == 1 ? 1 : 0;
        p.podiums += position <= 3 ? 1 : 0;
        p.fastestLaps += s.best && s.best == fastest ? 1 : 0;
        const list = finishes.get(p.key) || [];
        list.push(position);
        finishes.set(p.key, list);
        p.form.unshift({sessionId: session.id, position, date: session.date, trackName: session.trackName});
        // head to head against every other named driver in the race
        for (const other of results) {
          if (other === r || profileKey(other.name) == p.key) {
            continue;
          }
          const okey = profileKey(other.name);
          const map = rivals.get(p.key);
          const rival = map.get(okey) || {key: okey, name: other.name, color: other.color, ahead: 0, behind: 0};
          rival.name = other.name;
          rival.color = other.color || rival.color;
          if (session.results.indexOf(other) > session.results.indexOf(r)) {
            rival.ahead += 1;
          } else {
            rival.behind += 1;
          }
          map.set(okey, rival);
        }
      }
      if (session.complete && session.mode == 'qualifying' && session.results.indexOf(r) == 0 && s.best) {
        p.poles += 1;
      }
      // personal best per track, whatever the session type
      if (session.track && s.best) {
        const id = session.track;
        const map = bests.get(p.key);
        let b = map.get(id);
        if (!b) {
          b = {
            track: session.track, trackName: session.trackName, mode: session.mode, time: s.best,
            date: session.date, sessionId: session.id, sessions: 0, bestSectors: [], isRecord: false, sectorLists: []
          };
          map.set(id, b);
        }
        b.sessions += 1;
        b.trackName = session.trackName || b.trackName;
        if (s.best < b.time) {
          b.time = s.best;
          b.date = session.date;
          b.sessionId = session.id;
          b.mode = session.mode;
        }
        b.sectorLists.push(s.bestSectors);
      }
    }
  }

  for (const p of profiles.values()) {
    const counts = carCounts.get(p.key);
    let car = -1;
    counts.forEach((n, i) => {
      if (n && (car < 0 || n > counts[car])) {
        car = i;
      }
    });
    p.car = car >= 0 ? car : undefined;
    const list = finishes.get(p.key) || [];
    if (list.length) {
      p.avgFinish = list.reduce((a, b) => a + b, 0) / list.length;
      p.bestFinish = Math.min(...list);
    }
    p.form = p.form.slice(0, 5);
    p.rivals = Array.from(rivals.get(p.key).values()).sort((a, b) => (b.ahead + b.behind) - (a.ahead + a.behind));
    p.tracks = [];
    for (const b of bests.get(p.key).values()) {
      const n = Math.max(0, ...b.sectorLists.map(l => l.length));
      b.bestSectors = [];
      for (let k = 0; k < n; ++k) {
        const values = b.sectorLists.map(l => l[k]).filter(v => v);
        b.bestSectors.push(values.length ? Math.min(...values) : undefined);
      }
      if (n && b.bestSectors.every(v => v)) {
        b.ideal = b.bestSectors.reduce((x, y) => x + y, 0);
      }
      delete (b as any).sectorLists;
      const track = tracks.tracks.find(t => t.id == b.track);
      const record = track?.record;
      if (track) {
        b.trackName = track.name;
      }
      if (record) {
        b.record = record.time;
        b.recordHolder = record.name;
        b.isRecord = profileKey(record.name) == p.key && record.time <= b.time;
      }
      p.tracks.push(b);
    }
    p.tracks.sort((a, b) => (a.trackName || '').localeCompare(b.trackName || ''));
    p.recordsHeld = tracks.tracks.filter(t => t.record && profileKey(t.record.name) == p.key).length;
  }

  // championship titles: the leader of every ended championship
  for (const c of championships.championships) {
    if (!c.ended) {
      continue;
    }
    const champion = getStandings(c)[0];
    // a champion from before sessions were saved still gets a profile for the title
    const p = champion?.name ? get(champion.name) : undefined;
    if (p) {
      p.firstSeen = Math.min(p.firstSeen, c.created || c.ended);
      p.lastSeen = Math.max(p.lastSeen, c.ended);
      p.titles.push({name: c.name, date: c.ended});
    }
  }

  return Array.from(profiles.values()).sort((a, b) => {
    return (b.titles.length - a.titles.length) || (b.wins - a.wins) || (b.podiums - a.podiums) ||
      (b.sessions - a.sessions) || a.name.localeCompare(b.name);
  });
}

// Renames a driver in every saved session; renaming to someone who already
// has a profile merges the two. With no name, the driver's laps stay in the
// sessions but no longer belong to anyone, which removes the profile.
export function renameProfile(history: History, key: string, name?: string): History {
  name = (name || '').trim() || undefined;
  return Object.assign(new History(), history, {
    sessions: history.sessions.map(session => {
      if (!session.results.some(r => profileKey(r.name) == key)) {
        return session;
      }
      return Object.assign({}, session, {
        results: session.results.map(r => profileKey(r.name) == key ? Object.assign({}, r, {name, code: name ? r.code : undefined}) : r)
      });
    })
  });
}
