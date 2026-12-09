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

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** What most chord charts write when nothing says otherwise: C#, Eb, F#, Ab, Bb. */
const USUAL = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE = /^([A-G])([#b]?)/;

function shiftNote(note: string, steps: number, preferFlats: boolean | 'sharps'): string {
  const m = NOTE.exec(note);
  if (!m) return note;
  const base = SHARPS.indexOf(m[1]!);
  const idx = (base + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + steps + 1200) % 12;
  const table = preferFlats === 'sharps' ? SHARPS : preferFlats ? FLATS : USUAL;
  return table[idx]! + note.slice(m[0].length);
}

/**
 * Move a chord up or down by semitones: "G" +2 = "A", "F#m7/C#" +1 = "Gm7/D".
 * Keeps flats when the chord was written with flats. Anything that isn't a
 * chord (N.C., text) comes back unchanged.
 */
export function transposeChord(chord: string, steps: number): string {
  if (!steps || !NOTE.test(chord)) return chord;
  const flats = /^[A-G]b/.test(chord) || /\/[A-G]b/.test(chord);
  const [main, bass] = chord.split('/');
  const out = shiftNote(main!, steps, flats);
  if (!bass || !NOTE.test(bass)) return out;
  // Spell the bass note like the key the chord now sits in: E/G#, not E/Ab.
  const sharpKey = !flats && (/^[A-G]#/.test(out) || /^[DEABG]/.test(out));
  return `${out}/${shiftNote(bass, steps, sharpKey ? 'sharps' : flats)}`;
}

/** Transpose every [chord] in ChordPro lines. */
export function transposeLines(lines: string[], steps: number): string[] {
  if (!steps) return lines;
  return lines.map((l) => l.replace(/\[([^\]]+)\]/g, (_, c: string) => `[${transposeChord(c.trim(), steps)}]`));
}
