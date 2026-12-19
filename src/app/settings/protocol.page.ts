import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';

import { EMPTY, Subscription, interval, merge } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';

import { ControlUnit } from '../carrera';
import { AppService, ControlUnitService, I18nToastService, LoggingService } from '../services';

import {
  Certainty, describeCommand, describeStatus, describeTimer, hex, isStatus, isTimer, isVersion,
  nibble, printable, statusByteLabel
} from './protocol-monitor';

const MAX_ENTRIES = 1000;
const SHOWN_ENTRIES = 200;
const CHANGED_HIGHLIGHT_MS = 2000;

interface Entry {
  time: number;
  direction: 'in' | 'out';
  kind: 'status' | 'timer' | 'version' | 'unknown' | 'command';
  text: string;
  hex: string;
  ascii: string;
}

interface Cell {
  index: number;
  char: string;
  value: number;
  label: string;
  certainty: Certainty;
  changes: number;
  changedAt: number;
}

// Shows the raw messages exchanged with the Control Unit, to find out what
// undocumented parts of the protocol mean. It only listens: nothing new is sent.
@Component({
    templateUrl: 'protocol.page.html',
    styleUrls: ['protocol.page.scss'],
    standalone: false
})
export class ProtocolPage implements OnDestroy, OnInit {

  connected = false;

  paused = false;

  logFuel = false;

  logTimers = true;

  cells: Cell[] = [];

  decodedStatus = '';

  entries: Entry[] = [];

  received = 0;

  private lastStatus: number[] = null;

  private dirty = false;

  private subscription = new Subscription();

  constructor(
    private app: AppService,
    private cu: ControlUnitService,
    private logger: LoggingService,
    private ref: ChangeDetectorRef,
    private toast: I18nToastService)
  {}

  ngOnInit() {
    this.subscription.add(this.cu.pipe(
      switchMap((cu: ControlUnit) => {
        this.connected = !!cu;
        this.dirty = true;
        return cu ? merge(
          cu.getRawData().pipe(map(view => ({direction: 'in' as const, bytes: view.getBytes()}))),
          cu.getSentData().pipe(map(view => ({direction: 'out' as const, bytes: view.getBytes()})))
        ) : EMPTY;
      })
    ).subscribe(({direction, bytes}) => {
      if (direction == 'in') {
        this.onReceived(bytes);
      } else {
        this.add('out', 'command', describeCommand(bytes), bytes);
      }
    }));
    // messages arrive many times a second: redraw at most four times a second
    this.subscription.add(interval(250).subscribe(() => {
      if (this.dirty) {
        this.dirty = false;
        this.ref.detectChanges();
      }
    }));
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
  }

  get shownEntries() {
    return this.entries.slice(0, SHOWN_ENTRIES);
  }

  isRecent(cell: Cell) {
    return Date.now() - cell.changedAt < CHANGED_HIGHLIGHT_MS;
  }

  togglePause() {
    this.paused = !this.paused;
  }

  clear() {
    this.entries = [];
    this.received = 0;
    this.cells.forEach(cell => cell.changes = 0);
    this.dirty = true;
  }

  async share() {
    const lines = this.entries.slice().reverse().map(e => {
      return [new Date(e.time).toISOString(), e.direction, e.kind, e.text, e.hex, e.ascii].join('\t');
    });
    if (this.lastStatus) {
      lines.unshift('last status\t' + this.lastStatus.map(hex).join(' ') + '\t' + printable(this.lastStatus));
    }
    const text = lines.join('\n');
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

  private onReceived(bytes: number[]) {
    if (this.paused) {
      return;
    }
    this.received++;
    if (isStatus(bytes)) {
      this.onStatus(bytes);
    } else if (isTimer(bytes)) {
      if (this.logTimers) {
        this.add('in', 'timer', describeTimer(bytes), bytes);
      }
    } else if (isVersion(bytes)) {
      this.add('in', 'version', 'firmware version ' + String.fromCharCode(...bytes.slice(1, 5)), bytes);
    } else {
      this.add('in', 'unknown', 'unknown message', bytes);
    }
    this.dirty = true;
  }

  private onStatus(bytes: number[]) {
    const now = Date.now();
    const previous = this.lastStatus;
    const changed: string[] = [];
    this.cells = bytes.map((byte, index) => {
      const old = this.cells[index];
      const label = statusByteLabel(index);
      const cell: Cell = {
        index: index,
        char: byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '·',
        value: nibble(byte),
        label: label.label,
        certainty: label.certainty,
        changes: old ? old.changes : 0,
        changedAt: old ? old.changedAt : 0
      };
      if (previous && previous[index] !== byte) {
        cell.changes++;
        cell.changedAt = now;
        const isFuel = index >= 2 && index <= 9;
        const isChecksum = index == 15;  // changes along with everything else
        if (!isChecksum && (!isFuel || this.logFuel)) {
          changed.push(`${label.label} ${nibble(previous[index] ?? 0)}→${nibble(byte)}`);
        }
      }
      return cell;
    });
    this.decodedStatus = describeStatus(bytes);
    if (!previous || previous.length != bytes.length) {
      this.add('in', 'status', 'status: ' + this.decodedStatus, bytes);
    } else if (changed.length) {
      this.add('in', 'status', 'changed: ' + changed.join(', '), bytes);
    }
    this.lastStatus = bytes;
  }

  private add(direction: 'in' | 'out', kind: Entry['kind'], text: string, bytes: number[]) {
    if (this.paused && direction == 'out') {
      return;
    }
    this.entries.unshift({
      time: Date.now(),
      direction: direction,
      kind: kind,
      text: text,
      hex: bytes.map(hex).join(' '),
      ascii: printable(bytes)
    });
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.length = MAX_ENTRIES;
    }
    this.dirty = true;
  }
}
