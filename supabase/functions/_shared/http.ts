import { HttpError } from '../../../packages/core/src/index.ts';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
  });
}

/** POST-only JSON endpoint; HttpError → its status, anything else → 500 without internals. */
export function endpoint(handle: (req: Request, body: unknown) => Promise<unknown>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
    try {
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        throw new HttpError(400, 'Body must be JSON.');
      }
      return json(await handle(req, body));
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  };
}
