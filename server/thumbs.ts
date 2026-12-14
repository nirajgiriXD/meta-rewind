import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { DATA_DIR } from './scan.ts';

// Small copies of photos (and a still frame of each video) for grids and preview strips.
// Made on first request and kept in data/.cache, which the export scan skips.
const THUMB_DIR = path.join(DATA_DIR, '.cache', 'thumbs');
export const THUMB_SIZES = [160, 320, 640] as const;
const IMAGE = /\.(jpe?g|png|webp|bmp|gif|heic|avif|tiff?)$/i;
const VIDEO = /\.(mp4|mov|webm|m4v)$/i;
const jobs = new Map<string, Promise<void>>();

export function canThumb(file: string): boolean {
  return IMAGE.test(file) || VIDEO.test(file);
}

/** Path of the thumbnail for `file` at width `w`, making it first if needed. */
export async function thumbFor(file: string, w: number): Promise<string> {
  const stat = fs.statSync(file);
  const key = createHash('sha1').update(`${file}|${stat.size}|${stat.mtimeMs}|${w}`).digest('hex');
  const out = path.join(THUMB_DIR, key.slice(0, 2), `${key}.webp`);
  if (fs.existsSync(out)) return out;
  let job = jobs.get(out);
  if (!job) {
    job = make(file, out, w).finally(() => jobs.delete(out));
    jobs.set(out, job);
  }
  await job;
  return out;
}

async function make(file: string, out: string, w: number) {
  const input = VIDEO.test(file) ? await videoFrame(file) : file;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmp = `${out}.${process.pid}.tmp`;
  // The short side becomes `w`, so square tiles that crop the picture stay sharp.
  await sharp(input, { animated: false, failOn: 'none' })
    .rotate()
    .resize({ width: w, height: w, fit: 'outside', withoutEnlargement: true })
    .webp({ quality: 72 })
    .toFile(tmp);
  fs.renameSync(tmp, out);
}

let ffmpeg: boolean | undefined;

/** One frame from a video as PNG bytes. Needs ffmpeg on the PATH. */
async function videoFrame(file: string): Promise<Buffer> {
  if (ffmpeg === false) throw new Error('ffmpeg is not installed');
  const grab = (at: string) =>
    new Promise<Buffer>((resolve, reject) =>
      execFile(
        'ffmpeg',
        ['-v', 'error', '-ss', at, '-i', file, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'],
        { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 20_000, windowsHide: true },
        (err, stdout) => {
          if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') ffmpeg = false;
          if (err || !stdout.length) reject(err ?? new Error('no frame'));
          else resolve(stdout);
        },
      ),
    );
  // Very short clips have no frame at 0.5s.
  const frame = await grab('0.5').catch(() => grab('0'));
  ffmpeg = true;
  return frame;
}
