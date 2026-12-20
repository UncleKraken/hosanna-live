/** Build a LiveState that shows one slide, so a Renderer can draw any slide. */
import type { Background, LiveState, Look, SlideContent } from '@hosanna/core';

export function stateFor(
  base: LiveState,
  content: SlideContent | null,
  opts: { look?: Look; background?: Background; layers?: boolean } = {},
): LiveState {
  const layers = opts.layers
    ? { ...base.layers }
    : { ...base.layers, black: false, logo: false, message: null, contentVisible: true };
  if (opts.background) layers.background = opts.background;
  // Only the slide that is live plays the live video; other previews show its first frame.
  if (!opts.layers && content !== base.live.content) {
    layers.video = null;
    layers.audio = null;
  }
  return {
    ...base,
    look: opts.look ?? base.look,
    layers,
    live: { ...base.live, content },
  };
}
