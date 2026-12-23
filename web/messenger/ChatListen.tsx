import { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, Headphones, Loader, Pause, Play, SkipBack, SkipForward, Volume2, X } from 'lucide-react';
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
        .catch(() => live && setFailed(true));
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
  if (info.state === 'idle') return <p className="listen-model"><Loader size={14} className="listen-spin" /> Starting the {name} voices…</p>;
  if (info.state === 'loading')
    return (
      <div className="listen-model">
        <span><Loader size={14} className="listen-spin" /> Getting the {name} voices ready{info.progress ? ` · downloading ${Math.round(info.progress * 100)}%` : ''} (first time only, about {size})</span>
        {!!info.progress && <span className="listen-bar"><span style={{ width: `${Math.round(info.progress * 100)}%` }} /></span>}
      </div>
    );
  if (info.state === 'error') return <p className="listen-model bad">The {name} voices could not load: {info.error}</p>;
  return <p className="listen-model ok"><span className="sim-dot" /> {name} voices ready · made on this computer</p>;
}

/** Plays a short sample in a voice. */
function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const play = async (voice: string, lang: Lang) => {
    audio.current?.pause();
    setPlaying(voice);
    try {
      const r = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: SAMPLE[lang], voice }) });
      if (!r.ok) throw new Error();
      const a = new Audio(URL.createObjectURL(await r.blob()));
      audio.current = a;
      a.onended = () => setPlaying((p) => (p === voice ? null : p));
      await a.play();
    } catch {
      setPlaying(null);
    }
  };
  return { playing, play };
}

const NO_VOICES: Voice[] = [];

/** The first voice of that gender and language nobody has yet; when all are taken, the first. */
function freeVoice(voices: Voice[], gender: Gender, lang: Lang, picked: Record<string, string>): Voice | undefined {
  const taken = new Set(Object.values(picked));
  const options = voices.filter((v) => v.gender === gender && v.lang === lang);
  return options.find((o) => !taken.has(o.id)) ?? options[0];
}

type From = 'start' | 'here' | 'stopped' | 'date';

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
  const upgrade = lang === 'ne' && !!saved && !saved.lang;
  useEffect(() => {
    if (!upgrade) return;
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
  const wanted = used.length ? used : lang ? [lang] : [];
  const wantedKey = wanted.join(',');
  useEffect(() => setNeed(wantedKey), [wantedKey]);
  const broken = failed || wanted.some((l) => info?.engines[l].state === 'error');

  const choose = (person: string, gender: Gender) => {
    if (!lang || voiceOf(person)?.gender === gender) return;
    const others = Object.fromEntries(Object.entries(picked).filter(([p]) => p !== person));
    const v = freeVoice(voices, gender, lang, others);
    if (v) setPicked((x) => ({ ...x, [person]: v.id }));
  };

  const ready = people.every((p) => voices.some((v) => v.id === picked[p]));
  const first = thread.firstTime ? new Date(thread.firstTime).toISOString().slice(0, 10) : undefined;
  const last = thread.lastTime ? new Date(thread.lastTime).toISOString().slice(0, 10) : undefined;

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
            <small>Each message is read out loud in the voice you pick for its sender.</small>
          </span>
          <button className="panel-btn" onClick={onCancel} aria-label="Close"><X size={18} /></button>
        </header>

        <section className="listen-sec">
          <h3>Voices</h3>
          <ul className="listen-people">
            {people.map((p) => {
              const v = voiceOf(p);
              const g = v?.gender;
              return (
                <li key={p}>
                  <Avatar name={p} size={32} />
                  <strong title={p}>{p}</strong>
                  <span className="listen-seg" role="radiogroup" aria-label={`Voice for ${p}`}>
                    <button role="radio" aria-checked={g === 'female'} className={g === 'female' ? 'on' : ''} onClick={() => choose(p, 'female')} disabled={!voices.length}>Female</button>
                    <button role="radio" aria-checked={g === 'male'} className={g === 'male' ? 'on' : ''} onClick={() => choose(p, 'male')} disabled={!voices.length}>Male</button>
                  </span>
                  {v && (
                    <span className="listen-voice">
                      <select value={picked[p]} onChange={(e) => setPicked((x) => ({ ...x, [p]: e.target.value }))} aria-label={`Which ${g} voice for ${p}`}>
                        {(lang === 'en' ? (['en', 'ne'] as const) : (['ne', 'en'] as const)).map((l) => (
                          <optgroup key={l} label={LANGS[l].name}>
                            {voices.filter((o) => o.gender === g && o.lang === l).map((o) => <option key={o.id} value={o.id}>{o.name} · {o.accent}</option>)}
                          </optgroup>
                        ))}
                      </select>
                      <button
                        className="listen-try"
                        onClick={() => preview.play(v.id, v.lang)}
                        disabled={info?.engines[v.lang].state !== 'ready' || preview.playing === picked[p]}
                        title="Hear this voice"
                        aria-label={`Hear the voice for ${p}`}
                      >
                        {preview.playing === picked[p] ? <Loader size={15} className="listen-spin" /> : <Volume2 size={15} />}
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="listen-sec">
          <h3>Start from</h3>
          <div className="listen-from" role="radiogroup" aria-label="Start from">
            <label className={from === 'start' ? 'on' : ''}>
              <input type="radio" name="from" checked={from === 'start'} onChange={() => setFrom('start')} />
              <span>The beginning{thread.firstTime ? <small>{fullDate(thread.firstTime)}</small> : null}</span>
            </label>
            {hereIndex !== null && (
              <label className={from === 'here' ? 'on' : ''}>
                <input type="radio" name="from" checked={from === 'here'} onChange={() => setFrom('here')} />
                <span>Where you are now<small>Message {(hereIndex + 1).toLocaleString('en')}</small></span>
              </label>
            )}
            {saved?.at !== undefined && (
              <label className={from === 'stopped' ? 'on' : ''}>
                <input type="radio" name="from" checked={from === 'stopped'} onChange={() => setFrom('stopped')} />
                <span>Where you stopped listening<small>Message {(saved.at + 1).toLocaleString('en')}</small></span>
              </label>
            )}
            <label className={from === 'date' ? 'on' : ''}>
              <input type="radio" name="from" checked={from === 'date'} onChange={() => setFrom('date')} />
              <span>A date
                <input type="date" value={date} min={first} max={last} onChange={(e) => { setDate(e.target.value); setFrom('date'); }} aria-label="Date to start from" />
              </span>
            </label>
          </div>
        </section>

        <section className="listen-sec listen-row">
          <h3>Speed</h3>
          <span className="listen-seg">
            {RATES.map((r) => <button key={r} className={rate === r ? 'on' : ''} onClick={() => setRate(r)}>{r}×</button>)}
          </span>
        </section>

        {failed && <p className="listen-model bad">Could not reach the app server.</p>}
        {!failed && !info && <p className="listen-model"><Loader size={14} className="listen-spin" /> Finding the voices…</p>}
        {!failed && info && wanted.map((l) => <ModelLine key={l} info={info.engines[l]} lang={l} />)}
        <p className="listen-note">
          {lang === 'ne' && used.includes('en')
            ? 'English voices say Nepali words wrong, and skip Devanagari. Pick Nepali voices for this chat.'
            : used.includes('en') || lang === 'en'
              ? 'English voices skip words in Devanagari. Emoji are skipped too.'
              : 'Nepali voices read Nepali in both scripts, and English words too. Emoji are skipped.'}
        </p>
        {problem && <p className="sim-error">{problem}</p>}

        <footer className="listen-setup-foot">
          <button onClick={onCancel}>Cancel</button>
          <button className="on" onClick={start} disabled={!ready || starting || broken} title={ready ? undefined : 'Pick a voice for everyone first'}>
            <Play size={15} fill="currentColor" /> Start listening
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
      blob.catch(() => {});
      cache.current.set(line.index, { ctl, blob });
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
    setPos((p) => Math.max(0, Math.min(lines.length - (done ? 1 : 0), p + d)));
    setPlaying(true);
  };
  const toggle = () => {
    setError(null);
    if (!line && done) {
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
