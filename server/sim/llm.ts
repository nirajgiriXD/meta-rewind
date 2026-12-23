// The only door out to a language model. Local servers only (LM Studio, Ollama, llama.cpp,
// anything that speaks the OpenAI chat-completions shape): these are private chats, so no
// message ever leaves this computer.
//
// Settings (in .env.local):
//   LLM_PROVIDER  auto | lmstudio | ollama | local | echo   (default auto: LM Studio, then Ollama)
//   LLM_BASE_URL  e.g. http://localhost:1234/v1             (overrides the provider's default)
//   LLM_MODEL     a model id; empty = whatever the server has loaded
//   LLM_TIMEOUT   seconds to wait for a reply (default 600; big local models are slow)
//
// "echo" uses no AI at all: the reply route answers with the closest real reply from the chat.

import type { SimStatus } from './types.ts';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

const SERVERS: Record<string, { label: string; url: string; start: string }> = {
  lmstudio: { label: 'LM Studio', url: 'http://localhost:1234/v1', start: 'In LM Studio: Developer > Start Server, and load a model' },
  ollama: { label: 'Ollama', url: 'http://localhost:11434/v1', start: 'Run "ollama serve" and download a model' },
  local: { label: 'Local AI server', url: 'http://localhost:1234/v1', start: 'Start your OpenAI-compatible server' },
};

export class LlmError extends Error {}

interface Target {
  label: string;
  baseUrl: string;
  model: string;
}

const provider = () => (process.env.LLM_PROVIDER ?? 'auto').toLowerCase();
const timeoutMs = () => Math.max(10, Number(process.env.LLM_TIMEOUT) || 600) * 1000;

export const isEcho = () => provider() === 'echo' || provider() === 'mock';

async function loadedModel(baseUrl: string, ms: number): Promise<string | null> {
  const r = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new LlmError(`${r.status} ${r.statusText}`);
  const data = ((await r.json()) as { data?: { id?: string }[] }).data ?? [];
  // Embedding models cannot chat.
  return data.map((d) => String(d.id ?? '')).find((id) => id && !/embed/i.test(id)) ?? null;
}

let cached: { at: number; target: Target } | null = null;

/** Which server and model to use. Asked again every 30 s, so loading a new model just works. */
async function target(): Promise<Target> {
  if (cached && Date.now() - cached.at < 30_000) return cached.target;
  const p = provider();
  const names = p === 'auto' ? ['lmstudio', 'ollama'] : [p in SERVERS ? p : 'local'];
  const problems: string[] = [];
  for (const name of names) {
    const s = SERVERS[name];
    const baseUrl = (process.env.LLM_BASE_URL || s.url).replace(/\/+$/, '');
    try {
      // Asked even when LLM_MODEL names the model: it shows whether this server is running at all.
      const model = await loadedModel(baseUrl, 2500).then(
        (loaded) => process.env.LLM_MODEL || loaded,
        (e) => {
          // It answered, only without a list of models. A model named by hand is enough then.
          if (process.env.LLM_MODEL && (e instanceof LlmError || e instanceof SyntaxError)) return process.env.LLM_MODEL;
          throw e;
        },
      );
      if (!model) {
        problems.push(`${s.label} at ${baseUrl} is running but has no chat model loaded.`);
        continue;
      }
      cached = { at: Date.now(), target: { label: s.label, baseUrl, model } };
      return cached.target;
    } catch {
      problems.push(`Could not reach ${s.label} at ${baseUrl}. ${s.start}.`);
    }
    if (process.env.LLM_BASE_URL) break; // one address was given; trying another name changes nothing
  }
  throw new LlmError(problems.join(' '));
}

export async function status(): Promise<SimStatus> {
  if (isEcho()) return { ok: true, provider: 'Echo (no AI)', model: 'real replies from the chat' };
  cached = null;
  try {
    const t = await target();
    return { ok: true, provider: t.label, baseUrl: t.baseUrl, model: t.model };
  } catch (e) {
    return { ok: false, provider: provider(), error: (e as Error).message };
  }
}

/** Drops "thinking" that reasoning models write inline, even when it arrives split across chunks. */
class ThinkFilter {
  private inside = false;
  private carry = '';
  push(chunk: string): string {
    let s = this.carry + chunk;
    this.carry = '';
    let out = '';
    for (;;) {
      if (this.inside) {
        const end = s.search(/<\/(think|thinking|reasoning)>/i);
        if (end === -1) {
          this.carry = s.slice(-12); // a closing tag may be split across chunks
          return out;
        }
        s = s.slice(s.indexOf('>', end) + 1);
        this.inside = false;
      } else {
        const start = s.search(/<(think|thinking|reasoning)>/i);
        if (start === -1) {
          // Hold back a possible half tag at the end.
          const lt = s.lastIndexOf('<');
          if (lt !== -1 && s.length - lt < 12) {
            this.carry = s.slice(lt);
            return out + s.slice(0, lt);
          }
          return out + s;
        }
        out += s.slice(0, start);
        s = s.slice(s.indexOf('>', start) + 1);
        this.inside = true;
      }
    }
  }
  flush(): string {
    const rest = this.inside ? '' : this.carry;
    this.carry = '';
    return rest;
  }
}

// Reasoning models write long hidden thoughts before each answer. These switch that off: the
// first is understood by LM Studio and Ollama, the second by llama.cpp and vLLM.
const NO_THINKING = { reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false } };
const refusesNoThinking = new Set<string>(); // servers + models that do not know these fields

/**
 * Streams the model's answer as it is written. No output budget is sent: a local server
 * reserves it out of the loaded context window up front, so any number is either too small
 * or leaves no room at all. `maxChars` and LLM_TIMEOUT stop a model that runs on.
 */
export async function* streamChat(opts: {
  system: string;
  messages: ChatTurn[];
  signal?: AbortSignal;
  temperature?: number;
  maxChars?: number;
  think?: boolean; // false: answer at once, for simple work where speed matters
}): AsyncGenerator<string> {
  const t = await target();
  if (opts.signal?.aborted) return; // stopped while looking for the server
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(new LlmError('timeout')), timeoutMs());
  const onAbort = () => stop.abort();
  opts.signal?.addEventListener('abort', onAbort);
  const send = (extra: object) =>
    fetch(`${t.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.LLM_API_KEY || 'local'}` },
      body: JSON.stringify({
        model: t.model,
        messages: [{ role: 'system', content: opts.system }, ...opts.messages],
        stream: true,
        temperature: opts.temperature ?? 0.8,
        ...extra,
      }),
      signal: stop.signal,
    });
  const who = `${t.baseUrl} ${t.model}`;
  const noThinking = opts.think === false && !refusesNoThinking.has(who);
  let res: Response;
  try {
    res = await send(noThinking ? NO_THINKING : {});
    if (noThinking && (res.status === 400 || res.status === 422)) {
      // Maybe the server does not know the fields. If it works without them, leave them out from now on.
      await res.body?.cancel();
      res = await send({});
      if (res.ok) refusesNoThinking.add(who);
    }
  } catch (e) {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
    if (opts.signal?.aborted) return;
    if (stop.signal.aborted) throw new LlmError(`${t.label} did not answer within ${timeoutMs() / 1000}s. Big models are slow; raise LLM_TIMEOUT or load a smaller model.`);
    cached = null;
    throw new LlmError(`Could not reach ${t.label} at ${t.baseUrl}: ${(e as Error).message}`);
  }
  try {
    if (!res.ok || !res.body) {
      cached = null;
      throw new LlmError(`${t.label} said ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const think = new ThinkFilter();
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    let buf = '';
    let written = 0;
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (e) {
        if (opts.signal?.aborted) return;
        if (stop.signal.aborted) throw new LlmError(`${t.label} did not finish within ${timeoutMs() / 1000}s. Raise LLM_TIMEOUT or load a smaller model.`);
        throw e;
      }
      if (chunk.done) break;
      buf += decoder.decode(chunk.value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') {
          const rest = think.flush();
          if (rest) yield rest;
          return;
        }
        let piece = '';
        try {
          const j = JSON.parse(data) as { choices?: { delta?: { content?: string | null } }[]; error?: { message?: string } };
          if (j.error) throw new LlmError(`${t.label}: ${j.error.message ?? 'error'}`);
          // Reasoning models that use a separate reasoning field leave `content` clean.
          piece = j.choices?.[0]?.delta?.content ?? '';
        } catch (e) {
          if (e instanceof LlmError) throw e;
          continue;
        }
        const text = think.push(piece);
        if (!text) continue;
        written += text.length;
        yield text;
        if (opts.maxChars && written >= opts.maxChars) {
          stop.abort();
          return;
        }
      }
    }
    const rest = think.flush();
    if (rest) yield rest;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
    stop.abort(); // when the reader stops early, the model must stop writing too
  }
}

/** The whole answer at once. */
export async function complete(opts: Parameters<typeof streamChat>[0]): Promise<string> {
  let out = '';
  for await (const piece of streamChat(opts)) out += piece;
  return out.trim();
}
