import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';

import { Subscription, interval } from 'rxjs';

import { AppService, I18nToastService, LoggingService, ProtocolCell, ProtocolLogService } from '../services';

const SHOWN_ENTRIES = 200;
const CHANGED_HIGHLIGHT_MS = 2000;

// Shows the raw messages exchanged with the Control Unit, to find out what
// undocumented parts of the protocol mean. It only listens: nothing new is
// sent. The messages are recorded all the time by ProtocolLogService, so
// what happened during a race can be looked at here afterwards.
@Component({
    templateUrl: 'protocol.page.html',
    styleUrls: ['protocol.page.scss'],
    standalone: false
})
export class ProtocolPage implements OnDestroy, OnInit {

  private shown = -1;

  private subscription = new Subscription();

  constructor(
    private app: AppService,
    public log: ProtocolLogService,
    private logger: LoggingService,
    private ref: ChangeDetectorRef,
    private toast: I18nToastService)
  {}

  ngOnInit() {
    // messages arrive many times a second: redraw at most four times a second
    this.subscription.add(interval(250).subscribe(() => {
      if (this.shown != this.log.version) {
        this.shown = this.log.version;
        this.ref.detectChanges();
      }
    }));
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
  }

  get connected() { return this.log.connected; }
  get paused() { return this.log.paused; }
  get cells() { return this.log.cells; }
  get decodedStatus() { return this.log.decodedStatus; }
  get entries() { return this.log.entries; }
  get received() { return this.log.received; }

  get logFuel() { return this.log.logFuel; }
  set logFuel(value: boolean) { this.log.logFuel = value; }
  get logTimers() { return this.log.logTimers; }
  set logTimers(value: boolean) { this.log.logTimers = value; }

  get shownEntries() {
    return this.log.entries.slice(0, SHOWN_ENTRIES);
  }

  isRecent(cell: ProtocolCell) {
    return Date.now() - cell.changedAt < CHANGED_HIGHLIGHT_MS;
  }

  togglePause() {
    this.log.paused = !this.log.paused;
    this.log.version++;
  }

  clear() {
    this.log.clear();
  }

  async share() {
    const text = this.log.toText();
    try {
      if (this.app.share) {
        await this.app.share('Pit Wall protocol log', text);
      } else {
        await navigator.clipboard.writeText(text);
        this.toast.showShortCenter('Protocol log copied');
      }
    } catch (error) {
      this.logger.error('Error sharing protocol log', error);
    }
  }
}
