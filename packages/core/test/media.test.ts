import { describe, expect, it } from 'vitest';
import { Engine, type ContentSource } from '../src/engine.js';
import type { Plan } from '../src/model.js';
import { playbackPosition } from '../src/state.js';

function setup() {
  let now = 1_000_000;
  const plan: Plan = {
    id: 'p', version: 1, createdAt: '', updatedAt: '', name: 'Sunday',
    items: [
      { id: 'walkin', type: 'media', title: 'Walk-in music', media: { url: '/media/a.mp3', mediaType: 'audio', duration: 120 } },
      { id: 'vid', type: 'media', title: 'Welcome video', media: { url: '/media/v.mp4', mediaType: 'video', duration: 30 }, videoEnd: 'next' },
      { id: 'ann', type: 'announcement', title: 'News', text: 'One\n\nTwo\n\nThree', loopSec: 8 },
      { id: 'pic', type: 'media', title: 'Poster', media: { url: '/media/p.jpg', mediaType: 'image' } },
    ],
  };
  const source: ContentSource = {
    getPlan: (id) => (id === plan.id ? plan : undefined),
    getSong: () => undefined,
    getPassage: () => [],
  };
  const engine = new Engine(source, { now: () => now });
  engine.dispatch({ type: 'plan.load', planId: 'p' });
  return { engine, advance: (ms: number) => (now += ms), at: () => now };
}

describe('media playback', () => {
  it('plays a video slide and keeps every screen on the same moment', () => {
    const { engine, advance, at } = setup();
    engine.dispatch({ type: 'item.go', itemId: 'vid' });
    const v = engine.state.layers.video!;
    expect(v).toMatchObject({ url: '/media/v.mp4', playing: true, position: 0, duration: 30, loop: false });
    expect(engine.state.live.content?.video?.url).toBe('/media/v.mp4');
    expect(engine.state.live.slides[0]!.video).toBe('/media/v.mp4');
    advance(5000);
    expect(playbackPosition(engine.state.layers.video!, at())).toBeCloseTo(5);
    engine.dispatch({ type: 'media.pause', target: 'video' });
    expect(engine.state.layers.video).toMatchObject({ playing: false, position: 5 });
    advance(10_000);
    expect(playbackPosition(engine.state.layers.video!, at())).toBeCloseTo(5);
    engine.dispatch({ type: 'media.seek', target: 'video', position: 20 });
    engine.dispatch({ type: 'media.play', target: 'video' });
    advance(2000);
    expect(playbackPosition(engine.state.layers.video!, at())).toBeCloseTo(22);
    engine.dispatch({ type: 'media.volume', target: 'video', volume: 1.7 });
    expect(engine.state.layers.video!.volume).toBe(1);
  });

  it('goes on to the next item when a video set to "next" ends', () => {
    const { engine, advance } = setup();
    engine.dispatch({ type: 'item.go', itemId: 'vid' });
    advance(29_000);
    engine.tick();
    expect(engine.state.live.itemId).toBe('vid');
    advance(1_500);
    engine.tick();
    expect(engine.state.live.itemId).toBe('ann');
    expect(engine.state.layers.video).toBeNull();
  });

  it('stops on the last frame by default, and play starts again from the top', () => {
    const { engine, advance } = setup();
    engine.dispatch({ type: 'media.show', media: { url: '/media/clip.mp4', mediaType: 'video', name: 'Clip', duration: 10 } });
    expect(engine.state.live.itemTitle).toBe('Clip');
    advance(11_000);
    engine.tick();
    expect(engine.state.layers.video).toMatchObject({ playing: false, position: 10 });
    engine.dispatch({ type: 'media.toggle', target: 'video' });
    expect(engine.state.layers.video).toMatchObject({ playing: true, position: 0 });
  });

  it('loops announcements by themselves and can pause the loop', () => {
    const { engine, advance } = setup();
    engine.dispatch({ type: 'item.go', itemId: 'ann' });
    expect(engine.state.live.autoAdvance).toMatchObject({ everySec: 8, paused: false });
    advance(8000);
    engine.tick();
    expect(engine.state.live.slideIndex).toBe(1);
    advance(8000);
    engine.tick();
    advance(8000);
    engine.tick();
    expect(engine.state.live.slideIndex).toBe(0); // back to the start, not the next item
    expect(engine.state.live.itemId).toBe('ann');
    engine.dispatch({ type: 'autoadvance.pause' });
    advance(60_000);
    engine.tick();
    expect(engine.state.live.slideIndex).toBe(0);
    // Pressing "next" by hand at the end still leaves the loop.
    engine.dispatch({ type: 'slide.go', index: 2 });
    engine.dispatch({ type: 'slide.next' });
    expect(engine.state.live.itemId).toBe('pic');
    expect(engine.state.live.autoAdvance).toBeNull();
    expect(engine.state.live.content?.image).toEqual({ url: '/media/p.jpg', cover: false });
  });

  it('plays music under the slides and fades it out', () => {
    const { engine, advance } = setup();
    engine.dispatch({ type: 'item.go', itemId: 'ann' });
    engine.dispatch({ type: 'media.show', media: { url: '/media/song.mp3', mediaType: 'audio', name: 'Song' }, loop: true });
    expect(engine.state.live.itemId).toBe('ann'); // the screen is unchanged
    expect(engine.state.layers.audio).toMatchObject({ url: '/media/song.mp3', playing: true, loop: true });
    engine.dispatch({ type: 'media.stop', target: 'audio' });
    expect(engine.state.layers.audio!.stopAt).toBeGreaterThan(0);
    advance(1000);
    engine.tick();
    expect(engine.state.layers.audio).not.toBeNull();
    advance(1500);
    engine.tick();
    expect(engine.state.layers.audio).toBeNull();
  });

  it('starts walk-in music from the service order and removes it when it ends', () => {
    const { engine, advance } = setup();
    engine.dispatch({ type: 'item.go', itemId: 'walkin' });
    expect(engine.state.layers.audio).toMatchObject({ url: '/media/a.mp3', duration: 120 });
    expect(engine.state.live.content?.audio?.url).toBe('/media/a.mp3');
    advance(121_000);
    engine.tick();
    expect(engine.state.layers.audio).toBeNull();
  });

  it('rejects files the host does not serve, and clear stops the video', () => {
    const { engine } = setup();
    expect(engine.dispatch({ type: 'media.show', media: { url: 'https://evil.example/x.mp4', mediaType: 'video' } })).toMatchObject({ ok: false, code: 'bad-request' });
    expect(engine.dispatch({ type: 'media.play', target: 'video' })).toMatchObject({ ok: false, code: 'not-found' });
    engine.dispatch({ type: 'item.go', itemId: 'vid' });
    engine.dispatch({ type: 'layer.clear', layer: 'content' });
    expect(engine.state.layers.video).toBeNull();
  });

  it('undo brings back the previous video where it was', () => {
    const { engine, advance, at } = setup();
    engine.dispatch({ type: 'item.go', itemId: 'vid' });
    advance(4000);
    engine.dispatch({ type: 'media.pause', target: 'video' });
    engine.dispatch({ type: 'item.go', itemId: 'pic' });
    expect(engine.state.layers.video).toBeNull();
    engine.dispatch({ type: 'history.undo' });
    expect(engine.state.live.itemId).toBe('vid');
    expect(playbackPosition(engine.state.layers.video!, at())).toBeCloseTo(4);
  });
});
