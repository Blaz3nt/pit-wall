import { Component, Inject, Input, OnDestroy, OnInit } from '@angular/core';

import { Platform } from '@ionic/angular';

import { EMPTY, Observable, Subscription, from } from 'rxjs';
import { catchError, filter, mergeMap, scan, take, tap } from 'rxjs/operators';

import { AppSettings } from '../app-settings';
import { Backend } from '../backend';
import { Peripheral } from '../carrera';
import { I18nToastService, LoggingService } from '../services';

@Component({
    selector: 'connections',
    templateUrl: 'connections.component.html',
    standalone: false
})
export class ConnectionsComponent implements OnDestroy, OnInit {

  @Input() selected: Peripheral;

  peripherals: Observable<Peripheral[]>;

  private backendFilter: string;

  private demoControlUnit = false;

  private subscription = new Subscription();

  constructor(@Inject(Backend) private backends: Backend[],
    private logger: LoggingService,
    private platform: Platform,
    private settings: AppSettings,
    private toast: I18nToastService)
  {}

  ngOnInit() {
    // scan once the settings are known, and again when the demo or backend
    // settings change; scanning before they had loaded left the Demo Control
    // Unit out of the list until the app was restarted
    this.subscription.add(this.settings.getConnection().subscribe(value => {
      const changed = !this.initialized
        || this.demoControlUnit != value.demoControlUnit
        || this.backendFilter != value.backendFilter;
      this.demoControlUnit = value.demoControlUnit;
      this.backendFilter = value.backendFilter;
      this.initialized = true;
      if (changed) {
        this.scan();
      }
    }));
  }

  private initialized = false;

  scan() {
    this.platform.ready().then(() => {
      const scans = this.backends.filter(backend => {
        if (backend.type == 'demo') {
          return this.demoControlUnit;
        } else if (this.backendFilter) {
          return this.backendFilter.includes(backend.type);
        } else {
          return true;
        }
      }).map(backend => backend.scan().pipe(
        catchError(e => {
          this.logger.error('Scan error:', e);
          this.toast.showLongCenter(e.toString()); // TODO: key with param?
          return EMPTY;
        })
      ));
      this.peripherals = from(scans).pipe(
        mergeMap(value => value),
        tap(device => {
          // automatically connect to first paired Web Bluetooth/Serial device
          this.logger.info('selected device', device);
          if (!this.selected && (device.type == 'web-bluetooth' || device.type == 'web-serial')) {
            this.onSelect(device);
          }
        }),
        scan((result, device) => {
          return result.concat(device);
        }, [])
      );
    });
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
  }

  onSelect(peripheral: Peripheral) {
    this.settings.getConnection().pipe(take(1)).subscribe((connection) => {
      this.settings.setConnection(Object.assign({}, connection, {
        type: peripheral.type,
        name: peripheral.name,
        address: peripheral.address
      }));
    });
  }
}
