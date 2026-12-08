import { readPlannerData } from '../../../src/lib/planner.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-planner-token',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Cache-Control': 'no-store',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json' },
});

// Authentication is the 256-bit capability in the header, never a URL parameter.
// Only its SHA-256 digest is stored. Browser roles cannot access the table.
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (!['GET', 'POST', 'PUT'].includes(req.method)) return reply({ error: 'Method not allowed' }, 405);
  const token = req.headers.get('x-planner-token') ?? '';
  if (!/^[a-f0-9]{64}$/.test(token)) return reply({ error: 'Invalid link' }, 401);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  try {
    const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    const key = secretKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!key) throw new Error('Missing server key');
    const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=representation' };
    if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;
    const base = `${Deno.env.get('SUPABASE_URL')}/rest/v1/planner_link_state`;
    const filter = `token_hash=eq.${hash}&select=data,revision,updated_at`;
    const read = async () => {
      const response = await fetch(`${base}?${filter}`, { headers });
      if (!response.ok) throw new Error('Database read failed');
      return (await response.json())[0] ?? null;
    };
    if (req.method === 'GET') {
      const state = await read();
      return state ? reply(state) : reply({ error: 'Invalid link' }, 404);
    }
    if (req.method === 'POST') {
      // Each explicit creation gets its own unguessable link and empty list.
      const response = await fetch(`${base}?select=data,revision,updated_at`, {
        method: 'POST', headers, body: JSON.stringify({ token_hash: hash }),
      });
      if (response.status === 409) return reply({ error: 'Link already exists' }, 409);
      if (!response.ok) throw new Error('Database create failed');
      return reply((await response.json())[0], 201);
    }
    // Bound request size before parsing, including chunked uploads.
    if (Number(req.headers.get('content-length')) > 1_000_000) return reply({ error: 'Too large' }, 413);
    const reader = req.body?.getReader();
    if (!reader) return reply({ error: 'Missing data' }, 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1_000_000) { await reader.cancel(); return reply({ error: 'Too large' }, 413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    let data, revision;
    try {
      const payload = JSON.parse(new TextDecoder().decode(bytes));
      data = readPlannerData(payload.data);
      revision = payload.revision;
      if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('Invalid revision');
    } catch { return reply({ error: 'Invalid planner data' }, 400); }
    const response = await fetch(`${base}?${filter}&revision=eq.${revision}`, {
      method: 'PATCH', headers, body: JSON.stringify({ data }),
    });
    if (!response.ok) throw new Error('Database update failed');
    const state = (await response.json())[0];
    if (state) return reply(state);
    const latest = await read();
    return latest ? reply({ error: 'Conflict', latest }, 409) : reply({ error: 'Invalid link' }, 404);
  } catch {
    // Do not log tokens, data, database responses or server credentials.
    return reply({ error: 'Storage unavailable' }, 503);
  }
});
