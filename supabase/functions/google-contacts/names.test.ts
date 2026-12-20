// Run: node --experimental-strip-types supabase/functions/google-contacts/names.test.ts
import assert from 'node:assert/strict';
import {
  appendOriginalNameBackup,
  composeContactName,
  formatMonDD,
  normalizePhoneE164,
  parseLegacyContactName,
} from './names.ts';

const KNOWN_CODES = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J',
  'L', 'N', 'O', 'P', 'Q', 'S', 'T', 'U', 'V', 'W',
  'BWY', 'FIG', 'HILL', 'MAL1', 'MAL2', 'MAL3', 'MAL4', 'MNTP', 'MNTV',
];

// 1. Space-separated codes & newest-first ordering (app bookings first, legacy at the end)
assert.equal(
  composeContactName({
    guestName: 'Jaffer',
    companyName: 'Education',
    bookings: [
      { checkInDate: '2026-12-10', propertyCode: 'MAL1' },
      { checkInDate: '2026-11-02', propertyCode: 'Q' },
    ],
    legacyPropertyCodes: 'C',
    legacyCheckInDates: 'Oct19',
  }),
  'R MAL1 Q C Dec10 Nov02 Oct19 Jaffer Education'
);

// 2. Single-letter codes are also space-separated
assert.equal(
  composeContactName({
    guestName: 'Jaffer',
    companyName: 'Education',
    bookings: [
      { checkInDate: '2026-10-24', propertyCode: 'R' },
      { checkInDate: '2026-10-18', propertyCode: 'Q' },
      { checkInDate: '2025-10-19', propertyCode: 'C' },
    ],
  }),
  'R R Q C Oct24 Oct18 Oct19 Jaffer Education'
);

// 3. Alphanumeric codes with spaces & empty company (no trailing space)
assert.equal(
  composeContactName({
    guestName: ' Omar ',
    companyName: '  ',
    bookings: [
      { checkInDate: '2026-03-10', propertyCode: 'mal1' },
      { checkInDate: '2026-03-04', propertyCode: 'Q' },
    ],
  }),
  'R MAL1 Q Mar10 Mar04 Omar'
);

// 4. Missing code skips only the code, keeps the date
assert.equal(
  composeContactName({
    guestName: 'Ali',
    companyName: null,
    bookings: [
      { checkInDate: '2026-02-10', propertyCode: 'Q' },
      { checkInDate: '2026-01-05', propertyCode: '' },
    ],
  }),
  'R Q Feb10 Jan05 Ali'
);

// 5. All app bookings cancelled, but legacy history remains preserved
assert.equal(
  composeContactName({
    guestName: 'Jaffer',
    companyName: 'Education',
    bookings: [],
    legacyPropertyCodes: 'C Q',
    legacyCheckInDates: 'Oct19 Oct18',
  }),
  'R C Q Oct19 Oct18 Jaffer Education'
);

// 6. No active bookings and no legacy history
assert.equal(
  composeContactName({ guestName: 'Ali', companyName: 'Acme', bookings: [] }),
  'R Ali Acme'
);

// 7. Best-effort legacy parser — joined codes + multiple dates
assert.deepEqual(
  parseLegacyContactName('R CQR Oct19 Oct18 Oct24 Jaffer Education', KNOWN_CODES),
  {
    propertyCodes: ['C', 'Q', 'R'],
    checkInDates: ['Oct19', 'Oct18', 'Oct24'],
    guestName: 'Jaffer Education',
    matched: true,
  }
);

// 8. Legacy parser — spaced multi-char codes + unpadded day
assert.deepEqual(
  parseLegacyContactName('R MAL1 Q Oct19 Oct5 Omar', KNOWN_CODES),
  {
    propertyCodes: ['MAL1', 'Q'],
    checkInDates: ['Oct19', 'Oct05'],
    guestName: 'Omar',
    matched: true,
  }
);

// 9. Legacy parser — DD Mon and Mon DD with spaces
assert.deepEqual(
  parseLegacyContactName('R C 19 Oct Jaffer', KNOWN_CODES),
  {
    propertyCodes: ['C'],
    checkInDates: ['Oct19'],
    guestName: 'Jaffer',
    matched: true,
  }
);
assert.deepEqual(
  parseLegacyContactName('R BWY Oct 5 Ali', KNOWN_CODES),
  {
    propertyCodes: ['BWY'],
    checkInDates: ['Oct05'],
    guestName: 'Ali',
    matched: true,
  }
);

// 10. Legacy parser — numeric DD/MM and interleaved code/date
assert.deepEqual(
  parseLegacyContactName('R C 19/10 Q 24/10 Jaffer', KNOWN_CODES),
  {
    propertyCodes: ['C', 'Q'],
    checkInDates: ['Oct19', 'Oct24'],
    guestName: 'Jaffer',
    matched: true,
  }
);

// 11. Legacy parser — plain non-booking contacts stay untouched
assert.deepEqual(parseLegacyContactName('Ahmed Broker', KNOWN_CODES), {
  propertyCodes: [],
  checkInDates: [],
  guestName: 'Ahmed Broker',
  matched: false,
});
assert.deepEqual(parseLegacyContactName('A Smith', KNOWN_CODES), {
  propertyCodes: [],
  checkInDates: [],
  guestName: 'A Smith',
  matched: false,
});

// 11b. Legacy parser — single-letter code + unpadded date + invisible bidi marks & unknown code fallback
assert.deepEqual(
  parseLegacyContactName('\u200ER A Apr7 Sandeep Pillai', KNOWN_CODES),
  {
    propertyCodes: ['A'],
    checkInDates: ['Apr07'],
    guestName: 'Sandeep Pillai',
    matched: true,
  }
);
assert.deepEqual(
  parseLegacyContactName('R A Apr7 Sandeep Pillai', []),
  {
    propertyCodes: ['A'],
    checkInDates: ['Apr07'],
    guestName: 'Sandeep Pillai',
    matched: true,
  }
);

// 12. Notes backup helper (empty, existing notes preserved, idempotent)
const firstNote = appendOriginalNameBackup('', 'R C Oct19 Jaffer');
assert.equal(firstNote.changed, true);
assert.equal(
  firstNote.value,
  'Original contact name (before Farmstay Ops): R C Oct19 Jaffer'
);

const withExisting = appendOriginalNameBackup('VIP client', 'R C Oct19 Jaffer');
assert.equal(withExisting.changed, true);
assert.equal(
  withExisting.value,
  'VIP client\n\nOriginal contact name (before Farmstay Ops): R C Oct19 Jaffer'
);

const secondCall = appendOriginalNameBackup(withExisting.value, 'R C Oct19 Jaffer');
assert.equal(secondCall.changed, false);
assert.equal(secondCall.value, withExisting.value);

// 13. Date & phone helpers
assert.equal(formatMonDD('2026-10-05'), 'Oct05');
assert.equal(normalizePhoneE164('050 123 4567'), '+971501234567');
assert.equal(normalizePhoneE164('00971501234567'), '+971501234567');
assert.equal(normalizePhoneE164('+971 50 123 4567'), '+971501234567');

console.log('names.test.ts: all assertions passed');
