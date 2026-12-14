import { getStore } from '@/server/runtime.ts';
import { ask } from '@/server/sim/ask.ts';
import { eventStream } from '@/server/sim/simulator.ts';
import type { AskTurn } from '@/server/sim/types.ts';

/** Answers a question about the chat, streamed. Body: { question: string, history?: AskTurn[] } */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { question?: unknown; history?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Expected a JSON body' }, { status: 400 });
  }
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';
  if (!question) return Response.json({ error: 'Ask a question' }, { status: 400 });
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((x): x is AskTurn => !!x && typeof x.question === 'string' && typeof x.answer === 'string')
    .slice(-4)
    .map((x) => ({ question: x.question.slice(0, 1000), answer: x.answer.slice(0, 4000) }));
  return eventStream(ask(getStore(), id, { question, history }, req.signal));
}
