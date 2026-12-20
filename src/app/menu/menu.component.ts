import { Component, Input, OnChanges, SimpleChanges, ViewChild } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';

import { ModalController, NavController } from '@ionic/angular';

import { filter, take } from 'rxjs/operators';

import { AppSettings, RaceOptions } from '../app-settings';
import { ControlUnit } from '../carrera';
import { RaceSettingsComponent } from '../rms';
import { AppService, I18nAlertService, LoggingService } from '../services';
import { DriversPage } from '../drivers';
import { SettingsPage } from '../settings';
import { TuningPage } from '../tuning';

import { ConnectionsComponent } from './connections.component';

@Component({
    selector: 'menu',
    templateUrl: 'menu.component.html',
    styleUrls: ['menu.component.scss'],
    standalone: false
})
export class MenuComponent implements OnChanges {

  @Input() cu: ControlUnit;

  mode: boolean;

  open: boolean;

  version: Promise<string>;

  exitApp: () => void = null;

  driversPage = DriversPage;
  tuningPage = TuningPage;
  settingsPage = SettingsPage;

  initialized = false;

  @ViewChild(ConnectionsComponent) connections : ConnectionsComponent;

  // the session currently on screen, highlighted in the menu
  activeSession: 'practice' | 'qualifying' | 'race' | null = null;

  // only the race screen shows the menu button, so only allow swiping the
  // menu open there; elsewhere Android's swipe-back gesture opened it
  swipeGesture = true;

  constructor(
    private app: AppService,
    private logger: LoggingService,
    private settings: AppSettings,
    private alert: I18nAlertService,
    private mod: ModalController,
    private nav: NavController,
    router: Router)
  {
    if (app.exit) {
      this.exitApp = () => this.onExitApp();
    }
    // the menu lives as long as the app, so this subscription needs no cleanup
    router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: NavigationEnd) => {
      const match = /^\/rms\/(practice|qualifying|race)\b/.exec(event.urlAfterRedirects);
      this.activeSession = match ? match[1] as 'practice' | 'qualifying' | 'race' : null;
      this.swipeGesture = /^\/rms\//.test(event.urlAfterRedirects);
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if ('cu' in changes) {
      this.mode = !!this.cu;
      this.version = this.getVersion();
    }
  }

  onMenuOpen() {
    if (!this.initialized && this.connections) {
      // workaround for Web Bluetooth/Serial: need user gesture for scanning
      if ((navigator as any).bluetooth || (navigator as any).serial) {
        this.connections.scan();
      }
      this.initialized = true;
    }
    this.open = true;
  }

  onMenuClose() {
    this.mode = !!this.cu;
    this.open = false;
  }

  onMenuToggle() {
    this.mode = !this.mode;
  }

  reconnect() {
    if (this.cu) {
      this.logger.info('Reconnecting to', this.cu.peripheral);
      this.cu.reconnect().then(() => {
        this.version = this.getVersion();
      });
    }
  }

  // free practice gets a short setup screen too: the track and who's driving
  startPractice() {
    return this.mod.create({
      component: RaceSettingsComponent,
      componentProps: new RaceOptions('practice')
    }).then(modal => {
      modal.onDidDismiss().then(detail => {
        if (detail.data) {
          this.nav.navigateRoot('rms/practice');
        }
      });
      modal.present();
    });
  }

  startQualifying() {
    this.settings.getQualifyingSettings().pipe(take(1)).subscribe((options) => {
      return this.mod.create({
        component: RaceSettingsComponent,
        componentProps: options
      }).then(modal => {
        modal.onDidDismiss().then(detail => {
          if (detail.data) {
            this.settings.setQualifyingSettings(detail.data).then(() => {
              this.nav.navigateRoot('rms/qualifying');
            });
          }
        });
        modal.present();
      });
    });
  }

  startRace() {
    this.settings.getRaceSettings().pipe(take(1)).subscribe((options) => {
      return this.mod.create({
        component: RaceSettingsComponent,
        componentProps: options
      }).then(modal => {
        modal.onDidDismiss().then(detail => {
          if (detail.data) {
            this.settings.setRaceSettings(detail.data).then(() => {
              this.nav.navigateRoot('rms/race');
            });
          }
        });
        modal.present();
      });
    });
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

  private getVersion() {
    const cu = this.cu;
    if (cu) {
      return cu.getVersion().then(v => {
        this.logger.info("Control Unit firmare version:", v);
        return v;
      });
    } else {
      return Promise.resolve(undefined);
    }
  }

  private exit() {
    this.logger.info('Exiting application');
    if (this.cu) {
      this.cu.disconnect().catch(error => {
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
