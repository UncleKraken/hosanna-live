# Hosanna Live translations

One file per language in `locales/`, named with its language code (`it.json`, `pt.json`, `el.json`…).
The app picks up every file here on its own and lists it in every language picker.

To add a language, copy `en.json`, translate the right-hand side, set `meta.name` / `meta.englishName`
(and `meta.dir: "rtl"` for right-to-left scripts), then run `npm test`. Keep `{placeholders}` as they are.
Missing keys show in English, so a partial translation is fine to ship. See CONTRIBUTING.md for details.

| Code | Language | Notes |
|------|----------|-------|
| en | English | source |
| sq | Shqip (Albanian) | complete |
| it | Italiano | machine-assisted, needs a native review |
| el | Ελληνικά (Greek) | machine-assisted, needs a native review |
| ro | Română | machine-assisted, needs a native review |
| es | Español | machine-assisted, needs a native review |
| pt | Português (Brazil) | machine-assisted, needs a native review |
| de | Deutsch | machine-assisted, needs a native review |
| fr | Français | machine-assisted, needs a native review |
