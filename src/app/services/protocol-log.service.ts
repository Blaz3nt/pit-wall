import { Injectable, OnDestroy } from '@angular/core';

import { EMPTY, Subscription, merge } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';

import { ControlUnit } from '../carrera';
import {
  Certainty, describeCommand, describeStatus, describeTimer, hex, isStatus, isTimer, isVersion,
  nibble, printable, statusByteLabel
} from '../settings/protocol-monitor';

import { ControlUnitService } from './control-unit.service';

// about an hour of racing with six cars, lap timings included
const MAX_ENTRIES = 20000;

export interface ProtocolEntry {
  time: number;
  direction: 'in' | 'out' | 'note';
  kind: 'status' | 'timer' | 'version' | 'unknown' | 'command' | 'mark';
  text: string;
  hex: string;
  ascii: string;
}

export interface ProtocolCell {
  index: number;
  char: string;
  value: number;
  label: string;
  certainty: Certainty;
  changes: number;
  changedAt: number;
}

// Records the messages exchanged with the Control Unit all the time, not only
// while the protocol monitor is open, so a problem at the track can be looked
// at afterwards. Marks set from the race screen go into the same log.
@Injectable({
  providedIn: 'root'
})
export class ProtocolLogService implements OnDestroy {

  connected = false;

  paused = false;

  logFuel = false;

  logTimers = true;

  cells: ProtocolCell[] = [];

  decodedStatus = '';

  // newest first
  entries: ProtocolEntry[] = [];

  received = 0;

  lastStatus: number[] = null;

  // bumped on every change, so a view knows when to redraw
  version = 0;

  private subscription: Subscription;

  constructor(cu: ControlUnitService) {
    this.subscription = cu.pipe(
      switchMap((cu: ControlUnit) => {
        this.connected = !!cu;
        this.version++;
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
    });
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
  }

  clear() {
    this.entries = [];
    this.received = 0;
    this.cells.forEach(cell => cell.changes = 0);
    this.version++;
  }

  // a note at this moment, e.g. "car 2 stopped"; returns the entry so its
  // text can be filled in once the driver has said what happened
  mark(text: string) {
    const entry: ProtocolEntry = {
      time: Date.now(),
      direction: 'note',
      kind: 'mark',
      text: text,
      hex: '',
      ascii: ''
    };
    this.push(entry);
    return entry;
  }

  updateMark(entry: ProtocolEntry, text: string) {
    entry.text = text;
    this.version++;
  }

  toText() {
    const lines = this.entries.slice().reverse().map(e => {
      return [new Date(e.time).toISOString(), e.direction, e.kind, e.text, e.hex, e.ascii].join('\t');
    });
    if (this.lastStatus) {
      lines.unshift('last status\t' + this.lastStatus.map(hex).join(' ') + '\t' + printable(this.lastStatus));
    }
    return lines.join('\n');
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
    this.version++;
  }

  private onStatus(bytes: number[]) {
    const now = Date.now();
    const previous = this.lastStatus;
    const changed: string[] = [];
    this.cells = bytes.map((byte, index) => {
      const old = this.cells[index];
      const label = statusByteLabel(index);
      const cell: ProtocolCell = {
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

  private add(direction: 'in' | 'out', kind: ProtocolEntry['kind'], text: string, bytes: number[]) {
    if (this.paused && direction == 'out') {
      return;
    }
    this.push({
      time: Date.now(),
      direction: direction,
      kind: kind,
      text: text,
      hex: bytes.map(hex).join(' '),
      ascii: printable(bytes)
    });
  }

  private push(entry: ProtocolEntry) {
    this.entries.unshift(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.length = MAX_ENTRIES;
    }
    this.version++;
  }
}
