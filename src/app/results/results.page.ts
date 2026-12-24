import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { TranslateService } from '@ngx-translate/core';

import { Subscription, combineLatest, firstValueFrom } from 'rxjs';

import { AppSettings, Driver, History, SessionRecord, SessionResult } from '../app-settings';
import { getBestTimes, getModeName, findSession, getGapsByLap, getLapStats, getLapTimes, getPositionsByLap, getRaceTime, getSectorTimes, isDeletedLap, LapStats, saveSession } from '../history/history';
import { AppService, I18nAlertService, I18nToastService, LoggingService } from '../services';
import { removeRecordLap, setTrackRecord } from '../tracks/tracks';

import { ChartSeries } from './line-chart.component';

export interface DriverReport {
  result: SessionResult;
  name: string;
  code: string;
  color: string;
  position: number;  // 1-based
  grid?: number;  // 1-based
  gained?: number;  // places gained from the grid
  laps: number;
  raceTime?: number;
  gap: string;
  stats: LapStats;
  lapTimes: number[];
  sectorTimes: number[][];
  pitLaps: number[];  // 1-based laps with a pit stop
  pitTimes: number[];  // milliseconds in the pit lane per stop, if recorded
  fuelPerLap?: number;
  previousBest?: number;  // driver's best on this track in any earlier session
  personalBest?: boolean;
}

export interface Highlight {
  icon: string;
  title: string;
  name: string;
  color: string;
  value: string;
  detail?: string;
}

// The fuel used per lap, from the fuel level at the line, ignoring refuelling.
function getFuelPerLap(result: SessionResult): number {
  let used = 0;
  let laps = 0;
  for (let i = 1; i < result.fuel.length; ++i) {
    const a = result.fuel[i - 1];
    const b = result.fuel[i];
    if (a !== undefined && a !== null && b !== undefined && b !== null && b <= a) {
      used += a - b;
      laps += 1;
    }
  }
  return laps >= 2 && used > 0 ? used / laps : undefined;
}

@Component({
    templateUrl: 'results.page.html',
    styleUrls: ['results.page.scss'],
    standalone: false
})
export class ResultsPage implements OnDestroy, OnInit {

  record: SessionRecord = null;
  notFound = false;

  drivers: DriverReport[] = [];
  highlights: Highlight[] = [];

  chart: 'laps' | 'positions' | 'gaps' = 'laps';
  lapSeries: ChartSeries[] = [];
  lapMax: number;
  positionSeries: ChartSeries[] = [];
  positionStart = 0;
  gapSeries: ChartSeries[] = [];
  gapMax: number;

  maxLaps = 0;
  lapRows: number[] = [];
  sessionBest: number[] = [];  // fastest lap, then fastest sectors
  sectorCount = 0;
  showLapTable = false;
  selected: DriverReport = null;

  private subscription: Subscription;

  constructor(
    private route: ActivatedRoute,
    private settings: AppSettings,
    private translate: TranslateService,
    private app: AppService,
    private toast: I18nToastService,
    private alert: I18nAlertService,
    private logger: LoggingService)
  {}

  ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id') || 'latest';
    this.subscription = combineLatest([
      this.settings.getHistory(),
      this.settings.getDrivers()
    ]).subscribe(([history, drivers]) => {
      const record = findSession(history, id);
      this.notFound = !record;
      if (record) {
        this.build(record, history, drivers);
      }
    });
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
  }

  get isRace() {
    return this.record?.mode == 'race';
  }

  get modeName() {
    return this.record ? getModeName(this.record.mode) : '';
  }

  private driverName(result: SessionResult) {
    if (result.name) {
      return result.name;
    } else if (result.id == 6) {
      return this.translate.instant('Autonomous Car');
    } else if (result.id == 7) {
      return this.translate.instant('Pace Car');
    } else {
      return this.translate.instant('Driver {{number}}', {number: result.id + 1});
    }
  }

  private build(record: SessionRecord, history: History, settings: Driver[]) {
    this.record = record;
    const results = record.results.filter(r => r.laps > 0 || r.times.length > 0);
    this.maxLaps = Math.max(0, ...results.map(r => r.laps));
    this.lapRows = Array.from({length: this.maxLaps}, (_, i) => i + 1);

    const leader = results[0];
    const leaderTime = leader ? leader.times[leader.times.length - 1]?.[0] : undefined;
    this.drivers = results.map((r, index) => {
      const stats = getLapStats(r);
      const report: DriverReport = {
        result: r,
        name: this.driverName(r),
        code: r.code || '#' + (r.id + 1),
        color: r.color || settings[r.id]?.color,
        position: index + 1,
        grid: r.grid !== undefined && r.grid !== null ? r.grid + 1 : undefined,
        laps: r.laps,
        raceTime: getRaceTime(r),
        gap: '',
        stats,
        lapTimes: getLapTimes(r),
        sectorTimes: getSectorTimes(r),
        pitLaps: [...new Set(r.pits.map(l => l + 1))],
        pitTimes: r.pitTimes || [],
        fuelPerLap: getFuelPerLap(r)
      };
      if (report.grid !== undefined) {
        report.gained = report.grid - report.position;
      }
      if (index == 0) {
        report.gap = '';
      } else if (record.mode == 'race') {
        const behind = leader.laps - r.laps;
        if (behind > 0) {
          report.gap = '+' + behind + ' ' + this.translate.instant(behind == 1 ? 'Lap' : 'Laps');
        } else if (leaderTime !== undefined && r.times.length) {
          report.gap = '+' + ((r.times[r.times.length - 1][0] - leaderTime) / 1000).toFixed(3);
        }
      } else if (stats.best && leader && getLapStats(leader).best) {
        report.gap = '+' + ((stats.best - getLapStats(leader).best) / 1000).toFixed(3);
      }
      // personal best on this track in any earlier session, whatever the type
      if (r.name && record.track && stats.best) {
        const key = r.name.trim().toLowerCase();
        const earlier = history.sessions
          .filter(s => s.date < record.date && s.track == record.track)
          .map(s => s.results.find(x => (x.name || '').trim().toLowerCase() == key))
          .filter(x => x && x.best[0])
          .map(x => x.best[0]);
        if (earlier.length) {
          report.previousBest = Math.min(...earlier);
          report.personalBest = stats.best < report.previousBest;
        } else {
          report.personalBest = true;  // first time on this track
        }
      }
      return report;
    });

    // session bests, for highlighting
    this.sectorCount = Math.max(0, ...this.drivers.map(d => d.stats.bestSectors.length));
    this.sessionBest = [Math.min(...this.drivers.map(d => d.stats.best || Infinity))];
    for (let k = 0; k < this.sectorCount; ++k) {
      this.sessionBest.push(Math.min(...this.drivers.map(d => d.stats.bestSectors[k] || Infinity)));
    }

    this.buildCharts(record);
    this.buildHighlights();
    if (this.selected) {
      this.selected = this.drivers.find(d => d.result.id == this.selected.result.id) || null;
    }
    if (!this.isRace && this.chart != 'laps') {
      this.chart = 'laps';
    }
  }

  private series(d: DriverReport, values: (number | null)[]): ChartSeries {
    return {id: d.result.id, label: d.code, name: d.name, color: d.color, values};
  }

  private buildCharts(record: SessionRecord) {
    this.lapSeries = this.drivers.filter(d => d.lapTimes.length).map(d => this.series(d, d.lapTimes));
    // scale to normal racing laps; crashes and pit stops are drawn on the top edge
    const all = [].concat(...this.drivers.map(d => d.lapTimes)).sort((a, b) => a - b);
    const typical = all.length ? all[Math.floor(all.length / 2)] : undefined;
    this.lapMax = typical ? typical * 1.35 : undefined;

    if (record.mode == 'race') {
      const positions = getPositionsByLap(record);
      const hasGrid = this.drivers.some(d => d.grid !== undefined);
      this.positionStart = hasGrid ? 0 : 1;
      this.positionSeries = this.drivers.map(d => {
        const values = positions.get(d.result.id) || [];
        return this.series(d, hasGrid ? values : values.slice(1));
      });
      const gaps = getGapsByLap(record);
      this.gapSeries = this.drivers.map(d => this.series(d, (gaps.get(d.result.id) || []).slice(1)));
      // a lap or more behind is off the scale: lapped cars sit on the bottom edge
      this.gapMax = typical;
    } else {
      this.positionSeries = [];
      this.gapSeries = [];
    }
  }

  private buildHighlights() {
    const h: Highlight[] = [];
    const t = (key: string, params?: Object) => this.translate.instant(key, params);
    const timed = this.drivers.filter(d => d.stats.best);
    if (timed.length) {
      const fastest = timed.reduce((a, b) => b.stats.best < a.stats.best ? b : a);
      const lap = fastest.lapTimes.indexOf(fastest.stats.best) + 1;
      h.push({
        icon: 'stopwatch-sharp', title: t('Fastest lap'), name: fastest.name, color: fastest.color,
        value: (fastest.stats.best / 1000).toFixed(3), detail: t('Lap {{number}}', {number: lap})
      });
    }
    const consistent = this.drivers.filter(d => d.stats.consistency !== undefined && d.stats.clean >= 5);
    if (consistent.length >= 2) {
      const best = consistent.reduce((a, b) => b.stats.consistency < a.stats.consistency ? b : a);
      h.push({
        icon: 'pulse-sharp', title: t('Most consistent'), name: best.name, color: best.color,
        value: '\u00b1' + (best.stats.consistency / 1000).toFixed(3),
        detail: t('{{count}} clean laps', {count: best.stats.clean})
      });
    }
    if (this.isRace) {
      const climbers = this.drivers.filter(d => d.gained > 0);
      if (climbers.length) {
        const best = climbers.reduce((a, b) => b.gained > a.gained ? b : a);
        h.push({
          icon: 'trending-up-sharp', title: t('Biggest climber'), name: best.name, color: best.color,
          value: '+' + best.gained, detail: t('P{{from}} to P{{to}}', {from: best.grid, to: best.position})
        });
      }
    }
    const potential = this.drivers.filter(d => d.stats.theoretical);
    if (potential.length) {
      const best = potential.reduce((a, b) => b.stats.theoretical < a.stats.theoretical ? b : a);
      h.push({
        icon: 'sparkles-sharp', title: t('Ideal lap'), name: best.name, color: best.color,
        value: (best.stats.theoretical / 1000).toFixed(3), detail: t('Best sectors combined')
      });
    }
    const stops = this.drivers.filter(d => d.pitTimes.length);
    if (stops.length) {
      const fastest = (d: DriverReport) => Math.min(...d.pitTimes);
      const best = stops.reduce((a, b) => fastest(b) < fastest(a) ? b : a);
      h.push({
        icon: 'timer-sharp', title: t('Fastest pit stop'), name: best.name, color: best.color,
        value: (fastest(best) / 1000).toFixed(1), detail: t('Time in the pit lane')
      });
    }
    const economical = this.drivers.filter(d => d.fuelPerLap);
    if (economical.length >= 2) {
      const best = economical.reduce((a, b) => b.fuelPerLap < a.fuelPerLap ? b : a);
      h.push({
        icon: 'leaf-sharp', title: t('Best fuel economy'), name: best.name, color: best.color,
        value: best.fuelPerLap.toFixed(2),
        detail: t('About {{laps}} laps on a full tank', {laps: (15 / best.fuelPerLap).toFixed(0)})
      });
    }
    const pbs = this.drivers.filter(d => d.personalBest && d.previousBest);
    for (const d of pbs) {
      h.push({
        icon: 'ribbon-sharp', title: t('Personal best'), name: d.name, color: d.color,
        value: (d.stats.best / 1000).toFixed(3),
        detail: '\u2212' + ((d.previousBest - d.stats.best) / 1000).toFixed(3)
      });
    }
    this.highlights = h;
  }

  // class for a lap time in the lap table: session best, personal best or pit lap
  lapClass(d: DriverReport, lap: number) {
    const time = d.lapTimes[lap - 1];
    return {
      allbest: time !== undefined && time == this.sessionBest[0],
      best: time !== undefined && time == d.stats.best,
      pit: d.pitLaps.includes(lap),
      deleted: isDeletedLap(d.result, lap)
    };
  }

  isDeleted(d: DriverReport, lap: number) {
    return isDeletedLap(d.result, lap);
  }

  // a lap time can be deleted, e.g. when a car was pushed past the line by
  // hand: the lap still counts, but its time no longer counts for bests,
  // personal bests or records
  onLap(d: DriverReport, lap: number) {
    const time = d.lapTimes[lap - 1];
    if (time === undefined) {
      return;
    }
    const deleted = this.isDeleted(d, lap);
    this.alert.show({
      header: deleted ? 'Restore lap time?' : 'Delete lap time?',
      message: deleted ? '{{name}}, lap {{lap}}: {{time}}'
        : '{{name}}, lap {{lap}}: {{time}}. The lap still counts, but its time no longer counts for bests, personal bests or records.',
      messageParams: {name: d.name, lap: lap, time: (time / 1000).toFixed(3)},
      buttons: [{
        text: 'Cancel',
        role: 'cancel'
      }, {
        text: deleted ? 'Restore' : 'Delete',
        role: deleted ? undefined : 'destructive',
        handler: () => {
          this.setLapDeleted(d, lap, !deleted).catch(error => {
            this.logger.error('Error changing lap time', error);
          });
        }
      }]
    });
  }

  private async setLapDeleted(d: DriverReport, lap: number, deleted: boolean) {
    const history = await firstValueFrom(this.settings.getHistory());
    const record = history.sessions.find(s => s.id == this.record?.id);
    const result = record?.results.find(r => r.id == d.result.id);
    if (!result) {
      return;
    }
    const laps = new Set(result.deleted || []);
    if (deleted) {
      laps.add(lap);
    } else {
      laps.delete(lap);
    }
    const updated: SessionResult = Object.assign({}, result, {
      deleted: laps.size ? [...laps].sort((a, b) => a - b) : undefined
    });
    updated.best = getBestTimes(updated);
    const updatedHistory = saveSession(history, Object.assign({}, record, {
      results: record.results.map(r => r === result ? updated : r)
    }));
    await this.settings.setHistory(updatedHistory);
    this.logger.info((deleted ? 'Deleted' : 'Restored') + ' lap ' + lap + ' of car ' + (result.id + 1) + ' in session ' + record.id);
    // the track record may have been that lap, or may be that lap again
    if (record.track && result.id < 6) {
      const tracks = await firstValueFrom(this.settings.getTracks());
      const time = getLapTimes(result)[lap - 1];
      const changed = deleted
        ? removeRecordLap(tracks, updatedHistory, record.track, record.mode, time, result.id)
        : setTrackRecord(tracks, record.track, {time, name: result.name, car: result.id, date: record.date, mode: record.mode});
      if (changed) {
        await this.settings.setTracks(changed);
      }
    }
  }

  pitFastest(d: DriverReport) {
    return (Math.min(...d.pitTimes) / 1000).toFixed(1);
  }

  pitTotal(d: DriverReport) {
    return (d.pitTimes.reduce((a, b) => a + b, 0) / 1000).toFixed(1);
  }

  sectorClass(d: DriverReport, k: number) {
    const time = d.stats.bestSectors[k];
    return {allbest: time !== undefined && time == this.sessionBest[k + 1]};
  }

  select(d: DriverReport) {
    this.selected = this.selected === d ? null : d;
  }

  trackDriver(_: number, d: DriverReport) {
    return d.result.id;
  }

  async share() {
    const record = this.record;
    if (!record) {
      return;
    }
    const lines = [
      [this.translate.instant(this.modeName), record.trackName, new Date(record.date).toLocaleString()].filter(s => s).join(' \u00b7 ')
    ];
    for (const d of this.drivers) {
      const best = d.stats.best ? (d.stats.best / 1000).toFixed(3) : '-';
      lines.push(`${d.position}. ${d.name}  ${d.laps} ${this.translate.instant('Laps')}  ${d.gap || ''}  ${this.translate.instant('Best')} ${best}`.replace(/\s+/g, ' ').trim());
    }
    for (const h of this.highlights) {
      lines.push(`${h.title}: ${h.name} ${h.value}`);
    }
    const text = lines.join('\n');
    const subject = 'Pit Wall \u00b7 ' + lines[0];
    try {
      if (this.app.share) {
        await this.app.share(subject, text);
      } else if ((navigator as any).share) {
        await (navigator as any).share({title: subject, text});
      } else {
        await navigator.clipboard.writeText(text);
        this.toast.showShortCenter('Results copied');
      }
    } catch (error) {
      this.logger.error('Error sharing results', error);
    }
  }
}
