import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { PopoverController, MenuController, AlertController, ModalController } from '@ionic/angular';

import { TranslateService } from '@ngx-translate/core';

import { Observable, Subscription, combineLatest, firstValueFrom, from, of, merge } from 'rxjs';
import { debounceTime, distinctUntilChanged, filter, map, mergeMap, pairwise, share, shareReplay, skipWhile, startWith, switchMap, take, tap, withLatestFrom } from 'rxjs/operators';

import { AppSettings, Driver, Options, RaceOptions, SessionRecord, Track, TrackRecord } from '../app-settings';
import { ControlUnit, ControlUnitMode, decodeMode } from '../carrera';
import { addChampionship, addRound, createRound, getCurrentChampionship } from '../championship/championship';
import { createSessionId, findQualifying, getBestTimes, saveSession } from '../history/history';
import { getCurrentTrack, getModeRecord, setTrackRecord } from '../tracks/tracks';
import { AppService, ControlUnitService, LoggingService, ProtocolLogService, SpeechService, I18nAlertService, I18nToastService } from '../services';

import { LeaderboardItem } from './leaderboard';
import { FuelState, getDelta, getRemainingLaps, updateFuel } from './pitwall';
import { DriversPage, getDriverCode } from '../drivers';
import { RmsMenu } from './rms.menu';
import { Session } from './session';

export interface GridSlot {
  position: number;  // 1-based
  id: number;
  name?: string;
  code: string;
  color: string;
}

const compare = {
  'position': (lhs: LeaderboardItem, rhs: LeaderboardItem) => {
    return lhs.position - rhs.position;
  },
  'number':  (lhs: LeaderboardItem, rhs: LeaderboardItem) => {
    return lhs.id - rhs.id;
  }
};

@Component({
    templateUrl: 'rms.page.html',
    styleUrls: ['rms.page.scss'],
    standalone: false
})
export class RmsPage implements OnDestroy, OnInit {

  mode: 'practice' | 'qualifying' | 'race';

  session: Session;

  options: Options;
  
  pitlane: Observable<boolean>;
  fuelMode: Observable<'off' | 'normal' | 'real'>;
  warnings: Observable<{noPitLane: boolean, sixDrivers: boolean}>;
  sectors: Observable<boolean>;
  pitwall: Observable<boolean>;

  // starting grid from qualifying, shown until the race gets going
  grid: GridSlot[] = [];
  gridSource: SessionRecord = null;
  preStart = true;
  showGrid: Observable<boolean>;  // until the first car crosses the line
  items: Observable<LeaderboardItem[]>;

  lapcount: Observable<{count: number, total: number}>;

  start: Observable<number>;

  orientation: Observable<string>;

  legacyAndroid: Promise<boolean>;

  isBluetoothConnection: Observable<boolean>;

  // browsers without Web Bluetooth or Web Serial (Safari, iPhones, Firefox)
  // can't reach a Control Unit at all, only the demo
  readonly noDeviceAccess = !this.app.isCordova()
    && !(navigator as any).bluetooth && !(navigator as any).serial;
  isSerialConnection: Observable<boolean>;

  private results: LeaderboardItem[] = [];
  private recorded: Session = null;  // session already added to championship

  private track: Track = null;  // current track, if any
  private trackBest = Infinity;  // current track's record lap time
  private modeBest = Infinity;  // current track's record for this session type
  private savedBest = Infinity;  // the record as last saved, to tell when it was cleared
  private savedModeBest = Infinity;
  private trackSave = Promise.resolve();

  // personal bests: earlier sessions, and each driver's best lap on the current
  // track in any session, keyed by "track|name"; null until loaded
  private pbSessions: SessionRecord[] = null;
  private pbBest = new Map<string, number>();

  // session history: every session is saved lap by lap for reports and profiles
  private sessionId: string;
  private sessionDate: number;
  private historySave = Promise.resolve();
  private driverSettings: Driver[] = [];
  private gridOrder: number[] = null;  // car IDs in starting order
  private pitLaps: number[][] = [];  // per car: laps on which it entered the pit lane
  private fuelAtLine: number[][] = [];  // per car: fuel level when crossing the line
  private pitTimes: number[][] = [];  // per car: milliseconds in the pit lane, per stop
  private currentFuelMode: 'off' | 'normal' | 'real' = undefined;
  private timeLeft: number = undefined;  // timed sessions: milliseconds left

  private sessionSubscription: Subscription;
  private backButtonSubscription: Subscription;

  private subscription = new Subscription();

  constructor(public cu: ControlUnitService, private app: AppService,
    private logger: LoggingService, private settings: AppSettings, private speech: SpeechService,
    private popover: PopoverController, private translate: TranslateService, route: ActivatedRoute,
    private alertCtrl: AlertController, private menuCtrl: MenuController, private modalCtrl: ModalController, private alert: I18nAlertService,
    private toast: I18nToastService, private router: Router, private protocolLog: ProtocolLogService)
  {
    const mode = route.snapshot.paramMap.get('mode');
    switch (mode) {
    case 'practice':
    case 'qualifying':
    case 'race':
      this.mode = mode;
      break;
    default:
      this.mode = 'practice';
    }

    const cuMode: Observable<ControlUnitMode> = cu.pipe(
      filter(cu => !!cu),
      mergeMap(cu => cu.getMode()),
      startWith(0),
      distinctUntilChanged(),
      // switching fuel mode on physical CU seems to toggle this for a short time, but
      // also seems to be a bit unreliable, so debounce to avoid spurious updates
      debounceTime(250),
      map(value => decodeMode(value)),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.pitlane = cuMode.pipe(
      map(mode => mode.fuel != 'off'),
      distinctUntilChanged()
    );

    this.fuelMode = cuMode.pipe(
      map(mode => mode.fuel),
      distinctUntilChanged()
    );

    this.warnings = this.getWarnings(cu, cuMode);

    this.sectors = settings.getOptions().pipe(
      map(options => options.sectors)
    );

    this.pitwall = settings.getOptions().pipe(
      map(options => options.pitwall)
    );

    this.isBluetoothConnection = settings.getConnection().pipe(
      map(connection => !!connection.backendFilter?.includes("web-bluetooth"))
    )

    this.isSerialConnection = settings.getConnection().pipe(
      map(connection => !!connection.backendFilter?.includes("web-serial"))
    )

    this.start = cu.pipe(
      filter(cu => !!cu),
      mergeMap(cu => cu.getStart()),
      distinctUntilChanged()
    );

    this.orientation = app.orientation;  // for showing/hiding additional icons

    // flag for older Android versions that require Location services and support USB OTG connections
    this.legacyAndroid = app.isAndroid() && app.isCordova() ?
      app.getDeviceInfo().then(device => (device.version < '12')) :
      Promise.resolve(false);
    }

  ngOnInit() {
    this.subscription.add(combineLatest([this.cu, this.getRaceOptions(this.mode)]).subscribe(([cu, options]) => {
      if (cu && options) {
        this.session = this.startSession(cu, options);
      } else {
        this.saveSession();
        this.session = null;
      }
    }));
    this.subscription.add(this.settings.getDrivers().subscribe(drivers => {
      this.driverSettings = drivers;
    }));
    this.subscription.add(this.settings.getOptions().subscribe(options => {
      this.options = options;
    }));
    this.subscription.add(this.fuelMode.subscribe(mode => {
      this.currentFuelMode = mode;
    }));
    this.subscription.add(this.settings.getTracks().subscribe(tracks => {
      const track = getCurrentTrack(tracks) || null;
      const saved = track?.record?.time ?? Infinity;
      const savedMode = getModeRecord(track, this.mode)?.time ?? Infinity;
      const sameTrack = track && this.track && track.id == this.track.id;
      // a record that got slower was cleared or deleted, so start from it;
      // otherwise keep a faster lap from this session not saved yet
      if (sameTrack && saved != Infinity && saved >= this.savedBest) {
        this.trackBest = Math.min(this.trackBest, saved);
      } else {
        this.trackBest = saved;
      }
      if (sameTrack && savedMode != Infinity && savedMode >= this.savedModeBest) {
        this.modeBest = Math.min(this.modeBest, savedMode);
      } else {
        this.modeBest = savedMode;
      }
      this.savedBest = saved;
      this.savedModeBest = savedMode;
      this.track = track;
      if (this.session) {
        this.session.lapMinimum = track?.minLapTime || 0;
      }
    }));
    // a lap time deleted in a session report: personal bests start over from
    // what's left, so a deleted lap no longer sets the time to beat
    this.subscription.add(this.settings.getHistory().pipe(
      map(history => history.sessions.reduce((n, s) => n + s.results.reduce((m, r) => m + (r.deleted?.length || 0), 0), 0)),
      distinctUntilChanged(),
      skipWhile(() => !this.pbSessions)
    ).subscribe(() => {
      firstValueFrom(this.settings.getHistory()).then(history => {
        this.pbSessions = history.sessions || [];
        this.pbBest.clear();
      });
    }));
  }

  // the name a car's driver is saved under, as in the session history
  private settingsName(id: number) {
    return this.driverSettings[id]?.name;
  }

  // checks a lap against the driver's personal best and remembers it if faster
  private isPersonalBest(name: string, lap: number) {
    if (!name || !this.track || !this.pbSessions) {
      return false;
    }
    const who = name.trim().toLowerCase();
    const key = this.track.id + '|' + who;
    if (!this.pbBest.has(key)) {
      const times = this.pbSessions
        .filter(s => s.track == this.track.id && s.id != this.sessionId)
        .map(s => s.results.find(r => (r.name || '').trim().toLowerCase() == who))
        .filter(r => r && r.best[0])
        .map(r => r.best[0]);
      this.pbBest.set(key, times.length ? Math.min(...times) : Infinity);
    }
    // no earlier session here: this one sets the time to beat next time,
    // rather than announcing every improvement on the first lap
    const best = this.pbBest.get(key);
    if (best != Infinity && lap < best) {
      this.pbBest.set(key, lap);
      return true;
    }
    return false;
  }

  private saveTrackRecord(trackId: string, record: TrackRecord) {
    // serialize saves, so a slower lap saved late never overwrites a faster one
    this.trackSave = this.trackSave.then(async () => {
      const tracks = setTrackRecord(await firstValueFrom(this.settings.getTracks()), trackId, record);
      if (tracks) {
        await this.settings.setTracks(tracks);
        this.logger.info('New track record', record);
      }
    }).catch(error => {
      this.logger.error('Error saving track record', error);
    });
  }

  startSession(cu: ControlUnit, options: RaceOptions) {
    this.saveSession();  // the session being replaced, if any laps were driven
    const session = new Session(cu, options);
    session.lapMinimum = this.track?.minLapTime || 0;
    this.results = [];
    this.sessionId = createSessionId();
    this.sessionDate = Date.now();
    this.pitLaps = [];
    this.pitTimes = [];
    this.fuelAtLine = [];
    this.timeLeft = options.time || undefined;
    this.preStart = true;
    this.pbSessions = null;
    this.pbBest.clear();
    this.historySave.then(() => firstValueFrom(this.settings.getHistory())).then(history => {
      this.pbSessions = history.sessions || [];
    }).catch(error => {
      this.logger.error('Error loading personal bests', error);
    });
    this.grid = [];
    this.gridSource = null;
    this.gridOrder = null;
    if (options.mode == 'race' && options.grid) {
      this.loadGrid(options).catch(error => {
        this.logger.error('Error loading starting grid', error);
      });
    }
    this.showGrid = session.ranking.pipe(
      map(ranks => !ranks.some(item => item.laps > 0 || (item.time !== undefined && !isNaN(item.time)))),
      startWith(true),
      distinctUntilChanged()
    );

    this.lapcount = session.currentLap.pipe(
      map(lap => {
        return {
          count: lap,
          total: options.laps
        };
      }),
      startWith({
          count: 0,
          total: options.laps
      })
    );

    // with the Control Unit set to 6 drivers, cars 7 and 8 can only be the
    // ghost and pace cars, so name them that way instead of "Driver 7/8"
    const display = cu.getDisplay().pipe(distinctUntilChanged(), startWith(8));
    const drivers = combineLatest([this.settings.getDrivers(), display]).pipe(switchMap(([drivers, display]) => {
      const observables = drivers.map((obj, index) => {
        const code = obj.code || '#' + (index + 1);
        if (obj.name) {
          return of({name: obj.name, code: code, color: obj.color});
        } else if (display == 6 && (index == 6 || index == 7)) {
          return this.getTranslations(index == 6 ? 'Ghost car' : 'Pace car').pipe(map((name: string) => {
            return {name: name, code: code, color: obj.color}
          }));
        } else {
          return this.getTranslations('Driver {{number}}', {number: index + 1}).pipe(map((name: string) => {
            return {name: name, code: code, color: obj.color}
          }));
        }
      });
      return combineLatest(observables);
    }));

    const best = [Infinity, Infinity, Infinity, Infinity];
    const events = merge(
      session.grid.pipe(
        map(obs => obs.pipe(pairwise())),
        mergeMap(obs => obs),
        mergeMap(([prev, curr]) => {
          const events = [];
          // track record: a lap just completed by a driven car (not Autonomous/Pace Car)
          // that is faster than the current track's record
          let trackRecord = false;
          const lap = curr.laps > prev.laps ? curr.last[0] : undefined;
          if (this.track && curr.id < 6 && lap > 0 && lap < this.trackBest) {
            this.trackBest = lap;
            this.modeBest = Math.min(this.modeBest, lap);
            trackRecord = true;
            events.push(['trackrecord', curr.id, {track: this.track.id, time: lap, car: curr.id}]);
          } else if (this.track && curr.id < 6 && lap > 0 && lap < this.modeBest) {
            // record for this session type only; saved, but not announced
            this.modeBest = lap;
            events.push(['moderecord', curr.id, {track: this.track.id, time: lap, car: curr.id}]);
          }
          // personal best: faster than the driver's best on this track in any
          // earlier session, whatever the type (or earlier in this one); a track
          // record already says it all
          let personalBest = false;
          if (curr.id < 6 && lap > 0 && this.isPersonalBest(this.settingsName(curr.id), lap) && !trackRecord) {
            personalBest = true;
            events.push(['personalbest', curr.id, {time: lap}]);
          }
          curr.best.forEach((time, index) => {
            if ((time || Infinity) < best[index]) {
              // the very first time of the session is trivially the fastest, so only
              // announce improvements on it; a track record replaces the fastest lap message
              const first = best[index] == Infinity;
              best[index] = time;
              if (!first && !(index == 0 && (trackRecord || personalBest))) {
                events.push(index ? ['bests' + index, curr.id] : ['bestlap', curr.id, {time}]);
              }
            }
          });
          if (!curr.finished && curr.time) {
            if (curr.fuel < prev.fuel) {
              events.push(['fuel' + curr.fuel, curr.id]);
            }
            if (curr.pit && !prev.pit) {
              events.push(['pitenter', curr.id]);
            }
            if (!curr.pit && prev.pit) {
              events.push(['pitexit', curr.id]);
            }
          }
          return from(events);
        }),
      ),
      session.ranking.pipe(
        filter(items => items.length > 0 && options.mode == 'race'),
        map(items => items.map(e => {return {id: e.id, finished: e.finished}})),
        pairwise(),
        filter(([_, curr]) => curr[0].finished),
        mergeMap(([prev, curr]) => {
          const events = [];
          if (!prev[0].finished && curr[0].finished) {
            if (curr.length > 1) {
              events.push(['finished1st', curr[0].id]);
            } else {
              events.push(['finished', null]);
            }
          }
          if (curr.length >= 2 && !prev[1]?.finished && curr[1].finished) {
            events.push(['finished2nd', curr[1].id]);
          }
          if (curr.length >= 3 && !prev[2]?.finished && curr[2].finished) {
            events.push(['finished3rd', curr[2].id]);
          }
          return from(events);
        }),
      ),
      session.ranking.pipe(
        filter(items => items.length != 0 && options.mode == 'race'),
        map(items => items[0]),
        pairwise(),
        filter(([prev, curr]) => prev.id != curr.id),
        map(([_, curr]) => ['newleader', curr.id])
      ),
      session.timer.pipe(
        filter(time => {
          return options.time >= 120_000 && time <= 60_000 && !session.finished.value;
        }),
        take(1),
        map(() => ['oneminute', null])
      ),
      session.timer.pipe(
        map(time => [time, session.finished.value]),
        pairwise(),
        map(([prev, curr]) => [curr[0], prev[1]]),
        filter(([time, fin]) => {
          return time == 0 && !fin;
        }),
        take(1),
        map(() => ['timeout', null])
      ),
      session.yellowFlag.pipe(
        distinctUntilChanged(),
        skipWhile(value => !value),
        map(value => [value ? 'yellowflag' : 'greenflag', null])
      ),
      session.allFinished.pipe(
        filter(v => v),
        take(1),
        map(() => ['alldone', null])  // TODO: add notification, qualifying vs. race?
      ),
      this.lapcount.pipe(
        filter(laps => {
          return options.laps >= 10 && laps.count === options.laps - 4 && !session.finished.value;
        }),
        take(1),
        map(() => ['fivelaps', null])  // TODO: threelaps, too?
      ),
      this.lapcount.pipe(
        filter(laps => {
          return options.laps && laps.count === options.laps && !session.finished.value;
        }),
        take(1),
        map(() => ['finallap', null])
      ),
      this.start.pipe(
        distinctUntilChanged(),
        filter(value => value === 9),
        map(() => ['falsestart', null])
      )
    ).pipe(
      withLatestFrom(drivers),
      map(([[event, id, data], drivers]) => {
        return <[string, any, any]>[event, id !== null ? drivers[id] : null, data];
      })
    );

    const order = this.settings.getOptions().pipe(
      map(options => options.fixedorder ? 'number' : 'position')
    );
    const gridpos = [];
    const pitfuel = [];
    const inpit: boolean[] = [];
    const pitSince: number[] = [];  // when each car entered the pit lane
    const fuelState: FuelState[] = [];
    const bestLap: number[] = [];  // each car's best lap, to find the previous best
    const previousBest: number[] = [];
    this.items = combineLatest([session.ranking, drivers, order]).pipe(
      map(([ranks, drivers, order]) => {
        const started = (item) => item.laps > 0 || (item.time !== undefined && !isNaN(item.time));
        this.preStart = !ranks.some(started);
        if (this.preStart && this.gridOrder) {
          // nobody has crossed the line yet: show the cars in grid order
          const slot = (id: number) => {
            const i = this.gridOrder.indexOf(id);
            return i >= 0 ? i : this.gridOrder.length + id;
          };
          ranks = [...ranks].sort((a, b) => slot(a.id) - slot(b.id));
        }
        const items = ranks.map((item, index) => {
          if (options.mode == 'race' && gridpos[item.id] === undefined) {
            const slot = this.gridOrder ? this.gridOrder.indexOf(item.id) : -1;
            if (slot >= 0) {
              gridpos[item.id] = slot;
            } else if (item.time !== undefined) {
              gridpos[item.id] = index;
            }
          }
          if (!item.pit || item.fuel < pitfuel[item.id]) {
            pitfuel[item.id] = item.fuel;
          }
          // pit stops and fuel at the line, for strategy and the session report
          if (item.pit && !inpit[item.id] && item.time !== undefined && !isNaN(item.time)) {
            (this.pitLaps[item.id] = this.pitLaps[item.id] || []).push(item.laps);
            pitSince[item.id] = Date.now();
          } else if (!item.pit && pitSince[item.id] !== undefined) {
            // left the pit lane: time from entry to exit, as seen in the status messages
            (this.pitTimes[item.id] = this.pitTimes[item.id] || []).push(Date.now() - pitSince[item.id]);
            pitSince[item.id] = undefined;
          }
          inpit[item.id] = !!item.pit;
          const atLine = this.fuelAtLine[item.id] = this.fuelAtLine[item.id] || [];
          if (item.fuel !== undefined && atLine[item.laps] === undefined) {
            atLine[item.laps] = item.fuel;
          }
          if (item.best[0] !== bestLap[item.id]) {
            previousBest[item.id] = bestLap[item.id];
            bestLap[item.id] = item.best[0];
          }
          const delta = getDelta(item.times, item.last, item.best, previousBest[item.id]);
          const remaining = options.mode == 'race' ? getRemainingLaps(item.laps, options.laps, this.timeLeft, item.times) : undefined;
          const fuel = updateFuel(fuelState[item.id] = fuelState[item.id] || {stintLap: 0, stintFuel: undefined},
            item.laps, item.fuel, atLine, item.finished ? undefined : remaining);
          return Object.assign({}, item, {
            position: index,
            driver: drivers[item.id],
            gridpos: gridpos[item.id],
            refuel: item.pit && item.fuel > pitfuel[item.id],
            pitSince: item.pit ? pitSince[item.id] : undefined,
            delta: delta?.value,
            deltaLive: delta?.live,
            fuelLaps: fuel.laps,
            remainingLaps: remaining,
            boxIn: fuel.boxIn,
            stops: fuel.stops,
            plan: fuel.plan
          });
        });
        items.sort(compare[order || 'position']);
        return items;
      }),
      tap(items => this.results = items),
      share()
    );

    if (this.sessionSubscription) {
      this.sessionSubscription.unsubscribe();
    }
    this.sessionSubscription = events.pipe(withLatestFrom(
      this.settings.getOptions(),
      this.settings.getNotifications(),
      this.getTranslations('notifications')
    )).subscribe(([[event, driver, data], options, notifications, translations]) => {
      this.logger.debug('Race event: ' + event, driver);
      if (event == 'trackrecord' || event == 'moderecord') {
        this.saveTrackRecord(data.track, {
          time: data.time,
          name: driver?.name,
          car: data.car,
          date: Date.now(),
          mode: this.mode
        });
      }
      if (options.speech && notifications[event] && notifications[event].enabled) {
        let message = notifications[event].message || translations[event];
        if (['personalbest', 'bestlap', 'trackrecord'].includes(event) && data?.time) {
          // e.g. "5.432", read out with the decimal separator of the speech language
          message += ' ' + (data.time / 1000).toLocaleString(translations['locale'] || undefined, {
            minimumFractionDigits: 3, maximumFractionDigits: 3
          });
        }
        if (driver && driver.name) {
          this.speech.speak(driver.name + ': ' + message);
        } else {
          this.speech.speak(message);
        }
      }
    });

    this.sessionSubscription.add(
      this.lapcount.subscribe({
        next: laps => {
          cu.setLap(laps.count);
        },
        error: error => {
          this.logger.error('Lap counter error:', error);
        },
        complete: () => {
          this.logger.info('Lap counter finished');
        }
      })
    );

    this.sessionSubscription.add(
      events.pipe(
        filter(([event]) => event == 'alldone'),
        withLatestFrom(this.getRaceOptions(options.mode), cu.getStart())
      ).subscribe(([[,], options, start]) => {
        // START turns the lights on and holds the cars, but only while the
        // lights are off; pressed during the lights it starts the countdown
        if (options.stopfin && start === 0) {
          this.logger.info('Stopping the cars: everyone has finished');
          cu.toggleStart();
        }
      })
    );

    // everyone has taken the flag: save the finished session
    this.sessionSubscription.add(
      session.allFinished.pipe(filter(done => done), take(1)).subscribe(() => {
        // let the final leaderboard update come through first
        setTimeout(() => this.saveSession(), 0);
      })
    );

    this.sessionSubscription.add(
      session.timer.subscribe(time => {
        this.timeLeft = time;
      })
    );

    if (options.mode != 'practice') {
      // tied to this session, so a session that has been replaced stops
      // waiting for the start lights instead of starting along with the next
      this.sessionSubscription.add(cu.getStart().pipe(take(1)).subscribe(value => {
        if (value === 0) {
          cu.toggleStart();
        }
      }));
      this.sessionSubscription.add(cu.getStart().pipe(
        pairwise(),
        filter(([prev, curr]) => prev != 0 && curr == 0),
        take(1)
      ).subscribe(() => {
        this.logger.info('Start ' + options.mode + ' mode');
        session.start();
      }));

    }

    return session;
  }

  ngOnDestroy() {
    this.saveSession();
    if (this.sessionSubscription) {
      this.sessionSubscription.unsubscribe();
    }
    this.subscription.unsubscribe();
  }

  // Builds the record of the current session; null if no laps were driven.
  private createRecord(): SessionRecord {
    const session = this.session;
    const items = this.results;
    if (!session || !this.sessionId || !items.some(item => item.laps > 0)) {
      return null;
    }
    const ranked = [...items].sort((a, b) => a.position - b.position);
    return {
      id: this.sessionId,
      date: this.sessionDate,
      mode: this.mode,
      complete: this.mode == 'practice' || session.finished.value,
      laps: session.options.laps || 0,
      time: session.options.time || 0,
      track: this.track?.id,
      trackName: this.track?.name,
      fuelMode: this.currentFuelMode,
      results: ranked.map((item, index) => ({
        id: item.id,
        // only real names: unnamed cars show as "Driver N", which isn't a person
        name: this.driverSettings[item.id]?.name?.trim() || undefined,
        code: item.driver?.code,
        color: item.driver?.color,
        position: index,
        grid: this.mode == 'race' ? item.gridpos : undefined,
        laps: item.laps,
        times: item.times.map(row => [...row]),
        best: item.best.map(t => isFinite(t) ? t : undefined),
        pits: [...(this.pitLaps[item.id] || [])],
        pitTimes: [...(this.pitTimes[item.id] || [])],
        fuel: [...(this.fuelAtLine[item.id] || [])],
        finished: !!item.finished
      }))
    };
  }

  // Saves (or updates) the current session in the history; safe to call often.
  saveSession(): Promise<SessionRecord> {
    const record = this.createRecord();
    if (!record) {
      return Promise.resolve(null);
    }
    this.historySave = this.historySave.then(async () => {
      const history = await firstValueFrom(this.settings.getHistory());
      // keep lap times deleted in the report while the session was running
      const saved = history.sessions.find(s => s.id == record.id);
      for (const r of record.results) {
        const deleted = saved?.results.find(x => x.id == r.id)?.deleted;
        if (deleted?.length) {
          r.deleted = [...deleted];
          r.best = getBestTimes(r);
        }
      }
      await this.settings.setHistory(saveSession(history, record));
    }).catch(error => {
      this.logger.error('Error saving session', error);
    });
    return this.historySave.then(() => record);
  }

  async showReport() {
    const record = await this.saveSession();
    if (record) {
      this.router.navigate(['/results', record.id]);
    } else {
      this.toast.showShortCenter('No laps recorded yet');
    }
  }

  // The starting grid: the latest qualifying (on this track, if there was one),
  // matched to cars by driver name, so a driver who changed cars keeps their slot.
  // Setup problems the Control Unit status reveals. Waits a moment before
  // warning, as the mode bits flicker while the fuel mode is being changed.
  private getWarnings(cu: Observable<ControlUnit>, cuMode: Observable<ControlUnitMode>) {
    const display = cu.pipe(
      filter(cu => !!cu),
      switchMap(cu => cu.getDisplay()),
      distinctUntilChanged()
    );
    return combineLatest([cuMode, display.pipe(startWith(8))]).pipe(
      debounceTime(1000),
      map(([mode, display]) => ({
        // fuel runs out, but there is no way to refuel
        noPitLane: mode.fuel != 'off' && !mode.pitLane,
        // the Position Tower then only shows cars 1 to 6
        sixDrivers: mode.lapCounter && display == 6
      }))
    );
  }

  // whether controllers 7 or 8 are racing, which a 6 driver display leaves out
  get racingCars7or8() {
    return this.results.some(item => item.id >= 6 && item.laps > 0);
  }

  private async loadGrid(options: RaceOptions) {
    const [history, drivers] = await Promise.all([
      firstValueFrom(this.settings.getHistory()),
      firstValueFrom(this.settings.getDrivers())
    ]);
    const tracks = await firstValueFrom(this.settings.getTracks());
    const track = getCurrentTrack(tracks);
    const qualifying = findQualifying(history, track?.id);
    if (!qualifying) {
      return;
    }
    // the cars taking part: picked in the race setup, or the first n
    const inRace = (id: number) => options.cars?.length ? options.cars.includes(id) : id < (options.drivers || 6);
    const order: number[] = [];
    const classified = qualifying.results.filter(r => r.id < 6 && r.laps > 0);
    for (const result of classified) {
      const key = (result.name || '').trim().toLowerCase();
      let id = key ? drivers.findIndex((d, i) => inRace(i) && (d.name || '').trim().toLowerCase() == key) : -1;
      if (id < 0 && !key && inRace(result.id)) {
        id = result.id;  // unnamed driver: same car
      }
      if (id >= 0 && !order.includes(id)) {
        order.push(id);
      }
    }
    if (options.grid == 'reverse') {
      order.reverse();
    }
    // anyone who didn't set a time in qualifying starts from the back
    for (let id = 0; id < 6; ++id) {
      if (inRace(id) && !order.includes(id) && (drivers[id]?.name || options.drivers || options.cars?.length)) {
        order.push(id);
      }
    }
    const placeholder = await firstValueFrom(this.translate.get('Driver {{number}}', {number: ''}));
    this.gridOrder = order;
    this.gridSource = qualifying;
    this.grid = order.map((id, index) => ({
      position: index + 1,
      id: id,
      name: drivers[id]?.name || placeholder.trim() + ' ' + (id + 1),
      code: drivers[id]?.code || '#' + (id + 1),
      color: drivers[id]?.color
    }));
    this.logger.info('Starting grid from qualifying', order);
  }

  ionViewDidEnter() {
    this.backButtonSubscription = this.app.backButton.subscribe(async () => {
      
      if (await this.menuCtrl.isOpen()) {
        await this.menuCtrl.close();
        return; 
      }

      if (await this.popover.getTop()) {
        await this.popover.dismiss();
        return;
      }

      if (await this.modalCtrl.getTop()) {
        await this.modalCtrl.dismiss();
        return;
      }

      if (await this.alertCtrl.getTop()) {
        await this.alertCtrl.dismiss();
        return;
      }

      this.onExitApp();
    });
  }

  ionViewWillLeave(){
    this.backButtonSubscription.unsubscribe();
  }

  restartSession() {
    if (this.session) {
      this.session = this.startSession(this.session.cu, this.session.options);
    }
  }

  cancelSession() {
    if (this.session) {
      this.session.stop();
    }
  }

  private getRaceOptions(mode: string) {
    switch (mode) {
      case 'race':
        return this.settings.getRaceSettings();
      case 'qualifying':
        return this.settings.getQualifyingSettings();
      default:
        return of(new RaceOptions('practice'));
    }
  }

  toggleSpeech() {
    if (this.options) {
      this.settings.setOptions(Object.assign({}, this.options, {speech: !this.options.speech}));
    }
  }

  toggleYellowFlag() {
    if (this.session) {
      this.session.toggleYellowFlag();
    }
  }

  canAddToChampionship() {
    return this.mode == 'race' && !!this.session && this.session.finished.value &&
      this.recorded !== this.session && this.results.length != 0;
  }

  async addToChampionship() {
    if (!this.canAddToChampionship()) {
      return;
    }
    const session = this.session;
    const round = createRound(this.results, session.options);
    if (!round.results.length) {
      return;
    }
    if (this.track) {
      round.track = this.track.id;
      round.trackName = this.track.name;
    }
    try {
      let championships = await firstValueFrom(this.settings.getChampionships());
      const current = getCurrentChampionship(championships);
      if (!current || current.ended) {
        // no open championship: create one on the spot
        const name = await this.promptChampionshipName(current?.ended ? current.name : undefined);
        if (!name) {
          return;
        }
        championships = addChampionship(championships, name);
      }
      championships = addRound(championships, round);
      await this.settings.setChampionships(championships);
      this.recorded = session;
      const championship = getCurrentChampionship(championships);
      this.logger.info('Added round ' + championship.rounds.length + ' to ' + championship.name);
      this.toast.showShortCenter('Added to {{name}}', {name: championship.name});
    } catch (error) {
      this.logger.error('Error adding to championship', error);
    }
  }

  private async promptChampionshipName(ended?: string): Promise<string> {
    const placeholder = await firstValueFrom(this.translate.get('Championship name'));
    return new Promise(resolve => {
      this.alert.show({
        header: 'New championship',
        message: ended ? '{{name}} has ended. Start a new championship for this race?' : undefined,
        messageParams: ended ? {name: ended} : undefined,
        inputs: [{name: 'name', type: 'text', placeholder: placeholder}],
        buttons: [{
          text: 'Cancel',
          role: 'cancel',
          handler: () => resolve(null)
        }, {
          text: 'OK',
          handler: data => resolve((data?.name || '').trim() || null)
        }]
      });
    });
  }

  showMenu(event: Event) {
    return this.popover.create({
      component: RmsMenu,
      componentProps: {
        mode: this.mode,
        active: this.session && !this.session.finished.value && this.mode != 'practice',
        restart: () => this.restartSession(),
        cancel:  () => this.cancelSession(),
        canAddToChampionship: this.canAddToChampionship(),
        addToChampionship: () => this.addToChampionship(),
        canReport: this.results.some(item => item.laps > 0),
        report: () => this.showReport(),
        drivers: () => this.showDrivers()
      }, 
      event: event
    }).then(menu => {
      menu.present();
    });
  }

  // the Mark button: notes this moment in the protocol log (it records in the
  // background), so a car slowing or stopping can be matched to what the
  // Control Unit and Pit Wall were doing at the time
  async markProblem() {
    const entry = this.protocolLog.mark('mark');
    const choices = [
      'One car slowed', 'One car stopped', 'One car started by itself',
      'All cars slowed', 'All cars stopped', 'Something else'
    ];
    const labels: string[] = await Promise.all(choices.map(key => firstValueFrom(this.translate.get(key))));
    const time = new Date(entry.time).toLocaleTimeString();
    this.alert.show({
      header: 'Mark',
      message: 'Marked in the protocol log at {{time}}. What happened?',
      messageParams: {time: time},
      inputs: choices.map((key, i) => ({type: 'radio' as const, label: labels[i], value: key})),
      buttons: [{
        text: 'Cancel',
        role: 'cancel',
        handler: () => {
          this.toast.showShortCenter('Marked');
        }
      }, {
        text: 'OK',
        handler: (what: string) => {
          if (!what) {
            this.toast.showShortCenter('Marked');
          } else if (what.startsWith('One car')) {
            this.markWhichCar(entry, what);
          } else {
            this.protocolLog.updateMark(entry, 'mark: ' + what.toLowerCase());
            this.toast.showShortCenter('Marked');
          }
        }
      }]
    });
  }

  private async markWhichCar(entry: ReturnType<ProtocolLogService['mark']>, what: string) {
    const drivers = await firstValueFrom(this.settings.getDrivers());
    const racing = this.session?.options.cars;
    const cars = racing?.length ? racing : [0, 1, 2, 3, 4, 5];
    const labels: string[] = await Promise.all(cars.map(async id => {
      const car = await firstValueFrom(this.translate.get('Car {{number}}', {number: id + 1}));
      const name = (drivers[id]?.name || '').trim();
      return name ? car + ' · ' + name : car;
    }));
    const unsure = await firstValueFrom(this.translate.get('Not sure'));
    this.protocolLog.updateMark(entry, 'mark: ' + what.toLowerCase());
    this.alert.show({
      header: 'Which car?',
      inputs: [...cars.map((id, i) => ({type: 'radio' as const, label: labels[i], value: id})), {
        type: 'radio' as const, label: unsure, value: -1
      }],
      buttons: [{
        text: 'Cancel',
        role: 'cancel',
        handler: () => {
          this.toast.showShortCenter('Marked');
        }
      }, {
        text: 'OK',
        handler: (id: number) => {
          if (typeof id == 'number' && id >= 0) {
            this.protocolLog.updateMark(entry, `mark: ${what.toLowerCase()}, car ${id + 1}`);
          }
          this.toast.showShortCenter('Marked');
        }
      }]
    });
  }

  // tapping a name on the board in practice: pick a driver Pit Wall already
  // knows (from the driver list and past sessions), or type a new one
  async renameDriver(id: number) {
    const [drivers, history] = await Promise.all([
      firstValueFrom(this.settings.getDrivers()),
      firstValueFrom(this.settings.getHistory())
    ]);
    const known = new Map<string, string>();
    for (const session of history.sessions) {
      for (const r of session.results) {
        if (r.name?.trim()) {
          known.set(r.name.trim().toLowerCase(), r.name.trim());  // latest spelling wins
        }
      }
    }
    for (const d of drivers) {
      if (d?.name?.trim()) {
        known.set(d.name.trim().toLowerCase(), d.name.trim());
      }
    }
    const current = (drivers[id]?.name || '').trim();
    const names = [...known.values()].sort((a, b) => a.localeCompare(b));
    if (!names.length) {
      return this.typeDriverName(id, current);
    }
    const unnamed = await firstValueFrom(this.translate.get('Driver {{number}}', {number: id + 1}));
    const car = await firstValueFrom(this.translate.get('Car {{number}}', {number: id + 1}));
    this.alert.show({
      header: car,
      inputs: [...names.map(name => ({
        type: 'radio' as const, label: name, value: name, checked: name.toLowerCase() == current.toLowerCase()
      })), {
        type: 'radio' as const, label: unnamed, value: '', checked: !current
      }],
      buttons: [{
        text: 'New driver',
        handler: () => {
          this.typeDriverName(id, '');
        }
      }, {
        text: 'Cancel',
        role: 'cancel'
      }, {
        text: 'OK',
        handler: (name: string) => {
          this.setDriverName(id, name || '');
        }
      }]
    });
  }

  private async typeDriverName(id: number, value: string) {
    const placeholder = await firstValueFrom(this.translate.get('Driver {{number}}', {number: id + 1}));
    this.alert.show({
      header: 'New driver',
      message: 'Car {{number}}',
      messageParams: {number: id + 1},
      inputs: [{name: 'name', type: 'text', value: value, placeholder: placeholder}],
      buttons: [{
        text: 'Cancel',
        role: 'cancel'
      }, {
        text: 'OK',
        handler: data => {
          this.setDriverName(id, data?.name || '');
        }
      }]
    });
  }

  // a driver already in another car swaps places with this car's driver, so
  // no two cars share a name (personal bests go by name)
  private async setDriverName(id: number, name: string) {
    name = name.trim();
    const drivers = (await firstValueFrom(this.settings.getDrivers())).map(d => Object.assign({}, d));
    while (drivers.length <= id) {
      drivers.push(<Driver>{});
    }
    const previous = drivers[id].name;
    const other = name ? drivers.findIndex((d, i) => i != id && (d.name || '').trim().toLowerCase() == name.toLowerCase()) : -1;
    drivers[id].name = name || undefined;
    if (other >= 0) {
      drivers[other].name = previous || undefined;
    }
    for (const i of other >= 0 ? [id, other] : [id]) {
      drivers[i].code = drivers[i].name ? getDriverCode(drivers[i].name, drivers.filter((_, j) => j != i).map(d => d.code)) : undefined;
    }
    try {
      await this.settings.setDrivers(drivers);
    } catch (error) {
      this.logger.error('Error setting drivers', error);
    }
  }

  // the board takes names straight from the driver settings, so renaming a
  // car here shows on the board at once and goes into the session record
  showDrivers() {
    return this.modalCtrl.create({
      component: DriversPage,
      componentProps: {modal: true}
    }).then(modal => modal.present());
  }

  // see https://github.com/ngx-translate/core/issues/330
  private getTranslations(key: string, params?: Object) {
    return this.translate.stream(key, params);
  }

  onExitApp() {
    this.alert.show({
      message: 'Exit Pit Wall?',
      buttons: [{
        text: 'Cancel',
        role: 'cancel',
      }, {
        text: 'OK',
        handler: () => this.exit()
      }]
    });
  }

 private exit() {
    this.logger.info('Exiting application');
    if (this.cu.value) {
      this.cu.value.disconnect().catch(error => {
        this.logger.error('Error disconnecting from CU:', error);
      }).then(() => {
        this.app.exit();
      });
    } else {
      this.app.exit();
    }
    this.logger.info('Exited application');
  }
}
