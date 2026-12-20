// Pure helpers for the google-contacts Edge Function (no Deno APIs, unit-testable in Node).
// Note: parseLegacyContactName is mirrored in src/lib/legacyContactParser.ts and
// normalizePhoneE164 is mirrored in src/lib/format.ts (Edge code cannot import from src/).

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const MONTH_LOOKUP: Record<string, string> = {
  jan: 'Jan', january: 'Jan',
  feb: 'Feb', february: 'Feb',
  mar: 'Mar', march: 'Mar',
  apr: 'Apr', april: 'Apr',
  may: 'May',
  jun: 'Jun', june: 'Jun',
  jul: 'Jul', july: 'Jul',
  aug: 'Aug', august: 'Aug',
  sep: 'Sep', sept: 'Sep', september: 'Sep',
  oct: 'Oct', october: 'Oct',
  nov: 'Nov', november: 'Nov',
  dec: 'Dec', december: 'Dec',
};

export const ORIGINAL_NAME_BACKUP_PREFIX =
  'Original contact name (before Farmstay Ops): ';

/** '2026-10-05' -> 'Oct05' (locale independent, zero-padded day). */
export function formatMonDD(isoDate: string): string {
  const [, month, day] = isoDate.split('-').map(Number);
  if (!month || !day || month < 1 || month > 12) return '';
  return `${MONTHS[month - 1]}${String(day).padStart(2, '0')}`;
}

function formatMonthDay(monthName: string, dayNum: number): string | null {
  if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) return null;
  return `${monthName}${String(dayNum).padStart(2, '0')}`;
}

export function tokenizeCodes(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .trim()
    .split(/[\s,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

export function tokenizeDates(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .trim()
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface ContactNameBooking {
  checkInDate: string;
  /** properties.property_code (1–4 uppercase letters/digits like C, BWY, MAL1); '' / null when unset */
  propertyCode: string | null;
}

/**
 * R <AppCodes... LegacyCodes...> <AppDates... LegacyDates...> <GuestName> <OptionalCompanyName>
 * - `bookings` must already be non-cancelled and ordered NEWEST-FIRST.
 * - Every property code is separated by a space (e.g. `MAL1 Q C`).
 * - Pre-app legacy codes/dates are appended at the end (oldest last).
 * - Properties without a code are skipped in the code list, while their date is kept.
 */
export function composeContactName(input: {
  guestName: string;
  companyName: string | null;
  bookings: ContactNameBooking[];
  legacyPropertyCodes?: string | null;
  legacyCheckInDates?: string | null;
}): string {
  const appCodes = input.bookings
    .map((b) => (b.propertyCode ?? '').trim().toUpperCase())
    .filter(Boolean);
  const legacyCodes = tokenizeCodes(input.legacyPropertyCodes);

  const appDates = input.bookings
    .map((b) => formatMonDD(b.checkInDate))
    .filter(Boolean);
  const legacyDates = tokenizeDates(input.legacyCheckInDates);

  return [
    'R',
    ...appCodes,
    ...legacyCodes,
    ...appDates,
    ...legacyDates,
    input.guestName.trim(),
    (input.companyName ?? '').trim(),
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ParsedLegacyContact {
  propertyCodes: string[];
  checkInDates: string[];
  guestName: string;
  matched: boolean;
}

function stripPunct(token: string): string {
  return token.replace(/^[,;/()\-]+|[,;/()\-]+$/g, '');
}

/** Try to match a date starting at tokens[i]. Returns { formatted, consumed } or null. */
function matchDateAt(
  tokens: string[],
  i: number
): { formatted: string; consumed: number } | null {
  const cur = stripPunct(tokens[i] ?? '');
  if (!cur) return null;

  // 1. Joined MonDD / MonD (e.g. Oct19, Oct5, Sept19)
  const monDay = cur.match(/^([a-zA-Z]{3,9})(\d{1,2})$/);
  if (monDay) {
    const mon = MONTH_LOOKUP[monDay[1].toLowerCase()];
    const formatted = mon ? formatMonthDay(mon, Number(monDay[2])) : null;
    if (formatted) return { formatted, consumed: 1 };
  }

  // 2. Joined DDMon (e.g. 19Oct, 5Mar)
  const dayMon = cur.match(/^(\d{1,2})([a-zA-Z]{3,9})$/);
  if (dayMon) {
    const mon = MONTH_LOOKUP[dayMon[2].toLowerCase()];
    const formatted = mon ? formatMonthDay(mon, Number(dayMon[1])) : null;
    if (formatted) return { formatted, consumed: 1 };
  }

  // 3. Numeric DD/MM or DD-MM (optional /YYYY)
  const numeric = cur.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?$/);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    if (month >= 1 && month <= 12) {
      const formatted = formatMonthDay(MONTHS[month - 1], day);
      if (formatted) return { formatted, consumed: 1 };
    }
  }

  const next = stripPunct(tokens[i + 1] ?? '');
  if (!next) return null;

  // 4. Two-token Mon DD (e.g. Oct 19, Oct 5)
  const monCur = MONTH_LOOKUP[cur.toLowerCase()];
  if (monCur && /^\d{1,2}$/.test(next)) {
    const formatted = formatMonthDay(monCur, Number(next));
    if (formatted) return { formatted, consumed: 2 };
  }

  // 5. Two-token DD Mon (e.g. 19 Oct, 5 Mar)
  const monNext = MONTH_LOOKUP[next.toLowerCase()];
  if (monNext && /^\d{1,2}$/.test(cur)) {
    const formatted = formatMonthDay(monNext, Number(cur));
    if (formatted) return { formatted, consumed: 2 };
  }

  return null;
}

/**
 * Best-effort parser for pre-app manually named Google Contacts.
 * Uses the live properties.property_code list + flexible date patterns.
 * Never strips non-booking plain names like "Ahmed Broker" or "A Smith".
 */
export function parseLegacyContactName(
  rawName: string,
  knownPropertyCodes: string[]
): ParsedLegacyContact {
  const trimmed = (rawName ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!trimmed || trimmed === '(No name)') {
    return { propertyCodes: [], checkInDates: [], guestName: '', matched: false };
  }

  const knownSet = new Set(
    knownPropertyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)
  );
  const singleLetterSet = new Set(
    Array.from(knownSet).filter((c) => c.length === 1 && /^[A-Z]$/.test(c))
  );

  const tokens = trimmed.split(' ');
  const hasRPrefix = /^r[:\-]?$/i.test(tokens[0] ?? '') && tokens.length > 1;
  const startIdx = hasRPrefix ? 1 : 0;

  // First pass: detect date tokens
  const consumed = new Set<number>();
  if (hasRPrefix) consumed.add(0);

  const dateHits: Array<{ start: number; end: number; formatted: string }> = [];
  for (let i = startIdx; i < tokens.length; ) {
    const hit = matchDateAt(tokens, i);
    if (hit) {
      dateHits.push({ start: i, end: i + hit.consumed, formatted: hit.formatted });
      for (let k = i; k < i + hit.consumed; k++) consumed.add(k);
      i += hit.consumed;
    } else {
      i += 1;
    }
  }

  const propertyCodes: string[] = [];

  const tryExtractCodeToken = (idx: number, allowJoinedSplit: boolean): boolean => {
    const clean = stripPunct(tokens[idx] ?? '');
    if (!clean) return false;
    const upper = clean.toUpperCase();
    if (MONTH_LOOKUP[upper.toLowerCase()]) return false;

    const isAllUpper = clean === upper;

    // Exact match against live properties.property_code (e.g. C, Q, BWY, MAL1, HILL)
    if (knownSet.has(upper) && (isAllUpper || upper.length > 1 || hasRPrefix)) {
      propertyCodes.push(upper);
      consumed.add(idx);
      return true;
    }

    // Legacy alphanumeric code not in current properties (e.g. MAL5) when R-prefixed
    if (hasRPrefix && /^[A-Z]{1,4}\d{1,2}$/.test(upper)) {
      propertyCodes.push(upper);
      consumed.add(idx);
      return true;
    }

    // Legacy retired/unknown single-letter code before the first date when R-prefixed (e.g. R M Apr7 John)
    if (allowJoinedSplit && isAllUpper && /^[A-Z]$/.test(upper)) {
      propertyCodes.push(upper);
      consumed.add(idx);
      return true;
    }

    // Legacy joined single-letter run like CQR or CQ before dates
    if (
      allowJoinedSplit &&
      /^[A-Z]{2,6}$/.test(upper) &&
      (isAllUpper ||
        (upper.length <= 4 &&
          Array.from(upper).every((ch) => singleLetterSet.has(ch))))
    ) {
      propertyCodes.push(...upper.split(''));
      consumed.add(idx);
      return true;
    }

    return false;
  };

  if (dateHits.length > 0) {
    const firstDateStart = dateHits[0].start;
    const lastDateEnd = dateHits[dateHits.length - 1].end;

    // Codes appearing before the first date
    for (let i = startIdx; i < firstDateStart; i++) {
      if (!consumed.has(i)) {
        tryExtractCodeToken(i, hasRPrefix);
      }
    }

    // Interleaved codes sitting directly between dates (e.g. R C Oct19 Q Oct24 Jaffer)
    for (let i = firstDateStart; i < lastDateEnd; i++) {
      if (!consumed.has(i)) {
        tryExtractCodeToken(i, false);
      }
    }
  } else if (hasRPrefix) {
    // No dates, but starts with standalone 'R': only consume leading known codes
    for (let i = startIdx; i < tokens.length; i++) {
      const clean = stripPunct(tokens[i] ?? '');
      const upper = clean.toUpperCase();
      if (knownSet.has(upper) && clean === upper) {
        propertyCodes.push(upper);
        consumed.add(i);
      } else {
        break;
      }
    }
  }

  const checkInDates = dateHits.map((d) => d.formatted);
  const matched = checkInDates.length > 0 || propertyCodes.length > 0;

  if (!matched) {
    return {
      propertyCodes: [],
      checkInDates: [],
      guestName: trimmed,
      matched: false,
    };
  }

  const remaining = tokens
    .filter((_, idx) => !consumed.has(idx))
    .join(' ')
    .replace(/^[\s\-–—·,]+|[\s\-–—·,]+$/g, '')
    .trim();

  return {
    propertyCodes,
    checkInDates,
    guestName: remaining,
    matched: true,
  };
}

/**
 * Idempotently appends a backup line with the pre-app contact name to Google Contacts Notes.
 * Preserves any existing notes and never adds a duplicate backup line.
 */
export function appendOriginalNameBackup(
  existingBio: string | null | undefined,
  originalName: string | null | undefined
): { value: string; changed: boolean } {
  const cleanOriginal = (originalName ?? '').trim();
  const current = (existingBio ?? '').trim();
  if (!cleanOriginal || cleanOriginal === '(No name)') {
    return { value: current, changed: false };
  }
  if (current.includes(ORIGINAL_NAME_BACKUP_PREFIX)) {
    return { value: current, changed: false };
  }
  const line = `${ORIGINAL_NAME_BACKUP_PREFIX}${cleanOriginal}`;
  return {
    value: current ? `${current}\n\n${line}` : line,
    changed: true,
  };
}

/**
 * Mirror of normalizePhoneE164 in src/lib/format.ts (Edge code cannot import from src/).
 * Keep the two implementations in sync.
 */
export function normalizePhoneE164(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  if (trimmed.startsWith('+')) return `+${digits}`;
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;
  if (digits.startsWith('05') && digits.length === 10) return `+971${digits.slice(1)}`;
  if (digits.startsWith('5') && digits.length === 9) return `+971${digits}`;
  return `+${digits}`;
}
