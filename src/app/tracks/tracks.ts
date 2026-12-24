import { History, SessionMode, Track, TrackRecord, Tracks } from '../app-settings';
import { getLapStats } from '../history/history';

export function createTrackId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function getCurrentTrack(tracks: Tracks): Track {
  return tracks.tracks.find(t => t.id == tracks.current);
}

export function addTrack(tracks: Tracks, name: string): Tracks {
  const track = {id: createTrackId(), name: name.trim()};
  return Object.assign(new Tracks(), tracks, {
    current: track.id,  // a new track is the one being set up
    tracks: [...tracks.tracks, track]
  });
}

export function updateTrack(tracks: Tracks, id: string, changes: Partial<Track>): Tracks {
  return Object.assign(new Tracks(), tracks, {
    tracks: tracks.tracks.map(t => t.id == id ? Object.assign({}, t, changes) : t)
  });
}

export function removeTrack(tracks: Tracks, id: string): Tracks {
  return Object.assign(new Tracks(), tracks, {
    current: tracks.current == id ? undefined : tracks.current,
    tracks: tracks.tracks.filter(t => t.id != id)
  });
}

// The fastest lap on a track for a session type: practice, qualifying or race.
// Records from before per-type records were kept count for their own type.
export function getModeRecord(track: Track, mode: string): TrackRecord {
  const record = track?.records?.[mode];
  const overall = track?.record?.mode == mode ? track.record : undefined;
  if (record && overall) {
    return overall.time < record.time ? overall : record;
  }
  return record || overall;
}

// Saves a lap as the track's record and/or as the record for its session type.
// Returns the updated tracks, or null if the lap beats neither.
export function setTrackRecord(tracks: Tracks, id: string, record: TrackRecord): Tracks {
  const track = tracks.tracks.find(t => t.id == id);
  if (!track) {
    return null;
  }
  const changes: Partial<Track> = {};
  if (!track.record || record.time < track.record.time) {
    changes.record = record;
  }
  const modeRecord = getModeRecord(track, record.mode);
  if (!modeRecord || record.time < modeRecord.time) {
    changes.records = Object.assign({}, track.records, {[record.mode]: record});
  }
  return Object.keys(changes).length ? updateTrack(tracks, id, changes) : null;
}

// The fastest lap of each session type on a track among the saved sessions,
// counting only driven cars and lap times that weren't deleted.
export function getHistoryRecords(history: History, trackId: string): {[mode: string]: TrackRecord} {
  const records: {[mode: string]: TrackRecord} = {};
  for (const session of history.sessions.filter(s => s.track == trackId)) {
    for (const r of session.results.filter(r => r.id < 6)) {
      const best = getLapStats(r).best;
      if (best && (!records[session.mode] || best < records[session.mode].time)) {
        records[session.mode] = {time: best, name: r.name, car: r.id, date: session.date, mode: session.mode};
      }
    }
  }
  return records;
}

function isLap(record: TrackRecord, time: number, car: number) {
  return !!record && record.time == time && record.car == car;
}

// After a lap time was deleted: if it was the track record, or the record for
// its session type, the next fastest saved lap takes its place. Records set in
// sessions that are no longer saved can't be recovered. Returns the updated
// tracks, or null if the lap held no record.
export function removeRecordLap(tracks: Tracks, history: History, trackId: string, mode: SessionMode, time: number, car: number): Tracks {
  const track = tracks.tracks.find(t => t.id == trackId);
  if (!track) {
    return null;
  }
  const saved = getHistoryRecords(history, trackId);
  const changes: Partial<Track> = {};
  if (isLap(getModeRecord(track, mode), time, car)) {
    changes.records = Object.assign({}, track.records, {[mode]: saved[mode]});
  }
  if (isLap(track.record, time, car)) {
    const candidates = [...Object.values(changes.records || track.records || {}), ...Object.values(saved)].filter(r => !!r);
    changes.record = candidates.reduce((a, b) => !a || b.time < a.time ? b : a, undefined);
  }
  if (!Object.keys(changes).length) {
    return null;
  }
  return updateTrack(tracks, trackId, changes);
}
