export function formatAed(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const hasDecimals = Math.abs(safeAmount % 1) > 0.001;
  return `AED ${safeAmount.toLocaleString('en-AE', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function calculateCheckOutDate(
  checkInDate: string,
  numDays: number
): string {
  if (!checkInDate) return '';
  if (numDays === 0.5) return checkInDate;

  const daysToAdd = Math.max(1, Math.round(numDays));
  const [year, month, day] = checkInDate.split('-').map(Number);
  if (!year || !month || !day) return '';

  const dt = new Date(Date.UTC(year, month - 1, day));
  dt.setUTCDate(dt.getUTCDate() + daysToAdd);
  return dt.toISOString().slice(0, 10);
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return '—';
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return dateStr;

  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function formatPaymentTimestamp(iso: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;

  return dt.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Normalizes a phone number into E.164 international format (e.g. +971501234567).
 */
export function normalizePhoneE164(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }

  if (digits.startsWith('00')) {
    return `+${digits.slice(2)}`;
  }

  // Local UAE mobile format (05XXXXXXXX -> +9715XXXXXXXX)
  if (digits.startsWith('05') && digits.length === 10) {
    return `+971${digits.slice(1)}`;
  }

  // 9-digit UAE mobile without leading 0 (5XXXXXXXX -> +9715XXXXXXXX)
  if (digits.startsWith('5') && digits.length === 9) {
    return `+971${digits}`;
  }

  return `+${digits}`;
}

export function toWhatsAppUrl(phone: string, text?: string): string {
  const digitsOnly = phone.replace(/\D/g, '');
  const base = `https://wa.me/${digitsOnly}`;
  if (text && text.trim()) {
    return `${base}?text=${encodeURIComponent(text)}`;
  }
  return base;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
