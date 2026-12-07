# Hosanna Live

**Free, open-source church presentation software.** One computer at church runs Hosanna Live and drives the screens. Anyone on the team controls it from a phone, tablet or laptop over the church Wi-Fi, in the browser, with nothing to install. It replaces PowerPoint + AnyDesk.

*Softuer falas dhe me burim të hapur për prezantime në kishë. Një kompjuter në kishë drejton ekranet; çdokush nga ekipi e kontrollon nga telefoni ose tableti përmes Wi-Fi-së, pa instaluar asgjë.*

> Status: **prototype (v0.2)**. It runs a real service end to end (songs, Bible, countdowns, messages, phone and tablet control), but expect rough edges. Installers for Windows and Mac are on the [Releases page](https://github.com/UncleKraken/hosanna-live/releases) (not code-signed yet, see [Install](#install)).

![Live mode on the church computer](docs/screenshots/live.jpg)

## What it does today

- **Two modes on the church computer, like PowerPoint.** *Prepare* is where you build the service and the look: songs, Bible passages, text slides, countdowns, fonts, colours, backgrounds (colours, gradients, your own images and videos) and animations. Nothing you do there touches the screen until you press **Show now** or **Use this look on screen**. *Live* shows big slide thumbnails coloured by song part, a large *On screen now* and *Next*, and only the buttons you need during a service (Clear text, Logo, Black).
- **The worship team runs it from their tablets.** When a phone or tablet connects, it asks how it will be used:
  - **Singer:** what is on screen now and what comes next, big.
  - **Musician:** the lyrics with chords above the words, plus a small view of the screen.
  - **Preacher:** the slides, the next slide, a big clock and the item's notes.
  - **Presentation operator:** the full Prepare and Live screens.

  Everyone can tap a song part (Verse 1, Chorus, Bridge…), swipe the slide left or right, or use the big Back and Next buttons. Arrow keys, number keys and presentation clickers work too. Tablets stay awake during the service.
- **Dark and light themes**, four interface sizes, and per-device settings such as vibration on tap.
- **Control from any phone or tablet.** Android, iPhone, iPad, Windows or Mac: scan the QR code on the church computer, or type the 6-digit PIN. Each device gets its own key and can be disconnected at any time.
- **Songs as verses and choruses, not fixed slides.** Slides are generated, so they re-flow on any screen size or theme. Two languages on screen at once (for example Albanian and English).
- **Zero-effort song import.** Paste lyrics from anywhere. Hosanna Live finds the title, verses, chorus (even when nothing is labelled, it spots the repeated part), builds the usual order (V1 C V2 C B C C), keeps chords as chords, pulls out copyright and CCLI numbers, and repairs broken Albanian characters. It only asks you to check when it is unsure, and a fix is one tap.
- **Bible by typing a reference** in English or Albanian: `jn 3 16`, `John 3:16-18`, `Gjoni 3:16`, `rom 8:28`, `1 kor 13`. The King James Version is included.
- **Live controls:** next/back (also arrow keys, space and presentation clickers), 1–9 to jump to a song part, black screen, clear text, logo, undo, and emergency or nursery messages over any slide.
- **Countdowns** ("Service starts in 4:59") that keep time on every screen, and adjustable lines of lyrics per slide.
- **Screens:** one screen (press F5 to show the output full screen and control from your phone), two screens (output goes to the projector automatically), or more (audience + stage). Any TV or second computer can show `/output/main`; OBS can use `/output/lower-third` with a transparent background; musicians can open `/stage` on a tablet (current and next lines, clock).
- **Fast search** by title, songbook number or any line of lyrics, ignoring ë/e and ç/c.
- **English and Albanian interface** from day one. Every word comes from a translation file, so new languages need no code.
- **Fully offline.** Internet is never needed during a service.

| Prepare | Musician on a tablet | Phone (Albanian) |
| --- | --- | --- |
| ![Prepare mode](docs/screenshots/prepare.jpg) | ![Musician view with chords](docs/screenshots/tablet-musician.jpg) | ![Phone remote](docs/screenshots/phone-musician.jpg) |

## Platforms

| Where | How |
| --- | --- |
| Church computer | Windows 10/11 and macOS (Intel and Apple Silicon iMacs/MacBooks). Linux works for development. |
| Controllers | Any modern browser: Chrome on Android, Safari on iPhone/iPad, Edge/Chrome on Windows, Safari/Chrome on Mac. Can be added to the home screen like an app. |
| Extra screens | Any browser (smart TV, second laptop) or OBS Browser Source. |

## Install

Download the newest version from the **[Releases page](https://github.com/UncleKraken/hosanna-live/releases/latest)**. Only the church computer needs it. Phones and tablets install nothing: they open the address shown in the app.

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

- **Make a release:** push a version tag, for example `git tag v0.3.0 && git push origin v0.3.0` (or create a Release with a new `v…` tag on GitHub). The workflow builds the Windows setup, the Windows portable app and the macOS universal `.dmg`, and attaches them with a `SHA256SUMS.txt` to the GitHub Release for that tag, together with the update files (`latest.yml`, `latest-mac.yml`, `.blockmap`, the Mac `.zip`) that installed copies use to update themselves. Do not delete those from a release. The version number in the apps comes from the tag. Tags with a dash, like `v0.3.0-beta.1`, become pre-releases.
- **Test build without a release:** **Actions → Build desktop apps → Run workflow**, then download the files under *Artifacts* on the finished run.

To build on your own computer: `npm install`, then `npm run build` and `npm run dist:win -w @hosanna/desktop` on Windows or `npm run dist:mac -w @hosanna/desktop` on a Mac. Files appear in `apps/desktop/release/`. Packaging settings are in [`apps/desktop/electron-builder.config.cjs`](apps/desktop/electron-builder.config.cjs).

### Code signing (optional, not set up yet)

Unsigned builds work, but people see the one-time warnings described under [Install](#install). Signing removes them. Nothing needs to change in the code: add the secrets below under **Settings → Secrets and variables → Actions** and the next release is signed automatically.

**macOS: Apple Developer Program** (about **US$99 per year**; registered non-profits can [ask Apple for a fee waiver](https://developer.apple.com/support/membership-fee-waivers/) in some countries).

1. Enroll as an individual or organization, then create a **Developer ID Application** certificate and export it from Keychain as a `.p12` file with a password.
2. Create an [app-specific password](https://support.apple.com/en-us/102654) for your Apple ID (used for notarization).
3. Add these secrets:

| Secret | Value |
| --- | --- |
| `MAC_CERT_P12_BASE64` | The `.p12` file, base64-encoded (`base64 -i cert.p12 \| pbcopy`) |
| `MAC_CERT_PASSWORD` | The `.p12` password |
| `APPLE_ID` | Your Apple ID email |
| `APPLE_APP_SPECIFIC_PASSWORD` | The app-specific password |
| `APPLE_TEAM_ID` | Your 10-character Team ID (developer.apple.com → Membership) |

With these the `.dmg` is signed and notarized, Macs open it with no warning, and Mac copies update themselves automatically.

**Windows: a code-signing certificate.** Since 2023, new certificates must live on a hardware token or a cloud signing service, so they cannot simply be stored as a file in GitHub. The practical options are:

| Option | Cost | Notes |
| --- | --- | --- |
| [SignPath Foundation](https://signpath.org/) | **Free** for open-source projects | Best fit for Hosanna Live. Apply with the GitHub repo; they sign releases built by GitHub Actions. |
| [Azure Trusted Signing](https://learn.microsoft.com/azure/trusted-signing/) | About US$10 per month | Cheapest paid option, but only for organizations and individuals in certain countries; check if yours is eligible. |
| OV certificate from a certificate authority (Sectigo, SSL.com, Certum…) | About US$100–400 per year | Comes on a USB token or the CA's cloud signer. Certum has a cheaper open-source developer certificate. |

Signing builds trust with Windows SmartScreen over time; the warning fades as more people download the signed app. Any of the services above needs one small extra step in the workflow, added once the account exists. If you have an older certificate that can be exported as a `.pfx`/`.p12` file, it works today: add it as `WIN_CERT_P12_BASE64` (base64) and `WIN_CERT_PASSWORD`.

## How it is built

```
apps/desktop      Electron shell: starts the server, opens the operator window, puts outputs on displays
packages/core     The brain: live engine, data model, slide generation, lyrics import, Bible references (no Node/Electron deps)
packages/server   Local server: SQLite library, Bibles, pairing, HTTP + WebSocket API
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

Commands include `slide.next`, `slide.prev`, `slide.go`, `item.go`, `bible.show`, `song.show`, `countdown.show`, `look.set`, `background.set`, `output.black`, `output.logo`, `layer.clear`, `message.show`, `history.undo`. See [`packages/core/src/protocol.ts`](packages/core/src/protocol.ts).

## Roadmap

- **Now (v0.2 prototype):** everything above.
- **Next:** drag-and-drop import from other presenter apps, so a church can switch without starting over: FreeShow, ProPresenter, PowerPoint, OpenLP, OpenSong, CCLI SongSelect, ChordPro and more. After that: PDF and Keynote import, announcement loops, automatic backups, the Albanian Bible (Kristoforidhi), and the two bundled songbooks *Adhurojmë së bashku* and *Every Tongue*.
- **Later:** chord charts with transpose on musicians' tablets, Stream Deck/MIDI, rehearsal mode, song usage reports, NDI and camera input, live captions.

## Contributing

Contributions are welcome, especially translations. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[GPL-3.0](LICENSE). Hosanna Live will always be free. The King James Version text is in the public domain; see [resources/bibles](resources/bibles/README.md) for sources.
