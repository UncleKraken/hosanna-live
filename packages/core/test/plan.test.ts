import { describe, expect, it } from 'vitest';
import { Engine, type ContentSource } from '../src/engine.js';
import { formatClock, itemMinutes, mediaSlides, parseClock, planSchedule } from '../src/plan.js';
import type { Plan } from '../src/model.js';

describe('service planning', () => {
  it('uses typed minutes, then countdown length, then a default', () => {
    expect(itemMinutes({ type: 'song' })).toBe(4);
    expect(itemMinutes({ type: 'song', minutes: 7 })).toBe(7);
    expect(itemMinutes({ type: 'countdown', durationSec: 600 })).toBe(10);
    expect(itemMinutes({ type: 'presentation' })).toBe(30);
    expect(itemMinutes({ type: 'header', minutes: 5 })).toBe(5);
  });

  it('reads and writes clock times', () => {
    expect(parseClock('10:30')).toBe(630);
    expect(parseClock('9:05')).toBe(545);
    expect(parseClock('25:00')).toBeUndefined();
    expect(parseClock('soon')).toBeUndefined();
    expect(formatClock(630)).toBe('10:30');
    expect(formatClock(1445)).toBe('00:05');
  });

  it('builds a running order with clock times and section lengths', () => {
    const { rows, total } = planSchedule(
      [
        { id: 'a', type: 'countdown', durationSec: 300 },
        { id: 'h', type: 'header' },
        { id: 'b', type: 'song' },
        { id: 'c', type: 'song', minutes: 6 },
        { id: 'd', type: 'presentation', minutes: 35 },
      ],
      '10:00',
    );
    expect(total).toBe(50);
    expect(rows.map((r) => r.clock)).toEqual(['10:00', '10:05', '10:05', '10:09', '10:15']);
    expect(rows[1]!.minutes).toBe(45); // the section holds everything after it
    expect(planSchedule([{ id: 'x', type: 'song' }]).rows[0]!.clock).toBeUndefined();
  });

  it('makes one full-screen slide for a picture or video, and none for a bad link', () => {
    const [v] = mediaSlides({ title: 'Mission video', media: { url: '/media/abc.mp4', mediaType: 'video' } });
    expect(v!.image).toEqual({ url: '/media/abc.mp4', cover: false, video: true });
    expect(mediaSlides({ title: 'x', media: { url: 'https://evil.example/x.png', mediaType: 'image' } })).toEqual([]);
  });

  it('runs media items and keeps the screen when the live item is removed from the plan', () => {
    let plan: Plan = {
      id: 'p', version: 1, createdAt: '', updatedAt: '', name: 'Sunday', startTime: '10:00',
      items: [
        { id: 'm', type: 'media', title: 'Welcome video', media: { url: '/media/w.mp4', mediaType: 'video' } },
        { id: 't', type: 'announcement', title: 'News', text: 'Lunch after the service' },
      ],
    };
    const source: ContentSource = { getPlan: () => plan, getSong: () => undefined, getPassage: () => [] };
    const engine = new Engine(source, { languages: ['en'], translations: ['KJV'] });
    engine.dispatch({ type: 'plan.load', planId: 'p' });
    expect(engine.state.plan!.startTime).toBe('10:00');
    expect(engine.state.plan!.items.map((i) => i.minutes)).toEqual([2, 2]);
    // One Next button: nothing on screen yet, Next starts the first part, then moves on.
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.itemId).toBe('m');
    expect(engine.state.live.content!.image).toEqual({ url: '/media/w.mp4', cover: false, video: true });
    expect(engine.state.live.slides[0]!.video).toBe(true);
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.itemId).toBe('t');

    plan = { ...plan, version: 2, items: plan.items.filter((i) => i.id !== 't') };
    engine.refresh({ planId: 'p' });
    expect(engine.state.live.itemId).toBe('t');
    expect(engine.state.live.content!.lines.und).toEqual(['Lunch after the service']);
    expect(engine.state.plan!.items).toHaveLength(1);
  });
});
