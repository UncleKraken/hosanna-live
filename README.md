# Hosanna Live

**Free, open-source church presentation software.** One computer at church runs Hosanna Live and drives the screens. Anyone on the team controls it from a phone, tablet or laptop over the church Wi-Fi, in the browser, with nothing to install. It replaces PowerPoint + AnyDesk.

*Softuer falas dhe me burim të hapur për prezantime në kishë. Një kompjuter në kishë drejton ekranet; çdokush nga ekipi e kontrollon nga telefoni ose tableti përmes Wi-Fi-së, pa instaluar asgjë.*

> Status: **early prototype (v0.1)**. It runs a real service end to end (songs, Bible, messages, phone control), but expect rough edges. Not yet signed or released as an installer.

## What it does today

- **Control from any phone or tablet.** Android, iPhone, iPad, Windows or Mac: scan the QR code on the church computer, or type the 6-digit PIN. Each device gets its own key and can be disconnected at any time.
- **Songs as verses and choruses, not fixed slides.** Slides are generated, so they re-flow on any screen size or theme. Two languages on screen at once (for example Albanian and English).
- **Zero-effort song import.** Paste lyrics from anywhere. Hosanna Live finds the title, verses, chorus (even when nothing is labelled, it spots the repeated part), builds the usual order (V1 C V2 C B C C), keeps chords as chords, pulls out copyright and CCLI numbers, and repairs broken Albanian characters. It only asks you to check when it is unsure, and a fix is one tap.
- **Bible by typing a reference** in English or Albanian: `jn 3 16`, `John 3:16-18`, `Gjoni 3:16`, `rom 8:28`, `1 kor 13`. The King James Version is included.
- **Live controls:** next/back (also arrow keys, space and presentation clickers), black screen, clear text, logo, undo, and emergency or nursery messages over any slide.
- **Screens:** one screen (press F5 to show the output full screen and control from your phone), two screens (output goes to the projector automatically), or more (audience + stage). Any TV or second computer can show `/output/main`; OBS can use `/output/lower-third` with a transparent background; musicians can open `/stage` on a tablet (current and next lines, clock).
- **Fast search** by title, songbook number or any line of lyrics, ignoring ë/e and ç/c.
- **English and Albanian interface** from day one. Every word comes from a translation file, so new languages need no code.
- **Fully offline.** Internet is never needed during a service.

## Platforms

| Where | How |
| --- | --- |
| Church computer | Windows 10/11 and macOS (Intel and Apple Silicon iMacs/MacBooks). Linux works for development. |
| Controllers | Any modern browser: Chrome on Android, Safari on iPhone/iPad, Edge/Chrome on Windows, Safari/Chrome on Mac. Can be added to the home screen like an app. |
| Extra screens | Any browser (smart TV, second laptop) or OBS Browser Source. |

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

Installers for Windows (setup + portable) and macOS (universal .dmg) are built by GitHub Actions: open **Actions → Build desktop apps → Run workflow**, then download the files from the finished run. Builds are not code-signed yet, so Windows shows "Windows protected your PC" (choose *More info → Run anyway*) and macOS needs *right-click → Open* the first time.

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

Commands include `slide.next`, `slide.prev`, `slide.go`, `item.go`, `bible.show`, `song.show`, `output.black`, `output.logo`, `layer.clear`, `message.show`, `history.undo`. See [`packages/core/src/protocol.ts`](packages/core/src/protocol.ts).

## Roadmap

- **Now (v0.1 prototype):** everything above.
- **Next (MVP):** song editor, service plan builder on the computer, PowerPoint/PDF/OpenLyrics/ChordPro import, themes and motion backgrounds, countdowns and announcement loops, automatic backups, the Albanian Bible (Kristoforidhi), and the two bundled songbooks *Adhurojmë së bashku* and *Every Tongue*.
- **Later:** chord charts with transpose on musicians' tablets, Stream Deck/MIDI, rehearsal mode, song usage reports, NDI and camera input, live captions.

## Contributing

Contributions are welcome, especially translations. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[GPL-3.0](LICENSE). Hosanna Live will always be free. The King James Version text is in the public domain; see [resources/bibles](resources/bibles/README.md) for sources.
