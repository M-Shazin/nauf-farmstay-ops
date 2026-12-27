// Supabase Edge Function: booking-confirmation-staff
// Authenticated operations staff (booking_manager | ceo) endpoint.
// Actions (POST JSON):
//   create_link            -> mints a fresh single-use confirmation or id_reupload token
//   get_signed_urls        -> returns 60-second signed URLs for ID photos & signature PNG
//   upload_id_manual       -> staff fallback ID upload into private guest-id-documents bucket
//   delete_id_now          -> immediately deletes stored ID photo(s) and records deletion timestamp
//   mark_confirmation_sent -> stamps confirmation_message_sent_at when staff sends WhatsApp confirmation
//   get_vapid_public_key   -> returns configured VAPID public key (or null if Web Push not yet configured)
//   test_push              -> sends a test Web Push to the caller's subscribed devices

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_BUCKET = 'guest-id-documents';
const SIG_BUCKET = 'booking-signatures';
const MAX_ID_BYTES = 10 * 1024 * 1024;
const ALLOWED_ID_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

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
    throw new HttpError(500, 'server_misconfigured', 'Supabase environment is not configured.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

interface OpsUser {
  userId: string;
  role: 'booking_manager' | 'ceo';
  fullName: string | null;
}

async function requireOpsUser(req: Request, admin: SupabaseClient): Promise<OpsUser> {
  const header = req.headers.get('Authorization') ?? '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new HttpError(401, 'unauthorized', 'Missing bearer token.');
  }

  const { data: userData, error: userErr } = await admin.auth.getUser(match[1]);
  if (userErr || !userData?.user) {
    throw new HttpError(401, 'unauthorized', 'Invalid or expired session.');
  }

  const { data: profile, error: profileErr } = await admin
    .from('profiles')
    .select('role, full_name')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profileErr) {
    throw new HttpError(500, 'profile_lookup_failed', 'Unable to verify your role.');
  }
  if (!profile || (profile.role !== 'booking_manager' && profile.role !== 'ceo')) {
    throw new HttpError(403, 'forbidden', 'Operations staff access required.');
  }

  return {
    userId: userData.user.id,
    role: profile.role,
    fullName: profile.full_name ?? null,
  };
}

function generateUrlSafeToken(byteLen = 32): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function parseDataUrl(
  dataUrl: string,
  allowedMimes: Record<string, string>,
  maxBytes: number,
  fieldLabel: string
): { bytes: Uint8Array; mime: string; ext: string } {
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) {
    throw new HttpError(400, 'invalid_image', `${fieldLabel} must be a valid base64 image.`);
  }

  const mime = match[1].toLowerCase();
  const ext = allowedMimes[mime];
  if (!ext) {
    throw new HttpError(400, 'unsupported_mime', `${fieldLabel} format (${mime}) is not supported.`);
  }

  const cleaned = match[2].replace(/\s+/g, '');
  const binary = atob(cleaned);
  if (binary.length === 0) {
    throw new HttpError(400, 'empty_image', `${fieldLabel} is empty.`);
  }
  if (binary.length > maxBytes) {
    throw new HttpError(
      400,
      'image_too_large',
      `${fieldLabel} exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`
    );
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, mime, ext };
}

function isPrivateLanHost(hostname: string): boolean {
  return (
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(hostname)
  );
}

const PRODUCTION_CONFIRM_ORIGIN = 'https://confirm.naufresorts.com';

function resolveConfirmBaseUrl(requestedBaseUrl?: string): string {
  const configured = (Deno.env.get('CONFIRM_APP_URL') ?? '').trim().replace(/\/+$/, '');
  const fallback = configured || 'http://localhost:5174';

  if (!requestedBaseUrl || typeof requestedBaseUrl !== 'string') {
    return fallback;
  }

  try {
    const parsed = new URL(requestedBaseUrl.trim());
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    const isLocal =
      isHttp && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (isLocal) {
      return `${parsed.protocol}//${parsed.host}`;
    }
    if (!configured && isHttp && isPrivateLanHost(parsed.hostname)) {
      return `${parsed.protocol}//${parsed.host}`;
    }
    if (!configured && parsed.origin === PRODUCTION_CONFIRM_ORIGIN) {
      return PRODUCTION_CONFIRM_ORIGIN;
    }
    if (configured) {
      const configuredUrl = new URL(configured);
      if (parsed.origin === configuredUrl.origin) {
        return configured;
      }
    }
  } catch {
    // Ignore malformed base_url and fall back safely
  }
  return fallback;
}

function computeTokenExpiryIso(checkInDate: string): string {
  const nowPlus24h = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const checkInEndDubai = new Date(`${checkInDate}T23:59:59+04:00`);
  if (Number.isNaN(checkInEndDubai.getTime())) {
    return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  return (checkInEndDubai.getTime() > nowPlus24h.getTime()
    ? checkInEndDubai
    : nowPlus24h
  ).toISOString();
}

const CONFIRMATION_SELECT = `
  id,
  booking_id,
  status,
  token_purpose,
  token_expires_at,
  token_sent_at,
  token_sent_by,
  reupload_reason,
  signed_at,
  signer_full_name,
  guest_nationality,
  adults_count,
  children_count,
  guest_requests,
  signature_path,
  terms_version,
  terms_snapshot,
  booking_snapshot,
  id_document_type,
  id_front_path,
  id_back_path,
  id_uploaded_by,
  id_uploaded_by_user_id,
  id_uploaded_at,
  id_check_warning,
  id_check_note,
  id_deleted_at,
  id_deletion_reason,
  confirmation_message_sent_at,
  confirmation_message_sent_by,
  created_at,
  updated_at
`;

async function removeStorageFiles(
  admin: SupabaseClient,
  bucket: string,
  paths: Array<string | null | undefined>
): Promise<void> {
  const clean = paths.filter((p): p is string => Boolean(p && p.trim()));
  if (clean.length === 0) return;
  const { error } = await admin.storage.from(bucket).remove(clean);
  if (error) {
    console.warn(`Storage remove warning (${bucket}):`, error.message);
  }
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
    const user = await requireOpsUser(req, admin);

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      throw new HttpError(400, 'invalid_json', 'Request body must be valid JSON.');
    }

    const action = typeof body.action === 'string' ? body.action : '';

    if (action === 'get_vapid_public_key') {
      const publicKey = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim() || null;
      return json({ public_key: publicKey });
    }

    if (action === 'test_push') {
      const vapidPublic = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim();
      const vapidPrivate = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim();
      const vapidSubject =
        (Deno.env.get('VAPID_SUBJECT') ?? '').trim() || 'mailto:ops@naufresorts.com';

      if (!vapidPublic || !vapidPrivate) {
        return json({ configured: false, sent: 0, failed: 0 });
      }

      webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

      const { data: subs, error: subsErr } = await admin
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('user_id', user.userId);

      if (subsErr) {
        throw new HttpError(500, 'push_lookup_failed', 'Could not load push subscriptions.');
      }

      let sent = 0;
      let failed = 0;
      const staleIds: string[] = [];

      const payload = JSON.stringify({
        title: 'Nauf Farmstays Ops',
        body: 'Push notifications are active on this device.',
        url: '/',
      });

      for (const sub of subs ?? []) {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload
          );
          sent += 1;
        } catch (err: unknown) {
          failed += 1;
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(sub.id);
          }
        }
      }

      if (staleIds.length > 0) {
        await admin.from('push_subscriptions').delete().in('id', staleIds);
      }

      return json({ configured: true, sent, failed });
    }

    const bookingId = typeof body.booking_id === 'string' ? body.booking_id.trim() : '';
    if (!UUID_RE.test(bookingId)) {
      throw new HttpError(400, 'invalid_booking_id', 'A valid booking_id is required.');
    }

    if (action === 'create_link') {
      const purpose =
        body.purpose === 'id_reupload' ? 'id_reupload' : 'full_confirmation';
      const reuploadReason =
        typeof body.reupload_reason === 'string'
          ? body.reupload_reason.trim().slice(0, 300) || null
          : null;
      const requestedBaseUrl =
        typeof body.base_url === 'string' ? body.base_url : undefined;

      const { data: booking, error: bookingErr } = await admin
        .from('bookings')
        .select('id, booking_code, check_in_date, status')
        .eq('id', bookingId)
        .maybeSingle();

      if (bookingErr || !booking) {
        throw new HttpError(404, 'booking_not_found', 'Booking not found.');
      }
      if (booking.status === 'cancelled') {
        throw new HttpError(
          400,
          'booking_cancelled',
          'Cannot send an entry form link for a cancelled booking.'
        );
      }

      const { data: existing } = await admin
        .from('booking_confirmations')
        .select('id, status, signed_at, id_front_path, id_back_path')
        .eq('booking_id', bookingId)
        .maybeSingle();

      const rawToken = generateUrlSafeToken(32);
      const tokenHash = await sha256Hex(rawToken);
      const tokenExpiresAt = computeTokenExpiryIso(booking.check_in_date);
      const nowIso = new Date().toISOString();

      let upsertPayload: Record<string, unknown>;

      if (purpose === 'id_reupload') {
        if (existing) {
          await removeStorageFiles(admin, ID_BUCKET, [
            existing.id_front_path,
            existing.id_back_path,
          ]);
        }
        upsertPayload = {
          booking_id: bookingId,
          status: 'id_reupload_requested',
          token_hash: tokenHash,
          token_purpose: 'id_reupload',
          token_expires_at: tokenExpiresAt,
          token_sent_at: nowIso,
          token_sent_by: user.userId,
          reupload_reason: reuploadReason,
          id_front_path: null,
          id_back_path: null,
          id_check_warning: false,
          id_check_note: null,
          id_deleted_at: nowIso,
          id_deletion_reason: 'rejected_reupload',
        };
      } else {
        const nextStatus = existing?.status === 'received' ? 'received' : 'sent';
        upsertPayload = {
          booking_id: bookingId,
          status: nextStatus,
          token_hash: tokenHash,
          token_purpose: 'full_confirmation',
          token_expires_at: tokenExpiresAt,
          token_sent_at: nowIso,
          token_sent_by: user.userId,
          reupload_reason: null,
        };
      }

      const { data: saved, error: upsertErr } = await admin
        .from('booking_confirmations')
        .upsert(upsertPayload, { onConflict: 'booking_id' })
        .select(CONFIRMATION_SELECT)
        .single();

      if (upsertErr || !saved) {
        throw new HttpError(
          500,
          'save_failed',
          upsertErr?.message || 'Unable to generate confirmation link.'
        );
      }

      const baseUrl = resolveConfirmBaseUrl(requestedBaseUrl);
      const url = `${baseUrl}/c/${rawToken}`;

      return json({
        url,
        expires_at: tokenExpiresAt,
        confirmation: saved,
      });
    }

    if (action === 'get_signed_urls') {
      const { data: conf, error: confErr } = await admin
        .from('booking_confirmations')
        .select('id_front_path, id_back_path, signature_path')
        .eq('booking_id', bookingId)
        .maybeSingle();

      if (confErr || !conf) {
        throw new HttpError(404, 'confirmation_not_found', 'No confirmation record found.');
      }

      const sign = async (bucket: string, path: string | null): Promise<string | null> => {
        if (!path) return null;
        const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, 60);
        if (error || !data?.signedUrl) return null;
        return data.signedUrl;
      };

      const [idFrontUrl, idBackUrl, signatureUrl] = await Promise.all([
        sign(ID_BUCKET, conf.id_front_path),
        sign(ID_BUCKET, conf.id_back_path),
        sign(SIG_BUCKET, conf.signature_path),
      ]);

      return json({
        id_front_url: idFrontUrl,
        id_back_url: idBackUrl,
        signature_url: signatureUrl,
        expires_in: 60,
      });
    }

    if (action === 'upload_id_manual') {
      const docType =
        body.document_type === 'passport'
          ? 'passport'
          : body.document_type === 'emirates_id'
            ? 'emirates_id'
            : null;
      if (!docType) {
        throw new HttpError(
          400,
          'invalid_document_type',
          'document_type must be emirates_id or passport.'
        );
      }

      const frontDataUrl = typeof body.front_data_url === 'string' ? body.front_data_url : '';
      const backDataUrl = typeof body.back_data_url === 'string' ? body.back_data_url : '';
      if (!frontDataUrl) {
        throw new HttpError(400, 'missing_front', 'Front ID image is required.');
      }
      if (docType === 'emirates_id' && !backDataUrl) {
        throw new HttpError(400, 'missing_back', 'Back image of Emirates ID is required.');
      }

      const front = parseDataUrl(frontDataUrl, ALLOWED_ID_MIMES, MAX_ID_BYTES, 'ID front photo');
      const back =
        docType === 'emirates_id'
          ? parseDataUrl(backDataUrl, ALLOWED_ID_MIMES, MAX_ID_BYTES, 'ID back photo')
          : null;

      const { data: booking } = await admin
        .from('bookings')
        .select('id')
        .eq('id', bookingId)
        .maybeSingle();
      if (!booking) {
        throw new HttpError(404, 'booking_not_found', 'Booking not found.');
      }

      const { data: existing } = await admin
        .from('booking_confirmations')
        .select('id, id_front_path, id_back_path')
        .eq('booking_id', bookingId)
        .maybeSingle();

      const stamp = crypto.randomUUID();
      const frontPath = `${bookingId}/${stamp}-front.${front.ext}`;
      const backPath = back ? `${bookingId}/${stamp}-back.${back.ext}` : null;

      const { error: frontUploadErr } = await admin.storage
        .from(ID_BUCKET)
        .upload(frontPath, front.bytes, {
          contentType: front.mime,
          upsert: false,
        });
      if (frontUploadErr) {
        throw new HttpError(500, 'upload_failed', 'Failed to store ID front image.');
      }

      if (back && backPath) {
        const { error: backUploadErr } = await admin.storage
          .from(ID_BUCKET)
          .upload(backPath, back.bytes, {
            contentType: back.mime,
            upsert: false,
          });
        if (backUploadErr) {
          await removeStorageFiles(admin, ID_BUCKET, [frontPath]);
          throw new HttpError(500, 'upload_failed', 'Failed to store ID back image.');
        }
      }

      const nowIso = new Date().toISOString();
      const { data: saved, error: saveErr } = await admin
        .from('booking_confirmations')
        .upsert(
          {
            booking_id: bookingId,
            status: 'received',
            token_hash: null,
            token_expires_at: null,
            reupload_reason: null,
            id_document_type: docType,
            id_front_path: frontPath,
            id_back_path: backPath,
            id_uploaded_by: 'staff',
            id_uploaded_by_user_id: user.userId,
            id_uploaded_at: nowIso,
            id_check_warning: false,
            id_check_note: null,
            id_deleted_at: null,
            id_deletion_reason: null,
          },
          { onConflict: 'booking_id' }
        )
        .select(CONFIRMATION_SELECT)
        .single();

      if (saveErr || !saved) {
        await removeStorageFiles(admin, ID_BUCKET, [frontPath, backPath]);
        throw new HttpError(500, 'save_failed', saveErr?.message || 'Failed to save ID record.');
      }

      if (existing) {
        await removeStorageFiles(admin, ID_BUCKET, [
          existing.id_front_path,
          existing.id_back_path,
        ]);
      }

      return json({ confirmation: saved });
    }

    if (action === 'delete_id_now') {
      const { data: existing, error: existingErr } = await admin
        .from('booking_confirmations')
        .select('id, id_front_path, id_back_path')
        .eq('booking_id', bookingId)
        .maybeSingle();

      if (existingErr || !existing) {
        throw new HttpError(404, 'confirmation_not_found', 'Confirmation record not found.');
      }

      await removeStorageFiles(admin, ID_BUCKET, [
        existing.id_front_path,
        existing.id_back_path,
      ]);

      const { data: saved, error: updateErr } = await admin
        .from('booking_confirmations')
        .update({
          id_front_path: null,
          id_back_path: null,
          id_deleted_at: new Date().toISOString(),
          id_deletion_reason: 'manual_staff',
        })
        .eq('booking_id', bookingId)
        .select(CONFIRMATION_SELECT)
        .single();

      if (updateErr || !saved) {
        throw new HttpError(500, 'delete_failed', 'Failed to update ID deletion status.');
      }

      return json({ confirmation: saved });
    }

    if (action === 'mark_confirmation_sent') {
      const nowIso = new Date().toISOString();
      const { data: existing } = await admin
        .from('booking_confirmations')
        .select('id')
        .eq('booking_id', bookingId)
        .maybeSingle();

      if (existing) {
        const { data: saved, error: updateErr } = await admin
          .from('booking_confirmations')
          .update({
            confirmation_message_sent_at: nowIso,
            confirmation_message_sent_by: user.userId,
          })
          .eq('booking_id', bookingId)
          .select(CONFIRMATION_SELECT)
          .single();

        if (updateErr || !saved) {
          throw new HttpError(500, 'update_failed', 'Failed to record confirmation message.');
        }
        return json({ confirmation: saved });
      }

      const { data: saved, error: insertErr } = await admin
        .from('booking_confirmations')
        .insert({
          booking_id: bookingId,
          status: 'sent',
          token_hash: null,
          token_expires_at: null,
          confirmation_message_sent_at: nowIso,
          confirmation_message_sent_by: user.userId,
        })
        .select(CONFIRMATION_SELECT)
        .single();

      if (insertErr || !saved) {
        throw new HttpError(500, 'insert_failed', 'Failed to record confirmation message.');
      }
      return json({ confirmation: saved });
    }

    throw new HttpError(400, 'unknown_action', `Unsupported action: ${action || '(empty)'}`);
  } catch (err) {
    if (err instanceof HttpError) {
      return json({ error: err.code, message: err.message }, err.status);
    }
    console.error('booking-confirmation-staff error:', err instanceof Error ? err.message : err);
    return json({ error: 'internal_error', message: 'An unexpected server error occurred.' }, 500);
  }
});
