// Reads chat messages out loud, on this computer. Two sets of voices, male and female:
//
// - Nepali (server/nepali-voice.ts): reads Nepali in Devanagari or typed in English letters, and
//   the English words mixed into it
// - English (Kokoro-82M, by kokoro-js): sounds better for English, but cannot read Devanagari,
//   which is left out
//
// Each set is downloaded from Hugging Face the first time it is used, into data/.cache/models,
// and runs on the CPU after that: no message ever leaves this computer.
//
// One message is made into speech at a time; the browser asks for the next ones while the
// current one plays.

import path from 'node:path';
import { DATA_DIR } from './scan.ts';
import { loadNepali, NEPALI_VOICES, sayNepali, type NepaliModels } from './nepali-voice.ts';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const CHUNK = 350; // characters the model reads well in one go

export type Gender = 'female' | 'male';
export type Lang = 'ne' | 'en';

export interface Voice {
  id: string;
  name: string;
  gender: Gender;
  lang: Lang;
  accent: 'Nepali' | 'American' | 'British';
}

// The voices kokoro-js ships, best sounding first within each gender. The letter is its grade.
const ENGLISH: Voice[] = [
  ['af_heart', 'Heart', 'A'], ['af_bella', 'Bella', 'A-'], ['af_nicole', 'Nicole', 'B-'], ['bf_emma', 'Emma', 'B-'],
  ['af_aoede', 'Aoede', 'C+'], ['af_kore', 'Kore', 'C+'], ['af_sarah', 'Sarah', 'C+'], ['bf_isabella', 'Isabella', 'C'],
  ['af_alloy', 'Alloy', 'C'], ['af_nova', 'Nova', 'C'], ['af_sky', 'Sky', 'C-'], ['bf_alice', 'Alice', 'D'],
  ['bf_lily', 'Lily', 'D'], ['af_jessica', 'Jessica', 'D'], ['af_river', 'River', 'D'],
  ['am_fenrir', 'Fenrir', 'C+'], ['am_michael', 'Michael', 'C+'], ['am_puck', 'Puck', 'C+'], ['bm_george', 'George', 'C'],
  ['bm_fable', 'Fable', 'C'], ['am_echo', 'Echo', 'D'], ['am_eric', 'Eric', 'D'], ['am_liam', 'Liam', 'D'],
  ['am_onyx', 'Onyx', 'D'], ['bm_lewis', 'Lewis', 'D+'], ['bm_daniel', 'Daniel', 'D'], ['am_adam', 'Adam', 'F+'],
  ['am_santa', 'Santa', 'D-'],
].map(([id, name]) => ({
  id,
  name,
  lang: 'en',
  gender: id[1] === 'f' ? 'female' : 'male',
  accent: id[0] === 'b' ? 'British' : 'American',
}));

const NEPALI: Voice[] = Object.keys(NEPALI_VOICES).map((id) => {
  const gender = id[3] === 'f' ? 'female' : 'male';
  return { id, name: `${gender === 'female' ? 'Woman' : 'Man'} ${Number(id.slice(4)) + 1}`, lang: 'ne', gender, accent: 'Nepali' };
});

export const VOICES: Voice[] = [...NEPALI, ...ENGLISH];

export interface TtsStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  progress?: number; // 0-1 while the model downloads
  error?: string;
}

interface Kokoro {
  generate(text: string, opts: { voice: string; speed?: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
}

interface Models {
  ne: NepaliModels;
  en: Kokoro;
}

// Kept on globalThis so a code reload in development keeps the loaded models.
const g = globalThis as typeof globalThis & {
  __metaRewindVoices?: { models: { [L in Lang]?: Promise<Models[L]> }; status: Record<Lang, TtsStatus>; queue: Promise<unknown> };
};
const tts = (g.__metaRewindVoices ??= { models: {}, status: { ne: { state: 'idle' }, en: { state: 'idle' } }, queue: Promise.resolve() });

export const status = (): Record<Lang, TtsStatus> => tts.status;

async function loadEnglish(onProgress: (p: number) => void): Promise<Kokoro> {
  const files = new Map<string, { loaded: number; total: number }>();
  const { env } = await import('@huggingface/transformers');
  env.cacheDir = path.join(DATA_DIR, '.cache', 'models');
  const { KokoroTTS } = await import('kokoro-js');
  const model = await KokoroTTS.from_pretrained(MODEL, {
    dtype: 'q8',
    device: 'cpu',
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== 'progress' || !p.file || !p.total) return;
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
      const all = [...files.values()];
      onProgress(all.reduce((s, f) => s + f.loaded, 0) / all.reduce((s, f) => s + f.total, 0));
    },
  });
  return model as unknown as Kokoro;
}

/** Loads one set of voices, downloading it the first time. Safe to call again: it loads once. */
export function load<L extends Lang>(lang: L): Promise<Models[L]> {
  const models = tts.models as { [K in L]?: Promise<Models[L]> };
  const had = models[lang];
  if (had) return had;
  tts.status[lang] = { state: 'loading', progress: 0 };
  const onProgress = (progress: number) => {
    tts.status[lang] = { state: 'loading', progress };
  };
  const model = (lang === 'ne' ? loadNepali(onProgress) : loadEnglish(onProgress)) as Promise<Models[L]>;
  models[lang] = model;
  model.then(
    () => {
      tts.status[lang] = { state: 'ready' };
    },
    (e: Error) => {
      delete models[lang]; // let the next call try again
      tts.status[lang] = { state: 'error', error: e.message };
    },
  );
  return model;
}

/**
 * The part of a message that can be said out loud: links become "a link", emoji go, and so does
 * Devanagari for an English voice. Letters repeated for effect are cut down ("sooooo" -> "soo").
 */
export function speakable(text: string, lang: Lang = 'en'): string {
  return text
    .replace(/https?:\/\/\S+|www\.\S+/gi, lang === 'ne' ? ' link ' : ' a link ')
    .replace(lang === 'ne' ? /[\u200B\u2060]/g : /[\u0900-\u097F]+/g, ' ')
    .replace(/\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}\u200D\uFE0F]/gu, ' ')
    .replace(/(\p{L})\1{2,}/gu, '$1$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{N}]+$/u, ''); // only punctuation left
}

/** Long text, cut at sentence ends (or spaces) into pieces the model reads well. */
export function chunks(text: string, max = CHUNK): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const part = rest.slice(0, max);
    let cut = part.search(/[.!?…][^.!?…]*$/) + 1; // after the last sentence end
    if (cut < max / 3) cut = part.lastIndexOf(' '); // none, or too early: the last space
    if (cut <= 0) cut = max; // one long word
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

/** 16-bit mono WAV, which every browser plays. */
export function wav(samples: Float32Array, rate: number): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

type Sayer = (text: string) => Promise<{ audio: Float32Array; rate: number } | null>;

async function sayer(lang: Lang, voice: string): Promise<Sayer> {
  if (lang === 'ne') {
    const models = await load('ne');
    return (text) => sayNepali(models, text, NEPALI_VOICES[voice]);
  }
  const model = await load('en');
  return async (text) => {
    const a = await model.generate(text, { voice });
    return { audio: a.audio, rate: a.sampling_rate };
  };
}

/** Says the text in the voice, as WAV. Null when nothing in it can be said. One at a time. */
export function speak(text: string, voice: string, signal?: AbortSignal): Promise<Buffer | null> {
  const lang = VOICES.find((v) => v.id === voice)?.lang;
  if (!lang) return Promise.reject(new Error(`Unknown voice: ${voice}`));
  const said = speakable(text, lang);
  if (!said) return Promise.resolve(null);
  const job = tts.queue.then(async () => {
    if (signal?.aborted) return null; // the listener moved on while this waited
    const say = await sayer(lang, voice);
    const parts: Float32Array[] = [];
    let rate = 24_000;
    for (const piece of chunks(said)) {
      if (signal?.aborted) return null;
      const a = await say(piece);
      if (!a) continue;
      rate = a.rate;
      parts.push(a.audio);
    }
    if (!parts.length) return null;
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    return wav(all, rate);
  });
  tts.queue = job.catch(() => {});
  return job;
}
