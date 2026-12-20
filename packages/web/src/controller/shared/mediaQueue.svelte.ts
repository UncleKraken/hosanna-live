/**
 * Files being added to the media library. Lives outside the panel so a drop
 * anywhere on the operator screen keeps uploading while the operator works.
 */
import type { MediaInfo } from '@hosanna/core';
import { app } from '../store.svelte';
import { mediaKind, uploadMedia } from './mediaUpload';

export interface QueuedUpload {
  id: number;
  name: string;
  progress: number;
  status: 'waiting' | 'sending' | 'done' | 'failed';
  error?: string;
  result?: MediaInfo;
}

let nextId = 1;

class MediaQueue {
  items = $state<QueuedUpload[]>([]);
  private running = false;
  private files = new Map<number, File>();
  /** Called with each finished file (the panel selects it). */
  onDone: ((m: MediaInfo) => void) | null = null;

  get busy(): boolean {
    return this.items.some((i) => i.status === 'waiting' || i.status === 'sending');
  }

  /** Queue files; returns those that are not pictures, videos or music. */
  add(files: File[]): File[] {
    const rest: File[] = [];
    for (const f of files) {
      if (!mediaKind(f)) {
        rest.push(f);
        continue;
      }
      const id = nextId++;
      this.files.set(id, f);
      this.items = [...this.items, { id, name: f.name, progress: 0, status: 'waiting' }];
    }
    void this.run();
    return rest;
  }

  clearFinished() {
    this.items = this.items.filter((i) => i.status === 'waiting' || i.status === 'sending');
  }

  private patch(id: number, change: Partial<QueuedUpload>) {
    this.items = this.items.map((i) => (i.id === id ? { ...i, ...change } : i));
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const item = this.items.find((i) => i.status === 'waiting');
        if (!item) break;
        const file = this.files.get(item.id)!;
        this.patch(item.id, { status: 'sending' });
        try {
          const result = await uploadMedia(file, (p) => this.patch(item.id, { progress: p }));
          this.patch(item.id, { status: 'done', progress: 1, result });
          this.onDone?.(result);
        } catch (err) {
          const msg = err instanceof Error && err.message === 'too-large' ? app.t('media.tooLarge') : app.t('look.uploadFailed');
          this.patch(item.id, { status: 'failed', error: msg });
        } finally {
          this.files.delete(item.id);
        }
      }
    } finally {
      this.running = false;
    }
    // Finished uploads disappear after a moment; failures stay until closed.
    setTimeout(() => {
      if (!this.busy) this.items = this.items.filter((i) => i.status === 'failed');
    }, 4000);
  }
}

export const mediaQueue = new MediaQueue();
