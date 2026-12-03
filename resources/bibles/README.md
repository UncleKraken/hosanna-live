# Bundled Bibles

Only translations that are free to redistribute are bundled. Each translation
has a manifest (`<ID>.json`) and a data file. On first start the host imports
any bundled translation that is not installed yet into `<data>/bibles/<ID>.db`.

| ID  | Translation | Language | Source | License |
| --- | ----------- | -------- | ------ | ------- |
| KJV | King James Version (1769 text) | English | [scrollmapper/bible_databases](https://github.com/scrollmapper/bible_databases) `formats/csv/KJV.csv` | Public domain |
| ALB | Bibla e Shenjtë ("Albanian Bible", ALB) | Albanian | [scrollmapper/bible_databases](https://github.com/scrollmapper/bible_databases) `formats/csv/Alb.csv`, from the CrossWire SWORD module `Alb` (text from the Unbound Bible, Biola University) | Public domain, see below |

Data format `csv-book-order`: `Book,Chapter,Verse,Text` with books in the
standard Protestant order (Genesis to Revelation), mapped to USFM codes by
position. Both files use KJV versification (31,102 verses).

## About the Albanian text

The Albanian text is the modern-language Bible distributed as "Albanian Bible
(ALB)". Three independent distributors publish it as public domain:

- CrossWire Bible Society, SWORD module `Alb` v2.0: `DistributionLicense=Public Domain`,
  `TextSource=http://unbound.biola.edu/ & https://www.biblegateway.com/versions/Albanian-Bible-ALB/`.
- BibleGateway, Albanian Bible (ALB): publisher "Public Domain", "This Bible is
  in the public domain in the United States."
- The Unbound Bible (Biola University), the original digital source.

None of them names the translator or publication year. If you know the
publisher of this text and they object to its redistribution, please open an
issue and it will be removed. Change made while bundling: the source file had
a stray Unbound Bible header appended to Revelation 22:21, which was removed.

Not bundled: the 1872/1879 Kristoforidhi translation (public domain by age, but
we have not found a verified digital copy) and modern licensed translations
such as Bibla Diodati e Re or Bibla Shqip 1994. A church can import any Bible
file it has the right to use (Settings, Bibles, Import).

## Importing other Bibles

Settings > Bibles > Import accepts:

| Format | Typical source |
| ------ | -------------- |
| OSIS XML (`.osis`, `.xml`) | CrossWire, open-bibles, most open projects |
| USFX XML | eBible.org |
| USFM (`.usfm`, `.sfm`, or a `.zip` of books) | eBible.org, Paratext, publishers |
| Zefania XML | Zefania, many free Bible sites |
| OpenSong XML | OpenSong; also used by OpenLP and FreeShow |
| Beblia / "Holy Bible XML" | Beblia collection |
| FreeShow Bible (`.fsb`) and similar JSON | FreeShow, scrollmapper |
| OpenLP Bible database (`.sqlite`) | OpenLP `bibles` folder |
| CSV / TSV `Book,Chapter,Verse,Text` | spreadsheets, scrollmapper |

Any of these may also be gzip or zip compressed.
