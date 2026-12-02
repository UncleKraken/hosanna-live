/** Turn ChordPro lines ("[G]Amazing [C]grace") into chord-over-lyric segments. */

export interface ChordSegment {
  chord: string;
  text: string;
}

export function chordSegments(line: string): ChordSegment[] {
  const out: ChordSegment[] = [];
  const re = /\[([^\]]*)\]/g;
  let last = 0;
  let chord = '';
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last || chord) out.push({ chord, text: line.slice(last, m.index) });
    chord = m[1]!.trim();
    last = m.index + m[0].length;
  }
  out.push({ chord, text: line.slice(last) });
  // Split each segment's words so long lines wrap between words on small
  // screens; the chord stays above the syllable it belongs to.
  const words: ChordSegment[] = [];
  for (const seg of out) {
    const parts = seg.text.match(/\S*\s*/g)?.filter(Boolean) ?? [];
    if (parts.length === 0) {
      if (seg.chord) words.push({ chord: seg.chord, text: '' });
      continue;
    }
    parts.forEach((p, i) => words.push({ chord: i === 0 ? seg.chord : '', text: p }));
  }
  return words.length ? words : [{ chord: '', text: '' }];
}
