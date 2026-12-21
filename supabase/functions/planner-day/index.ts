// Writes a one or two sentence summary of one day for the year grid, with Google Gemini.
// A signed-in user sends { day }. The facts (personal only, never work) are read with that
// user's own access. The result is saved with a fingerprint of the facts, so Gemini is called
// again only when something about the day changed.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { clip, factsText, fallback, isEmpty, SYSTEM } from './facts.ts';
import type { Facts } from './facts.ts';

const MODEL = Deno.env.get('BRIEF_MODEL') ?? Deno.env.get('ASK_MODEL') ?? 'gemini-3.5-flash-lite';
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
const API_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

function klDate(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
}
function klTime(ts: string): string {
  return new Date(ts).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', hour12: false });
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function writeWithGemini(facts: string): Promise<string> {
  if (!GEMINI_API_KEY) throw new Error('missing GEMINI_API_KEY');
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      model: MODEL,
      store: false,
      system_instruction: SYSTEM,
      input: [{ type: 'user_input', content: [{ type: 'text', text: facts }] }],
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { steps?: { type?: string; content?: { type?: string; text?: string }[] }[]; output_text?: string };
  const parts = (data.steps ?? [])
    .filter((s) => s.type === 'model_output' && Array.isArray(s.content))
    .flatMap((s) => s.content!.filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text));
  const text = parts.join(' ').trim() || (data.output_text ?? '').trim();
  if (!text) throw new Error('Gemini returned no text');
  return clip(text);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const authorization = req.headers.get('Authorization') ?? '';
    // Every read and write below goes through the user's own access rules.
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const { data: auth, error: authError } = await db.auth.getUser(authorization.replace(/^Bearer\s+/i, ''));
    if (authError || !auth.user) return json({ error: 'Unauthorized' }, 401);

    const { day } = (await req.json().catch(() => ({}))) as { day?: string };
    const today = klDate(new Date());
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) || day > today) return json({ error: 'Pick a day up to today' }, 400);

    const start = `${day}T00:00:00+08:00`;
    const end = new Date(Date.parse(start) + 86400000).toISOString();
    const [saved, logs, items, events] = await Promise.all([
      db.from('planner_days').select('note,summary,summary_hash').eq('day', day).maybeSingle(),
      db
        .from('planner_habit_logs')
        .select('habit:planner_habits(name,kind,archived_at,sort),option:planner_habit_options(label)')
        .eq('day', day),
      db
        .from('planner_items')
        .select('title')
        .eq('status', 'done')
        .eq('space', 'personal')
        .gte('done_at', start)
        .lt('done_at', end)
        .order('done_at')
        .limit(30),
      db
        .from('planner_events')
        .select('title,all_day,starts_at,start_date,calendar:planner_calendars!inner(space,enabled)')
        .eq('calendar.space', 'personal')
        .eq('calendar.enabled', true)
        .lte('start_date', day)
        .gte('end_date', day)
        .order('starts_at')
        .limit(30),
    ]);
    for (const r of [saved, logs, items, events]) if (r.error) throw new Error(r.error.message);

    type LogRow = { habit: { name: string; kind: string; archived_at: string | null; sort: number } | null; option: { label: string } | null };
    const facts: Facts = {
      day,
      ongoing: day === today,
      note: saved.data?.note ?? '',
      habits: ((logs.data ?? []) as unknown as LogRow[])
        .filter((l) => l.habit && !l.habit.archived_at)
        .sort((a, b) => a.habit!.sort - b.habit!.sort || a.habit!.name.localeCompare(b.habit!.name))
        .map((l) => ({ name: l.habit!.name, value: l.habit!.kind === 'options' ? (l.option?.label ?? 'logged') : 'done' })),
      events: ((events.data ?? []) as unknown as { title: string; all_day: boolean; starts_at: string; start_date: string }[]).map((e) => ({
        title: e.title,
        time: e.all_day || e.start_date !== day ? 'all day' : klTime(e.starts_at),
      })),
      tasks: ((items.data ?? []) as { title: string }[]).map((i) => i.title),
    };

    if (isEmpty(facts)) return json({ summary: null });
    const text = factsText(facts);
    const hash = await sha256(`${SYSTEM}\n${text}`);
    if (saved.data?.summary && saved.data.summary_hash === hash) return json({ summary: saved.data.summary });

    let summary: string;
    try {
      summary = await writeWithGemini(text);
    } catch (e) {
      // Not saved, so the next visit tries Gemini again.
      console.error('day summary fallback', (e as Error).message);
      return json({ summary: fallback(facts), source: 'fallback' });
    }
    const { error } = await db.from('planner_days').upsert({ day, summary, summary_hash: hash }, { onConflict: 'user_id,day' });
    if (error) console.error('day summary not saved', error.message);
    return json({ summary });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
