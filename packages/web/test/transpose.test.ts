import { describe, expect, it } from 'vitest';
import { transposeChord, transposeLines } from '../src/controller/shared/chords';

describe('transposeChord', () => {
  it('moves chords by semitones and keeps their quality', () => {
    expect(transposeChord('G', 2)).toBe('A');
    expect(transposeChord('F#m7', 1)).toBe('Gm7');
    expect(transposeChord('B', 1)).toBe('C');
    expect(transposeChord('C', -1)).toBe('B');
    expect(transposeChord('D/F#', 2)).toBe('E/G#');
  });
  it('keeps flats when the song uses them', () => {
    expect(transposeChord('Bb', 2)).toBe('C');
    expect(transposeChord('Eb', 1)).toBe('E');
    expect(transposeChord('Ab/C', -2)).toBe('Gb/Bb');
  });
  it('leaves non-chords alone', () => {
    expect(transposeChord('N.C.', 3)).toBe('N.C.');
    expect(transposeChord('G', 0)).toBe('G');
  });
  it('transposes ChordPro lines', () => {
    expect(transposeLines(['[G]Amazing [C]grace'], -2)).toEqual(['[F]Amazing [Bb]grace']);
    expect(transposeChord('E', 2)).toBe('F#');
  });
});
