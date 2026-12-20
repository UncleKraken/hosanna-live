import { describe, expect, it } from 'vitest';
import { Engine, type ContentSource } from '../src/engine.js';
import {
  defaultStreamLook,
  initialState,
  sanitizeStreamLook,
  streamOverridesFromQuery,
  type LiveState,
} from '../src/state.js';
import { streamFrame } from '../src/stream.js';

function live(over: Partial<LiveState['live']['content'] & object> = {}): LiveState {
  const s = initialState();
  s.live.content = { lines: { sq: ['Hiri'], en: ['Grace'] }, languages: ['sq', 'en'], footer: 'Song · Author', chords: ['[G]Hiri'], notes: 'x', ...over };
  s.layers.message = 'Parents of child 12';
  return s;
}

describe('stream look', () => {
  it('drops bad values and clamps numbers', () => {
    const l = sanitizeStreamLook({ style: 'huge', scale: 9, boxOpacity: -1, color: 'red', background: 'green', outline: 'yes' });
    expect(l.style).toBe('bar');
    expect(l.scale).toBe(1.4);
    expect(l.boxOpacity).toBe(0);
    expect(l.color).toBe('#ffffff');
    expect(l.background).toBe('green');
    expect(l.outline).toBe(true);
  });

  it('reads per-page overrides from a URL, never the hide switch', () => {
    const o = streamOverridesFromQuery(new URLSearchParams('style=clean&pos=top&bg=blue&color=ff0000&opacity=50&langs=1&footer=0&visible=0&font=comic'));
    expect(o).toEqual({ style: 'clean', position: 'top', background: 'blue', color: '#ff0000', boxOpacity: 0.5, twoLanguages: false, footer: false });
    expect(streamOverridesFromQuery(new URLSearchParams('opacity=0.3')).boxOpacity).toBe(0.3);
    expect(streamOverridesFromQuery(new URLSearchParams(''))).toEqual({});
  });
});

describe('streamFrame', () => {
  it('shows the words and leaves room-only things out by default', () => {
    const f = streamFrame(live(), defaultStreamLook());
    expect(f.content?.lines.sq).toEqual(['Hiri']);
    expect(f.content?.languages).toEqual(['sq', 'en']);
    expect(f.content?.chords).toBeUndefined();
    expect(f.content?.notes).toBeUndefined();
    expect(f.message).toBeNull();
  });

  it('follows the look switches', () => {
    const f = streamFrame(live(), { ...defaultStreamLook(), twoLanguages: false, footer: false, messages: true });
    expect(f.content?.languages).toEqual(['sq']);
    expect(f.content?.footer).toBeUndefined();
    expect(f.message).toBe('Parents of child 12');
  });

  it('never blacks out the camera: black and hide clear the words only', () => {
    const s = live();
    s.layers.black = true;
    expect(streamFrame(s, defaultStreamLook())).toEqual({ content: null, message: null, logo: false });
    expect(streamFrame(live(), { ...defaultStreamLook(), visible: false }).content).toBeNull();
  });

  it('hides countdowns and picture-only slides unless asked', () => {
    const cd = live({ countdown: { to: 1, seconds: 60 } });
    expect(streamFrame(cd, { ...defaultStreamLook(), countdowns: false }).content).toBeNull();
    expect(streamFrame(cd, defaultStreamLook()).content?.countdown).toBeTruthy();
    const pic = live({ lines: { en: [] }, languages: ['en'], image: { url: '/media/a.png', cover: false } });
    expect(streamFrame(pic, defaultStreamLook()).content).toBeNull();
    expect(streamFrame(pic, { ...defaultStreamLook(), pictures: true }).content).toBeNull();
    expect(streamFrame(pic, { ...defaultStreamLook(), pictures: true, style: 'full' }).content?.image?.url).toBe('/media/a.png');
  });

  it('hides stale words while the logo is up', () => {
    const s = live();
    s.layers.logo = true;
    expect(streamFrame(s, defaultStreamLook())).toMatchObject({ content: null, logo: false });
    expect(streamFrame(s, { ...defaultStreamLook(), logo: true })).toMatchObject({ content: null, logo: true });
  });
});

describe('Engine stream.set', () => {
  const source: ContentSource = { getPlan: () => undefined, getSong: () => undefined, getPassage: () => [] };

  it('changes the stream look, and undo leaves it alone', () => {
    const e = new Engine(source, { stream: { style: 'clean' } });
    expect(e.state.stream.style).toBe('clean');
    e.dispatch({ type: 'text.show', text: 'Hello' });
    expect(e.dispatch({ type: 'stream.set', stream: { position: 'top', visible: false } }).ok).toBe(true);
    e.dispatch({ type: 'history.undo' });
    expect(e.state.live.content).toBeNull();
    expect(e.state.stream).toMatchObject({ style: 'clean', position: 'top', visible: false });
  });

  it('only operators may change it', () => {
    const e = new Engine(source);
    expect(e.dispatch({ type: 'stream.set', stream: { visible: false } }, 'viewer')).toMatchObject({ ok: false, code: 'forbidden' });
  });
});
