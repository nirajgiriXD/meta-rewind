import { useContext, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, ChevronDown, ChevronRight, FileText, Image, Info, Lock, MessageCircle, Mic, Video } from 'lucide-react';
import type { ThreadMediaItem, ThreadSummary } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { useIsMe } from '../owner.tsx';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { fullDate, fullDateTime, monthYear, plural } from '../util.ts';
import { ChatGalleryContext } from './ChatGallery.tsx';
import { MediaThumb } from '../components/MediaThumb.tsx';
import { PanelHead, panelJump } from './PanelHead.tsx';

const PICS = 90; // photos or videos shown at first, and added by each "Show more"
const FILES = 30;
const MEMBERS = 6;

const TABS = ['photos', 'videos', 'files', 'voice'] as const;
type Tab = (typeof TABS)[number];

/** Items under the month they are from, in the order given. */
export function byMonth<T>(items: T[], timeOf: (x: T) => number): { month: string; items: T[] }[] {
  const out: { month: string; items: T[] }[] = [];
  for (const x of items) {
    const month = monthYear(timeOf(x));
    if (out.at(-1)?.month === month) out.at(-1)!.items.push(x);
    else out.push({ month, items: [x] });
  }
  return out;
}

const SOURCES = { facebook: 'Facebook', e2ee: 'Encrypted chats', instagram: 'Instagram' };

export function ChatInfo({ thread, onJump, onClose }: { thread: ThreadSummary; onJump: (i: number) => void; onClose: () => void }) {
  const isMe = useIsMe();
  const { data: media, error } = useApi<ThreadMediaItem[]>(`/api/threads/${thread.id}/media`);
  const [picked, setPicked] = useState<Tab | null>(null);
  const [shown, setShown] = useState(1); // how many times "Show more" was pressed, plus one
  const [allMembers, setAllMembers] = useState(false);
  const openGallery = useContext(ChatGalleryContext);
  const jump = panelJump(onJump, onClose);
  const others = thread.participants.filter((p) => !isMe(p));

  const lists = useMemo(() => {
    const of = (...kinds: string[]) => (media ?? []).filter((m) => kinds.includes(m.media.kind));
    return { photos: of('image', 'gif'), videos: of('video'), files: of('file'), voice: of('audio') };
  }, [media]);
  // Opens on the first tab with something in it.
  const tab = picked ?? TABS.find((t) => lists[t].length) ?? 'photos';
  const pics = tab === 'photos' || tab === 'videos';
  const limit = (pics ? PICS : FILES) * shown;
  const items = lists[tab].slice(0, limit);
  const left = lists[tab].length - items.length;
  const members = allMembers ? thread.participants : thread.participants.slice(0, MEMBERS);

  const tabs: { id: Tab; label: string; icon: ReactNode; none: string }[] = [
    { id: 'photos', label: 'Photos', icon: <Image size={15} />, none: 'No photos in this chat.' },
    { id: 'videos', label: 'Videos', icon: <Video size={15} />, none: 'No videos in this chat.' },
    { id: 'files', label: 'Files', icon: <FileText size={15} />, none: 'No files in this chat.' },
    { id: 'voice', label: 'Voice', icon: <Mic size={15} />, none: 'No voice messages in this chat.' },
  ];
  const facts = [
    ...(thread.firstTime ? [{ icon: <CalendarDays size={17} />, label: 'First message', value: fullDate(thread.firstTime), at: 0 }] : []),
    ...(thread.lastTime ? [{ icon: <MessageCircle size={17} />, label: 'Latest message', value: fullDate(thread.lastTime), at: thread.messageCount - 1 }] : []),
  ];

  return (
    <aside className="chat-info panel" aria-label="Chat info">
      <PanelHead icon={<Info size={17} />} title="Chat info" sub={thread.isGroup ? 'Group chat' : 'Private chat'} onClose={onClose} />
      <div className="panel-scroll">
        <div className="info-hero">
          {thread.photo ? <Avatar name={thread.title} src={thread.photo} size={84} /> : thread.isGroup ? <GroupAvatar names={others} size={84} /> : <Avatar name={thread.title} size={84} />}
          <h3>{thread.title}</h3>
          <div className="info-tags">
            {thread.sources.map((s) => <span key={s}>{s === 'e2ee' && <Lock size={11} />}{SOURCES[s]}</span>)}
          </div>
        </div>

        <dl className="info-stats">
          <div><dt>Messages</dt><dd>{thread.messageCount.toLocaleString()}</dd></div>
          <div><dt>Photos</dt><dd>{media ? lists.photos.length.toLocaleString() : '–'}</dd></div>
          <div><dt>Videos</dt><dd>{media ? lists.videos.length.toLocaleString() : '–'}</dd></div>
          <div><dt>Files &amp; voice</dt><dd>{media ? (lists.files.length + lists.voice.length).toLocaleString() : '–'}</dd></div>
        </dl>

        {!!facts.length && thread.messageCount > 0 && (
          <ul className="info-card">
            {facts.map((f) => (
              <li key={f.label}>
                <button onClick={() => jump(f.at)} title={`Go to the ${f.label.toLowerCase()}`}>
                  <span className="info-card-icon">{f.icon}</span>
                  <span className="info-card-text"><small>{f.label}</small><strong>{f.value}</strong></span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {thread.isGroup && (
          <section className="info-section">
            <h4>Members <span>{thread.participants.length}</span></h4>
            <ul className="info-members">
              {members.map((p) => (
                <li key={p}><Avatar name={p} size={34} /><span title={p}>{p}</span>{isMe(p) && <em>You</em>}</li>
              ))}
            </ul>
            {thread.participants.length > MEMBERS && (
              <button className="panel-more" onClick={() => setAllMembers((v) => !v)} aria-expanded={allMembers}>
                {allMembers ? 'Show fewer' : `Show all ${thread.participants.length}`}
                <ChevronDown size={15} className={allMembers ? 'up' : ''} />
              </button>
            )}
          </section>
        )}

        <section className="info-section">
          <h4>Shared in this chat</h4>
          <div className="info-tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => { setPicked(t.id); setShown(1); }}>
                <b>{t.icon} {t.label}</b> {media && <span>{lists[t.id].length.toLocaleString()}</span>}
              </button>
            ))}
          </div>
          {error ? (
            <p className="panel-error">{error}</p>
          ) : !media ? (
            <div className="info-grid loading" aria-label="Loading">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</div>
          ) : !items.length ? (
            <p className="info-none">{tabs.find((t) => t.id === tab)!.none}</p>
          ) : (
            byMonth(items, (m) => m.time).map((g, k) => (
              <div key={`${g.month}:${k}`} className="info-month">
                <h5>{g.month}</h5>
                {pics ? (
                  <div className="info-grid">
                    {g.items.map((m, i) => (
                      <button key={m.media.url + i} onClick={() => openGallery?.(m.media.url)} title={`${m.sender} · ${fullDateTime(m.time)}`} aria-label={`${tab === 'videos' ? 'Video' : 'Photo'} from ${m.sender}, ${fullDateTime(m.time)}`}>
                        <MediaThumb media={m.media} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <ul className="info-files">
                    {g.items.map((m, i) => (
                      <li key={m.media.url + i}>
                        {tab === 'voice' ? (
                          <audio src={m.media.url} controls preload="none" />
                        ) : (
                          <a href={m.media.url} target="_blank" rel="noreferrer" title={m.media.name}>
                            <span className="info-card-icon"><FileText size={17} /></span>
                            <strong>{m.media.name ?? 'File'}</strong>
                          </a>
                        )}
                        <button onClick={() => jump(m.index)} title="Show in the chat">
                          <span>{m.sender} · {fullDate(m.time)}</span> <ChevronRight size={14} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
          {left > 0 && <button className="panel-more" onClick={() => setShown((n) => n + 1)}>Show more <span>{plural(left, tab === 'photos' ? 'photo' : tab === 'videos' ? 'video' : tab === 'files' ? 'file' : 'recording')} left</span></button>}
        </section>
      </div>
    </aside>
  );
}
