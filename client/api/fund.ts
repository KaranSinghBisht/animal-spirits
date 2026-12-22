import { type FundRequest, lend } from '../server/fund.js';

/** Vercel function: POST { to } lends a guest key a little devnet SOL. */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as FundRequest | null;
  // Vercel sets this header itself, so a visitor can't choose it.
  const who = `ip ${request.headers.get('x-real-ip') ?? 'unknown'}`;
  const { status, ...answer } = await lend(body, who);
  return Response.json(answer, { status });
}
