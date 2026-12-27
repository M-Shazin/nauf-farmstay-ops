// Supabase Edge Function: cleanup-expired-ids
// Daily retention cleanup deleting guest Emirates ID / Passport files from
// private bucket `guest-id-documents` when:
//   - current date in Asia/Dubai >= booking.check_out_date + 2 days (auto_post_stay), OR
//   - booking.status === 'cancelled' (auto_cancelled).
// Keeps the permanently archived signed agreement snapshot and signature PNG untouched.
// Authorized via x-cron-secret (matching private_ops.internal_secrets or CRON_CLEANUP_SECRET)
// OR an authenticated CEO Bearer JWT.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const ID_BUCKET = 'guest-id-documents';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function adminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) {
    throw new Error('Supabase environment is not configured.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getTodayIsoDubai(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

async function authorizeRequest(req: Request, admin: SupabaseClient): Promise<boolean> {
  const cronSecret = (req.headers.get('x-cron-secret') ?? '').trim();
  if (cronSecret) {
    const envSecret = (Deno.env.get('CRON_CLEANUP_SECRET') ?? '').trim();
    if (envSecret && cronSecret === envSecret) {
      return true;
    }
    const { data: verified, error } = await admin.rpc('verify_cron_cleanup_secret', {
      p_secret: cronSecret,
    });
    if (!error && verified === true) {
      return true;
    }
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (match) {
    const { data: userData, error: userErr } = await admin.auth.getUser(match[1]);
    if (!userErr && userData?.user) {
      const { data: profile } = await admin
        .from('profiles')
        .select('role')
        .eq('id', userData.user.id)
        .maybeSingle();
      if (profile?.role === 'ceo') {
        return true;
      }
    }
  }

  return false;
}

interface CandidateRow {
  id: string;
  booking_id: string;
  id_front_path: string | null;
  id_back_path: string | null;
  booking:
    | { id: string; booking_code: string; check_out_date: string; status: string }
    | Array<{ id: string; booking_code: string; check_out_date: string; status: string }>
    | null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'method_not_allowed', message: 'Use POST.' }, 405);
  }

  try {
    const admin = adminClient();
    const ok = await authorizeRequest(req, admin);
    if (!ok) {
      return json({ error: 'unauthorized', message: 'Cron secret or CEO token required.' }, 401);
    }

    const todayDubai = getTodayIsoDubai();

    const { data, error } = await admin
      .from('booking_confirmations')
      .select(
        `
        id,
        booking_id,
        id_front_path,
        id_back_path,
        booking:bookings (
          id,
          booking_code,
          check_out_date,
          status
        )
      `
      )
      .is('id_deleted_at', null)
      .or('id_front_path.not.is.null,id_back_path.not.is.null');

    if (error) {
      return json({ error: 'query_failed', message: error.message }, 500);
    }

    const candidates = (data ?? []) as unknown as CandidateRow[];
    let deleted = 0;
    const errors: Array<{ booking_id: string; error: string }> = [];

    for (const row of candidates) {
      const booking = Array.isArray(row.booking) ? row.booking[0] : row.booking;
      if (!booking) continue;

      let reason: 'auto_cancelled' | 'auto_post_stay' | null = null;
      if (booking.status === 'cancelled') {
        reason = 'auto_cancelled';
      } else if (booking.check_out_date && todayDubai >= addDaysIso(booking.check_out_date, 2)) {
        reason = 'auto_post_stay';
      }

      if (!reason) continue;

      const paths = [row.id_front_path, row.id_back_path].filter((p): p is string =>
        Boolean(p && p.trim())
      );

      if (paths.length > 0) {
        const { error: removeErr } = await admin.storage.from(ID_BUCKET).remove(paths);
        if (removeErr) {
          errors.push({ booking_id: row.booking_id, error: removeErr.message });
          continue;
        }
      }

      const { error: updateErr } = await admin
        .from('booking_confirmations')
        .update({
          id_front_path: null,
          id_back_path: null,
          id_deleted_at: new Date().toISOString(),
          id_deletion_reason: reason,
        })
        .eq('id', row.id);

      if (updateErr) {
        errors.push({ booking_id: row.booking_id, error: updateErr.message });
      } else {
        deleted += 1;
      }
    }

    return json({
      today_dubai: todayDubai,
      checked: candidates.length,
      deleted,
      errors,
    });
  } catch (err) {
    console.error('cleanup-expired-ids error:', err instanceof Error ? err.message : err);
    return json({ error: 'internal_error', message: 'Cleanup failed.' }, 500);
  }
});
