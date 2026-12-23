// Nepali voices: the Piper voice models trained on Nepali speech, run on this computer.
//
// Text goes through three steps: Devanagari (server/nepali.ts) -> speech sounds, written in the
// phonetic alphabet by eSpeak -> audio, by the voice model. The models know only the sounds of
// Nepali, so the sounds of an English word are changed to the nearest Nepali ones, which is also
// how it is said in a Nepali sentence: "laptop" becomes "lyaptop".
//
// The models (140 MB) come from Hugging Face the first time, into data/.cache/models/piper.

import fs from 'node:fs';
import path from 'node:path';
import type { InferenceSession, Tensor } from 'onnxruntime-node';
import { DATA_DIR } from './scan.ts';
import { toNepali } from './nepali.ts';

const FROM = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/ne/ne_NP';
const DIR = path.join(DATA_DIR, '.cache', 'models', 'piper');
const MODELS = { google: 77_000_000, chitwan: 63_500_000 }; // and about how big each one is
type ModelName = keyof typeof MODELS;

export interface NepaliVoice {
  model: ModelName;
  speaker?: number; // which person, in a model that learned many
  pitch: number; // 1 as recorded; lower is deeper
}

/** 18 women from one model, and one man from the other, also made deeper and higher. */
export const NEPALI_VOICES: Record<string, NepaliVoice> = {
  ...Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`ne_f${i}`, { model: 'google', speaker: i, pitch: 1 }])),
  ne_m0: { model: 'chitwan', pitch: 1 },
  ne_m1: { model: 'chitwan', pitch: 0.88 },
  ne_m2: { model: 'chitwan', pitch: 1.1 },
};

interface Loaded {
  session: InferenceSession;
  ids: Record<string, number[]>; // sound -> its numbers in the model
  rate: number;
}
export type NepaliModels = Record<ModelName, Loaded>;

/** Saves a file from the web, whole or not at all. */
async function download(url: string, to: string, onBytes: (n: number) => void): Promise<void> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`Could not download the Nepali voices (${r.status})`);
  const part = `${to}.part`;
  const out = await fs.promises.open(part, 'w');
  let got = 0;
  try {
    for await (const bytes of r.body) {
      await out.write(bytes);
      got += bytes.length;
      onBytes(bytes.length);
    }
  } finally {
    await out.close();
  }
  const size = Number(r.headers.get('content-length'));
  if (size && !r.headers.get('content-encoding') && got !== size) throw new Error('The Nepali voices did not download fully. Try again.');
  await fs.promises.rename(part, to);
}

/** Loads both models, downloading what is missing. `onProgress` gets 0-1 while downloading. */
export async function loadNepali(onProgress: (p: number) => void): Promise<NepaliModels> {
  await fs.promises.mkdir(DIR, { recursive: true });
  const names = Object.keys(MODELS) as ModelName[];
  const file = (name: ModelName) => path.join(DIR, `ne_NP-${name}-medium.onnx`);
  const missing = names.filter((n) => !fs.existsSync(file(n)));
  const total = missing.reduce((s, n) => s + MODELS[n], 0);
  let got = 0;
  for (const name of names) {
    const url = `${FROM}/${name}/medium/ne_NP-${name}-medium.onnx`;
    if (!fs.existsSync(`${file(name)}.json`)) await download(`${url}.json`, `${file(name)}.json`, () => {});
    if (missing.includes(name)) await download(url, file(name), (n) => onProgress(Math.min(1, (got += n) / total)));
  }
  const ort = await import('onnxruntime-node');
  const loaded = await Promise.all(
    names.map(async (name) => {
      const config = JSON.parse(await fs.promises.readFile(`${file(name)}.json`, 'utf8'));
      return [name, { session: await ort.InferenceSession.create(file(name)), ids: config.phoneme_id_map, rate: config.audio.sample_rate }];
    }),
  );
  return Object.fromEntries(loaded);
}

// English sounds -> Nepali ones, longest first. A capital letter holds the place of a finished
// sound, so a later rule does not change it again.
const SOUNDS: [RegExp, string][] = [
  [/tʃ/g, 'C'], [/dʒ/g, 'ɟ'], [/aɪ/g, 'Aɪ'], [/aʊ/g, 'Aʊ'], [/eɪ/g, 'E'], [/(eə|ɛɹ)ɹ?/g, 'Eɾ'], [/iə/g, 'ɪʌ'], [/ʊə/g, 'ʊʌ'], [/əʊ|oʊ|oː/g, 'O'], [/ɔɪ/g, 'Oɪ'],
  [/ɜːɹ?|ɝː?|ɚ/g, 'ʌɾ'], [/ɔː|ɒ|ɔ/g, 'ʌ'], [/ɑː|aː/g, 'A'], [/uː/g, 'u'],
  [/([bdfghjklmnpstvwzðŋɡɹʃʒθCɟ])([ˈˌ]?)a/g, '$1j$2A'], [/a|æ/g, 'E'], // "laptop" lyaptop, "app" ep
  [/ɛ|eː?/g, 'E'], [/ɐ/g, 'ʌ'], [/ᵻ/g, 'ɪ'], [/oː?/g, 'O'],
  [/θ/g, 'tH'], [/ð/g, 'd̪'], [/t(?!H)/g, 'ʈ'], [/d(?!̪)/g, 'ɖ'], [/̪/g, ''], [/v/g, 'bH'], [/f/g, 'pH'], [/[zʒ]/g, 'ɟ'], [/ɹ/g, 'ɾ'], [/ɫ/g, 'l'], [/[ʔ̩]/g, ''],
  [/C/g, 'c'], [/A/g, 'aː'], [/E/g, 'eː'], [/O/g, 'oː'], [/H/g, 'ʰ'],
];

/** eSpeak marks English words (en)...(ne); gives them Nepali sounds and drops the marks. */
export function nepaliSounds(ipa: string): string {
  return ipa
    .replace(/\(en\)([\s\S]*?)(?=\(ne\)|$)/g, (_, en: string) => SOUNDS.reduce((s, [re, to]) => s.replace(re, to), en))
    .replace(/\([a-z-]+\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Text cut where a speaker would stop, each piece with the mark that ends it. */
export function clauses(text: string): { text: string; end: string }[] {
  return [...text.matchAll(/([^.!?…।,;:\n]+)([.!?…।,;:\n]*)/g)]
    .map(([, words, marks]) => ({ text: words.replace(/[^\p{L}\p{M}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim(), end: /\?/.test(marks) ? '?' : /!/.test(marks) ? '!' : /^[,;:]/.test(marks) ? ',' : '.' }))
    .filter((c) => /[\p{L}\p{N}]/u.test(c.text));
}

async function espeak(text: string): Promise<string[]> {
  const { default: run } = await import('espeak-ng');
  const e = await run({ arguments: ['--phonout', 'out', '-q', '-b', '1', '--ipa=3', '--sep=', '-v', 'ne', text], print() {}, printErr() {} });
  return e.FS.readFile('out', { encoding: 'utf8' }).split('\n').filter((l) => l.trim());
}

/** The speech sounds of a message, with its pauses. */
export async function soundsOf(text: string): Promise<string> {
  const parts = clauses(toNepali(text));
  if (!parts.length) return '';
  // All at once, since starting eSpeak takes most of the time; one line comes back for each.
  let lines = await espeak(parts.map((c) => c.text).join('\n\n'));
  if (lines.length !== parts.length) {
    lines = [];
    for (const c of parts) lines.push((await espeak(c.text)).join(' '));
  }
  return parts.map((c, i) => nepaliSounds(lines[i]) + c.end).join(' ');
}

/** Says a short text. `rate` is how fast the samples are to be played. */
export async function sayNepali(models: NepaliModels, text: string, voice: NepaliVoice): Promise<{ audio: Float32Array; rate: number } | null> {
  const { session, ids, rate } = models[voice.model];
  const sounds = await soundsOf(text);
  if (!sounds) return null;
  const seq = [...ids['^'], ...ids._];
  for (const c of sounds.normalize('NFD')) if (ids[c]) seq.push(...ids[c], ...ids._);
  seq.push(...ids.$);

  const { Tensor } = await import('onnxruntime-node');
  const int = (v: number[], dims: number[]) => new Tensor('int64', BigInt64Array.from(v, BigInt), dims);
  const feeds: Record<string, Tensor> = {
    input: int(seq, [1, seq.length]),
    input_lengths: int([seq.length], [1]),
    // How lively, how long (played slower for a deeper voice, so made shorter), how uneven.
    scales: new Tensor('float32', Float32Array.of(0.5, voice.pitch, 0.333), [3]),
  };
  if (voice.speaker !== undefined) feeds.sid = int([voice.speaker], [1]);
  const out = await session.run(feeds);
  const audio = Float32Array.from(out[session.outputNames[0]].data as Float32Array);
  // The speakers were recorded at different loudness: bring each to the same.
  const peak = audio.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const power = Math.sqrt(audio.reduce((s, v) => s + v * v, 0) / (audio.length || 1));
  const gain = Math.min(0.95 / (peak || 1), 0.1 / (power || 1));
  return { audio: audio.map((v) => v * gain), rate: Math.round(rate * voice.pitch) };
}
