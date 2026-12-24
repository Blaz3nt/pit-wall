import { Injectable, isDevMode } from '@angular/core';

import { SettingsService } from './services/settings.service';

import { Observable } from 'rxjs';

import { map } from 'rxjs/operators';

const DRIVERS = isDevMode() ? [
  {name: 'Max', code: 'MAX', color: '#3670c6'},
  {name: 'Fernando', code: 'FER', color: '#358c75'},
  {name: 'Lewis', code: 'LEW', color: '#6cd3bf'},
  {name: 'Charles', code: 'CHA', color: '#f91537'},
  {name: 'Lando', code: 'LAN', color: '#f58020'},
  {name: 'Nico', code: 'NIC', color: '#b6babd'},
  {name: 'Ghost', code: 'GHO', color: '#606060'},
  {name: 'Pace Car', code: 'PAC', color: '#d4af37'}
] : [
  {color: '#ff0000'},
  {color: '#00ff00'},
  {color: '#0000ff'},
  {color: '#ffff00'},
  {color: '#ff00ff'},
  {color: '#00ffff'},
  {color: '#ffffff'},
  {color: '#cccccc'}
];

const NOTIFICATIONS = {
  bestlap: true,
  bests1: false,
  bests2: false,
  bests3: false,
  falsestart: true,
  finallap: true,
  finished: true,
  finished1st: true,
  finished2nd: true,
  finished3rd: true,
  fivelaps: true,
  fuel0: true,
  fuel1: true,
  fuel2: true,
  greenflag: true,
  newleader: true,
  oneminute: true,
  personalbest: true,
  pitenter: false,
  pitexit: false,
  timeout: true,
  trackrecord: true,
  yellowflag: true
};

function defaultBackendFilter(): string {
  const navigator: any = window.navigator;
  // FIXME: Assume app environment supports neither, otherwise check platform
  // TODO: change to array?
  if (navigator.bluetooth && navigator.serial) {
    return 'web-bluetooth';
  } else {
    return '';
  }
}

export class Connection {
  type?: string;
  name?: string;
  address?: string;
  connectionTimeout = 3000;
  requestTimeout = 2000;
  minReconnectDelay = 3000;
  maxReconnectDelay = 8000;
  backendFilter = defaultBackendFilter();
  demoControlUnit = isDevMode();
}

export class Options {
  cumode = true;
  debug = isDevMode();
  fixedorder = false;
  language = '';
  speech = true;
  sectors = false;
  pitwall = false;  // pit wall columns: live delta and fuel strategy
  voice = '';
  rate = 1000;
  pitch = 1000;
}

export interface Notification {
  enabled: boolean;
  message?: string;
}

export interface Driver {
  name?: string;
  code?: string;
  color: string;
}

export class RaceOptions {
  constructor(public mode: 'practice' | 'qualifying' | 'race') {
    switch (mode) {
    case 'practice':
      this.laps = 0;
      this.time = 0;
      this.auto = true;
      this.pace = true;
      break;
    case 'qualifying':
      this.laps = 0;
      this.time = 3 * 60 * 1000;
      break;
    case 'race':
      this.laps = 30;
      this.time = 0;
      break;
    }
  }
  laps: number;
  time: number;
  pause = false;
  slotmode = false;
  stopfin = false;
  drivers?: number;
  cars?: number[];  // the cars (0-5) taking part, if not all; the others can't drive
  auto = false;
  pace = false;
  minLapTime = 500;  // FIXME: Configurable?
  // race only: starting grid from the most recent qualifying ('' for none)
  grid: '' | 'qualifying' | 'reverse' = '';
}

export interface ChampionshipResult {
  id: number;  // car/controller ID (0-7)
  name?: string;  // driver name at time of the round
  position: number;  // 0-based finishing position
  laps: number;
  time: number;
  bestlap?: number;
  fastest?: boolean;  // set fastest lap of the round
}

export interface ChampionshipRound {
  date: number;  // epoch milliseconds
  laps: number;  // race setting, 0 for time races
  time: number;  // race setting, 0 for lap races
  track?: string;  // track ID, if a track was selected
  trackName?: string;  // track name at the time of the round
  results: ChampionshipResult[];
}

export class Championship {
  id: string;
  name: string;
  created: number;  // epoch milliseconds
  points = [25, 18, 15, 12, 10, 8, 6, 4];
  fastestLap = 0;  // bonus points for fastest lap
  rounds: ChampionshipRound[] = [];
  ended?: number;  // epoch milliseconds; an ended championship takes no more rounds
}

export class Championships {
  current?: string;  // ID of the championship races are added to
  championships: Championship[] = [];
}

// The Control Unit can't report a car's speed, brake or fuel tank settings, so
// the app remembers the values it last sent (null: never set from this app).
export interface CarTuning {
  speed: number;
  brake: number;
  fuel: number;
}

export class Tuning {
  cars: CarTuning[] = [];
  updated?: number;  // epoch milliseconds of the last value sent
}

export interface TrackRecord {
  time: number;  // lap time in milliseconds
  name?: string;  // driver name
  car: number;  // car/controller ID (0-7)
  date: number;  // epoch milliseconds
  mode: 'practice' | 'qualifying' | 'race';
}

export interface Track {
  id: string;
  name: string;
  record?: TrackRecord;  // fastest lap in any session
  records?: {[mode: string]: TrackRecord};  // fastest lap per session type
  minLapTime?: number;  // milliseconds; quicker laps (a car pushed past the line by hand) don't count
}

export class Tracks {
  current?: string;  // ID of the track currently set up
  tracks: Track[] = [];
}

export type SessionMode = 'practice' | 'qualifying' | 'race';

// One car's result in a saved session. Times are Control Unit timestamps in
// milliseconds, so they can be compared between cars of the same session.
export interface SessionResult {
  id: number;  // car/controller ID (0-7)
  name?: string;  // driver name at the time of the session
  code?: string;
  color?: string;
  position: number;  // 0-based classification
  grid?: number;  // 0-based starting position, races only
  laps: number;
  times: number[][];  // per lap: finish line time, then sector times
  best: number[];  // best lap, then best sectors
  pits: number[];  // laps on which the car entered the pit lane
  pitTimes?: number[];  // milliseconds spent in the pit lane, per completed stop
  fuel: number[];  // fuel level (0-15) at the end of each lap, if known
  finished?: boolean;
  deleted?: number[];  // laps (from 1) whose times were deleted: they still count as laps, not as times
}

export interface SessionRecord {
  id: string;
  date: number;  // epoch milliseconds
  mode: SessionMode;
  complete: boolean;  // false if saved before the session finished
  laps: number;  // session setting, 0 for none
  time: number;  // session setting, 0 for none
  track?: string;
  trackName?: string;
  fuelMode?: 'off' | 'normal' | 'real';  // Control Unit fuel mode, if known
  results: SessionResult[];
}

export class History {
  sessions: SessionRecord[] = [];  // oldest first
}

@Injectable({
  providedIn: 'root'
})
export class AppSettings {

  constructor(private settings: SettingsService) {}

  clear() {
    return this.settings.clear();
  }

  getChampionships(): Observable<Championships> {
    return this.settings.observe('championships').pipe(
      map(value => {
        const result = Object.assign(new Championships(), value);
        result.championships = result.championships.map(c => Object.assign(new Championship(), c));
        return result;
      })
    );
  }

  setChampionships(value: Championships) {
    return this.settings.set('championships', value);
  }

  getHistory(): Observable<History> {
    return this.settings.observe('history').pipe(
      map(value => Object.assign(new History(), value))
    );
  }

  setHistory(value: History) {
    return this.settings.set('history', value);
  }

  getTuning(): Observable<Tuning> {
    return this.settings.observe('tuning').pipe(
      map(value => Object.assign(new Tuning(), value))
    );
  }

  setTuning(value: Tuning) {
    return this.settings.set('tuning', value);
  }

  getTracks(): Observable<Tracks> {
    return this.settings.observe('tracks').pipe(
      map(value => Object.assign(new Tracks(), value))
    );
  }

  setTracks(value: Tracks) {
    return this.settings.set('tracks', value);
  }

  getConnection(): Observable<Connection> {
    return this.settings.observe('connection').pipe(
      map(value => Object.assign(new Connection(), value))
    );
  }

  setConnection(value: Connection) {
    return this.settings.set('connection', value);
  }

  getDrivers(): Observable<Array<Driver>> {
    return this.settings.observe('drivers').pipe(
      map(value => {
        const result = new Array<Driver>(8);
        for (let i = 0; i != result.length; ++i) {
          result[i] = Object.assign({}, DRIVERS[i], value ? value[i] : null);
        }
        return result;
      })
    );
  }

  setDrivers(value: Array<Driver>) {
    return this.settings.set('drivers', value);
  }

  getNotifications(): Observable<{[key: string]: Notification}> {
    return this.settings.observe('notifications').pipe(
      map(value => {
        const result = {};
        for (let key of Object.keys(NOTIFICATIONS)) {
          result[key] = Object.assign({enabled: NOTIFICATIONS[key]}, value ? value[key] : null);
        }
        return result;
      })
    );
  }

  setNotifications(value: {[key: string]: Notification}) {
    return this.settings.set('notifications', value);
  } 

  getOptions(): Observable<Options> {
    return this.settings.observe('options').pipe(
      map(value => Object.assign(new Options(), value))
    );
  }

  setOptions(value: Options) {
    return this.settings.set('options', value);
  }

  getQualifyingSettings(): Observable<RaceOptions> {
    return this.settings.observe('qualifying').pipe(
      map(value => Object.assign(new RaceOptions('qualifying'), value))
    );
  }

  setQualifyingSettings(value: RaceOptions) {
    return this.settings.set('qualifying', value);
  }

  getRaceSettings(): Observable<RaceOptions> {
    return this.settings.observe('race').pipe(
      map(value => Object.assign(new RaceOptions('race'), value))
    );
  }

  setRaceSettings(value: RaceOptions) {
    return this.settings.set('race', value);
  }
}
