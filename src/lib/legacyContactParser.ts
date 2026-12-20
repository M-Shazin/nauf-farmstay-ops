/**
 * Client-side mirror of parseLegacyContactName in supabase/functions/google-contacts/names.ts.
 * Keep the two implementations in sync (Edge Functions cannot import from src/).
 */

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

export interface ParsedLegacyContact {
  propertyCodes: string[];
  checkInDates: string[];
  guestName: string;
  matched: boolean;
}

function formatMonthDay(monthName: string, dayNum: number): string | null {
  if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) return null;
  return `${monthName}${String(dayNum).padStart(2, '0')}`;
}

function stripPunct(token: string): string {
  return token.replace(/^[,;/()\-]+|[,;/()\-]+$/g, '');
}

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

    if (knownSet.has(upper) && (isAllUpper || upper.length > 1 || hasRPrefix)) {
      propertyCodes.push(upper);
      consumed.add(idx);
      return true;
    }

    if (hasRPrefix && /^[A-Z]{1,4}\d{1,2}$/.test(upper)) {
      propertyCodes.push(upper);
      consumed.add(idx);
      return true;
    }

    if (allowJoinedSplit && isAllUpper && /^[A-Z]$/.test(upper)) {
      propertyCodes.push(upper);
      consumed.add(idx);
      return true;
    }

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

    for (let i = startIdx; i < firstDateStart; i++) {
      if (!consumed.has(i)) {
        tryExtractCodeToken(i, hasRPrefix);
      }
    }

    for (let i = firstDateStart; i < lastDateEnd; i++) {
      if (!consumed.has(i)) {
        tryExtractCodeToken(i, false);
      }
    }
  } else if (hasRPrefix) {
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
 * Returns only the guest's name for UI display, stripping any legacy contact
 * prefix (e.g. "R A Apr7 Sandeep Pillai" -> "Sandeep Pillai") if present.
 */
export function getDisplayGuestName(
  rawName: string | null | undefined,
  knownPropertyCodes: string[] = []
): string {
  const trimmed = (rawName ?? '').trim();
  if (!trimmed) return 'Unknown Guest';
  const parsed = parseLegacyContactName(trimmed, knownPropertyCodes);
  return parsed.matched && parsed.guestName ? parsed.guestName : trimmed;
}
