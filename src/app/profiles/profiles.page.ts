import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { NavController } from '@ionic/angular';

import { TranslateService } from '@ngx-translate/core';

import { Subscription, combineLatest, firstValueFrom } from 'rxjs';

import { AppSettings, Championships } from '../app-settings';
import { getDriverCode } from '../drivers/driver-code';
import { getModeName } from '../history/history';
import { I18nAlertService, LoggingService } from '../services';

import { Profile, getProfiles, profileKey, renameProfile } from './profiles';

// All driver profiles, or one in detail when the route has a key.
@Component({
    templateUrl: 'profiles.page.html',
    styleUrls: ['profiles.page.scss'],
    standalone: false
})
export class ProfilesPage implements OnDestroy, OnInit {

  profiles: Profile[] = [];

  profile: Profile = null;

  key: string = null;

  loaded = false;

  private subscription: Subscription;

  constructor(
    private route: ActivatedRoute,
    private settings: AppSettings,
    private alert: I18nAlertService,
    private logger: LoggingService,
    private nav: NavController,
    private translate: TranslateService) {}

  ngOnInit() {
    this.key = this.route.snapshot.paramMap.get('key');
    this.subscription = combineLatest([
      this.settings.getHistory(),
      this.settings.getTracks(),
      this.settings.getChampionships()
    ]).subscribe(([history, tracks, championships]) => {
      this.profiles = getProfiles(history, tracks, championships);
      this.profile = this.key ? this.profiles.find(p => p.key == this.key) || null : null;
      this.loaded = true;
    });
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
  }

  modeName(mode: string) {
    return getModeName(mode as any);
  }

  winRate(p: Profile) {
    return p.races ? Math.round(100 * p.wins / p.races) : 0;
  }

  showOptions() {
    const profile = this.profile;
    if (!profile) {
      return;
    }
    this.alert.show({
      header: profile.name,
      buttons: [{
        text: 'Rename',
        handler: () => {
          this.promptRename(profile);
        }
      }, {
        text: 'Remove driver',
        role: 'destructive',
        handler: () => {
          this.confirmRemove(profile);
        }
      }, {
        text: 'Cancel',
        role: 'cancel'
      }]
    });
  }

  private async promptRename(profile: Profile) {
    const others = this.profiles.filter(p => p.key != profile.key).map(p => p.name).join(', ');
    this.alert.show({
      header: 'Rename',
      message: others ? 'To merge with another driver, use their name: {{names}}' : undefined,
      messageParams: {names: others},
      inputs: [{name: 'name', type: 'text', value: profile.name}],
      buttons: [{
        text: 'Cancel',
        role: 'cancel'
      }, {
        text: 'OK',
        handler: data => {
          const name = (data?.name || '').trim();
          if (name && name != profile.name) {
            this.rename(profile, name).catch(error => this.logger.error('Error renaming driver', error));
          }
        }
      }]
    });
  }

  private confirmRemove(profile: Profile) {
    this.alert.show({
      header: 'Remove driver',
      message: 'Remove {{name}}? Their laps stay in the session results, but no longer belong to a driver. Championships are not changed.',
      messageParams: {name: profile.name},
      buttons: [{
        text: 'Cancel',
        role: 'cancel'
      }, {
        text: 'Remove',
        role: 'destructive',
        handler: () => {
          this.rename(profile, undefined).catch(error => this.logger.error('Error removing driver', error));
        }
      }]
    });
  }

  // renames (or, with no name, removes) a driver in the history, the cars
  // and, when renaming, the championships
  private async rename(profile: Profile, name: string) {
    const [history, drivers, championships] = await Promise.all([
      firstValueFrom(this.settings.getHistory()),
      firstValueFrom(this.settings.getDrivers()),
      firstValueFrom(this.settings.getChampionships())
    ]);
    await this.settings.setHistory(renameProfile(history, profile.key, name));
    const cars = drivers.map(d => Object.assign({}, d));
    let carsChanged = false;
    cars.forEach((d, i) => {
      if (d.name && profileKey(d.name) == profile.key) {
        d.name = name;
        d.code = name ? getDriverCode(name, cars.filter((_, j) => j != i).map(o => o.code)) : undefined;
        carsChanged = true;
      }
    });
    if (carsChanged) {
      await this.settings.setDrivers(cars);
    }
    if (name) {
      const updated = Object.assign(new Championships(), championships, {
        championships: championships.championships.map(c => Object.assign({}, c, {
          rounds: c.rounds.map(r => Object.assign({}, r, {
            results: r.results.map(x => profileKey(x.name) == profile.key ? Object.assign({}, x, {name}) : x)
          }))
        }))
      });
      await this.settings.setChampionships(updated);
    }
    this.logger.info((name ? 'Renamed driver ' + profile.name + ' to ' + name : 'Removed driver ' + profile.name));
    this.nav.navigateBack(name ? ['/profiles', profileKey(name)] : '/profiles');
  }

  trackProfile(_: number, p: Profile) {
    return p.key;
  }
}
