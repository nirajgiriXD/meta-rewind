import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarDays, Crosshair, Headphones, History, Loader, MapPin, Pause, Play, SkipBack, SkipForward, Square, TriangleAlert, Volume2, X } from 'lucide-react';
import type { Message, MessagePage, ThreadSummary } from '../../server/types.ts';
import type { Gender, Lang, TtsStatus, Voice } from '../../server/tts.ts';
import { ask, get } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { fullDate } from '../util.ts';
import { pref, setPref } from '../saved.ts';
import '../styles/listen.css';

// Listen to a chat: each message is read out loud in a voice you pick for its sender, made on
// this computer by a Nepali or an English voice model (server/tts.ts). Your voice picks, speed and where
// you stopped are kept per chat in the app's database.

export interface ListenSettings {
  voices: Record<string, string>; // sender -> voice id
  rate: number;
  at?: number; // the message you stopped at
  lang?: Lang; // the chat's language when the voices were picked
}

export const listenKey = (threadId: string) => `listen.${threadId}`;
const RATES = [0.75, 1, 1.25, 1.5, 2];
const PAGE = 60;
const AHEAD = 2; // messages made ready ahead of the one playing
const SAMPLE: Record<Lang, string> = {
  ne: 'नमस्ते! म तिम्रो message यसरी पढेर सुनाउँछु।',
  en: 'Hi! This is how I will sound when I read your messages.',
};
const LANGS: Record<Lang, { name: string; size: string }> = { ne: { name: 'Nepali', size: '140 MB' }, en: { name: 'English', size: '90 MB' } };

interface TtsInfo {
  engines: Record<Lang, TtsStatus>;
  voices: Voice[];
  lang: Lang; // what the chat is written in
}

/** The voices and how loading them goes. `need`: the sets to load, like "ne" or "ne,en". */
function useTts(threadId: string, need: string): { info: TtsInfo | null; failed: boolean } {
  const [info, setInfo] = useState<TtsInfo | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = (first: boolean) =>
      ask(`/api/tts?thread=${encodeURIComponent(threadId)}${first && need ? `&warm=${need}` : ''}`)
        .then((r) => (r.ok ? (r.json() as Promise<TtsInfo>) : Promise.reject(new Error(r.statusText))))
        .then((s) => {
          if (!live) return;
          setInfo(s);
          setFailed(false);
          if (Object.values(s.engines).some((e) => e.state === 'loading')) timer = setTimeout(() => check(false), 800);
        })
        .catch(() => {
          if (!live) return;
          setFailed(true);
          timer = setTimeout(() => check(first), 4000); // the server may only be restarting
        });
    check(true);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [threadId, need]);
  return { info, failed };
}

/** A set of voices, ready or on its way, in one line. */
function ModelLine({ info, lang }: { info: TtsStatus; lang: Lang }) {
  const { name, size } = LANGS[lang];
  if (info.state === 'ready') return <p className="listen-model"><span className="sim-dot" /> {name} voices ready</p>;
  if (info.state === 'error') return <p className="listen-model bad">The {name} voices could not load: {info.error}</p>;
  const percent = Math.round((info.progress ?? 0) * 100);
  return (
    <div className="listen-model">
      <span><Loader size={14} className="listen-spin" /> {percent ? `Downloading the ${name} voices, ${percent}% of ${size}. Only once.` : `Starting the ${name} voices…`}</span>
      {!!percent && <span className="listen-bar"><span style={{ width: `${percent}%` }} /></span>}
    </div>
  );
}

/** Plays a short sample for one person at a time. Asking again for the same one stops it. */
function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const turn = useRef(0); // counts presses, so a sample that arrives late is not played
  const [now, setNow] = useState<{ person: string; making: boolean } | null>(null);
  const stop = useCallback(() => {
    turn.current++;
    audio.current?.pause();
    if (audio.current) URL.revokeObjectURL(audio.current.src);
    audio.current = null;
    setNow(null);
  }, []);
  useEffect(() => stop, [stop]);
  /** Null when it went well, else what went wrong. */
  const play = async (person: string, voice: Voice): Promise<string | null> => {
    const same = now?.person === person;
    stop();
    if (same) return null;
    const mine = turn.current;
    setNow({ person, making: true });
    try {
      const r = await ask('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: SAMPLE[voice.lang], voice: voice.id }) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? r.statusText);
      const blob = await r.blob();
      if (mine !== turn.current) return null;
      const a = new Audio(URL.createObjectURL(blob));
      audio.current = a;
      a.onended = () => mine === turn.current && stop();
      setNow({ person, making: false });
      await a.play();
    } catch (e) {
      if (mine !== turn.current) return null;
      stop();
      return (e as Error).message;
    }
    return null;
  };
  return { now, play, stop };
}

const NO_VOICES: Voice[] = [];

/** The first voice of that gender and language nobody has yet; when all are taken, the first. */
function freeVoice(voices: Voice[], gender: Gender, lang: Lang, picked: Record<string, string>): Voice | undefined {
  const taken = new Set(Object.values(picked));
  const options = voices.filter((v) => v.gender === gender && v.lang === lang);
  return options.find((o) => !taken.has(o.id)) ?? options[0];
}

type From = 'start' | 'here' | 'stopped' | 'date';

/** A day as a date box wants it: 2024-03-09, in this computer's time zone. */
const dayOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Pick a voice for each person, and where to start. */
export function ListenSetup({ thread, hereIndex, onCancel, onStart }: {
  thread: ThreadSummary;
  hereIndex: number | null;
  onCancel: () => void;
  onStart: (settings: ListenSettings, start: number) => void;
}) {
  const saved = pref<ListenSettings>(listenKey(thread.id));
  const people = thread.participants;
  const [picked, setPicked] = useState<Record<string, string>>(() => saved?.voices ?? {});
  const [need, setNeed] = useState('');
  const { info, failed } = useTts(thread.id, need);
  const voices = info?.voices ?? NO_VOICES;
  const lang = info?.lang;
  const voiceOf = (person: string) => voices.find((v) => v.id === picked[person]);
  const [rate, setRate] = useState(saved?.rate ?? 1);
  const [from, setFrom] = useState<From>(saved?.at !== undefined ? 'stopped' : hereIndex !== null ? 'here' : 'start');
  const [date, setDate] = useState('');
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const preview = usePreview();

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onCancel]);

  // Voices picked before there were Nepali ones: give each person a Nepali voice of the same gender.
  const [upgraded, setUpgraded] = useState(false);
  const upgrade = lang === 'ne' && !!saved && !saved.lang && !upgraded;
  useEffect(() => {
    if (!upgrade) return;
    setUpgraded(true);
    setPicked((old) => {
      const now: Record<string, string> = {};
      for (const [person, id] of Object.entries(old)) {
        const v = voices.find((o) => o.id === id);
        now[person] = v?.lang === 'en' ? (freeVoice(voices, v.gender, 'ne', now)?.id ?? id) : id;
      }
      return now;
    });
    // Once, when the voices are first known: a voice picked after that is kept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upgrade]);

  // Load the sets of voices in use, or before any is picked, the one for this chat.
  const used = (['ne', 'en'] as const).filter((l) => people.some((p) => voiceOf(p)?.lang === l));
  const wanted: Lang[] = upgrade ? ['ne'] : used.length ? used : lang ? [lang] : [];
  const wantedKey = wanted.join(',');
  useEffect(() => setNeed(wantedKey), [wantedKey]);
  const broken = failed || wanted.some((l) => info?.engines[l].state === 'error');

  const choose = (person: string, gender: Gender) => {
    if (!lang || voiceOf(person)?.gender === gender) return;
    const others = Object.fromEntries(Object.entries(picked).filter(([p]) => p !== person));
    const v = freeVoice(voices, gender, lang, others);
    if (v) set(person, v.id);
  };
  const set = (person: string, id: string) => {
    if (preview.now?.person === person) preview.stop();
    setPicked((x) => ({ ...x, [person]: id }));
  };
  const missing = people.filter((p) => !voiceOf(p));
  /** Gives everyone who has no voice yet one of that gender: a big group is slow to go through. */
  const chooseRest = (gender: Gender) => {
    if (!lang) return;
    const now = { ...picked };
    for (const p of missing) {
      delete now[p];
      const v = freeVoice(voices, gender, lang, now);
      if (v) now[p] = v.id;
    }
    setPicked(now);
  };
  const order: Lang[] = lang === 'en' ? ['en', 'ne'] : ['ne', 'en'];

  const ready = !!info && !missing.length;
  const first = thread.firstTime ? dayOf(thread.firstTime) : undefined;
  const last = thread.lastTime ? dayOf(thread.lastTime) : undefined;
  const places: { id: From; icon: ReactNode; label: string; sub: string }[] = [
    { id: 'start', icon: <SkipBack size={17} />, label: 'The beginning', sub: thread.firstTime ? fullDate(thread.firstTime) : 'First message' },
    ...(hereIndex !== null ? [{ id: 'here' as const, icon: <MapPin size={17} />, label: 'Where you are now', sub: `Message ${(hereIndex + 1).toLocaleString('en')}` }] : []),
    ...(saved?.at !== undefined ? [{ id: 'stopped' as const, icon: <History size={17} />, label: 'Where you stopped', sub: `Message ${(saved.at + 1).toLocaleString('en')}` }] : []),
    { id: 'date', icon: <CalendarDays size={17} />, label: 'A date', sub: date ? fullDate(new Date(`${date}T00:00:00`).getTime()) : 'Pick a day' },
  ];

  const start = async () => {
    setProblem(null);
    let at = 0;
    if (from === 'here') at = hereIndex ?? 0;
    else if (from === 'stopped') at = saved?.at ?? 0;
    else if (from === 'date') {
      if (!date) return setProblem('Pick a date first.');
      setStarting(true);
      try {
        at = (await get<{ index: number }>(`/api/threads/${thread.id}/index-at?time=${new Date(`${date}T00:00:00`).getTime()}`)).index;
      } catch (e) {
        setStarting(false);
        return setProblem((e as Error).message);
      }
    }
    const settings: ListenSettings = { voices: picked, rate, lang, ...(saved?.at !== undefined ? { at: saved.at } : {}) };
    setPref(listenKey(thread.id), settings);
    onStart(settings, at);
  };

  return (
    <div className="listen-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="listen-setup" role="dialog" aria-modal="true" aria-labelledby="listen-title">
        <header className="listen-setup-head">
          <span className="listen-badge"><Headphones size={18} /></span>
          <span>
            <h2 id="listen-title">Listen to this chat</h2>
            <small>Pick a voice for each person, and where to start.</small>
          </span>
          <button className="panel-btn" onClick={onCancel} title="Close" aria-label="Close"><X size={18} /></button>
        </header>

        <div className="listen-setup-body">
          <section>
            <div className="listen-sec-head">
              <h3>Voices</h3>
              {people.length > 2 && missing.length > 0 && !!lang && (
                <span>{missing.length === people.length ? 'Everyone' : `The other ${missing.length}`}: <button onClick={() => chooseRest('female')}>Female</button> <button onClick={() => chooseRest('male')}>Male</button></span>
              )}
            </div>
            <ul className="listen-people">
              {people.map((p) => {
                const v = voiceOf(p);
                const g = v?.gender;
                const mine = preview.now?.person === p ? preview.now : null;
                return (
                  <li key={p}>
                    <Avatar name={p} size={38} />
                    <strong title={p}>{p}</strong>
                    <span className="listen-seg" role="radiogroup" aria-label={`Voice for ${p}`}>
                      {(['female', 'male'] as const).map((x) => (
                        <button key={x} role="radio" aria-checked={g === x} className={g === x ? 'on' : ''} onClick={() => choose(p, x)} disabled={!voices.length}>{x === 'female' ? 'Female' : 'Male'}</button>
                      ))}
                    </span>
                    {v && (
                      <span className="listen-voice">
                        <select value={v.id} onChange={(e) => set(p, e.target.value)} aria-label={`Which ${g} voice for ${p}`}>
                          {order.map((l) => (
                            <optgroup key={l} label={`${LANGS[l].name} voices`}>
                              {voices.filter((o) => o.gender === g && o.lang === l).map((o) => <option key={o.id} value={o.id}>{o.accent} · {o.name}</option>)}
                            </optgroup>
                          ))}
                        </select>
                        <button
                          className={`listen-try${mine ? ' on' : ''}`}
                          onClick={async () => setProblem(await preview.play(p, v))}
                          disabled={info?.engines[v.lang].state !== 'ready'}
                          title={mine ? 'Stop' : 'Hear this voice'}
                          aria-label={mine ? 'Stop' : `Hear the voice for ${p}`}
                        >
                          {mine?.making ? <Loader size={14} className="listen-spin" /> : mine ? <Square size={12} fill="currentColor" /> : <Volume2 size={15} />}
                          {mine && !mine.making ? 'Stop' : 'Hear'}
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {lang === 'ne' && used.includes('en') && !upgrade && (
              <p className="listen-warn"><TriangleAlert size={15} /> This chat is in Nepali. English voices say Nepali words wrong.</p>
            )}
          </section>

          <section>
            <div className="listen-sec-head"><h3>Start from</h3></div>
            <div className="listen-from" role="radiogroup" aria-label="Start from">
              {places.map((x) => (
                <label key={x.id} className={from === x.id ? 'on' : ''}>
                  <input type="radio" name="from" checked={from === x.id} onChange={() => { setFrom(x.id); setProblem(null); }} />
                  <span className="listen-from-icon" aria-hidden>{x.icon}</span>
                  <span className="listen-from-text">{x.label}<small>{x.sub}</small></span>
                </label>
              ))}
            </div>
            {from === 'date' && (
              <input className="listen-date" type="date" autoFocus value={date} min={first} max={last} onChange={(e) => { setDate(e.target.value); setProblem(null); }} aria-label="Date to start from" />
            )}
          </section>

          <section>
            <div className="listen-sec-head"><h3>Speed</h3></div>
            <span className="listen-seg wide" role="radiogroup" aria-label="Speed">
              {RATES.map((r) => <button key={r} role="radio" aria-checked={rate === r} className={rate === r ? 'on' : ''} onClick={() => setRate(r)}>{r === 1 ? 'Normal' : `${r}×`}</button>)}
            </span>
          </section>
        </div>

        {problem && <p className="listen-problem" role="alert">{problem}</p>}
        <footer className="listen-setup-foot">
          <div className="listen-status" role="status">
            {failed ? <p className="listen-model bad">The app’s server is not answering. Trying again…</p>
              : !info ? <p className="listen-model"><Loader size={14} className="listen-spin" /> Finding the voices…</p>
              : wanted.map((l) => <ModelLine key={l} info={info.engines[l]} lang={l} />)}
          </div>
          <button onClick={onCancel}>Cancel</button>
          <button className="on" onClick={start} disabled={!ready || starting || broken || (from === 'date' && !date)} title={!ready ? 'Pick a voice for everyone first' : from === 'date' && !date ? 'Pick a date first' : undefined}>
            {starting ? <Loader size={15} className="listen-spin" /> : <Play size={15} fill="currentColor" />} Start
          </button>
        </footer>
      </div>
    </div>
  );
}

interface Line {
  index: number;
  sender: string;
  time: number;
  text: string;
}

/** Messages with words to say. */
const toLines = (msgs: Message[], first: number): Line[] =>
  msgs.flatMap((m, i) => (m.kind !== 'system' && m.text?.trim() && /[\p{L}\p{N}]/u.test(m.text) ? [{ index: first + i, sender: m.sender, time: m.time, text: m.text }] : []));

/**
 * The bar under the chat while listening: who is talking, what they said, and the controls.
 * Reads from `start` on, one message after another, making the next ones ready while one plays.
 */
export function ListenPlayer({ thread, settings, start, onLine, onClose }: {
  thread: ThreadSummary;
  settings: ListenSettings;
  start: number;
  onLine: (index: number | null, follow: boolean) => void;
  onClose: () => void;
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [making, setMaking] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState(settings.rate);
  const [follow, setFollow] = useState(true);
  const next = useRef(start); // the next message to fetch
  const fetching = useRef(false);
  const ended = useRef(false); // no more messages to fetch
  const audio = useRef<HTMLAudioElement | null>(null);
  const cache = useRef(new Map<number, { ctl: AbortController; blob: Promise<Blob | null> }>());
  const urls = useRef(new Map<number, string>());
  const onLineRef = useRef(onLine);
  onLineRef.current = onLine;

  const fallback = Object.values(settings.voices)[0] ?? (settings.lang === 'ne' ? 'ne_f0' : 'af_heart');
  const voiceOf = useCallback((sender: string) => settings.voices[sender] ?? fallback, [settings.voices, fallback]);

  const more = useCallback(async () => {
    if (fetching.current || ended.current) return;
    fetching.current = true;
    try {
      // Keep going past pages with nothing to say (photos, calls), so there is a next line.
      for (let tries = 0; tries < 20; tries++) {
        const page = await get<MessagePage>(`/api/threads/${thread.id}/messages?start=${next.current}&limit=${PAGE}`);
        const got = toLines(page.messages, page.start);
        next.current = page.start + page.messages.length;
        if (!page.messages.length || next.current >= page.total) ended.current = true;
        if (got.length) setLines((ls) => [...ls, ...got]);
        if (got.length || ended.current) break;
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      fetching.current = false;
      if (ended.current) setDone(true);
    }
  }, [thread.id]);

  useEffect(() => {
    more();
  }, [more]);

  /** The audio for line i, asked for once. */
  const prep = useCallback(
    (line: Line) => {
      const hit = cache.current.get(line.index);
      if (hit) return hit.blob;
      const ctl = new AbortController();
      const blob = fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: line.text, voice: voiceOf(line.sender) }),
        signal: ctl.signal,
      }).then(async (r) => {
        if (r.status === 204) return null;
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? r.statusText);
        return r.blob();
      });
      cache.current.set(line.index, { ctl, blob });
      // Do not keep a failed one, so Play can ask again.
      blob.catch(() => {
        if (cache.current.get(line.index)?.blob === blob) cache.current.delete(line.index);
      });
      return blob;
    },
    [voiceOf],
  );

  // Forget audio far behind or ahead, so memory stays small.
  const trim = useCallback((keepFrom: number, keepTo: number) => {
    for (const [i, c] of cache.current) {
      if (i >= keepFrom && i <= keepTo) continue;
      c.ctl.abort();
      cache.current.delete(i);
      const u = urls.current.get(i);
      if (u) URL.revokeObjectURL(u);
      urls.current.delete(i);
    }
  }, []);

  const line = lines[pos];
  // Ask for more messages before running out.
  useEffect(() => {
    if (pos >= lines.length - AHEAD - 1) more();
  }, [pos, lines.length, more]);

  // Play the current line, then move on.
  useEffect(() => {
    if (!line) {
      if (done && lines.length && pos >= lines.length) setPlaying(false);
      return;
    }
    onLineRef.current(line.index, follow);
    setPref(listenKey(thread.id), { ...settings, rate, at: line.index });
    if (!playing) return;
    let live = true;
    const ahead = lines.slice(pos + 1, pos + 1 + AHEAD);
    trim(lines[Math.max(0, pos - 1)].index, (ahead.at(-1) ?? line).index);
    const el = (audio.current ??= new Audio());
    const play = async () => {
      if (urls.current.has(line.index) && el.src === urls.current.get(line.index)) {
        await el.play().catch(() => {});
        return;
      }
      setMaking(true);
      let blob: Blob | null;
      try {
        blob = await prep(line);
      } catch (e) {
        if (live) {
          setMaking(false);
          setError((e as Error).message);
          setPlaying(false);
        }
        return;
      }
      ahead.forEach(prep);
      if (!live) return;
      setMaking(false);
      if (!blob) return setPos((p) => p + 1); // nothing to say in it
      const url = URL.createObjectURL(blob);
      urls.current.set(line.index, url);
      el.src = url;
      el.playbackRate = rate;
      await el.play().catch(() => {});
    };
    el.onended = () => live && setPos((p) => p + 1);
    play();
    return () => {
      live = false;
      el.pause();
    };
    // `settings` and `follow` are read only when the line changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, playing, prep, trim, done, thread.id]);

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate;
  }, [rate]);

  useEffect(
    () => () => {
      audio.current?.pause();
      trim(Infinity, -Infinity);
      onLineRef.current(null, false);
    },
    [trim],
  );

  const go = (d: number) => {
    setError(null);
    if (error) more();
    setPos((p) => Math.max(0, Math.min(lines.length - (done ? 1 : 0), p + d)));
    setPlaying(true);
  };
  const toggle = () => {
    setError(null);
    if (error) more();
    if (error && !line && !done) setPlaying(true); // goes on when the messages are here
    else if (!line && done) {
      setPos(0);
      setPlaying(true);
    } else setPlaying((p) => !p);
  };
  const changeRate = () => {
    const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(r);
    setPref(listenKey(thread.id), { ...settings, rate: r, ...(line ? { at: line.index } : {}) });
  };

  const finished = done && lines.length > 0 && pos >= lines.length;
  return (
    <div className="listen-player" role="region" aria-label="Listening">
      {line ? <Avatar name={line.sender} size={36} /> : <span className="listen-badge"><Headphones size={18} /></span>}
      <div className="listen-now">
        {line ? (
          <>
            <span className="listen-who"><strong>{line.sender}</strong><small>{fullDate(line.time)} · message {(line.index + 1).toLocaleString('en')} of {thread.messageCount.toLocaleString('en')}</small></span>
            <span className="listen-text">{making ? 'Getting the voice ready…' : line.text}</span>
          </>
        ) : (
          <span className="listen-who"><strong>{finished ? 'That was the last message.' : error ? 'Could not go on.' : 'Finding messages…'}</strong></span>
        )}
        {error && <small className="listen-err">{error}</small>}
      </div>
      <div className="listen-ctrls">
        <button onClick={() => go(-1)} disabled={pos === 0} title="Previous message" aria-label="Previous message"><SkipBack size={18} /></button>
        <button className="listen-play" onClick={toggle} title={playing && !finished ? 'Pause' : 'Play'} aria-label={playing && !finished ? 'Pause' : 'Play'}>
          {making && playing ? <Loader size={20} className="listen-spin" /> : playing && !finished ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
        </button>
        <button onClick={() => go(1)} disabled={finished} title="Next message" aria-label="Next message"><SkipForward size={18} /></button>
        <button className="listen-rate" onClick={changeRate} title="Speed">{rate}×</button>
        <button className={follow ? 'on' : ''} onClick={() => setFollow((f) => !f)} title={follow ? 'Following in the chat: click to stop' : 'Follow in the chat'} aria-pressed={follow}><Crosshair size={17} /></button>
        <button onClick={onClose} title="Stop listening" aria-label="Stop listening"><X size={18} /></button>
      </div>
    </div>
  );
}
