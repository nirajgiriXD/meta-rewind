import { NextResponse, type NextRequest } from 'next/server';
import { refusal } from '@/server/same-site.ts';

/** Runs before every page and API route. */
export function proxy(req: NextRequest) {
  const error = refusal(req.method, req.headers);
  return error ? Response.json({ error }, { status: 403 }) : NextResponse.next();
}
