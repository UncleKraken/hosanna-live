/** Talk to the host about physical screens (filled in by the desktop app). */
import type { OutputInfo } from '@hosanna/core';
import { api } from '../store.svelte';

export interface DisplayInfo {
  id: string;
  name: string;
  width: number;
  height: number;
  primary: boolean;
}

export interface DisplaysInfo {
  available: boolean;
  displays: DisplayInfo[];
  assignments: { audience: string; stage: string };
  outputs: OutputInfo[];
  canIdentify?: boolean;
}

const empty: DisplaysInfo = { available: false, displays: [], assignments: { audience: 'auto', stage: 'off' }, outputs: [] };

export const displaysApi = {
  get: () => api<DisplaysInfo>('/api/displays').catch(() => empty),
  async assign(role: 'audience' | 'stage', value: string): Promise<DisplaysInfo> {
    await api('/api/displays', { method: 'PUT', body: JSON.stringify({ role, value }) }).catch(() => {});
    return this.get();
  },
  identify: () => api('/api/displays/identify', { method: 'POST' }).catch(() => {}),
  singleScreen: () => api('/api/displays/single-screen', { method: 'POST' }).catch(() => {}),
};
