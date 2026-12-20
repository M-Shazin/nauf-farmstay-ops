export const BANK_ACCOUNTS = [
  'Company ADCB',
  'Nowfal Account',
  'Hasna Account',
  'Traveltia',
  'GF',
] as const;

export type BankAccount = (typeof BANK_ACCOUNTS)[number];

export const FINAL_AMOUNT_MEDIUM_NOT_SET = 'Not Set';

export const FINAL_AMOUNT_MEDIUMS = [
  FINAL_AMOUNT_MEDIUM_NOT_SET,
  'Cash',
  ...BANK_ACCOUNTS,
] as const;
