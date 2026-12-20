import { describe, expect, it } from 'vitest';
import { defaultStreamLook, sanitizeStreamLook, streamOverridesFromQuery } from '@hosanna/core';
import { streamUrl } from '../src/controller/settings/stream';

describe('streamUrl', () => {
  it('is the plain page for the default look', () => {
    expect(streamUrl('http://192.168.1.5:7070/')).toBe('http://192.168.1.5:7070/output/stream');
    expect(streamUrl('http://h:1', defaultStreamLook())).toBe('http://h:1/output/stream');
  });

  it('round-trips a look through the URL', () => {
    const look = { ...defaultStreamLook(), style: 'full', position: 'top', align: 'left', background: 'green', font: 'serif', scale: 1.2, color: '#ffee00', boxColor: '#112233', boxOpacity: 0.4, outline: false, uppercase: true, twoLanguages: false, footer: false, pictures: true, messages: true, logo: true, countdowns: false } as const;
    const url = new URL(streamUrl('http://h:1', look));
    const back = sanitizeStreamLook(streamOverridesFromQuery(url.searchParams));
    expect(back).toEqual(look);
  });
});
