# Hosanna Live

**Free, open-source church presentation software.** One computer at church runs Hosanna Live and drives the screens. Anyone on the team controls it from a phone, tablet or laptop over the church Wi-Fi, in the browser, with nothing to install. It replaces PowerPoint + AnyDesk.

*Softuer falas dhe me burim të hapur për prezantime në kishë. Një kompjuter në kishë drejton ekranet; çdokush nga ekipi e kontrollon nga telefoni ose tableti përmes Wi-Fi-së, pa instaluar asgjë.*

## Download

**[⬇ Download for Windows (.exe)](https://github.com/UncleKraken/hosanna-live/releases/download/v0.4.0-test.8/Hosanna-Live-Setup-0.4.0-test.8.exe)**

[Windows without installing (.exe)](https://github.com/UncleKraken/hosanna-live/releases/download/v0.4.0-test.8/Hosanna-Live-Portable-0.4.0-test.8.exe) · [Mac (.dmg)](https://github.com/UncleKraken/hosanna-live/releases/download/v0.4.0-test.8/Hosanna-Live-0.4.0-test.8-mac.dmg) · [All versions](https://github.com/UncleKraken/hosanna-live/releases) · [How to install](#install) · [Code signing policy](https://unclekraken.github.io/hosanna-live/code-signing.html)

This is test build 0.4.0-test.8. If Windows warns you, click **More info**, then **Run anyway**.

**Do you use Keynote (`.key`) or old PowerPoint (`.ppt`) files, or OpenDocument slides (`.odp`)?** Then also install the free **[LibreOffice](https://www.libreoffice.org/download/)** on the church computer, and restart Hosanna Live. It is needed to open those files directly. Normal PowerPoint (`.pptx`), PDF and ProPresenter files work without it.

*Shkarko për Windows me lidhjen e parë. Nëse Windows të paralajmëron, kliko **More info**, pastaj **Run anyway**. Për skedarët Keynote (`.key`) ose PowerPoint të vjetër (`.ppt`), instalo edhe programin falas [LibreOffice](https://www.libreoffice.org/download/) në kompjuterin e kishës dhe rihap Hosanna Live. Skedarët e zakonshëm PowerPoint (`.pptx`), PDF dhe ProPresenter punojnë pa të.*

> Status: **v0.4, the first public release**. It runs a real service end to end (songs, Bible, countdowns, messages, phone and tablet control), but expect rough edges and please [report problems](https://github.com/UncleKraken/hosanna-live/issues). The apps are not code-signed yet, so Windows and macOS ask you to confirm once (see [Install](#install)).

![Live mode on the church computer](docs/screenshots/live.jpg)

## What it does today

- **Easy the first time, quick every time after.** On first launch a three-step welcome asks for the language, which screen is the projector (each screen flashes its number) and how to start: a ready-made demo service, importing from your old app, or empty. A new service starts from simple cards ("What do you want to show?") or a template (Sunday service, Youth night, Prayer meeting). A labelled side rail (Service, Songs, Bible, Text, Media, Timers, Import) replaces hidden menus, and short first-time tips explain each screen once.
- **Every control explains itself.** Hover any button (or long-press it on a touch screen) for a one-line hint and its keyboard shortcut. Hints can be turned off, and the tour replayed, in Settings.
- **Touch friendly everywhere**, the church computer included: on a touch screen every control grows to a fingertip size (44 px or more), and long-press shows the hint instead of clicking.
- **Full Settings page** with search: language and appearance, screens and outputs (choose the audience and stage screen, identify screens, single-screen mode), connected devices, keyboard and clicker shortcuts, and advanced options.
- **Plan the whole service once, run it with one button.** The **Plan** screen holds every service: give it a date and start time, then add songs, Bible readings, sermon slides, announcements, pictures and videos, countdowns and section headings (Worship, Word, Response). Drag parts into order (mouse or finger), set how long each takes and add notes for the team; every part shows its clock time and the service shows its total length. Changes save by themselves, and nothing in the planner touches the screen. Save a service as a template, copy last week's, or copy the running order as text for WhatsApp or email. Press **Run this service** and, in Live, **Next** (→, Space or a clicker) goes through every slide of every part in order; on the last slide the button says what comes next, done parts are ticked, and `N` jumps to the next part. If you remove the part that is on screen, the screen keeps showing it.
- **Two modes on the church computer, like PowerPoint.** *Prepare* is where you check the slides and build the look: songs, Bible passages, text slides, countdowns, fonts, colours, backgrounds (colours, gradients, your own images and videos) and animations. Nothing you do there touches the screen until you press **Show now** or **Use this look on screen**. *Live* shows big slide thumbnails coloured by song part, a large *On screen now* and *Next*, and only the buttons you need during a service (Clear text, Logo, Black).
- **Stage screens for the band.** A screen only the band, singers and preacher see (a monitor on the stage, a TV, or any tablet or phone at `/stage`). Four layouts: **Lyrics** (what is on screen now, very big, and the next part), **Chords** (chords above the words, with its own transpose), **Slides** (the real slide now and next, with speaker notes) and **Clock & timers** (for the preacher). A top bar always shows the song part, the clock, the shared timer, any countdown and how long until the service ends, and warns when the church screen is black. The operator chooses the default layout in Settings › Screens; each screen can pick its own from a hidden options button or a link like `/stage?layout=chords&size=1.3`.
- **Talk to the band without the church seeing.** Send a private message to the stage screens and team tablets ("Repeat the chorus", "Please wrap up", or your own words) with one tap; it blinks so they notice. The church screen still has its own message bar for announcements.
- **One shared timer.** Start a sermon countdown from the operator screen or the preacher's tablet, and every stage screen shows the same time, turning amber near the end and red when over. Set when the service should end to show the time left.
- **Design your own slides, like PowerPoint or Canva.** Open **Slides** in the left rail and press **New slides** (or **Edit** on any presentation) and you get a big slide to work on: add **text boxes, pictures (PNG keeps its see-through parts), videos and shapes**, drag them anywhere, resize, turn and layer them, pick from bundled fonts (Montserrat, Oswald, Bebas Neue, Playfair, Lora, Nunito, Caveat, all offline), colours, outlines and boxes behind text. Drop or paste pictures straight onto the slide. Every button explains itself when you hover over it (press and hold on a tablet), and it works by touch: drag with a finger, pinch to resize, twist to turn, double-tap to type.
  - **Animations:** each item can come in (Fade, Rise, Drop, Zoom, Pop, From left/right, Blur, and for text Typewriter, Word by word, Line by line), go out, and keep moving gently (slow zoom, float, pulse). **Animate in one click** gives a whole slide (or all slides) a matching style: Gentle, Rise, Bold, Cinematic, Word by word.
  - **Transitions** from a bar above the slide: Cut, Fade, **Smart move** (parts that are on both slides glide to their new place), Push, Zoom, Light flash, Rise, Cover, Blur, Wipe, Circle, Spin and Through black, with a speed slider and *Use on all slides*.
  - **Text effects** in one tap: Shadow, Outline, Glow, Neon, Gold, Box and Soft box, with glow colour and two-colour letters. Shapes include diamond, hexagon, star, arrow and chevron.
  - **Music and sound on slides:** a track starts when the slide goes live and plays on that slide only, through the presentation, or until stopped, with its own volume and repeat.
  - **Moving backgrounds (loops):** 35 ready loops made by the app itself (light rays, worship haze, stage lights, golden bokeh, clouds, ocean, aurora, starfield, a Christmas set with the Bethlehem star, candles and snow, Easter morning and more) under **Backgrounds** in the left rail. Change their colours and speed. No files, nothing to license, free to share. Your own video loops sit in the same library.
  - **Screen shape:** 16:9, 16:10 or 4:3, so older projectors show everything without cutting.
  - **Song look:** the same editor decides where lyrics and Bible verses sit on every slide, how they come in (for example word by word) and adds your logo or shapes to every song.
  - **Safe while live:** editing slides that are on screen never changes the screen; the new version shows when you move to another slide or press Show now.

  ![The slide editor: slides on the left, the big slide in the middle, animations on the right](docs/screenshots/slide-editor.jpg)
- **Videos, pictures and music.** The **Media** library keeps every welcome video, announcement picture and walk-in song in one place: drop files anywhere on the window (MP4, WebM, MOV, JPG, PNG, GIF, MP3, M4A, WAV, OGG, FLAC; up to 4 GB each), and each one shows its name, length and a still picture. Show a video full screen, play it on repeat, put it behind the words, or add it to the service and choose what happens when it ends (stop, play again, or go on to the next item). Play, pause, seek, repeat and volume work from the church computer **and from any phone or tablet**, and every screen stays on the same second. Music plays under the slides, fades in, and fades out gently with one button. Tick a few pictures to make an **announcement loop** that moves on by itself every few seconds until you move on.

![Media library and playback controls](docs/screenshots/media.jpg)
- **The worship team runs it from their tablets.** When a phone or tablet connects, it asks how it will be used:
  - **Singer:** big lyrics (with the second language), the next part, and a clock. Singers follow along and cannot change slides by accident.
  - **Musician:** the lyrics with chords above the words, **transpose and capo** (chords are re-spelled correctly), chords on/off, the next part and what is coming up.
  - **Preacher:** the slides and next slide, a clock, a sermon timer with time left of your chosen length, the item's notes and a tap-to-jump outline.

  Each device remembers its own text size, transpose, capo and sermon length. Messages sent from the church computer show on every team device too.
  - **Presentation operator:** the full Prepare and Live screens.

  Everyone can tap a song part (Verse 1, Chorus, Bridge…), swipe the slide left or right, or use the big Back and Next buttons. Arrow keys, number keys and presentation clickers work too. Tablets stay awake during the service.
- **Christmas looks:** from mid-November to 10 January, **Prepare** offers four one-click looks for songs and verses (Holy night, Candlelight, Red and gold, Winter forest), and one click brings your usual look back afterwards.

  ![The four Christmas looks on the church screen](docs/screenshots/christmas-screens.jpg)

- **Dark, light and Christmas themes**, four interface sizes, and per-device settings such as vibration on tap.
- **Control from any phone or tablet.** Android, iPhone, iPad, Windows or Mac: scan the QR code on the church computer, or type the 6-digit PIN. Each device gets its own key and can be disconnected at any time.
- **Songs as verses and choruses, not fixed slides.** Slides are generated, so they re-flow on any screen size or theme. Two languages on screen at once (for example Albanian and English).
- **Zero-effort song import.** Paste lyrics from anywhere. Hosanna Live finds the title, verses, chorus (even when nothing is labelled, it spots the repeated part), builds the usual order (V1 C V2 C B C C), keeps chords as chords, pulls out copyright and CCLI numbers, and repairs broken Albanian characters. It only asks you to check when it is unsure, and a fix is one tap.
- **Bring your library from your old app: drag and drop.** Drop files, whole folders or a ZIP anywhere on the church computer's window (or choose them). Hosanna Live works out what each file is, turns songs into verses and choruses with the right order, keeps chords, authors, copyright, CCLI numbers and translations, saves everything that is clear straight away and only asks about the few it is unsure of. Songs already in your library are spotted, not doubled.

  | From | What to drop | What you get |
  | --- | --- | --- |
  | FreeShow | `.show` files or the Shows folder | Songs with groups, layouts (as arrangements) and chords |
  | ProPresenter 7 | `.pro` files, `.probundle` or `.proplaylist` exports, or the library folder | Songs (groups, arrangements, CCLI, two languages), or **editable** slides: text, pictures, videos, shapes and backgrounds placed as in ProPresenter, with notes. Bundles bring their pictures and videos along; for a plain `.pro` drop the media files with it |
  | ProPresenter 4–6 | `.pro6`, `.pro5`, `.pro4`, `.pro6x`, `.pro6plx` | The same as ProPresenter 7 |
  | PowerPoint | `.pptx`, `.ppsx` | Lyrics decks become songs (repeated slides become the chorus). Other decks come in **editable**: every text box, picture, video, shape, table, background, music track, transition and entrance animation, placed as in PowerPoint, with speaker notes |
  | PDF | `.pdf` | A presentation, page by page, exactly as it looks |
  | OpenLP | OpenLyrics `.xml` exports, or OpenLP's `songs.sqlite` | Songs with verse order, chords, songbooks and translations |
  | OpenSong | song files | Songs with chords and presentation order |
  | CCLI SongSelect | `.usr` or lyrics `.txt` | Songs with CCLI number, authors and copyright |
  | ChordPro | `.cho`, `.chordpro`, `.chopro`, `.crd`, `.pro` | Songs with chords |
  | EasyWorship 6/7 | `Songs.db` + `SongWords.db` together, or a schedule (`.ewsx`) | All songs |
  | Keynote, old `.ppt`, `.odp` | the file | Exact slides when the free [LibreOffice](https://www.libreoffice.org/download/) is installed on the church computer; otherwise Hosanna Live explains how to export to PowerPoint or PDF |

  With LibreOffice installed, an **exact copy** (each slide as a picture) can be made as well; without it, save the deck as PDF for an exact copy. Keynote, Canva and Google Slides: download as PowerPoint to keep it editable, or as PDF for an exact copy. Imported presentations appear in the library next to songs, go into the service like anything else, show on every screen, and the preacher's tablet shows each slide's speaker notes.

  ![Files from other apps dropped into Hosanna Live: songs saved, one to check, a sermon from PowerPoint ready to show](docs/screenshots/import.jpg)
- **Find songs online, no typing or pasting.** Search your songs and the app also looks on song sites, then one click shows the song or adds it to the service. It comes in already split into verses and chorus, with chords, and is saved in your songs so it works offline afterwards.

  | Source | What you get |
  |---|---|
  | [Adhurojmë së Bashku](https://unclekraken.github.io/-Adhurojm-Se-Bashku/) | Albanian worship songs with chords and their English lines |
  | [Open Worship Songs](https://github.com/MarceloRemeseiro/open-worship-songs) | About 1,000 songs with chords in English, Spanish and Portuguese |
  | [LRCLIB](https://lrclib.net) | Lyrics (no chords) for songs in any language |
  | Worship Together (desktop app) | Opens the site inside Hosanna Live; its free ChordPro downloads go straight into your songs |

  Each source can be turned off in Settings › Online songs. Showing copyrighted songs still needs your church's CCLI licence.

  ![Way Maker found online with chords, ready to show](docs/screenshots/online-search.png)
- **Bible search that forgives typos.** Type a reference, a book name, a topic or a few words (`gjoni3 16`, `jhon 3 16`, `dashuria`, `bariu im`) and pick from the suggestions; tap chapter and verse numbers, use ↑ ↓ Enter, and Page Up/Down for the previous or next verse. References work in English, Albanian or any interface language: `jn 3 16`, `John 3:16-18`, `Gjoni 3:16`, `Giovanni 3:16`, `Ioan 3:16`, `Ιωάννης 3:16`, `Römer 8:28`, `1 kor 13`. The King James Version and an Albanian Bible (*Bibla e Shenjtë*, ALB) are included, and you can show both side by side. Import any other Bible your church may use from Settings: OSIS, USFX, USFM, Zefania, OpenSong, FreeShow, OpenLP, Beblia XML or CSV, also zipped.
- **Live controls:** next/back (also arrow keys, space and presentation clickers), 1–9 to jump to a song part, black screen, clear text, logo, undo, and emergency or nursery messages over any slide.
- **Countdowns** ("Service starts in 4:59") that keep time on every screen, and adjustable lines of lyrics per slide.
- **Livestream:** add `/output/stream` to OBS, vMix, Wirecast or Streamlabs as a browser source (1920 × 1080) and the lyrics, Bible verses and text follow the projector over your camera picture. Pick a bar, clean outlined words or a full-screen slide; top or bottom, centre or left; font, size, colours and box; see-through or a green, blue or black key for hardware mixers. Room-only things (announcement messages, black-outs) stay off the stream, and one switch (or the S key) hides the words during the sermon. Add `?style=clean&pos=top&bg=green&langs=1` and similar to a link to give a second source its own look. For NDI, send the OBS source out with the free DistroAV plugin. Set it up in Settings › Livestream.
- **Screens:** one screen (press F5 to show the output full screen and control from your phone), two screens (output goes to the projector automatically), or more (audience + stage). Any TV or second computer can show `/output/main`; the band can open `/stage` on any tablet or TV (lyrics, chords, slides or clock layouts).
- **Fast search** by title, songbook number or any line of lyrics, ignoring ë/e and ç/c.
- **Nine interface languages:** English, Albanian (Shqip), Italian, Greek, Romanian, Spanish, Portuguese, German and French. Pick one in the first-launch setup, in Settings, or on any phone. Every word comes from one file per language (`packages/i18n/locales/`), so adding a language needs no code, and anything not yet translated shows in English.
- **Fully offline.** Internet is never needed during a service.
- **Backup and sync: the same library at church and at home.** In *Settings › Backup and sync*:
  - **Sync between computers** through a folder that Google Drive, OneDrive, Dropbox or iCloud already keeps in step (Hosanna Live finds those folders and offers them with one click; no account or server of ours is needed). Songs, services, presentations, pictures, Bibles you added and shared settings (looks, languages) travel; screen choices stay on each computer. Each item is its own small file, so the cloud copies only what changed. Edits and deletions carry across; when the same song was changed on both computers before they synced, the newer edit wins and the older one is kept as a copy titled with its date, so no work is lost. If a sync would delete much of the library at once (a cloud folder that is not fully downloaded, say), it stops and asks. It syncs every minute, shortly after each change and when the app closes, and lists every computer using the library.
  - **One backup file** (`.hosanna`) with the whole library, to save on a USB stick or download from a browser. Restore by *adding* to the library (the newer copy of each item wins) or *replacing* it; the current library is always saved first, so a restore can be undone.
  - **Automatic backups** every 6 hours, day or week, only when something changed, keeping the last 5 to 50 (videos left out to save space), in the app's folder or any folder you choose.

  ![Settings › Backup and sync: synced through Google Drive with two computers, a change kept from both sides](docs/screenshots/backup-sync.jpg)

| Start a service | Musician on a tablet | Settings |
| --- | --- | --- |
| ![Start a new service from cards or a template](docs/screenshots/start.jpg) | ![Musician view with chords](docs/screenshots/tablet-musician.jpg) | ![Settings: screens and outputs](docs/screenshots/settings.jpg) |

## Platforms

| Where | How |
| --- | --- |
| Church computer | Windows 10/11 and macOS (Intel and Apple Silicon iMacs/MacBooks). Linux works for development. |
| Controllers | Any modern browser: Chrome on Android, Safari on iPhone/iPad, Edge/Chrome on Windows, Safari/Chrome on Mac. Can be added to the home screen like an app. |
| Extra screens | Any browser (smart TV, second laptop) or OBS Browser Source. |

## Install

Use the links in [Download](#download) at the top of this page, or pick a file from the **[Releases page](https://github.com/UncleKraken/hosanna-live/releases)**. Only the church computer needs it. Phones and tablets install nothing: they open the address shown in the app.

| Computer | Download |
| --- | --- |
| Windows 10/11 | `Hosanna-Live-Setup-<version>.exe` (installs, adds Start menu and desktop shortcuts) |
| Windows, no install | `Hosanna-Live-Portable-<version>.exe` (runs from a folder or USB stick) |
| Mac, Intel or Apple Silicon, macOS 12 or newer | `Hosanna-Live-<version>-mac.dmg` |

`SHA256SUMS.txt` on the same page lets you check the download is complete.

### Windows

1. Run `Hosanna-Live-Setup-<version>.exe`.
2. The app is not code-signed yet, so Windows may show **"Windows protected your PC"**. Click **More info**, then **Run anyway**. This happens once.
3. Accept the administrator prompt. The installer lets Hosanna Live through Windows Firewall on private (church/home) networks, so phones and tablets can connect straight away. It does not open anything on public networks.
4. Open **Hosanna Live** from the Start menu or desktop.

Using the portable version instead? Windows asks *"Allow access?"* the first time it runs: tick **Private networks** and click **Allow**, or phones will not be able to connect. Make sure the church Wi-Fi is set as a *Private* network in Windows settings.

Uninstall from **Settings → Apps**. Your songs and settings stay in `%APPDATA%\Hosanna Live` (delete that folder to remove them too).

### Mac

1. Open `Hosanna-Live-<version>-mac.dmg` and drag **Hosanna Live** into **Applications**.
2. Open Hosanna Live. Because it is not signed by Apple yet, macOS says it *cannot be opened* or *cannot check it for malicious software*. Click **Done** (or **OK**).
3. Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to Hosanna Live. Confirm with your password. This happens once. (On macOS 14 and older, *right-click → Open* also works.)
4. If macOS asks to allow Hosanna Live to *find devices on your local network* or to *accept incoming connections*, click **Allow**. That is how phones and tablets reach it.

If macOS ever says the app *is damaged*, it is the download quarantine, not a broken app. Run this once in Terminal, then open it again:

```bash
xattr -cr "/Applications/Hosanna Live.app"
```

Your songs and settings are kept in `~/Library/Application Support/Hosanna Live`.

### Updating

Hosanna Live updates itself. A few seconds after it starts (and every few hours while it runs) it checks GitHub for a new version. If there is one, it downloads it quietly in the background and installs it **the next time you close the app**. It never restarts on its own, so an update can never interrupt a service. To update straight away, choose **Help → Restart to update**. **Help → Check for updates…** checks by hand. No internet at church is fine: it simply checks again later.

- **Windows (installed version):** fully automatic. Windows asks for administrator permission once when the update installs, because the app is installed for all users.
- **Windows portable and Mac (until the app is signed):** the app tells you when a new version is out and opens the download page. Install it over the old one. On the Mac, drag it into Applications again. macOS only lets an app replace itself when it is signed with an Apple Developer ID; once the signing secrets below are added, Mac updates become automatic too.
- Only full releases are offered, never test versions (tags like `v0.4.0-beta.1`).
- To turn off update checks, untick **Help → Download updates automatically**.

Your songs, Bibles and settings are always kept.

## Quick start (development)

Requires Node.js 22.13 or newer.

```bash
git clone https://github.com/UncleKraken/hosanna-live.git
cd hosanna-live
npm install
npm start            # builds everything and opens the desktop app
```

Without the desktop app (for example on a server or Raspberry Pi):

```bash
npm run dev:server   # prints the admin link, the phone address and the PIN
```

Then on a phone on the same Wi-Fi, open the address it prints and type the PIN.

Run the tests:

```bash
npm test
```

### Building installers

Installers are built by GitHub Actions ([`.github/workflows/release.yml`](.github/workflows/release.yml)) on real Windows and macOS machines:

Step-by-step release instructions, including the one-time GitHub settings and free Windows signing, are in **[docs/RELEASING.md](docs/RELEASING.md)**.

- **Make a release:** push a version tag, for example `git tag v0.4.0 && git push origin v0.4.0` (or create a Release with a new `v…` tag on GitHub). If `docs/release-notes/<tag>.md` exists, it becomes the text of the Release. The workflow builds the Windows setup, the Windows portable app and the macOS universal `.dmg`, and attaches them with a `SHA256SUMS.txt` to the GitHub Release for that tag, together with the update files (`latest.yml`, `latest-mac.yml`, `.blockmap`, the Mac `.zip`) that installed copies use to update themselves. Do not delete those from a release. The version number in the apps comes from the tag. Tags with a dash, like `v0.4.0-beta.1`, become pre-releases.
- **Test build without a release:** **Actions → Build desktop apps → Run workflow**, then download the files under *Artifacts* on the finished run.

- **Website:** [`site/`](site/) is the download page, guide and code signing policy, in English and Albanian. [`.github/workflows/pages.yml`](.github/workflows/pages.yml) publishes it to GitHub Pages whenever it changes on `main`. The download buttons read the newest release from GitHub, so a new release needs no website change.

To build on your own computer: `npm install`, then `npm run build` and `npm run dist:win -w @hosanna/desktop` on Windows or `npm run dist:mac -w @hosanna/desktop` on a Mac. Files appear in `apps/desktop/release/`. Packaging settings are in [`apps/desktop/electron-builder.config.cjs`](apps/desktop/electron-builder.config.cjs).

### Code signing

Unsigned builds work, but people see the one-time warnings described under [Install](#install). Only free options are used.

**Windows: SignPath Foundation (free for open source).** The release workflow is already wired for it: the program is signed first, then the installer and portable app built around it, and the update files are recomputed so automatic updates keep working. It switches on once the repository has the secret `SIGNPATH_API_TOKEN` and the variable `SIGNPATH_ORGANIZATION_ID`; each release then waits for an approver to approve it on signpath.io. How to apply and what to set up: [docs/RELEASING.md](docs/RELEASING.md#3-free-windows-code-signing-with-signpath-foundation). The artifact configurations to paste into SignPath are in [`.signpath/`](.signpath/artifact-configurations/). If you have an older certificate that can be exported as a `.pfx`/`.p12` file, it also works: add it as `WIN_CERT_P12_BASE64` (base64) and `WIN_CERT_PASSWORD`.

**macOS: not signed** (Apple's Developer Program costs about US$99 a year). Mac users approve the app once, and Mac copies are told about new versions instead of updating themselves. If an Apple Developer account is ever available (registered non-profits can [ask Apple for a fee waiver](https://developer.apple.com/support/membership-fee-waivers/) in some countries), add these secrets under **Settings → Secrets and variables → Actions** and the next release is signed, notarized and updates itself, with no code change:

| Secret | Value |
| --- | --- |
| `MAC_CERT_P12_BASE64` | A **Developer ID Application** certificate exported as `.p12`, base64-encoded (`base64 -i cert.p12 \| pbcopy`) |
| `MAC_CERT_PASSWORD` | The `.p12` password |
| `APPLE_ID` | Your Apple ID email |
| `APPLE_APP_SPECIFIC_PASSWORD` | An [app-specific password](https://support.apple.com/en-us/102654) |
| `APPLE_TEAM_ID` | Your 10-character Team ID (developer.apple.com → Membership) |

## How it is built

```
apps/desktop      Electron shell: starts the server, opens the operator window, puts outputs on displays
packages/core     The brain: live engine, data model, slide generation, lyrics import, file importers
                  (FreeShow, ProPresenter, OpenLyrics, OpenSong, SongSelect, ChordPro, PowerPoint, ...),
                  Bible references (no Node/Electron deps)
packages/server   Local server: SQLite library, Bibles, presentations, pairing, file import, HTTP + WebSocket API
packages/web      Browser clients: phone/tablet controller (Svelte), audience output, stage view, one shared renderer
packages/i18n     Translation files (ICU message format): en.json, sq.json
resources/bibles  Bundled public-domain Bibles
```

Key rules, chosen so the foundation never needs a rewrite:

1. **The church computer is the only authority.** Phones send commands ("next slide"), the host applies them in order and every screen receives the same result, so devices never drift and two operators can never overwrite each other.
2. **Songs are stored as sections and arrangements**; slides are generated.
3. **One renderer** draws every output on a virtual 1920×1080 canvas, so the preview is exactly what people see.
4. **Bible books use standard codes** (JHN, ROM), so translations line up side by side and references work in any language.
5. **Every record has a permanent ID and version**, ready for merging, sharing and sync later.
6. **The command protocol is the public API**: anything that can send an HTTP request (Stream Deck, Companion) can press "next".

### Public API (v1)

```bash
curl -X POST http://CHURCH-PC:7070/api/command \
  -H "Authorization: Bearer <device token>" \
  -H "Content-Type: application/json" \
  -d '{"type":"slide.next"}'
```

Commands include `slide.next`, `slide.prev`, `slide.go`, `item.go`, `bible.show`, `song.show`, `presentation.show`, `countdown.show`, `look.set`, `background.set`, `output.black`, `output.logo`, `layer.clear`, `message.show`, `history.undo`, `media.show`, `media.play`, `media.pause`, `media.seek`, `media.volume`, `media.stop`, `autoadvance.pause`, and for stage screens `stage.message`, `stage.timer`, `stage.layout`, `stage.endsAt`. A foyer TV can open `/output/main?mute=1` to show the screen without sound. See [`packages/core/src/protocol.ts`](packages/core/src/protocol.ts).

## Roadmap

- **Now (v0.4, first public release):** everything above, including the guided first launch, hover and long-press hints, touch sizing, full Settings, the richer team views, the slide editor with animations and moving backgrounds, video and music playback with announcement loops, livestream lyrics for OBS and vMix, stage screens for the band, and import from FreeShow, ProPresenter, PowerPoint, PDF, OpenLP, OpenSong, SongSelect, ChordPro, EasyWorship 6/7 and (with LibreOffice) Keynote.
- **Next:** free Windows code signing (SignPath Foundation), the two bundled songbooks *Adhurojmë së bashku* and *Every Tongue*, and more import sources (older EasyWorship, SongBeamer, Planning Center).
- **Later:** output resolution and NDI, Stream Deck/MIDI, rehearsal mode, song usage reports, NDI and camera input, live captions.

## Contributing

Contributions are welcome, especially translations. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[GPL-3.0](LICENSE). Hosanna Live will always be free. The bundled King James Version and Albanian Bible texts are in the public domain; see [resources/bibles](resources/bibles/README.md) for sources.
