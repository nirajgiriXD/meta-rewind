import { createContext, useCallback, useState } from 'react';
import type { ThreadMediaItem } from '../../server/types.ts';
import { get } from '../api.ts';
import { Lightbox } from '../components/Lightbox.tsx';
import { fullDateTime } from '../util.ts';

/** Opens a photo or video in the chat-wide gallery. Provided by the chat screen. */
export const ChatGalleryContext = createContext<((url: string) => void) | null>(null);

const visual = (m: ThreadMediaItem) => m.media.kind === 'image' || m.media.kind === 'gif' || m.media.kind === 'video';

/** Gallery of every photo and video in one chat, oldest to newest, like Messenger's viewer. */
export function useChatGallery(threadId: string | undefined, onJump: (index: number) => void) {
  const [state, setState] = useState<{ items: ThreadMediaItem[]; index: number } | null>(null);

  const open = useCallback(
    async (url: string) => {
      if (!threadId) return;
      const items = (await get<ThreadMediaItem[]>(`/api/threads/${threadId}/media`)).filter(visual).reverse();
      setState({ items, index: Math.max(0, items.findIndex((m) => m.media.url === url)) });
    },
    [threadId],
  );

  const element = state && (
    <Lightbox
      items={state.items.map((m) => ({ media: m.media, caption: `${m.sender} · ${fullDateTime(m.time)}` }))}
      index={state.index}
      onIndex={(index) => setState((s) => s && { ...s, index })}
      onClose={() => setState(null)}
      onShowInChat={(i) => {
        onJump(state.items[i].index);
        setState(null);
      }}
    />
  );

  return { open, element };
}
