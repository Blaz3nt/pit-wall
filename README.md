# Pit Wall [![CI build status](https://img.shields.io/github/actions/workflow/status/Blaz3nt/pit-wall/ci.yml)](https://github.com/Blaz3nt/pit-wall/actions/workflows/ci.yml)

Pit Wall is a race management app for Carrera® DIGITAL 124/132 slot
car tracks, built for running race nights from a tablet at the side of
the track. It is based on [Open Lap](https://github.com/tkem/openlap)
by Thomas Kemmer.

**[Try it in your browser](https://blaz3nt.github.io/pit-wall/)** ·
**[Download for Android](https://github.com/Blaz3nt/pit-wall/releases/latest)**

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

<table>
  <tr>
    <td><img src="docs/screenshots/pit-wall.png" alt="Race on the pit wall view: gaps, delta, fuel, range, pit strategy and pit stop timers"></td>
    <td><img src="docs/screenshots/race-report.png" alt="Race report with podium and highlights"></td>
  </tr>
  <tr>
    <td align="center">Pit wall view: gaps, fuel range, pit calls and live pit stop timers</td>
    <td align="center">Race report: podium, fastest lap, fastest pit stop and more</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/lap-chart.png" alt="Lap time chart for every driver"></td>
    <td><img src="docs/screenshots/driver-profile.png" alt="Driver profile with wins, podiums and recent races"></td>
  </tr>
  <tr>
    <td align="center">Lap times, positions and gaps, lap by lap</td>
    <td align="center">Driver profiles that build up over every race night</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/race-setup.png" alt="Race setup: laps, time, drivers and starting grid"></td>
    <td><img src="docs/screenshots/menu.png" alt="Menu with sessions, championship, results, profiles and tracks"></td>
  </tr>
  <tr>
    <td align="center">Race setup</td>
    <td align="center">Everything one tap away from the race screen</td>
  </tr>
</table>

Pit Wall is designed for a tablet beside the track, and also works on
phones (upright or sideways) and in a desktop browser.


Try It in Your Browser
------------------------------------------------------------------------

Open **https://blaz3nt.github.io/pit-wall/** on any phone, tablet or
computer. Nothing to install.

- **Just looking?** Go to **Settings → Connection**, turn on **Demo
  Control Unit**, then pick it from the menu (☰) to race simulated cars.
- **Racing for real?** Use Chrome or Edge on a computer or an Android
  device to connect to your Control Unit with Carrera® Bluetooth Connect
  or a USB cable. Safari, iPhones and iPads can't connect to a Control
  Unit from a web page, but the demo works there.
- **Keep it handy:** Chrome and Edge offer to install Pit Wall as an
  app, so it opens from your home screen or desktop like any other.

Your drivers, race history and settings are stored in that browser on
that device only.

Some features, such as the start light and pace car buttons, require
Carrera® Control Unit firmware version 5331 or higher. Check Lane
support requires at least firmware version 5336.


Installing on Android
------------------------------------------------------------------------

Pit Wall runs on Android 8.1 or newer. Until it is on Google Play, you
can install it straight from GitHub. You do not need developer mode or
a computer.

1. On your phone or tablet, open the [latest
   release](https://github.com/Blaz3nt/pit-wall/releases/latest) and
   tap the `PitWall-x.y.z.apk` file under **Assets** to download it.
2. When the download finishes, tap it (or open it from the **Files**
   app, under **Downloads**).
3. Android will say that your browser or Files app isn't allowed to
   install unknown apps. Tap **Settings**, turn on **Allow from this
   source**, then go back.
4. Tap **Install**. If Play Protect warns that the app is from an
   unknown developer, tap **More details** and then **Install anyway**.
5. Open Pit Wall and allow Bluetooth (and, on older Android versions,
   location) access when asked; Pit Wall only uses it to find the
   Control Unit. Then tap the menu button (☰) at the top left and pick
   your Carrera® Bluetooth Connect or USB connection.

No Control Unit at hand? Turn on **Settings → Connection → Demo Control
Unit** and pick it from the menu to try Pit Wall with simulated cars.

You can turn **Allow from this source** off again afterwards. To update,
download the newer APK and install it over the top: your drivers, cars
and race history are kept. If Android says the app "conflicts with an
existing package", you have a build signed with a different key, such
as a test build; uninstall that first (this deletes its data).

Every release lists the SHA-256 checksum of the APK and the signing
certificate fingerprint, if you want to check your download.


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
