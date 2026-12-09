/**
 * Adding files to the media library from any device: works out the type
 * (phones often send none), measures how long videos and music are, and
 * saves a still picture of each video so lists never have to load the video.
 */
import type { MediaInfo, MediaType } from '@hosanna/core';
import { app, api } from '../store.svelte';

const BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac',
};

export const MEDIA_ACCEPT = 'image/*,video/mp4,video/webm,video/quicktime,audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac,.mov,.m4v';

/** The content type the host accepts for a file, or '' if it is not a media file. */
export function mediaContentType(file: File): string {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const byExt = BY_EXT[ext];
  const t = file.type.toLowerCase();
  if (t && Object.values(BY_EXT).includes(t)) return t;
  if (t === 'audio/x-m4a') return 'audio/mp4';
  if (t === 'audio/x-wav' || t === 'audio/wave') return 'audio/wav';
  return byExt ?? '';
}

export function mediaKind(file: File): MediaType | null {
  const t = mediaContentType(file);
  return t ? (t.split('/')[0] as MediaType) : null;
}

/** Length in seconds of a video or music file, read on this device. */
function probe(file: File, kind: MediaType): Promise<{ duration?: number; poster?: Blob }> {
  if (kind === 'image') return Promise.resolve({});
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const m = document.createElement(kind === 'video' ? 'video' : 'audio');
    m.preload = 'auto';
    m.muted = true;
    const done = (r: { duration?: number; poster?: Blob }) => {
      URL.revokeObjectURL(url);
      m.removeAttribute('src');
      resolve(r);
    };
    const timer = setTimeout(() => done({}), 15_000);
    m.onerror = () => {
      clearTimeout(timer);
      done({});
    };
    m.onloadedmetadata = () => {
      const duration = Number.isFinite(m.duration) && m.duration > 0 ? m.duration : undefined;
      if (kind !== 'video') {
        clearTimeout(timer);
        return done({ duration });
      }
      (m as HTMLVideoElement).currentTime = Math.min(1, (duration ?? 2) / 3);
      m.onseeked = () => {
        clearTimeout(timer);
        const v = m as HTMLVideoElement;
        const c = document.createElement('canvas');
        const w = 480;
        c.width = w;
        c.height = Math.round((w * (v.videoHeight || 9)) / (v.videoWidth || 16));
        try {
          c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
          c.toBlob((b) => done({ duration, poster: b ?? undefined }), 'image/jpeg', 0.75);
        } catch {
          done({ duration });
        }
      };
    };
    m.src = url;
  });
}

function send(path: string, body: Blob, type: string, onProgress?: (p: number) => void): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', path);
    x.setRequestHeader('content-type', type);
    if (app.token) x.setRequestHeader('authorization', `Bearer ${app.token}`);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) {
        try {
          resolve(JSON.parse(x.responseText));
        } catch {
          reject(new Error('bad response'));
        }
      } else reject(new Error(x.status === 413 ? 'too-large' : String(x.status)));
    };
    x.onerror = () => reject(new Error('network'));
    x.send(body);
  });
}

/** Upload one file to the media library. Progress goes from 0 to 1. */
export async function uploadMedia(file: File, onProgress?: (p: number) => void): Promise<MediaInfo> {
  const type = mediaContentType(file);
  const kind = mediaKind(file);
  if (!type || !kind) throw new Error('type');
  const { duration, poster } = await probe(file, kind);
  const q = new URLSearchParams({ name: file.name, ...(duration ? { duration: String(duration) } : {}) });
  const info = (await send(`/api/media?${q}`, file, type, onProgress)) as MediaInfo;
  if (poster && !info.poster) {
    try {
      const p = (await send('/api/media?use=poster', poster, 'image/jpeg')) as { url: string };
      return await api<MediaInfo>(`/api/media/${info.url.slice('/media/'.length)}`, { method: 'PATCH', body: JSON.stringify({ poster: p.url }) });
    } catch {
      /* the list falls back to an icon */
    }
  }
  return info;
}

export function formatDuration(sec: number | undefined): string {
  if (sec === undefined || !Number.isFinite(sec)) return '';
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
