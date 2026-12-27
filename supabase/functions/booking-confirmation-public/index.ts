// Supabase Edge Function: booking-confirmation-public
// Public, single-use token-gated endpoint for guests on confirm-app/.
// GET  ?token=<raw_token>  -> returns safe booking summary + active terms template
// POST JSON                -> validates & stores ID photos + signature PNG, consumes token,
//                             notifies ALL operations staff (ops_notifications + Web Push)

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const ID_BUCKET = 'guest-id-documents';
const SIG_BUCKET = 'booking-signatures';
const MAX_ID_BYTES = 10 * 1024 * 1024;
const MAX_SIG_BYTES = 2 * 1024 * 1024;

const ALLOWED_ID_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

const ALLOWED_SIG_MIMES: Record<string, string> = {
  'image/png': 'png',
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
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
    throw new HttpError(400, 'invalid_image', `${fieldLabel} must be a valid image.`);
  }

  const mime = match[1].toLowerCase();
  const ext = allowedMimes[mime];
  if (!ext) {
    throw new HttpError(400, 'unsupported_mime', `${fieldLabel} format is not supported.`);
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
      `${fieldLabel} exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit.`
    );
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, mime, ext };
}

interface RawBookingPayload {
  id: string;
  booking_code: string;
  property_id: string | null;
  check_in_date: string;
  check_in_time: string | null;
  num_days: number | string;
  check_out_date: string;
  check_out_time: string | null;
  num_persons: number;
  customer_amount: number | string;
  final_amount_medium: string;
  security_deposit: number | string | null;
  status: string;
  property: { id: string; name: string } | Array<{ id: string; name: string }> | null;
  customer:
    | { guest_name: string; phone: string }
    | Array<{ guest_name: string; phone: string }>
    | null;
  payments: Array<{ amount: number | string; payment_type: string }> | null;
}

interface RawConfirmationLookup {
  id: string;
  booking_id: string;
  status: string;
  token_purpose: 'full_confirmation' | 'id_reupload';
  token_expires_at: string | null;
  reupload_reason: string | null;
  signed_at: string | null;
  signer_full_name: string | null;
  guest_nationality: string | null;
  adults_count: number | null;
  children_count: number | null;
  guest_requests: string | null;
  id_front_path: string | null;
  id_back_path: string | null;
  booking: RawBookingPayload | RawBookingPayload[] | null;
}

async function lookupTokenRecord(
  admin: SupabaseClient,
  rawToken: string
): Promise<{
  conf: RawConfirmationLookup;
  booking: RawBookingPayload;
  propertyName: string;
  guestName: string;
  guestPhone: string;
  advancePaid: number;
  pendingBalance: number;
}> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16 || trimmed.length > 128) {
    throw new HttpError(404, 'invalid_token', 'This confirmation link is invalid or has already been used.');
  }

  const tokenHash = await sha256Hex(trimmed);

  const { data, error } = await admin
    .from('booking_confirmations')
    .select(
      `
      id,
      booking_id,
      status,
      token_purpose,
      token_expires_at,
      reupload_reason,
      signed_at,
      signer_full_name,
      guest_nationality,
      adults_count,
      children_count,
      guest_requests,
      id_front_path,
      id_back_path,
      booking:bookings (
        id,
        booking_code,
        property_id,
        check_in_date,
        check_in_time,
        num_days,
        check_out_date,
        check_out_time,
        num_persons,
        customer_amount,
        final_amount_medium,
        security_deposit,
        status,
        property:properties (
          id,
          name
        ),
        customer:customers (
          guest_name,
          phone
        ),
        payments (
          amount,
          payment_type
        )
      )
    `
    )
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (error || !data) {
    throw new HttpError(
      404,
      'invalid_token',
      'This confirmation link is invalid or has already been completed.'
    );
  }

  const conf = data as unknown as RawConfirmationLookup;
  const booking = unwrapSingle(conf.booking);
  if (!booking) {
    throw new HttpError(404, 'booking_not_found', 'Booking associated with this link was not found.');
  }
  if (booking.status === 'cancelled') {
    throw new HttpError(410, 'booking_cancelled', 'This booking has been cancelled.');
  }
  if (conf.token_expires_at && new Date(conf.token_expires_at).getTime() <= Date.now()) {
    throw new HttpError(
      410,
      'token_expired',
      'This confirmation link has expired. Please ask our team for a fresh link.'
    );
  }

  const property = unwrapSingle(booking.property);
  const customer = unwrapSingle(booking.customer);
  const netPaid = round2(
    (booking.payments ?? []).reduce((acc, p) => acc + (Number(p.amount) || 0), 0)
  );
  const customerAmount = round2(Number(booking.customer_amount) || 0);
  const advancePaid = Math.max(0, netPaid);
  const pendingBalance = Math.max(0, round2(customerAmount - netPaid));

  return {
    conf,
    booking,
    propertyName: property?.name ?? 'Nauf Farmstay',
    guestName: customer?.guest_name ?? 'Guest',
    guestPhone: customer?.phone ?? '',
    advancePaid,
    pendingBalance,
  };
}

async function fetchActiveTerms(admin: SupabaseClient): Promise<{
  version: number;
  title: string;
  clauses: Array<{ number: number; text: string }>;
}> {
  const { data, error } = await admin
    .from('booking_terms_templates')
    .select('version, title, clauses')
    .eq('is_active', true)
    .maybeSingle();

  if (error || !data) {
    throw new HttpError(500, 'terms_missing', 'Booking terms are not configured.');
  }

  return {
    version: Number(data.version) || 1,
    title: data.title || 'Terms and Undertakings',
    clauses: Array.isArray(data.clauses)
      ? (data.clauses as Array<{ number: number; text: string }>)
      : [],
  };
}

function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

async function notifyAllStaff(
  admin: SupabaseClient,
  params: {
    bookingId: string;
    bookingCode: string;
    propertyName: string;
    guestName: string;
    checkInDate: string;
    purpose: 'full_confirmation' | 'id_reupload';
    idCheckWarning: boolean;
  }
): Promise<void> {
  const { data: profiles, error: profilesErr } = await admin
    .from('profiles')
    .select('id')
    .in('role', ['booking_manager', 'ceo']);

  if (profilesErr || !profiles || profiles.length === 0) {
    return;
  }

  const isReupload = params.purpose === 'id_reupload';
  const title = isReupload
    ? `New ID Uploaded · #${params.bookingCode}`
    : `Entry Form & ID Received · #${params.bookingCode}`;

  const warningSuffix = params.idCheckWarning ? ' (Please verify ID clarity.)' : '';
  const body = isReupload
    ? `${params.guestName} uploaded a new ID for ${params.propertyName} (${formatShortDate(params.checkInDate)}). Open to review & confirm.${warningSuffix}`
    : `${params.guestName} signed the entry form & uploaded ID for ${params.propertyName} (${formatShortDate(params.checkInDate)}). Open to review & send confirmation.${warningSuffix}`;

  const rows = profiles.map((p) => ({
    recipient_id: p.id,
    booking_id: params.bookingId,
    type: isReupload ? 'guest_id_reuploaded' : 'guest_form_submitted',
    title,
    body,
    metadata: {
      booking_code: params.bookingCode,
      property_name: params.propertyName,
      guest_name: params.guestName,
      id_check_warning: params.idCheckWarning,
    },
  }));

  const { error: insertErr } = await admin.from('ops_notifications').insert(rows);
  if (insertErr) {
    console.warn('ops_notifications insert warning:', insertErr.message);
  }

  const vapidPublic = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim();
  const vapidPrivate = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim();
  const vapidSubject =
    (Deno.env.get('VAPID_SUBJECT') ?? '').trim() || 'mailto:ops@naufresorts.com';

  if (!vapidPublic || !vapidPrivate) {
    return;
  }

  try {
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
    const recipientIds = profiles.map((p) => p.id);
    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .in('user_id', recipientIds);

    if (!subs || subs.length === 0) return;

    const payload = JSON.stringify({
      title,
      body,
      bookingId: params.bookingId,
      url: `/?openBooking=${encodeURIComponent(params.bookingId)}`,
    });

    const staleIds: string[] = [];
    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload
          );
        } catch (err: unknown) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(sub.id);
          }
        }
      })
    );

    if (staleIds.length > 0) {
      await admin.from('push_subscriptions').delete().in('id', staleIds);
    }
  } catch (pushErr) {
    console.warn('Web push warning:', pushErr instanceof Error ? pushErr.message : pushErr);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    const admin = adminClient();

    if (req.method === 'GET') {
      const url = new URL(req.url);
      const token = url.searchParams.get('token') ?? '';
      const resolved = await lookupTokenRecord(admin, token);
      const terms = await fetchActiveTerms(admin);

      return json({
        purpose: resolved.conf.token_purpose,
        reupload_reason: resolved.conf.reupload_reason,
        booking: {
          booking_code: resolved.booking.booking_code,
          property_name: resolved.propertyName,
          check_in_date: resolved.booking.check_in_date,
          check_in_time: resolved.booking.check_in_time ?? '14:00:00',
          check_out_date: resolved.booking.check_out_date,
          check_out_time: resolved.booking.check_out_time ?? '12:00:00',
          num_days: Number(resolved.booking.num_days) || 1,
          num_persons: Number(resolved.booking.num_persons) || 1,
          customer_amount: round2(Number(resolved.booking.customer_amount) || 0),
          advance_paid: resolved.advancePaid,
          pending_balance: resolved.pendingBalance,
          final_amount_medium: resolved.booking.final_amount_medium,
          security_deposit: round2(Number(resolved.booking.security_deposit ?? 500)),
          guest_name: resolved.guestName,
          guest_phone: resolved.guestPhone,
        },
        terms,
        existing_guest_details: resolved.conf.signed_at
          ? {
              signer_full_name: resolved.conf.signer_full_name,
              guest_nationality: resolved.conf.guest_nationality,
              adults_count: resolved.conf.adults_count,
              children_count: resolved.conf.children_count,
              guest_requests: resolved.conf.guest_requests,
              signed_at: resolved.conf.signed_at,
            }
          : null,
      });
    }

    if (req.method === 'POST') {
      let body: Record<string, unknown>;
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        throw new HttpError(400, 'invalid_json', 'Request body must be valid JSON.');
      }

      const rawToken = typeof body.token === 'string' ? body.token : '';
      const resolved = await lookupTokenRecord(admin, rawToken);
      const purpose = resolved.conf.token_purpose;

      const docType =
        body.id_document_type === 'passport'
          ? 'passport'
          : body.id_document_type === 'emirates_id'
            ? 'emirates_id'
            : null;
      if (!docType) {
        throw new HttpError(400, 'invalid_document_type', 'Choose Emirates ID or Passport.');
      }

      const frontDataUrl = typeof body.front_data_url === 'string' ? body.front_data_url : '';
      const backDataUrl = typeof body.back_data_url === 'string' ? body.back_data_url : '';
      if (!frontDataUrl) {
        throw new HttpError(400, 'missing_front', 'Please upload the front photo of your ID.');
      }
      if (docType === 'emirates_id' && !backDataUrl) {
        throw new HttpError(400, 'missing_back', 'Please upload the back photo of your Emirates ID.');
      }

      const front = parseDataUrl(frontDataUrl, ALLOWED_ID_MIMES, MAX_ID_BYTES, 'ID front photo');
      const back =
        docType === 'emirates_id'
          ? parseDataUrl(backDataUrl, ALLOWED_ID_MIMES, MAX_ID_BYTES, 'ID back photo')
          : null;

      let signerFullName = resolved.conf.signer_full_name ?? resolved.guestName;
      let guestNationality = resolved.conf.guest_nationality ?? null;
      let adultsCount = resolved.conf.adults_count;
      let childrenCount = resolved.conf.children_count;
      let guestRequests = resolved.conf.guest_requests;
      let signatureParsed: { bytes: Uint8Array; mime: string; ext: string } | null = null;
      let activeTerms: Awaited<ReturnType<typeof fetchActiveTerms>> | null = null;

      if (purpose === 'full_confirmation') {
        signerFullName =
          typeof body.signer_full_name === 'string' ? body.signer_full_name.trim().slice(0, 160) : '';
        guestNationality =
          typeof body.guest_nationality === 'string'
            ? body.guest_nationality.trim().slice(0, 100)
            : '';
        const parsedAdults = Number(body.adults_count);
        const parsedChildren = Number(body.children_count ?? 0);
        guestRequests =
          typeof body.guest_requests === 'string'
            ? body.guest_requests.trim().slice(0, 1000) || null
            : null;

        if (!signerFullName) {
          throw new HttpError(400, 'missing_name', 'Please enter your full name.');
        }
        if (!guestNationality) {
          throw new HttpError(400, 'missing_nationality', 'Please enter your nationality.');
        }
        if (!Number.isInteger(parsedAdults) || parsedAdults < 1 || parsedAdults > 500) {
          throw new HttpError(400, 'invalid_adults', 'Enter at least 1 adult guest.');
        }
        if (!Number.isInteger(parsedChildren) || parsedChildren < 0 || parsedChildren > 500) {
          throw new HttpError(400, 'invalid_children', 'Enter a valid number of children (0 or more).');
        }
        if (body.agreed_to_terms !== true) {
          throw new HttpError(400, 'terms_not_agreed', 'Please agree to the Terms and Undertakings.');
        }

        const sigDataUrl =
          typeof body.signature_data_url === 'string' ? body.signature_data_url : '';
        if (!sigDataUrl) {
          throw new HttpError(400, 'missing_signature', 'Please draw your signature.');
        }

        signatureParsed = parseDataUrl(
          sigDataUrl,
          ALLOWED_SIG_MIMES,
          MAX_SIG_BYTES,
          'Signature'
        );
        adultsCount = parsedAdults;
        childrenCount = parsedChildren;
        activeTerms = await fetchActiveTerms(admin);
      }

      const idCheckWarning = Boolean(body.id_check_warning);
      const idCheckNote =
        typeof body.id_check_note === 'string'
          ? body.id_check_note.trim().slice(0, 300) || null
          : null;

      const stamp = crypto.randomUUID();
      const bookingId = resolved.booking.id;
      const frontPath = `${bookingId}/${stamp}-front.${front.ext}`;
      const backPath = back ? `${bookingId}/${stamp}-back.${back.ext}` : null;
      const signaturePath = signatureParsed ? `${bookingId}/${stamp}-sig.png` : null;

      const uploadedIdPaths: string[] = [];

      const { error: frontErr } = await admin.storage
        .from(ID_BUCKET)
        .upload(frontPath, front.bytes, { contentType: front.mime, upsert: false });
      if (frontErr) {
        throw new HttpError(500, 'upload_failed', 'Could not upload ID photo. Please try again.');
      }
      uploadedIdPaths.push(frontPath);

      if (back && backPath) {
        const { error: backErr } = await admin.storage
          .from(ID_BUCKET)
          .upload(backPath, back.bytes, { contentType: back.mime, upsert: false });
        if (backErr) {
          await admin.storage.from(ID_BUCKET).remove(uploadedIdPaths);
          throw new HttpError(500, 'upload_failed', 'Could not upload Emirates ID back photo.');
        }
        uploadedIdPaths.push(backPath);
      }

      if (signatureParsed && signaturePath) {
        const { error: sigErr } = await admin.storage
          .from(SIG_BUCKET)
          .upload(signaturePath, signatureParsed.bytes, {
            contentType: signatureParsed.mime,
            upsert: false,
          });
        if (sigErr) {
          await admin.storage.from(ID_BUCKET).remove(uploadedIdPaths);
          throw new HttpError(500, 'upload_failed', 'Could not save your signature.');
        }
      }

      const nowIso = new Date().toISOString();
      const rawIp =
        req.headers.get('cf-connecting-ip') ??
        req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
        null;
      const userAgent = (req.headers.get('user-agent') ?? '').slice(0, 400) || null;

      const updatePayload: Record<string, unknown> = {
        status: 'received',
        token_hash: null,
        token_expires_at: null,
        reupload_reason: null,
        id_document_type: docType,
        id_front_path: frontPath,
        id_back_path: backPath,
        id_uploaded_by: 'guest',
        id_uploaded_by_user_id: null,
        id_uploaded_at: nowIso,
        id_check_warning: idCheckWarning,
        id_check_note: idCheckWarning ? idCheckNote : null,
        id_deleted_at: null,
        id_deletion_reason: null,
      };

      if (purpose === 'full_confirmation' && activeTerms && signaturePath) {
        updatePayload.signed_at = nowIso;
        updatePayload.signer_full_name = signerFullName;
        updatePayload.guest_nationality = guestNationality;
        updatePayload.adults_count = adultsCount;
        updatePayload.children_count = childrenCount;
        updatePayload.guest_requests = guestRequests;
        updatePayload.signature_path = signaturePath;
        updatePayload.terms_version = activeTerms.version;
        updatePayload.terms_snapshot = {
          title: activeTerms.title,
          clauses: activeTerms.clauses,
        };
        updatePayload.booking_snapshot = {
          booking_code: resolved.booking.booking_code,
          property_id: resolved.booking.property_id,
          property_name: resolved.propertyName,
          check_in_date: resolved.booking.check_in_date,
          check_in_time: resolved.booking.check_in_time ?? '14:00:00',
          check_out_date: resolved.booking.check_out_date,
          check_out_time: resolved.booking.check_out_time ?? '12:00:00',
          num_days: Number(resolved.booking.num_days) || 1,
          num_persons: Number(resolved.booking.num_persons) || 1,
          customer_amount: round2(Number(resolved.booking.customer_amount) || 0),
          advance_paid: resolved.advancePaid,
          pending_balance: resolved.pendingBalance,
          final_amount_medium: resolved.booking.final_amount_medium,
          security_deposit: round2(Number(resolved.booking.security_deposit ?? 500)),
          guest_name: resolved.guestName,
          guest_phone: resolved.guestPhone,
        };
        updatePayload.signer_ip = rawIp;
        updatePayload.signer_user_agent = userAgent;
      }

      const tokenHash = await sha256Hex(rawToken.trim());
      const { data: updated, error: updateErr } = await admin
        .from('booking_confirmations')
        .update(updatePayload)
        .eq('id', resolved.conf.id)
        .eq('token_hash', tokenHash)
        .select('id, signed_at')
        .maybeSingle();

      if (updateErr || !updated) {
        await admin.storage.from(ID_BUCKET).remove(uploadedIdPaths);
        if (signaturePath) {
          await admin.storage.from(SIG_BUCKET).remove([signaturePath]);
        }
        throw new HttpError(
          409,
          'already_submitted',
          'This confirmation link has already been submitted.'
        );
      }

      const oldIds = [resolved.conf.id_front_path, resolved.conf.id_back_path].filter(
        (p): p is string => Boolean(p && p.trim())
      );
      if (oldIds.length > 0) {
        await admin.storage.from(ID_BUCKET).remove(oldIds);
      }

      await notifyAllStaff(admin, {
        bookingId,
        bookingCode: resolved.booking.booking_code,
        propertyName: resolved.propertyName,
        guestName: signerFullName || resolved.guestName,
        checkInDate: resolved.booking.check_in_date,
        purpose,
        idCheckWarning,
      });

      return json({
        ok: true,
        purpose,
        booking_code: resolved.booking.booking_code,
        property_name: resolved.propertyName,
        signed_at: updated.signed_at ?? nowIso,
      });
    }

    return json({ error: 'method_not_allowed', message: 'Use GET or POST.' }, 405);
  } catch (err) {
    if (err instanceof HttpError) {
      return json({ error: err.code, message: err.message }, err.status);
    }
    console.error('booking-confirmation-public error:', err instanceof Error ? err.message : err);
    return json({ error: 'internal_error', message: 'Unable to process your request.' }, 500);
  }
});
