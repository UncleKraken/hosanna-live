import { describe, expect, it } from 'vitest';
import { Engine, type ContentSource } from '../src/engine.js';
import { newElement, type SlideAudio } from '../src/design.js';
import type { Plan, Presentation } from '../src/model.js';

function setup(until: SlideAudio['until']) {
  const text = (t: string) => ({ elements: [newElement('text', { text: t })] });
  const pres: Presentation = {
    id: 'pres1', title: 'Welcome', version: 1, createdAt: '', updatedAt: '', tags: [], source: 'hosanna',
    slides: [
      { id: 's1', lines: [], design: { ...text('One'), audio: { url: '/media/walkin.mp3', name: 'Walk-in', volume: 0.8, loop: true, until } } },
      { id: 's2', lines: [], design: text('Two') },
      { id: 's3', lines: [], design: text('Three') },
    ],
  };
  const plan: Plan = {
    id: 'plan1', version: 1, createdAt: '', updatedAt: '', name: 'Sunday',
    items: [
      { id: 'i1', type: 'presentation', title: 'Welcome', refId: 'pres1' },
      { id: 'i2', type: 'custom', title: 'Prayer', text: 'Let us pray' },
    ],
  };
  const source: ContentSource = {
    getPlan: (id) => (id === plan.id ? plan : undefined),
    getSong: () => undefined,
    getPassage: () => [],
    getPresentation: (id) => (id === pres.id ? pres : undefined),
  };
  const engine = new Engine(source, { languages: ['en'], translations: [] });
  engine.dispatch({ type: 'plan.load', planId: 'plan1' });
  engine.dispatch({ type: 'item.go', itemId: 'i1' });
  return engine;
}

describe('sound on designed slides', () => {
  it('starts with its slide at the slide\'s volume', () => {
    const engine = setup('item');
    const a = engine.state.layers.audio!;
    expect(a.url).toBe('/media/walkin.mp3');
    expect(a.volume).toBe(0.8);
    expect(a.loop).toBe(true);
    expect(a.stopAt).toBeUndefined();
  });

  it('"these slides" keeps playing across the item, then fades out on the next item', () => {
    const engine = setup('item');
    engine.dispatch({ type: 'slide.next' });
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.layers.audio!.stopAt).toBeUndefined();
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.itemId).toBe('i2');
    expect(engine.state.layers.audio!.stopAt).toBeGreaterThan(0);
  });

  it('"this slide" fades out as soon as the slide changes', () => {
    const engine = setup('slide');
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.layers.audio!.stopAt).toBeGreaterThan(0);
  });

  it('"until stopped" keeps playing into the next item', () => {
    const engine = setup('service');
    for (let i = 0; i < 3; i++) engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.itemId).toBe('i2');
    expect(engine.state.layers.audio!.stopAt).toBeUndefined();
  });
});
