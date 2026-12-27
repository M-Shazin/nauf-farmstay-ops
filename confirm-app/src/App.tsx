import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { IdUploadSlot, type IdSlotValue } from './components/IdUploadSlot';
import { SignaturePad } from './components/SignaturePad';

interface BookingSummary {
  booking_code: string;
  property_name: string;
  check_in_date: string;
  check_in_time: string;
  check_out_date: string;
  check_out_time: string;
  num_days: number;
  num_persons: number;
  customer_amount: number;
  advance_paid: number;
  pending_balance: number;
  final_amount_medium: string;
  security_deposit: number;
  guest_name: string;
  guest_phone: string;
}

interface TermsClause {
  number: number;
  text: string;
}

interface PublicPayload {
  purpose: 'full_confirmation' | 'id_reupload';
  reupload_reason: string | null;
  booking: BookingSummary;
  terms: {
    version: number;
    title: string;
    clauses: TermsClause[];
  };
  existing_guest_details: {
    signer_full_name: string | null;
    guest_nationality: string | null;
    adults_count: number | null;
    children_count: number | null;
    guest_requests: string | null;
    signed_at: string | null;
  } | null;
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const SUPABASE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  '';
const ENDPOINT = `${SUPABASE_URL}/functions/v1/booking-confirmation-public`;

function extractToken(): string {
  const pathMatch = /^\/c\/([^/]+)/.exec(window.location.pathname);
  if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);
  const params = new URLSearchParams(window.location.search);
  return params.get('token') ?? '';
}

function formatAed(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasDecimals = Math.abs(safe % 1) > 0.001;
  return `AED ${safe.toLocaleString('en-AE', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatTime12h(raw: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(raw || '');
  if (!match) return raw;
  let h = Number(match[1]);
  const m = match[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${suffix}`;
}

function formatTodayDisplay(): string {
  return new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Dubai',
  });
}

function formatTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Dubai',
  });
}

function FolioField({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-[11.5px] font-medium" style={{ color: 'var(--color-graphite)' }}>
        {label}
      </dt>
      <dd
        className="folio-tabular text-[14px] font-medium leading-snug"
        style={{ color: 'var(--color-charcoal)' }}
      >
        {value}
      </dd>
    </div>
  );
}

function DocumentMasthead({
  bookingCode,
  dateText,
}: {
  bookingCode?: string;
  dateText?: string;
}) {
  return (
    <div
      className="flex items-center justify-between gap-3 sm:gap-4 px-5 sm:px-8 pt-6 pb-5 border-b"
      style={{ borderColor: 'var(--color-rule)' }}
    >
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        <img
          src="/images/nauf-logo-dark.png"
          alt="Nauf Farmstays & Resorts"
          className="h-8 sm:h-9 w-auto object-contain shrink-0"
        />
        <span
          className="text-[21px] sm:text-[24px] font-semibold leading-[1.08] tracking-[-0.01em]"
          style={{
            fontFamily: 'var(--font-display)',
            color: 'var(--color-forest-ink)',
          }}
        >
          Nauf Farmstays &amp; Resorts
        </span>
      </div>
      {(bookingCode || dateText) && (
        <div className="text-right space-y-0.5 shrink-0">
          {bookingCode && (
            <p
              className="folio-tabular text-[13px] font-semibold leading-tight"
              style={{ color: 'var(--color-charcoal)' }}
            >
              Ref #{bookingCode}
            </p>
          )}
          {dateText && (
            <p
              className="folio-tabular text-[12px] leading-tight"
              style={{ color: 'var(--color-graphite)' }}
            >
              {dateText}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function App() {
  const token = useMemo(() => extractToken(), []);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [payload, setPayload] = useState<PublicPayload | null>(null);

  // Guest-filled fields
  const [signerFullName, setSignerFullName] = useState('');
  const [nationality, setNationality] = useState('');
  const [adultsCount, setAdultsCount] = useState('1');
  const [childrenCount, setChildrenCount] = useState('0');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);

  // ID Upload state
  const [docType, setDocType] = useState<'emirates_id' | 'passport'>('emirates_id');
  const [frontPhoto, setFrontPhoto] = useState<IdSlotValue | null>(null);
  const [backPhoto, setBackPhoto] = useState<IdSlotValue | null>(null);
  const [passportPhoto, setPassportPhoto] = useState<IdSlotValue | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedInfo, setSubmittedInfo] = useState<{
    booking_code: string;
    property_name: string;
    signed_at: string;
    purpose: 'full_confirmation' | 'id_reupload';
  } | null>(null);

  useEffect(() => {
    if (!token) {
      setLoadError('This link appears incomplete. Please open the full link sent to you on WhatsApp.');
      setLoading(false);
      return;
    }
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      setLoadError('This form is temporarily unavailable. Please contact Nauf Farmstays.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${ENDPOINT}?token=${encodeURIComponent(token)}`, {
          headers: { apikey: SUPABASE_KEY },
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.message || 'This link is invalid or has expired.');
        }
        if (cancelled) return;
        const loaded = data as PublicPayload;
        setPayload(loaded);
        setSignerFullName(
          loaded.existing_guest_details?.signer_full_name || loaded.booking.guest_name || ''
        );
        setNationality(loaded.existing_guest_details?.guest_nationality || '');
        setAdultsCount(
          String(
            loaded.existing_guest_details?.adults_count ??
              Math.max(1, loaded.booking.num_persons)
          )
        );
        setChildrenCount(String(loaded.existing_guest_details?.children_count ?? 0));
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load booking entry form.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!payload) return;
    setSubmitError(null);

    const isReupload = payload.purpose === 'id_reupload';

    if (docType === 'emirates_id') {
      if (!frontPhoto) {
        setSubmitError('Please upload the front photo of your Emirates ID.');
        return;
      }
      if (frontPhoto.status === 'warning' && !frontPhoto.acceptedAnyway) {
        setSubmitError('Please retake the front Emirates ID photo or select "Use anyway".');
        return;
      }
      if (!backPhoto) {
        setSubmitError('Please upload the back photo of your Emirates ID.');
        return;
      }
      if (backPhoto.status === 'warning' && !backPhoto.acceptedAnyway) {
        setSubmitError('Please retake the back Emirates ID photo or select "Use anyway".');
        return;
      }
    } else {
      if (!passportPhoto) {
        setSubmitError('Please upload your passport photo page.');
        return;
      }
      if (passportPhoto.status === 'warning' && !passportPhoto.acceptedAnyway) {
        setSubmitError('Please retake your passport photo or select "Use anyway".');
        return;
      }
    }

    const parsedAdults = Number(adultsCount);
    const parsedChildren = Number(childrenCount || '0');

    if (!isReupload) {
      if (!nationality.trim()) {
        setSubmitError('Please enter your nationality.');
        return;
      }
      if (!Number.isInteger(parsedAdults) || parsedAdults < 1) {
        setSubmitError('Enter at least 1 adult guest.');
        return;
      }
      if (!Number.isInteger(parsedChildren) || parsedChildren < 0) {
        setSubmitError('Enter a valid number of children (0 or more).');
        return;
      }
      if (!agreedToTerms) {
        setSubmitError('Please confirm you agree to the Terms and Undertakings.');
        return;
      }
      if (!signerFullName.trim()) {
        setSubmitError('Please enter your full name.');
        return;
      }
      if (!signatureDataUrl) {
        setSubmitError('Please sign above the line before submitting.');
        return;
      }
    }

    const activeWarnings: string[] = [];
    if (docType === 'emirates_id') {
      if (frontPhoto?.status === 'warning')
        activeWarnings.push(`Front: ${frontPhoto.reason ?? 'Clarity warning'}`);
      if (backPhoto?.status === 'warning')
        activeWarnings.push(`Back: ${backPhoto.reason ?? 'Clarity warning'}`);
    } else if (passportPhoto?.status === 'warning') {
      activeWarnings.push(`Passport: ${passportPhoto.reason ?? 'Clarity warning'}`);
    }

    setSubmitting(true);
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_KEY,
        },
        body: JSON.stringify({
          token,
          id_document_type: docType,
          front_data_url:
            docType === 'emirates_id' ? frontPhoto!.dataUrl : passportPhoto!.dataUrl,
          back_data_url: docType === 'emirates_id' ? backPhoto!.dataUrl : undefined,
          id_check_warning: activeWarnings.length > 0,
          id_check_note:
            activeWarnings.length > 0 ? activeWarnings.join(' | ').slice(0, 300) : null,
          ...(isReupload
            ? {}
            : {
                signer_full_name: signerFullName.trim(),
                guest_nationality: nationality.trim(),
                adults_count: parsedAdults,
                children_count: parsedChildren,
                guest_requests: null,
                agreed_to_terms: true,
                signature_data_url: signatureDataUrl,
              }),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || 'Submission failed. Please try again.');
      }
      setSubmittedInfo({
        booking_code: data.booking_code,
        property_name: data.property_name,
        signed_at: data.signed_at,
        purpose: data.purpose,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit right now.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="min-h-dvh px-3 sm:px-6 py-5 sm:py-10"
      style={{ backgroundColor: 'var(--color-bone)' }}
    >
      <div className="mx-auto w-full max-w-[640px]">
        <article className="folio-sheet">
          <DocumentMasthead
            bookingCode={submittedInfo?.booking_code ?? payload?.booking.booking_code}
            dateText={
              submittedInfo
                ? undefined
                : payload
                  ? formatTodayDisplay()
                  : undefined
            }
          />

          {/* Loading State */}
          {loading && (
            <div className="px-5 sm:px-8 py-16 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2
                size={20}
                className="animate-spin"
                style={{ color: 'var(--color-forest-ink)' }}
                aria-hidden="true"
              />
              <p className="text-[13.5px]" style={{ color: 'var(--color-graphite)' }}>
                Loading your agreement…
              </p>
            </div>
          )}

          {/* Error State */}
          {!loading && loadError && (
            <div className="px-5 sm:px-8 py-12 space-y-3">
              <h1 className="folio-title">Link unavailable</h1>
              <p
                className="text-[14px] leading-relaxed max-w-[460px]"
                style={{ color: 'var(--color-graphite)' }}
              >
                {loadError}
              </p>
            </div>
          )}

          {/* Submitted Thank-You State */}
          {!loading && submittedInfo && (
            <div className="px-5 sm:px-8 py-10 space-y-6">
              <div className="space-y-2">
                <p className="folio-section-heading">
                  {submittedInfo.purpose === 'id_reupload'
                    ? 'ID received'
                    : 'Agreement received'}
                </p>
                <h1 className="folio-title">
                  {submittedInfo.purpose === 'id_reupload'
                    ? 'Thank you — updated ID submitted'
                    : 'Thank you for completing your entry form'}
                </h1>
                <p
                  className="text-[14px] leading-relaxed pt-1"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  We have received your details for{' '}
                  <strong style={{ color: 'var(--color-charcoal)', fontWeight: 600 }}>
                    {submittedInfo.property_name}
                  </strong>
                  . Our team has been notified and will send your booking confirmation on WhatsApp shortly.
                </p>
              </div>

              <dl
                className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-[10px] border px-4 py-3.5"
                style={{
                  backgroundColor: 'var(--color-ledger)',
                  borderColor: 'var(--color-rule)',
                }}
              >
                <FolioField label="Booking reference" value={`#${submittedInfo.booking_code}`} />
                <FolioField
                  label="Submitted"
                  value={`${formatTimestamp(submittedInfo.signed_at)} (UAE)`}
                />
              </dl>

              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--color-graphite)' }}>
                For your privacy, uploaded ID photos are kept private for check-in verification only and are automatically deleted 2 days after check-out.
              </p>
            </div>
          )}

          {/* Active Entry & Booking Agreement Form */}
          {!loading && !loadError && payload && !submittedInfo && (
            <form onSubmit={handleSubmit} noValidate>
              {/* Title Block */}
              <div
                className="px-5 sm:px-8 pt-6 pb-5 border-b space-y-1.5"
                style={{ borderColor: 'var(--color-rule)' }}
              >
                <h1 className="folio-title">{payload.booking.property_name}</h1>
                <p className="text-[13.5px]" style={{ color: 'var(--color-graphite)' }}>
                  {payload.purpose === 'id_reupload'
                    ? 'ID verification update — your entry agreement is already signed.'
                    : 'Guest Entry & Booking Agreement'}
                </p>
                {payload.purpose === 'id_reupload' && payload.reupload_reason && (
                  <p
                    className="pt-2 text-[13px] font-medium"
                    style={{ color: 'var(--color-deep-rust)' }}
                  >
                    Requested reason: {payload.reupload_reason}
                  </p>
                )}
              </div>

              {/* Section 1: Stay & Payment Summary */}
              <section
                className="px-5 sm:px-8 py-6 space-y-5 border-b"
                style={{ borderColor: 'var(--color-rule)' }}
              >
                <h2 className="folio-section-heading">Stay Summary</h2>

                <dl className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-4">
                    <FolioField label="Guest" value={payload.booking.guest_name} />
                    <FolioField label="Phone" value={payload.booking.guest_phone || '—'} />
                    <FolioField label="Guests" value={String(payload.booking.num_persons)} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                    <FolioField
                      label="Check-in"
                      value={`${formatDate(payload.booking.check_in_date)}, ${formatTime12h(payload.booking.check_in_time)}`}
                    />
                    <FolioField
                      label="Check-out"
                      value={`${formatDate(payload.booking.check_out_date)}, ${formatTime12h(payload.booking.check_out_time)}`}
                    />
                  </div>
                </dl>

                {/* Ledger Strip + Highlighted Security Deposit */}
                <div className="space-y-3">
                  <div
                    className="rounded-[10px] border overflow-hidden"
                    style={{
                      backgroundColor: 'var(--color-ledger)',
                      borderColor: 'var(--color-rule)',
                    }}
                  >
                    <div className="grid grid-cols-3 divide-x" style={{ borderColor: 'var(--color-rule)' }}>
                      <div className="px-3.5 py-3">
                        <p className="text-[11px] font-medium" style={{ color: 'var(--color-graphite)' }}>
                          Booking Total
                        </p>
                        <p
                          className="folio-tabular mt-0.5 text-[14px] sm:text-[15px] font-semibold"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {formatAed(payload.booking.customer_amount)}
                        </p>
                      </div>
                      <div className="px-3.5 py-3">
                        <p className="text-[11px] font-medium" style={{ color: 'var(--color-graphite)' }}>
                          Advance Paid
                        </p>
                        <p
                          className="folio-tabular mt-0.5 text-[14px] sm:text-[15px] font-medium"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {formatAed(payload.booking.advance_paid)}
                        </p>
                      </div>
                      <div className="px-3.5 py-3">
                        <p className="text-[11px] font-medium" style={{ color: 'var(--color-graphite)' }}>
                          Balance Due
                        </p>
                        <p
                          className="folio-tabular mt-0.5 text-[14px] sm:text-[15px] font-semibold"
                          style={{ color: 'var(--color-forest-ink)' }}
                        >
                          {formatAed(payload.booking.pending_balance)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div
                    className="rounded-[10px] border px-3.5 py-3 space-y-1"
                    style={{
                      backgroundColor: 'var(--color-peach)',
                      borderColor: 'var(--color-peach-border)',
                      borderLeftWidth: '3px',
                      borderLeftColor: '#b57b2f',
                    }}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p
                        className="text-[13px] font-semibold"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        Refundable Security Deposit
                      </p>
                      <span
                        className="folio-tabular text-[15px] font-bold shrink-0"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {formatAed(payload.booking.security_deposit)}
                      </span>
                    </div>
                    <p
                      className="text-[12.5px] leading-snug"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      This {formatAed(payload.booking.security_deposit)} deposit must be paid during check-in and will be refunded back during check-out.
                    </p>
                  </div>
                </div>
              </section>

              {/* Section 2: Guest Details */}
              {payload.purpose === 'full_confirmation' && (
                <section
                  className="px-5 sm:px-8 py-6 space-y-4 border-b"
                  style={{ borderColor: 'var(--color-rule)' }}
                >
                  <h2 className="folio-section-heading">Guest Details</h2>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
                    <div className="sm:col-span-2">
                      <label htmlFor="guest-nationality" className="folio-label">
                        Nationality *
                      </label>
                      <input
                        id="guest-nationality"
                        type="text"
                        required
                        value={nationality}
                        onChange={(e) => setNationality(e.target.value)}
                        placeholder="e.g. Emirati, Indian, British"
                        className="folio-input"
                      />
                    </div>
                    <div>
                      <label htmlFor="guest-adults" className="folio-label">
                        Adults *
                      </label>
                      <input
                        id="guest-adults"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        step="1"
                        required
                        value={adultsCount}
                        onChange={(e) => setAdultsCount(e.target.value)}
                        className="folio-input folio-tabular"
                      />
                    </div>
                    <div>
                      <label htmlFor="guest-children" className="folio-label">
                        Children
                      </label>
                      <input
                        id="guest-children"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        value={childrenCount}
                        onChange={(e) => setChildrenCount(e.target.value)}
                        className="folio-input folio-tabular"
                      />
                    </div>
                  </div>
                </section>
              )}

              {/* Section 3: Identity Document */}
              <section
                className="px-5 sm:px-8 py-6 space-y-4 border-b"
                style={{ borderColor: 'var(--color-rule)' }}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="folio-section-heading">Identity Document</h2>

                  {/* Quiet underlined document switcher */}
                  <div
                    className="flex items-center gap-5 border-b"
                    style={{ borderColor: 'var(--color-rule)' }}
                    role="tablist"
                    aria-label="ID document type"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={docType === 'emirates_id'}
                      onClick={() => setDocType('emirates_id')}
                      className="pb-1.5 -mb-px text-[13px] cursor-pointer bg-transparent border-0 border-b-2 transition-colors"
                      style={{
                        fontWeight: docType === 'emirates_id' ? 600 : 400,
                        color:
                          docType === 'emirates_id'
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-graphite)',
                        borderBottomColor:
                          docType === 'emirates_id'
                            ? 'var(--color-forest-ink)'
                            : 'transparent',
                      }}
                    >
                      Emirates ID
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={docType === 'passport'}
                      onClick={() => setDocType('passport')}
                      className="pb-1.5 -mb-px text-[13px] cursor-pointer bg-transparent border-0 border-b-2 transition-colors"
                      style={{
                        fontWeight: docType === 'passport' ? 600 : 400,
                        color:
                          docType === 'passport'
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-graphite)',
                        borderBottomColor:
                          docType === 'passport'
                            ? 'var(--color-forest-ink)'
                            : 'transparent',
                      }}
                    >
                      Passport
                    </button>
                  </div>
                </div>

                {docType === 'emirates_id' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <IdUploadSlot
                      slot="emirates_id_front"
                      title="Front of Emirates ID"
                      subtitle="Photo, name, and ID number"
                      value={frontPhoto}
                      onChange={setFrontPhoto}
                      disabled={submitting}
                    />
                    <IdUploadSlot
                      slot="emirates_id_back"
                      title="Back of Emirates ID"
                      subtitle="Include the bottom code lines"
                      value={backPhoto}
                      onChange={setBackPhoto}
                      disabled={submitting}
                    />
                  </div>
                ) : (
                  <div className="max-w-[360px]">
                    <IdUploadSlot
                      slot="passport"
                      title="Passport Photo Page"
                      subtitle="Full page including bottom code lines"
                      value={passportPhoto}
                      onChange={setPassportPhoto}
                      disabled={submitting}
                    />
                  </div>
                )}

                <p
                  className="text-[12px] leading-relaxed"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Photos are checked locally on your device, stored privately for check-in verification, and automatically deleted 2 days after check-out.
                </p>
              </section>

              {/* Section 4: Terms & Undertakings */}
              {payload.purpose === 'full_confirmation' && (
                <section
                  className="px-5 sm:px-8 py-6 space-y-4 border-b"
                  style={{ borderColor: 'var(--color-rule)' }}
                >
                  <h2 className="folio-section-heading">{payload.terms.title}</h2>

                  <ol className="space-y-3 list-none p-0 m-0">
                    {payload.terms.clauses.map((clause) => (
                      <li
                        key={clause.number}
                        className="flex items-baseline gap-2.5 text-[13.5px] leading-[1.65]"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        <span
                          className="folio-tabular font-semibold shrink-0 w-4"
                          style={{ color: 'var(--color-graphite)' }}
                        >
                          {clause.number}.
                        </span>
                        <span>{clause.text}</span>
                      </li>
                    ))}
                  </ol>

                  <label className="flex items-start gap-2.5 pt-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreedToTerms}
                      onChange={(e) => setAgreedToTerms(e.target.checked)}
                      className="mt-[3px] h-[18px] w-[18px] shrink-0 accent-[#07503f]"
                    />
                    <span
                      className="text-[13.5px] font-medium leading-snug"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      I have read and agree to the {payload.terms.title.toLowerCase()} above.
                    </span>
                  </label>
                </section>
              )}

              {/* Section 5: Renter's Signature */}
              {payload.purpose === 'full_confirmation' && (
                <section className="px-5 sm:px-8 py-6 space-y-4">
                  <h2 className="folio-section-heading">Renter&apos;s Signature</h2>

                  <div className="max-w-[380px]">
                    <label htmlFor="signer-full-name" className="folio-label">
                      Full name (as on ID) *
                    </label>
                    <input
                      id="signer-full-name"
                      type="text"
                      required
                      value={signerFullName}
                      onChange={(e) => setSignerFullName(e.target.value)}
                      placeholder="Full legal name"
                      className="folio-input"
                    />
                  </div>

                  <SignaturePad onChange={setSignatureDataUrl} disabled={submitting} />

                  <p className="folio-tabular text-[12px]" style={{ color: 'var(--color-graphite)' }}>
                    Date: {formatTodayDisplay()}
                  </p>
                </section>
              )}

              {/* Footer Submit Area */}
              <div
                className="px-5 sm:px-8 py-5 border-t space-y-3"
                style={{
                  backgroundColor: 'var(--color-ledger)',
                  borderColor: 'var(--color-rule)',
                }}
              >
                {submitError && (
                  <p
                    role="alert"
                    className="rounded-[8px] px-3.5 py-2.5 text-[13px] font-medium"
                    style={{
                      backgroundColor: 'var(--color-terracotta)',
                      color: 'var(--color-deep-rust)',
                    }}
                  >
                    {submitError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="folio-btn-primary w-full"
                >
                  {submitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                      Submitting…
                    </>
                  ) : payload.purpose === 'id_reupload' ? (
                    'Submit Updated ID'
                  ) : (
                    'Confirm & Sign Agreement'
                  )}
                </button>
              </div>
            </form>
          )}
        </article>

        <p
          className="mt-5 text-center text-[11.5px]"
          style={{ color: '#787b72' }}
        >
          Nauf Farmstays · Private Guest Check-In
        </p>
      </div>
    </div>
  );
}

export default App;
