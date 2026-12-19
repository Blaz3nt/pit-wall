# Pit Wall [![CI build status](https://img.shields.io/github/actions/workflow/status/Blaz3nt/pit-wall/ci.yml)](https://github.com/Blaz3nt/pit-wall/actions/workflows/ci.yml)

Pit Wall is a race management app for Carrera® DIGITAL 124/132 slot
car tracks, built for running race nights from a tablet at the side of
the track. It is based on [Open Lap](https://github.com/tkem/openlap)
by Thomas Kemmer.

Pit Wall lets you

- connect via Bluetooth LE using [Carrera® Bluetooth
  Connect](https://carrera-toys.com/products/20030369-carrera-bluetooth-connect),
  or via USB.
- run free practice, qualifying, and lap or time based races, with a
  starting grid from qualifying.
- follow each car from the pit wall view: live delta to its best lap,
  intervals, fuel range and pit strategy, and a live pit stop clock.
- run championships with your own scoring, keep track records, and
  build up driver profiles with personal bests and head-to-heads.
- look back at every session in a race report with charts, lap tables,
  fastest pit stop and best fuel economy.
- get voice announcements for fastest laps, track records, low fuel and
  more.
- adjust speed, brake force and fuel tank size for each car, and set up
  the ghost and pace cars.
- measure up to three sector times using [Carrera® Check
  Lane](https://carrera-toys.com/products/20030371-check-lane) or
  compatible equipment.
- see the raw Control Unit messages in a protocol monitor.

Some features, such as the start light and pace car buttons, require
Carrera® Control Unit firmware version 5331 or higher. Check Lane
support requires at least firmware version 5336.


Building from Source
------------------------------------------------------------------------

Pit Wall is built using [Ionic](https://ionicframework.com/) and
[Apache Cordova](https://cordova.apache.org/).  To install the
necessary dependencies, first run

```
npm install
```

To test and develop the app in your browser, please follow the Ionic
CLI [installation
guide](https://ionicframework.com/docs/installation/cli), then run


```
ionic serve
```

To build the app version, please make sure you have everything needed
for [Android](https://ionicframework.com/docs/installation/android) or
[iOS](https://ionicframework.com/docs/installation/ios) development.
Then simply run

```
ionic cordova build android
```

or

```
ionic cordova build ios
```

Please refer to the [Ionic CLI](https://ionicframework.com/docs/cli/)
documentation for further information on how to run the application on
an actual device, or in a Web browser or emulator for testing.


Contributing Translations
------------------------------------------------------------------------

If you'd like to see Pit Wall in your native language, start by having
a look at the existing [translations](./src/assets/i18n).  Pit Wall
uses [ngx-translate](http://www.ngx-translate.com/) for
internationalization, which stores translations as simple
[JSON](http://www.json.org/) files.  Just take one of the existing
files and replace all foreign language text as you see fit.  When
you're done, please open a new issue - or even a full-fledged pull
request, if you like - for submitting your translations.


License
------------------------------------------------------------------------

Pit Wall is based on [Open Lap](https://github.com/tkem/openlap),
copyright (c) 2016-2026 Thomas Kemmer. Changes and additions copyright
(c) 2026 Synclytics. See [NOTICE](./NOTICE).

Open Lap translations: Haarman (Nederlands), SdiF (Italiano), Maikeru
(Español), nico12 (Français), Ludevik (Slovak), Ilduario (Português),
Antoni-Czaplicki (Polish), bembee (Hungarian). Open Lap iOS support:
[softyde](https://github.com/softyde),
[elliot2extreme](https://github.com/elliot2extreme).

Licensed under the [Apache License, Version
2.0](http://www.apache.org/licenses/LICENSE-2.0).

Carrera® and Carrera AppConnect® are registered trademarks of Carrera
Toys GmbH. Pit Wall is not an official Carrera® product, and is not
affiliated with or endorsed by Carrera Toys GmbH.

Thanks to Stephan Heß (a.k.a. [slotbaer](http://www.slotbaer.de/)) for
working out the Control Unit protocol.
