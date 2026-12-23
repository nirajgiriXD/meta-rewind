// Reads chat messages out loud, on this computer, with the Kokoro voice model (kokoro-js).
//
// The model (Kokoro-82M, about 90 MB) is downloaded from Hugging Face the first time it is
// used, into data/.cache/models, and runs on the CPU after that: no message ever leaves this
// computer. Voices are English (American and British), male and female. Words written in
// Devanagari cannot be read, and are left out.
//
// One message is made into speech at a time; the browser asks for the next ones while the
// current one plays.

import path from 'node:path';
import { DATA_DIR } from './scan.ts';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const CHUNK = 350; // characters the model reads well in one go

export type Gender = 'female' | 'male';

export interface Voice {
  id: string;
  name: string;
  gender: Gender;
  accent: 'American' | 'British';
  grade: string; // how good it sounds, A best
}

// The voices kokoro-js ships, best sounding first within each gender.
export const VOICES: Voice[] = [
  ['af_heart', 'Heart', 'A'], ['af_bella', 'Bella', 'A-'], ['af_nicole', 'Nicole', 'B-'], ['bf_emma', 'Emma', 'B-'],
  ['af_aoede', 'Aoede', 'C+'], ['af_kore', 'Kore', 'C+'], ['af_sarah', 'Sarah', 'C+'], ['bf_isabella', 'Isabella', 'C'],
  ['af_alloy', 'Alloy', 'C'], ['af_nova', 'Nova', 'C'], ['af_sky', 'Sky', 'C-'], ['bf_alice', 'Alice', 'D'],
  ['bf_lily', 'Lily', 'D'], ['af_jessica', 'Jessica', 'D'], ['af_river', 'River', 'D'],
  ['am_fenrir', 'Fenrir', 'C+'], ['am_michael', 'Michael', 'C+'], ['am_puck', 'Puck', 'C+'], ['bm_george', 'George', 'C'],
  ['bm_fable', 'Fable', 'C'], ['am_echo', 'Echo', 'D'], ['am_eric', 'Eric', 'D'], ['am_liam', 'Liam', 'D'],
  ['am_onyx', 'Onyx', 'D'], ['bm_lewis', 'Lewis', 'D+'], ['bm_daniel', 'Daniel', 'D'], ['am_adam', 'Adam', 'F+'],
  ['am_santa', 'Santa', 'D-'],
].map(([id, name, grade]) => ({
  id,
  name,
  grade,
  gender: id[1] === 'f' ? 'female' : 'male',
  accent: id[0] === 'b' ? 'British' : 'American',
}));

export interface TtsStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  progress?: number; // 0-1 while the model downloads
  error?: string;
}

interface Kokoro {
  generate(text: string, opts: { voice: string; speed?: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
}

// Kept on globalThis so a code reload in development keeps the loaded model.
const g = globalThis as typeof globalThis & {
  __metaRewindTts?: { model: Promise<Kokoro> | null; status: TtsStatus; queue: Promise<unknown> };
};
const tts = (g.__metaRewindTts ??= { model: null, status: { state: 'idle' }, queue: Promise.resolve() });

export const status = (): TtsStatus => tts.status;

/** Loads the model, downloading it the first time. Safe to call again: it loads once. */
export function load(): Promise<Kokoro> {
  if (tts.model) return tts.model;
  tts.status = { state: 'loading', progress: 0 };
  const files = new Map<string, { loaded: number; total: number }>();
  tts.model = (async () => {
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
        tts.status = { state: 'loading', progress: all.reduce((s, f) => s + f.loaded, 0) / all.reduce((s, f) => s + f.total, 0) };
      },
    });
    tts.status = { state: 'ready' };
    return model as unknown as Kokoro;
  })();
  tts.model.catch((e: Error) => {
    tts.model = null; // let the next call try again
    tts.status = { state: 'error', error: e.message };
  });
  return tts.model;
}

/**
 * The part of a message that can be said out loud: links become "a link", emoji and
 * Devanagari go, letters repeated for effect are cut down ("sooooo" -> "soo").
 */
export function speakable(text: string): string {
  return text
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' a link ')
    .replace(/[\u0900-\u097F]+/g, ' ')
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

/** Says the text in the voice, as WAV. Null when nothing in it can be said. One at a time. */
export function speak(text: string, voice: string, signal?: AbortSignal): Promise<Buffer | null> {
  const said = speakable(text);
  if (!said) return Promise.resolve(null);
  if (!VOICES.some((v) => v.id === voice)) return Promise.reject(new Error(`Unknown voice: ${voice}`));
  const job = tts.queue.then(async () => {
    if (signal?.aborted) return null; // the listener moved on while this waited
    const model = await load();
    const parts: Float32Array[] = [];
    let rate = 24_000;
    for (const piece of chunks(said)) {
      if (signal?.aborted) return null;
      const a = await model.generate(piece, { voice });
      rate = a.sampling_rate;
      parts.push(a.audio);
    }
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
