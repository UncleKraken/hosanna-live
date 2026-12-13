# Contributing to Hosanna Live

Thank you for helping churches everywhere. You do not need to be a programmer to help.

## Translate the app

Every word in the interface lives in `packages/i18n/locales/<language>.json`.

1. Copy `packages/i18n/locales/en.json` to a new file named with the language code, for example `it.json` for Italian or `pt.json` for Portuguese.
2. Translate the text on the right side of each line. Keep the keys on the left and anything inside `{curly braces}` exactly as they are. Plurals look like `{count, plural, one {# song} other {# songs}}`: translate the words inside, and add the plural forms your language needs (`few`, `many`).
3. Set `meta.name` to the language's name in itself ("Italiano") and `meta.englishName` to its English name. For a right-to-left language add `"meta.dir": "rtl"`. Nothing else to register: the app finds every file in `locales/` and lists it in Settings, the first-launch setup and on phones.
4. Run `npm test`: it checks that every message is valid and keeps the same `{placeholders}` as English.

Missing words fall back to English, so a partial translation is still useful.

Bible book names for a language go in `packages/core/src/bible/book-names-intl.ts` (or `books.ts` with abbreviations); song section labels (Verse, Strofa, Estrofa...) used by the automatic song import go in `packages/core/src/import/lyrics.ts`.

## Code

- Node.js 22.13 or newer. `npm install`, then `npm test` and `npm start`.
- `packages/core` must not import Node or Electron APIs: it runs in the host, the browser and tests.
- Every on-screen change is a command handled by the engine (`packages/core/src/engine.ts`). Do not change live state from anywhere else.
- Add a command by extending `Command` in `protocol.ts`, giving it roles in `COMMAND_ROLES`, and handling it in `Engine.apply`. Never change the meaning of an existing command: integrations depend on it.
- Database changes are new entries in `MIGRATIONS` (`packages/server/src/db.ts`), never edits to old ones.
- Text shown to people goes in the translation files, never in code.

## Content and licensing

Only add Bibles and songs that are in the public domain or that the rights holder has allowed us to share, and record the source and license (see `resources/bibles/README.md`).

## Reporting problems

Open a GitHub issue with what you did, what you expected and what happened, plus your Windows/macOS version and the phone or tablet you used.
