import { describe, expect, it, vi } from 'vitest';
import { timerValue } from '../src/state.js';
import { Engine, type ContentSource, type PassageTranslation } from '../src/engine.js';
import { importLyrics } from '../src/import/lyrics.js';
import { asbTextToSong } from '../src/online/songs.js';
import type { Plan, Song } from '../src/model.js';
import type { ScriptureRef } from '../src/bible/reference.js';

function setup() {
  const song = importLyrics(
    '[Verse 1]\nLine one\nLine two\nLine three\nLine four\nLine five\nLine six\n\n[Chorus]\nSing it\nLoud',
    { language: 'en' },
  ).song;
  const plan: Plan = {
    id: 'plan1', version: 1, createdAt: '', updatedAt: '', name: 'Sunday',
    items: [
      { id: 'h', type: 'header', title: 'Worship' },
      { id: 'i1', type: 'song', title: song.title, refId: song.id },
      { id: 'i2', type: 'custom', title: 'Welcome', text: 'Welcome\n\nMirë se vini' },
    ],
  };
  const source: ContentSource = {
    getPlan: (id) => (id === plan.id ? plan : undefined),
    getSong: (id): Song | undefined => (id === song.id ? song : undefined),
    getPassage: (ref: ScriptureRef, translations: string[]): PassageTranslation[] =>
      translations.map((t) => ({
        id: t,
        abbreviation: t,
        language: t === 'ALB' ? 'sq' : 'en',
        verses: ref.book === 'JHN' ? [{ chapter: 3, verse: 16, text: `${t} text` }] : [],
      })),
  };
  const engine = new Engine(source, { languages: ['en'], translations: ['KJV'] });
  return { engine, song, plan };
}

describe('Engine', () => {
  it('loads a plan and steps through slides into the next item', () => {
    const { engine } = setup();
    const patches: number[] = [];
    engine.subscribe((p) => patches.push(p.rev));
    expect(engine.dispatch({ type: 'plan.load', planId: 'plan1' })).toEqual({ ok: true, rev: 1 });
    engine.dispatch({ type: 'item.go', itemId: 'i1' });
    expect(engine.state.live.slides).toHaveLength(3); // verse 4+2, chorus
    expect(engine.state.live.content!.lines.en).toEqual(['Line one', 'Line two', 'Line three', 'Line four']);
    expect(engine.state.live.next!.lines.en).toEqual(['Line five', 'Line six']);
    engine.dispatch({ type: 'slide.next' });
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.content!.lines.en).toEqual(['Sing it', 'Loud']);
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.itemId).toBe('i2');
    engine.dispatch({ type: 'slide.prev' });
    expect(engine.state.live.itemId).toBe('i1');
    expect(engine.state.live.slideIndex).toBe(2);
    expect(patches).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('applies commands one by one: two "next" presses move two slides', () => {
    const { engine } = setup();
    engine.dispatch({ type: 'plan.load', planId: 'plan1' });
    engine.dispatch({ type: 'item.go', itemId: 'i1' });
    engine.dispatch({ type: 'slide.next' });
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.slideIndex).toBe(2);
  });

  it('switches the live song between its languages, or shows both', () => {
    const song = asbTextToSong('[V1]\nRresht një\n(Line one)\nRresht dy\n(Line two)', 'Kënga').song;
    const plan: Plan = { id: 'p', version: 1, createdAt: '', updatedAt: '', name: 'S', items: [{ id: 'i', type: 'song', title: 'Kënga', refId: song.id }] };
    const engine = new Engine(
      { getPlan: () => plan, getSong: () => song, getPassage: () => [] },
      { languages: [], translations: [] },
    );
    engine.dispatch({ type: 'plan.load', planId: 'p' });
    engine.dispatch({ type: 'item.go', itemId: 'i' });
    expect(engine.state.live.itemLanguages).toEqual(['sq', 'en']);
    expect(engine.state.live.content!.languages).toEqual(['sq']);
    engine.dispatch({ type: 'settings.languages', languages: ['en'] });
    expect(engine.state.live.content!.languages).toEqual(['en']);
    expect(engine.state.live.content!.lines.en).toEqual(['Line one', 'Line two']);
    engine.dispatch({ type: 'settings.languages', languages: ['sq', 'en'] });
    expect(engine.state.live.content!.languages).toEqual(['sq', 'en']);
  });

  it('enforces roles', () => {
    const { engine } = setup();
    expect(engine.dispatch({ type: 'slide.next' }, 'stage')).toMatchObject({ ok: false, code: 'forbidden' });
    expect(engine.dispatch({ type: 'output.black' }, 'viewer')).toMatchObject({ ok: false, code: 'forbidden' });
    expect(engine.state.rev).toBe(0);
  });

  it('black screen, clear and undo', () => {
    const { engine } = setup();
    engine.dispatch({ type: 'plan.load', planId: 'plan1' });
    engine.dispatch({ type: 'item.go', itemId: 'i1' });
    engine.dispatch({ type: 'output.black' });
    expect(engine.state.layers.black).toBe(true);
    engine.dispatch({ type: 'history.undo' });
    expect(engine.state.layers.black).toBe(false);
    engine.dispatch({ type: 'layer.clear', layer: 'content' });
    expect(engine.state.layers.contentVisible).toBe(false);
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.layers.contentVisible).toBe(true);
  });

  it('shows Bible verses in two translations', () => {
    const { engine } = setup();
    expect(engine.dispatch({ type: 'bible.show', reference: 'Gjoni 3:16', translations: ['ALB', 'KJV'] }).ok).toBe(true);
    const c = engine.state.live.content!;
    expect(c.languages).toEqual(['ALB', 'KJV']);
    expect(c.lines.ALB).toEqual(['ALB text']);
    expect(c.footer).toBe('Gjoni 3:16 (ALB)  ·  John 3:16 (KJV)');
    expect(engine.dispatch({ type: 'bible.show', reference: 'not a ref' })).toMatchObject({ ok: false });
    expect(engine.dispatch({ type: 'bible.show', reference: 'rom 8:28' })).toMatchObject({ ok: false, code: 'not-found' });
  });

  it('emits only changed keys in patches', () => {
    const { engine } = setup();
    let last: string[] = [];
    engine.subscribe((p) => (last = Object.keys(p.changes)));
    engine.dispatch({ type: 'message.show', text: 'Parent of child 12' });
    expect(last.sort()).toEqual(['hostTime', 'layers']);
  });

  it('does not bump the revision when nothing changes', () => {
    const { engine } = setup();
    engine.dispatch({ type: 'message.clear' });
    expect(engine.state.rev).toBe(0);
  });

  it('validates and applies look and background changes', () => {
    const { engine } = setup();
    expect(engine.dispatch({ type: 'look.set', look: { font: 'serif', scale: 9, color: 'red' as string } }).ok).toBe(true);
    expect(engine.state.look.font).toBe('serif');
    expect(engine.state.look.scale).toBe(1.4);
    expect(engine.state.look.color).toBe('#ffffff');
    expect(engine.dispatch({ type: 'background.set', background: { kind: 'gradient', from: '#112233', to: '#445566' } }).ok).toBe(true);
    expect(engine.state.layers.background).toEqual({ kind: 'gradient', from: '#112233', to: '#445566' });
    const bad = engine.dispatch({ type: 'background.set', background: { kind: 'media', url: 'http://evil/x.png', mediaType: 'image' } });
    expect(bad.ok).toBe(false);
    expect(engine.dispatch({ type: 'look.set', look: { font: 'serif' } }, 'viewer').ok).toBe(false);
  });

  it('starts a countdown when it goes live', () => {
    const { engine } = setup();
    const before = Date.now();
    expect(engine.dispatch({ type: 'countdown.show', seconds: 300, title: 'Service starts in' }).ok).toBe(true);
    const cd = engine.state.live.content!.countdown!;
    expect(cd.seconds).toBe(300);
    expect(cd.to).toBeGreaterThanOrEqual(before + 300_000);
    expect(engine.state.live.slides[0]!.countdownSec).toBe(300);
    expect(engine.dispatch({ type: 'countdown.show', seconds: 0 }).ok).toBe(false);
  });

  it('carries chords for musicians and full text for thumbnails', () => {
    const song = importLyrics('[Verse 1]\n[G]Amazing [C]grace\nHow [D]sweet the sound', { language: 'en' }).song;
    const plan: Plan = { id: 'p', version: 1, createdAt: '', updatedAt: '', name: 'x', items: [{ id: 's', type: 'song', title: 't', refId: song.id }] };
    const engine = new Engine({ getPlan: () => plan, getSong: () => song, getPassage: () => [] });
    engine.dispatch({ type: 'plan.load', planId: 'p' });
    engine.dispatch({ type: 'item.go', itemId: 's' });
    expect(engine.state.live.content!.lines.en).toEqual(['Amazing grace', 'How sweet the sound']);
    expect(engine.state.live.content!.chords).toEqual(['[G]Amazing [C]grace', 'How [D]sweet the sound']);
    expect(engine.state.live.slides[0]!.text).toEqual(['Amazing grace', 'How sweet the sound']);
    expect(engine.slidesForPlanItem('p', 's')).toHaveLength(1);
  });

  it('re-flows the live song when lines per slide changes', () => {
    const { engine } = setup();
    engine.dispatch({ type: 'plan.load', planId: 'plan1' });
    engine.dispatch({ type: 'item.go', itemId: 'i1' });
    expect(engine.state.live.slides).toHaveLength(3);
    expect(engine.dispatch({ type: 'settings.maxLines', maxLines: 2 }).ok).toBe(true);
    expect(engine.state.live.slides).toHaveLength(4);
    expect(engine.state.live.content!.lines.en).toEqual(['Line one', 'Line two']);
    expect(engine.dispatch({ type: 'settings.maxLines', maxLines: 0 }).ok).toBe(false);
  });

  it('sends private messages to the stage, never to the audience', () => {
    const { engine } = setup();
    expect(engine.dispatch({ type: 'stage.message', text: '  Repeat the chorus  ' }).ok).toBe(true);
    expect(engine.state.stage.message?.text).toBe('Repeat the chorus');
    expect(engine.state.layers.message).toBeNull();
    expect(engine.dispatch({ type: 'stage.message', text: 'x' }, 'stage').ok).toBe(false);
    engine.dispatch({ type: 'stage.message.clear' });
    expect(engine.state.stage.message).toBeNull();
  });

  it('runs one shared timer that undo never resets', () => {
    const { engine } = setup();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000_000);
      engine.dispatch({ type: 'stage.timer', action: 'set', seconds: 1800, label: 'Sermon' });
      engine.dispatch({ type: 'stage.timer', action: 'toggle' });
      expect(engine.state.stage.timer.startedAt).toBe(1_000_000);
      engine.dispatch({ type: 'output.black' });
      vi.setSystemTime(1_060_000);
      engine.dispatch({ type: 'history.undo' });
      expect(engine.state.layers.black).toBe(false);
      expect(engine.state.stage.timer.startedAt).toBe(1_000_000);
      engine.dispatch({ type: 'stage.timer', action: 'pause' });
      const t = engine.state.stage.timer;
      expect(t.elapsedMs).toBe(60_000);
      expect(timerValue(t, Date.now())).toBe(1_740_000);
      expect(engine.dispatch({ type: 'stage.timer', action: 'set', seconds: -5 }).ok).toBe(false);
      engine.dispatch({ type: 'stage.timer', action: 'set', seconds: 2400 });
      expect(timerValue(engine.state.stage.timer, Date.now())).toBe(2_340_000);
      engine.dispatch({ type: 'stage.timer', action: 'reset' });
      expect(engine.state.stage.timer.elapsedMs).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('validates stage layout and end time', () => {
    const { engine } = setup();
    expect(engine.dispatch({ type: 'stage.layout', layout: 'chords' }).ok).toBe(true);
    expect(engine.state.stage.layout).toBe('chords');
    expect(engine.dispatch({ type: 'stage.layout', layout: 'nope' as 'clock' }).ok).toBe(false);
    const at = Date.now() + 3600_000;
    expect(engine.dispatch({ type: 'stage.endsAt', at }).ok).toBe(true);
    expect(engine.state.stage.endsAt).toBe(at);
    expect(engine.dispatch({ type: 'stage.endsAt', at: Date.now() + 90 * 3600_000 }).ok).toBe(false);
    engine.dispatch({ type: 'stage.endsAt', at: null });
    expect(engine.state.stage.endsAt).toBeNull();
  });
});

describe('Starting a service', () => {
  it('the first Next starts the first item, never a section heading', () => {
    const { engine } = setup();
    engine.dispatch({ type: 'plan.load', planId: 'plan1' });
    expect(engine.state.preview.itemId).toBe('i1');
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.itemId).toBe('i1');
    expect(engine.state.live.slideIndex).toBe(0);
    expect(engine.state.preview.itemId).toBe('i2');
  });
});

describe('Practice mode', () => {
  it('turns on and off, and undo never turns it off', () => {
    const { engine } = setup();
    engine.dispatch({ type: 'plan.load', planId: 'plan1' });
    engine.dispatch({ type: 'practice.set', on: true });
    expect(engine.state.practice).toBe(true);
    engine.dispatch({ type: 'item.go', itemId: 'i1' });
    engine.dispatch({ type: 'history.undo' });
    expect(engine.state.practice).toBe(true);
    expect(engine.state.live.itemId).toBeNull();
    engine.dispatch({ type: 'practice.set' });
    expect(engine.state.practice).toBe(false);
  });
  it('only operators can switch it', () => {
    const { engine } = setup();
    expect(engine.dispatch({ type: 'practice.set', on: true }, 'viewer').ok).toBe(false);
  });
});

describe('Church logo', () => {
  it('keeps a media picture and a name, drops anything else', () => {
    const { engine } = setup();
    engine.dispatch({ type: 'look.set', look: { logo: { url: '/media/logo.png', text: '  Kisha Ungjillore  ' } } });
    expect(engine.state.look.logo).toEqual({ url: '/media/logo.png', text: 'Kisha Ungjillore' });
    engine.dispatch({ type: 'look.set', look: { font: 'serif' } as never });
    expect(engine.state.look.logo?.url).toBe('/media/logo.png');
    engine.dispatch({ type: 'look.set', look: { logo: { url: 'https://evil.example/x.png' } } });
    expect(engine.state.look.logo).toBeUndefined();
  });
});
