# Bundled Bibles

Only public-domain translations are bundled. Each translation has a manifest
(`<ID>.json`) and a data file. On first start the host imports any bundled
translation that is not installed yet into `<data>/bibles/<ID>.db`.

| ID  | Translation | Language | Source | License |
| --- | ----------- | -------- | ------ | ------- |
| KJV | King James Version (1769 text) | English | [scrollmapper/bible_databases](https://github.com/scrollmapper/bible_databases) `formats/csv/KJV.csv` | Public domain |

Data format `csv-book-order`: `Book,Chapter,Verse,Text` with books in the
standard Protestant order (Genesis to Revelation), mapped to USFM codes by
position.

Albanian (Kristoforidhi) is not bundled yet: we still need a verified digital
copy of the public-domain text. Licensed translations are never bundled; a
church imports a file it has the right to use.
