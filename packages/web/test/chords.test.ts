import { describe, expect, it } from 'vitest';
import { chordSegments } from '../src/controller/shared/chords';

describe('chordSegments', () => {
  it('puts each chord above its word and splits words for wrapping', () => {
    expect(chordSegments('[G]Amazing [C]grace')).toEqual([
      { chord: 'G', text: 'Amazing ' },
      { chord: 'C', text: 'grace' },
    ]);
    expect(chordSegments('That saved a wretch like [D]me!')).toEqual([
      { chord: '', text: 'That ' },
      { chord: '', text: 'saved ' },
      { chord: '', text: 'a ' },
      { chord: '', text: 'wretch ' },
      { chord: '', text: 'like ' },
      { chord: 'D', text: 'me!' },
    ]);
  });
  it('keeps a chord at the end of a line', () => {
    expect(chordSegments('Amen [G]')).toEqual([
      { chord: '', text: 'Amen ' },
      { chord: 'G', text: '' },
    ]);
  });
});
