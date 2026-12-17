import { describe, expect, it } from 'vitest';
import { defaultLookDesign, designMedia, designText, newElement, sanitizeDesign, sanitizeElement } from '../src/design.js';
import { generatePresentationSlides } from '../src/slides.js';
import { sanitizeBackground, sanitizeLook } from '../src/state.js';
import { Engine, type ContentSource } from '../src/engine.js';
import type { Plan, Presentation } from '../src/model.js';

describe('designed slides', () => {
  it('keeps valid elements and clamps bad values', () => {
    const d = sanitizeDesign({
      elements: [
        { kind: 'text', id: 't1', x: 10, y: 20, w: 500, h: 100, text: 'Hello', size: 9999, color: 'red', font: 'comic', anim: { in: 'words', durationMs: -5 } },
        { kind: 'image', id: 'i1', url: 'https://evil.example/x.png', x: 0, y: 0, w: 10, h: 10 },
        { kind: 'image', id: 'i2', url: '/media/abc.png', x: 0, y: 0, w: 10, h: 10, anim: { in: 'typewriter' } },
        { kind: 'shape', id: 's1', shape: 'star', fill: '#FF0000', x: 0, y: 0, w: 10, h: 10 },
        { kind: 'content', id: 'c1' },
        { kind: 'script', id: 'x' },
      ],
      background: { kind: 'motion', preset: 'stars' },
      transition: { kind: 'push', ms: 99999 },
    })!;
    expect(d.elements.map((e) => e.id)).toEqual(['t1', 'i2', 's1']);
    const t = d.elements[0]!;
    expect(t.kind === 'text' && [t.size, t.color, t.font, t.anim.in, t.anim.durationMs]).toEqual([600, '#ffffff', 'sans', 'words', 0]);
    const img = d.elements[1]!;
    expect(img.anim.in).toBe('fade'); // letter-by-letter makes no sense for a picture
    const sh = d.elements[2]!;
    expect(sh.kind === 'shape' && [sh.shape, sh.fill]).toEqual(['rect', '#ff0000']);
    expect(d.background).toEqual({ kind: 'motion', preset: 'stars' });
    expect(d.transition).toEqual({ kind: 'push', ms: 5000 });
  });

  it('drops unknown backgrounds and empty designs', () => {
    expect(sanitizeDesign({ elements: [], background: { kind: 'motion', preset: 'volcano' } })).toBeUndefined();
    expect(sanitizeDesign(null)).toBeUndefined();
    expect(sanitizeElement({ kind: 'video', url: '/media/../../etc/passwd' })).toBeNull();
  });

  it('keeps the app\'s own loops with their colours and speed, within limits', () => {
    const d = sanitizeDesign({ elements: [], background: { kind: 'motion', preset: 'light-rays', colors: ['#000000', '#123456', '#ffffff'], speed: 9 } })!;
    expect(d.background).toEqual({ kind: 'motion', preset: 'light-rays', colors: ['#000000', '#123456', '#ffffff'], speed: 3 });
    const bad = sanitizeDesign({ elements: [], background: { kind: 'motion', preset: 'fire', colors: ['red', '#000000', '#000000'] } })!;
    expect(bad.background).toEqual({ kind: 'motion', preset: 'fire' });
  });

  it('keeps the link between copied parts for Smart move', () => {
    const el = sanitizeElement({ ...newElement('text', { text: 'Hi' }), link: 'abc-123' })!;
    expect(el.link).toBe('abc-123');
    expect(sanitizeElement({ ...newElement('text', { text: 'Hi' }), link: '<script>' })!.link).toBeUndefined();
  });

  it('gives a look design exactly one content box', () => {
    const none = sanitizeDesign({ elements: [newElement('text', { text: 'Logo' })] }, { allowContent: true })!;
    expect(none.elements.filter((e) => e.kind === 'content')).toHaveLength(1);
    const two = sanitizeDesign({ elements: [newElement('content'), newElement('content')] }, { allowContent: true })!;
    expect(two.elements.filter((e) => e.kind === 'content')).toHaveLength(1);
  });

  it('reads text boxes top to bottom for remotes', () => {
    const d = { elements: [newElement('text', { text: 'Second', y: 600 }), newElement('text', { text: 'First\nline two', y: 100 }), newElement('shape')] };
    expect(designText(d)).toEqual(['First', 'line two', 'Second']);
    expect(designMedia({ elements: [newElement('image', { url: '/media/a.png' })], background: { kind: 'media', url: '/media/b.mp4', mediaType: 'video' } })).toEqual([
      '/media/a.png',
      '/media/b.mp4',
    ]);
  });

  it('carries designs into presentation slides', () => {
    const p: Presentation = {
      id: 'p1', version: 1, createdAt: '', updatedAt: '', title: 'T', tags: [],
      slides: [{ id: 's1', lines: [], design: { elements: [newElement('text', { text: 'Welcome' })] } }],
    };
    const [slide] = generatePresentationSlides(p);
    expect(slide!.design?.elements).toHaveLength(1);
    expect(slide!.lines.und).toEqual(['Welcome']);
  });

  it('accepts new transitions, fonts and the song design in a look', () => {
    const look = sanitizeLook({ transition: 'push', font: 'bebas', design: defaultLookDesign() });
    expect([look.transition, look.font, look.design?.elements[0]?.kind]).toEqual(['push', 'bebas', 'content']);
    expect(sanitizeLook({ design: null }, look).design).toBeUndefined();
    expect(sanitizeLook({ transition: 'explode' }).transition).toBe('fade');
    expect(sanitizeBackground({ kind: 'motion', preset: 'aurora' })).toEqual({ kind: 'motion', preset: 'aurora' });
  });
});

describe('editing slides that are on screen', () => {
  it('does not change the screen until the operator moves on', () => {
    let pres: Presentation = {
      id: 'p1', version: 1, createdAt: '', updatedAt: '', title: 'Welcome', tags: [],
      slides: [
        { id: 'a', lines: [], design: { elements: [newElement('text', { id: 'x', text: 'Old one' })] } },
        { id: 'b', lines: [], design: { elements: [newElement('text', { id: 'y', text: 'Old two' })] } },
      ],
    };
    const plan: Plan = { id: 'plan', version: 1, createdAt: '', updatedAt: '', name: 'S', items: [{ id: 'it', type: 'presentation', title: 'Welcome', refId: 'p1' }] };
    const source: ContentSource = { getPlan: () => plan, getSong: () => undefined, getPassage: () => [], getPresentation: () => pres };
    const engine = new Engine(source, { languages: ['en'], translations: ['KJV'] });
    engine.dispatch({ type: 'plan.load', planId: 'plan' });
    engine.dispatch({ type: 'item.go', itemId: 'it' });
    const text = () => engine.state.live.content?.lines.und?.[0];
    expect(text()).toBe('Old one');
    pres = { ...pres, slides: pres.slides.map((s, i) => ({ ...s, design: { elements: [newElement('text', { text: i ? 'New two' : 'New one' })] } })) };
    engine.refresh({ presentationId: 'p1' });
    expect(text()).toBe('Old one');
    expect(engine.state.live.slides[1]!.text).toEqual(['New two']);
    engine.dispatch({ type: 'slide.next' });
    expect(text()).toBe('New two');
  });
});
