import { randomUUID } from 'node:crypto';
import { estimate, InputError, rules } from './estimate.js';
import { rates, templates } from './rates.js';

export function cloudStore() {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  const key = SUPABASE_SECRET_KEY || SUPABASE_SERVICE_ROLE_KEY;
  async function request(query, options = {}) {
    if (!SUPABASE_URL || !key) throw new Error('Scenario database is not configured.');
    const response = await fetch(new URL('/rest/v1/scenarios' + query, SUPABASE_URL), {
      ...options,
      signal: AbortSignal.timeout(8000),
      headers: {
        apikey: key,
        ...(!SUPABASE_SECRET_KEY ? { Authorization: 'Bearer ' + key } : {}),
        'Content-Type': 'application/json'
      }
    });
    if (!response.ok) throw new Error('Scenario database returned HTTP ' + response.status);
    if (response.status !== 204 && options.method !== 'POST') return response.json();
  }
  return {
    async save(id, workload) { await request('', { method: 'POST', body: JSON.stringify({ id, workload }) }); },
    async get(id) {
      const rows = await request('?select=workload&id=eq.' + id);
      return rows[0]?.workload;
    }
  };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function readWorkload(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new InputError('Send a JSON workload.');
  let data = '';
  let bytes = 0;
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 16000) {
      await reader.cancel();
      throw new InputError('The JSON workload is too large.');
    }
    data += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(data + decoder.decode()); }
  catch { throw new InputError('Send valid JSON.'); }
}

export async function handle(request, store) {
  const { pathname } = new URL(request.url);
  const path = pathname === '/api/handler' ? pathnameFromRewrite(request) : pathname;
  try {
    if (request.method === 'GET' && path === '/health') {
      return json({
        roll_no: process.env.ROLL_NO || 'unconfigured', problem: 2,
        commit: (process.env.VERCEL_GIT_COMMIT_SHA || process.env.APP_COMMIT || 'local').slice(0, 7)
      });
    }
    if (request.method === 'GET' && path === '/api/config') return json({ rates, templates, rules });
    if (request.method === 'POST' && path === '/api/estimate') return json(estimate(await readWorkload(request)));
    if (request.method === 'POST' && path === '/api/scenarios') {
      const { workload } = estimate(await readWorkload(request));
      const id = randomUUID();
      await store.save(id, workload);
      return json({ id, url: '/scenario/' + id }, 201);
    }
    const match = /^\/api\/scenarios\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(path);
    if (request.method === 'GET' && match) {
      const workload = await store.get(match[1]);
      return workload ? json(estimate(workload)) : json({ error: 'This saved scenario could not be found.' }, 404);
    }
    return json({ error: 'Endpoint not found.' }, 404);
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, 400);
    console.error(error.message);
    return json({ error: 'The service is temporarily unavailable. Please try again.' }, 503);
  }
}

function pathnameFromRewrite(request) {
  return new URL(request.url).searchParams.get('route') || '/api/handler';
}
