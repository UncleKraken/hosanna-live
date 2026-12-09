/**
 * What the livestream page shows. The stream follows the audience screen but
 * leaves out what only makes sense in the room: announcement messages, the
 * black-out (on a stream that would black out the camera), and, unless asked,
 * pictures of imported slides and countdowns.
 */
import type { SlideContent } from './slides.js';
import type { LiveState, StreamLook } from './state.js';

export interface StreamFrame {
  /** Words to draw, already trimmed to the languages the stream shows. Null = nothing. */
  content: SlideContent | null;
  message: string | null;
  logo: boolean;
}

export function streamFrame(state: LiveState, look: StreamLook): StreamFrame {
  const { layers } = state;
  const off = !look.visible || layers.black;
  let content = !off && layers.contentVisible ? state.live.content : null;
  if (content) {
    const hasText = (content.lines[content.languages[0]!] ?? []).some((l) => l.trim());
    if (content.countdown && !look.countdowns) content = null;
    // A slide that is only a picture: full style may show it, bar and clean have no words to draw.
    else if (!hasText && !content.countdown && (!look.pictures || look.style !== 'full')) content = null;
    else {
      content = {
        ...content,
        languages: content.languages.slice(0, look.twoLanguages ? 2 : 1),
        footer: look.footer ? content.footer : undefined,
        image: look.pictures ? content.image : undefined,
        chords: undefined,
        notes: undefined,
      };
    }
  }
  return {
    // While the logo covers the room screen the words behind it are stale: hide them.
    content: layers.logo ? null : content,
    message: !off && look.messages ? layers.message : null,
    logo: !off && look.logo && layers.logo,
  };
}
