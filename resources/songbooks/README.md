# Bundled songbooks

Songbooks in this folder are added to the song library the first time the
host starts, so a church has its songs ready without importing anything.

The two songbooks *Adhurojmë së bashku* and *Every Tongue* are bundled with
the permission of their author.

## Folder format

```
resources/songbooks/
  adhurojme-se-bashku/
    songbook.json
    songs/
      001 Ti je i madh.txt
      002.cho
      ...
```

`songbook.json`:

```json
{
  "id": "adhurojme-se-bashku",
  "name": "Adhurojmë së bashku",
  "language": "sq",
  "version": 1,
  "license": "permission",
  "copyright": "© ...",
  "authors": []
}
```

- `id` never changes. Each song's library id is derived from `id` + the song
  number, so the same song always has the same id.
- Bump `version` when songs are added or fixed. On the next start the host adds
  the songs a church does not have yet. Songs already in the library are never
  overwritten, so a church's own edits are kept.

## Song files

One song per file, `.txt` or ChordPro (`.cho`, `.chordpro`, `.crd`).
The song number comes from the title line (`12. Title`) or the file name
(`012 Title.txt`). Text goes through the same importer as pasted lyrics:

- section labels in English or Albanian (`Verse 1`, `Strofa 1`, `Refreni`,
  `Chorus`, `Ura`, ...); without labels, the repeated block becomes the chorus;
- chords inline (`[G]Amazing [C]grace`) or on a line above the lyrics;
- ChordPro `{title}`, `{key}`, `{artist}`, `{copyright}`, `{start_of_verse}`,
  `{start_of_chorus}`, `{start_of_bridge}` and `{comment}` are understood.
