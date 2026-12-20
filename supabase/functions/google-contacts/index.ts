// Supabase Edge Function: google-contacts
// Actions (POST JSON):
//   { action: "search", query }       -> Google People API people.searchContacts
//   { action: "sync", customer_id }   -> create/update the customer's Google Contact
//
// Secrets (supabase secrets set ...): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN
// Auto-injected by Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// The refresh token must carry the https://www.googleapis.com/auth/contacts scope.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  appendOriginalNameBackup,
  composeContactName,
  normalizePhoneE164,
  ORIGINAL_NAME_BACKUP_PREFIX,
  parseLegacyContactName,
} from './names.ts';

const PEOPLE_API = 'https://people.googleapis.com/v1';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const RESOURCE_NAME_RE = /^people\/[A-Za-z0-9_-]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

// ---------------------------------------------------------------------------
// Auth: caller must be an authenticated booking_manager or ceo
// ---------------------------------------------------------------------------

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

async function requireOpsUser(req: Request, admin: SupabaseClient): Promise<void> {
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
    .select('role')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profileErr) {
    throw new HttpError(500, 'profile_lookup_failed', 'Unable to verify your role.');
  }
  if (!profile || (profile.role !== 'booking_manager' && profile.role !== 'ceo')) {
    throw new HttpError(403, 'forbidden', 'Operations staff access required.');
  }
}

// ---------------------------------------------------------------------------
// Google OAuth + People API
// ---------------------------------------------------------------------------

let cachedToken: { value: string; expiresAt: number } | null = null;
let searchWarmedUp = false;

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }

  const clientId = Deno.env.get('GOOGLE_CLIENT_ID');
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET');
  const refreshToken = Deno.env.get('GOOGLE_REFRESH_TOKEN');
  if (!clientId || !clientSecret || !refreshToken) {
    throw new HttpError(500, 'google_not_configured', 'Google Contacts is not configured.');
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    // Body is intentionally not logged/returned: it may echo credential details.
    throw new HttpError(502, 'google_auth_failed', 'Google authorization failed. The refresh token may be expired or revoked.');
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new HttpError(502, 'google_auth_failed', 'Google did not return an access token.');
  }

  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return cachedToken.value;
}

async function googleFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  return await fetch(`${PEOPLE_API}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
}

async function ensureOk(res: Response, what: string): Promise<void> {
  if (res.ok) return;
  if (res.status === 401 || res.status === 403) {
    cachedToken = null;
    throw new HttpError(502, 'google_forbidden', `Google rejected ${what} (check the contacts scope).`);
  }
  throw new HttpError(502, 'google_error', `Google ${what} failed (HTTP ${res.status}).`);
}

interface GooglePerson {
  resourceName?: string;
  etag?: string;
  names?: Array<{ displayName?: string }>;
  phoneNumbers?: Array<{ value?: string; canonicalForm?: string }>;
  biographies?: Array<{ value?: string; contentType?: string }>;
}

interface FoundContact {
  resourceName: string;
  displayName: string;
  phone: string | null;
  phones: string[];
}

function toFoundContact(person: GooglePerson): FoundContact | null {
  if (!person.resourceName || !RESOURCE_NAME_RE.test(person.resourceName)) return null;
  const phones = (person.phoneNumbers ?? [])
    .map((p) => normalizePhoneE164(p.canonicalForm || p.value || ''))
    .filter(Boolean);
  return {
    resourceName: person.resourceName,
    displayName: person.names?.[0]?.displayName?.trim() || '(No name)',
    phone: phones[0] ?? null,
    phones,
  };
}

async function searchContacts(query: string): Promise<FoundContact[]> {
  const runSearch = async (q: string): Promise<GooglePerson[]> => {
    const params = new URLSearchParams({
      query: q,
      readMask: 'names,phoneNumbers',
      pageSize: '10',
    });
    const res = await googleFetch(`/people:searchContacts?${params}`);
    await ensureOk(res, 'contact search');
    const data = (await res.json()) as { results?: Array<{ person?: GooglePerson }> };
    return (data.results ?? []).map((r) => r.person).filter((p): p is GooglePerson => !!p);
  };

  // Google requires an empty warm-up query before the first search to refresh its cache.
  if (!searchWarmedUp) {
    await runSearch('');
    searchWarmedUp = true;
  }

  const people = await runSearch(query);
  return people.map(toFoundContact).filter((c): c is FoundContact => c !== null);
}

/** Phone lookup: Google matches stored numbers loosely, so filter by normalized equality. */
async function findContactByPhone(e164: string): Promise<FoundContact | null> {
  const digits = e164.replace(/\D/g, '');
  const queries = Array.from(new Set([e164, digits.slice(-9)])).filter((q) => q.length >= 7);

  for (const q of queries) {
    const contacts = await searchContacts(q);
    const hit = contacts.find((c) => c.phones.includes(e164));
    if (hit) return hit;
  }
  return null;
}

async function getContact(resourceName: string): Promise<GooglePerson | null> {
  const res = await googleFetch(`/${resourceName}?personFields=names,biographies,metadata`);
  if (res.status === 404) return null;
  await ensureOk(res, 'contact lookup');
  return (await res.json()) as GooglePerson;
}

async function updateContact(
  person: GooglePerson,
  resourceName: string,
  displayName: string,
  originalNameToBackup: string | null
): Promise<'ok' | 'not_found'> {
  if (!person.etag) {
    throw new HttpError(502, 'google_error', 'Google contact has no etag.');
  }

  const note = appendOriginalNameBackup(
    person.biographies?.[0]?.value,
    originalNameToBackup
  );

  // names[] is replaced wholesale so a stale familyName cannot change the final display name.
  // biographies is only updated once when backing up the pre-app original name (preserving existing notes).
  const updateFields = note.changed ? 'names,biographies' : 'names';
  const body: Record<string, unknown> = {
    etag: person.etag,
    names: [{ givenName: displayName }],
  };
  if (note.changed) {
    body.biographies = [{ value: note.value, contentType: 'TEXT_PLAIN' }];
  }

  const updRes = await googleFetch(
    `/${resourceName}:updateContact?updatePersonFields=${updateFields}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    }
  );
  if (updRes.status === 404) return 'not_found';
  await ensureOk(updRes, 'contact update');
  return 'ok';
}

async function createContact(displayName: string, e164: string): Promise<string> {
  const res = await googleFetch('/people:createContact?personFields=names,phoneNumbers', {
    method: 'POST',
    body: JSON.stringify({
      names: [{ givenName: displayName }],
      phoneNumbers: [{ value: e164, type: 'mobile' }],
    }),
  });
  await ensureOk(res, 'contact creation');
  const person = (await res.json()) as GooglePerson;
  if (!person.resourceName || !RESOURCE_NAME_RE.test(person.resourceName)) {
    throw new HttpError(502, 'google_error', 'Google did not return a contact id.');
  }
  return person.resourceName;
}

async function deleteContact(resourceName: string): Promise<void> {
  try {
    await googleFetch(`/${resourceName}:deleteContact`, { method: 'DELETE' });
  } catch {
    // best effort cleanup
  }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function handleSearch(body: Record<string, unknown>): Promise<Response> {
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  if (query.length < 2 || query.length > 100) {
    throw new HttpError(400, 'bad_request', 'Query must be 2–100 characters.');
  }

  const contacts = await searchContacts(query);
  return json({
    contacts: contacts.map((c) => ({
      resourceName: c.resourceName,
      displayName: c.displayName,
      phone: c.phone,
    })),
  });
}

interface LegacyHistoryState {
  legacyGoogleContactName: string | null;
  legacyPropertyCodes: string;
  legacyCheckInDates: string;
  legacySnapshotCaptured: boolean;
}

/**
 * Captures a one-time snapshot of an existing pre-app Google Contact's name & parsed codes/dates
 * before the app ever overwrites it (covers manual phone entry when staff didn't pick from search).
 */
async function ensureLegacySnapshot(
  admin: SupabaseClient,
  customerId: string,
  state: LegacyHistoryState,
  person: GooglePerson,
  allPropertyCodes: string[]
): Promise<LegacyHistoryState> {
  if (state.legacySnapshotCaptured) return state;

  const existingBio = person.biographies?.[0]?.value ?? '';
  const alreadyBackedUp = existingBio.includes(ORIGINAL_NAME_BACKUP_PREFIX);
  const rawName = person.names?.[0]?.displayName?.trim() || '';

  let next: LegacyHistoryState;
  if (alreadyBackedUp || !rawName || rawName === '(No name)') {
    // Contact was already managed by Farmstay Ops (or had no name); do not re-parse.
    next = { ...state, legacySnapshotCaptured: true };
  } else {
    const parsed = parseLegacyContactName(rawName, allPropertyCodes);
    next = {
      legacyGoogleContactName: state.legacyGoogleContactName ?? rawName,
      legacyPropertyCodes:
        state.legacyPropertyCodes || parsed.propertyCodes.join(' '),
      legacyCheckInDates:
        state.legacyCheckInDates || parsed.checkInDates.join(' '),
      legacySnapshotCaptured: true,
    };
  }

  await admin
    .from('customers')
    .update({
      legacy_google_contact_name: next.legacyGoogleContactName,
      legacy_property_codes: next.legacyPropertyCodes,
      legacy_check_in_dates: next.legacyCheckInDates,
      legacy_snapshot_captured: true,
    })
    .eq('id', customerId)
    .eq('legacy_snapshot_captured', false);

  return next;
}

async function handleSync(admin: SupabaseClient, body: Record<string, unknown>): Promise<Response> {
  const customerId = typeof body.customer_id === 'string' ? body.customer_id : '';
  if (!UUID_RE.test(customerId)) {
    throw new HttpError(400, 'bad_request', 'customer_id must be a valid UUID.');
  }

  const { data: customer, error: customerErr } = await admin
    .from('customers')
    .select(
      'id, guest_name, phone, company_name, google_contact_resource_name, legacy_google_contact_name, legacy_property_codes, legacy_check_in_dates, legacy_snapshot_captured'
    )
    .eq('id', customerId)
    .maybeSingle();
  if (customerErr) throw new HttpError(500, 'db_error', 'Failed to load customer.');
  if (!customer) throw new HttpError(404, 'not_found', 'Customer not found.');

  // Newest app bookings first; pre-app legacy history is appended at the end.
  const { data: bookingRows, error: bookingsErr } = await admin
    .from('bookings')
    .select('check_in_date, property_id, created_at')
    .eq('customer_id', customerId)
    .neq('status', 'cancelled')
    .order('check_in_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (bookingsErr) throw new HttpError(500, 'db_error', 'Failed to load bookings.');

  const { data: allProperties, error: propErr } = await admin
    .from('properties')
    .select('id, property_code');
  if (propErr) throw new HttpError(500, 'db_error', 'Failed to load property codes.');

  const codeByProperty = new Map<string, string>();
  const allPropertyCodes: string[] = [];
  for (const row of allProperties ?? []) {
    const cleanCode = ((row.property_code as string | null) ?? '').trim().toUpperCase();
    codeByProperty.set(row.id as string, cleanCode);
    if (cleanCode) allPropertyCodes.push(cleanCode);
  }

  const mappedBookings = (bookingRows ?? []).map((b) => ({
    checkInDate: b.check_in_date as string,
    propertyCode: codeByProperty.get(b.property_id as string) ?? '',
  }));

  let legacyState: LegacyHistoryState = {
    legacyGoogleContactName:
      (customer.legacy_google_contact_name as string | null) ?? null,
    legacyPropertyCodes: (customer.legacy_property_codes as string | null) ?? '',
    legacyCheckInDates: (customer.legacy_check_in_dates as string | null) ?? '',
    legacySnapshotCaptured: Boolean(customer.legacy_snapshot_captured),
  };

  const buildDisplayName = (legacy: LegacyHistoryState) =>
    composeContactName({
      guestName: customer.guest_name as string,
      companyName: (customer.company_name as string | null) ?? null,
      bookings: mappedBookings,
      legacyPropertyCodes: legacy.legacyPropertyCodes,
      legacyCheckInDates: legacy.legacyCheckInDates,
    });

  const e164 = normalizePhoneE164(customer.phone as string);
  let resourceName = (customer.google_contact_resource_name as string | null) ?? null;

  // 1. Already linked: capture snapshot if not done yet, then refresh name + backup note.
  if (resourceName) {
    if (!RESOURCE_NAME_RE.test(resourceName)) {
      resourceName = null;
    } else {
      const person = await getContact(resourceName);
      if (person) {
        legacyState = await ensureLegacySnapshot(
          admin,
          customerId,
          legacyState,
          person,
          allPropertyCodes
        );
        const displayName = buildDisplayName(legacyState);
        const result = await updateContact(
          person,
          resourceName,
          displayName,
          legacyState.legacyGoogleContactName
        );
        if (result === 'ok') {
          return json({ ok: true, action: 'updated', resourceName, displayName });
        }
      }
      await admin
        .from('customers')
        .update({ google_contact_resource_name: null })
        .eq('id', customerId);
      resourceName = null;
    }
  }

  // 2. Not linked: avoid duplicates by searching normalized phone first.
  let action: 'linked' | 'created' = 'linked';
  const existing = e164 ? await findContactByPhone(e164) : null;
  let newResource: string;
  let createdHere = false;
  let finalDisplayName = buildDisplayName(legacyState);

  if (existing) {
    const person = await getContact(existing.resourceName);
    if (person) {
      legacyState = await ensureLegacySnapshot(
        admin,
        customerId,
        legacyState,
        person,
        allPropertyCodes
      );
      finalDisplayName = buildDisplayName(legacyState);
      const result = await updateContact(
        person,
        existing.resourceName,
        finalDisplayName,
        legacyState.legacyGoogleContactName
      );
      if (result === 'not_found') {
        newResource = await createContact(finalDisplayName, e164);
        createdHere = true;
        action = 'created';
      } else {
        newResource = existing.resourceName;
      }
    } else {
      newResource = await createContact(finalDisplayName, e164);
      createdHere = true;
      action = 'created';
    }
  } else {
    if (!e164) throw new HttpError(422, 'invalid_phone', 'Customer has no valid phone number.');
    newResource = await createContact(finalDisplayName, e164);
    createdHere = true;
    action = 'created';
  }

  // 3. Persist the link only if nobody linked meanwhile (guards against racing syncs).
  const { data: saved, error: saveErr } = await admin
    .from('customers')
    .update({
      google_contact_resource_name: newResource,
      legacy_snapshot_captured: true,
    })
    .eq('id', customerId)
    .is('google_contact_resource_name', null)
    .select('id');
  if (saveErr) {
    if (createdHere) await deleteContact(newResource);
    throw new HttpError(500, 'db_error', 'Failed to save the Google contact link.');
  }

  if (!saved || saved.length === 0) {
    // Lost the race: keep the winner's contact, drop ours if we created a new one.
    if (createdHere) await deleteContact(newResource);
    const { data: winner } = await admin
      .from('customers')
      .select('google_contact_resource_name')
      .eq('id', customerId)
      .maybeSingle();
    const winnerResource = (winner?.google_contact_resource_name as string | null) ?? newResource;
    if (winnerResource !== newResource && RESOURCE_NAME_RE.test(winnerResource)) {
      const winnerPerson = await getContact(winnerResource);
      if (winnerPerson) {
        await updateContact(
          winnerPerson,
          winnerResource,
          finalDisplayName,
          legacyState.legacyGoogleContactName
        );
      }
    }
    return json({
      ok: true,
      action: 'updated',
      resourceName: winnerResource,
      displayName: finalDisplayName,
    });
  }

  return json({
    ok: true,
    action,
    resourceName: newResource,
    displayName: finalDisplayName,
  });
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'method_not_allowed', message: 'Use POST.' }, 405);
  }

  try {
    const admin = adminClient();
    await requireOpsUser(req, admin);

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      throw new HttpError(400, 'bad_request', 'Body must be valid JSON.');
    }

    switch (body.action) {
      case 'search':
        return await handleSearch(body);
      case 'sync':
        return await handleSync(admin, body);
      default:
        throw new HttpError(400, 'bad_request', 'Unknown action.');
    }
  } catch (err) {
    if (err instanceof HttpError) {
      return json({ error: err.code, message: err.message }, err.status);
    }
    console.error('google-contacts unexpected error:', err instanceof Error ? err.message : 'unknown');
    return json({ error: 'internal_error', message: 'Unexpected server error.' }, 500);
  }
});
