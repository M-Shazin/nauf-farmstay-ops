import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  MessageCircle,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { formatTime12h } from '../lib/availability';
import {
  buildIdReuploadWhatsAppMessage,
  createConfirmationLink,
  deleteIdNow,
  getConfirmationSignedUrls,
} from '../lib/confirmations';
import {
  formatAed,
  formatPaymentTimestamp,
  formatShortDate,
  toWhatsAppUrl,
} from '../lib/format';
import { useToast } from '../lib/toast';
import type { BookingConfirmationRecord, BookingListItem } from '../types/bookings';
import { FullScreenSheet } from './ViewportSheet';

interface BookingConfirmationModalProps {
  booking: BookingListItem;
  onConfirmationUpdated: (updated: BookingConfirmationRecord) => void;
  onClose: () => void;
}

const QUICK_REUPLOAD_REASONS = [
  'Blurry photo',
  'Wrong document',
  'Back side missing',
  'Glare / unreadable',
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function BookingConfirmationModal({
  booking,
  onConfirmationUpdated,
  onClose,
}: BookingConfirmationModalProps) {
  const toast = useToast();
  const conf = booking.confirmation;
  const [loadingUrls, setLoadingUrls] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [frontUrl, setFrontUrl] = useState<string | null>(null);
  const [backUrl, setBackUrl] = useState<string | null>(null);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('Blurry photo');
  const [rejecting, setRejecting] = useState(false);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadUrls = useCallback(async () => {
    if (!conf) return;
    setLoadingUrls(true);
    setUrlError(null);
    try {
      const res = await getConfirmationSignedUrls(booking.id);
      setFrontUrl(res.id_front_url);
      setBackUrl(res.id_back_url);
      setSignatureUrl(res.signature_url);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Unable to load secure links.');
    } finally {
      setLoadingUrls(false);
    }
  }, [booking.id, conf]);

  useEffect(() => {
    void loadUrls();
  }, [loadUrls]);

  if (!conf) return null;

  const hasStoredId = Boolean(conf.id_front_path || conf.id_back_path);
  const snap = conf.booking_snapshot;
  const termsSnap = conf.terms_snapshot;
  const deletionLabel =
    conf.id_deletion_reason === 'auto_post_stay'
      ? 'Automatically deleted (2 days post-stay)'
      : conf.id_deletion_reason === 'auto_cancelled'
        ? 'Automatically deleted (booking cancelled)'
        : conf.id_deletion_reason === 'rejected_reupload'
          ? 'Removed (new ID requested)'
          : 'Manually deleted by staff';

  function handlePrintAgreement() {
    if (!conf) return;
    const win = window.open('', '_blank', 'width=820,height=960');
    if (!win) {
      toast.warning('Pop-up blocked. Allow pop-ups to print or save PDF.');
      return;
    }

    const clausesHtml = (termsSnap?.clauses ?? [])
      .map(
        (c) =>
          `<li style="margin-bottom:10px;line-height:1.5;"><strong>${c.number}.</strong> ${escapeHtml(c.text)}</li>`
      )
      .join('');

    const propName = snap?.property_name ?? booking.property?.name ?? 'Nauf Farmstay';
    const bCode = snap?.booking_code ?? booking.booking_code;
    const checkIn = `${formatShortDate(snap?.check_in_date ?? booking.check_in_date)} · ${formatTime12h(snap?.check_in_time ?? booking.check_in_time)}`;
    const checkOut = `${formatShortDate(snap?.check_out_date ?? booking.check_out_date)} · ${formatTime12h(snap?.check_out_time ?? booking.check_out_time)}`;
    const deposit = Number(snap?.security_deposit ?? booking.security_deposit ?? 500);
    const amount = Number(snap?.customer_amount ?? booking.customer_amount ?? 0);
    const advance = Number(snap?.advance_paid ?? booking.total_paid ?? 0);
    const balance = Math.max(0, Number(snap?.pending_balance ?? booking.pending_balance ?? 0));

    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(propName)} — Entry Agreement #${escapeHtml(bCode)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #212529; margin: 32px; }
    .header { border-bottom: 2px solid #07503f; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; }
    h1 { font-size: 22px; margin: 0; color: #07503f; }
    .box { border: 1px solid #c3cda7; border-radius: 12px; padding: 16px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; font-size: 13px; }
    .label { color: #555; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
    .val { font-weight: 600; margin-top: 2px; }
    .sig-img { max-height: 110px; border-bottom: 1px dashed #999; margin-top: 8px; }
    @media print { body { margin: 16px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${escapeHtml(propName)} — Entry &amp; Booking Agreement</h1>
      <div style="font-size:12px;color:#555;margin-top:4px;">Nauf Farmstays</div>
    </div>
    <div style="text-align:right;font-size:13px;">
      <strong>Ref #${escapeHtml(bCode)}</strong><br/>
      ${conf.signed_at ? escapeHtml(formatPaymentTimestamp(conf.signed_at)) : ''}
    </div>
  </div>

  <div class="box">
    <div class="grid">
      <div><div class="label">Visitor / Signer</div><div class="val">${escapeHtml(conf.signer_full_name ?? snap?.guest_name ?? '—')}</div></div>
      <div><div class="label">Phone</div><div class="val">${escapeHtml(snap?.guest_phone ?? booking.customer?.phone ?? '—')}</div></div>
      <div><div class="label">Nationality</div><div class="val">${escapeHtml(conf.guest_nationality ?? '—')}</div></div>
      <div><div class="label">Guests</div><div class="val">Adults: ${conf.adults_count ?? '—'} · Children: ${conf.children_count ?? 0}</div></div>
      <div><div class="label">Check-in</div><div class="val">${escapeHtml(checkIn)}</div></div>
      <div><div class="label">Check-out</div><div class="val">${escapeHtml(checkOut)}</div></div>
      <div><div class="label">Booking Amount</div><div class="val">${escapeHtml(formatAed(amount))}</div></div>
      <div><div class="label">Advance Paid / Balance</div><div class="val">${escapeHtml(formatAed(advance))} paid · ${escapeHtml(formatAed(balance))} due</div></div>
      <div><div class="label">Refundable Security Deposit</div><div class="val">${escapeHtml(formatAed(deposit))} (at check-in)</div></div>
    </div>
    ${conf.guest_requests ? `<div style="margin-top:12px;font-size:13px;"><div class="label">Guest Requests / Notes</div><div>${escapeHtml(conf.guest_requests)}</div></div>` : ''}
  </div>

  <div class="box">
    <h2 style="font-size:14px;text-transform:uppercase;letter-spacing:0.05em;margin:0 0 10px;color:#07503f;">${escapeHtml(termsSnap?.title ?? 'Terms and Undertakings')}</h2>
    <ol style="list-style:none;padding:0;margin:0;font-size:13px;">${clausesHtml}</ol>
  </div>

  <div class="box" style="display:flex;justify-content:space-between;align-items:flex-end;">
    <div>
      <div class="label">Renter&apos;s Digital Signature</div>
      ${signatureUrl ? `<img class="sig-img" src="${signatureUrl}" alt="Signature" />` : '<div style="margin-top:12px;color:#777;">Not captured</div>'}
      <div style="font-size:12px;margin-top:6px;">${escapeHtml(conf.signer_full_name ?? '—')}</div>
    </div>
    <div style="text-align:right;font-size:12px;color:#555;">
      Signed digitally<br/>
      ${conf.signed_at ? escapeHtml(formatPaymentTimestamp(conf.signed_at)) : '—'}<br/>
      Terms v${conf.terms_version ?? 1}
    </div>
  </div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`);
    win.document.close();
  }

  async function handleRejectAndRequestReupload() {
    setRejecting(true);
    try {
      const result = await createConfirmationLink({
        bookingId: booking.id,
        purpose: 'id_reupload',
        reuploadReason: rejectReason.trim(),
      });
      onConfirmationUpdated(result.confirmation);
      setFrontUrl(null);
      setBackUrl(null);
      setRejectOpen(false);
      toast.success('ID removed & re-upload link created');

      const phone = booking.customer?.phone ?? '';
      if (phone) {
        const msg = buildIdReuploadWhatsAppMessage(booking, result.url, rejectReason.trim());
        window.open(toWhatsAppUrl(phone, msg), '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Unable to request ID re-upload.');
    } finally {
      setRejecting(false);
    }
  }

  async function handleDeleteIdNow() {
    setDeleting(true);
    try {
      const result = await deleteIdNow(booking.id);
      onConfirmationUpdated(result.confirmation);
      setFrontUrl(null);
      setBackUrl(null);
      setConfirmDeleteOpen(false);
      toast.success('ID photo(s) permanently deleted');
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Unable to delete ID photo.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <FullScreenSheet
      zIndex={70}
      ariaLabel="View ID and Signed Entry Form"
      desktopWidthClass="md:w-[min(640px,94vw)]"
      onBackdropClick={onClose}
    >
      {/* Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3.5"
        style={{
          backgroundColor: 'var(--color-white)',
          borderColor: 'var(--color-moss)',
          paddingTop: 'max(14px, var(--safe-top))',
        }}
      >
        <div className="min-w-0">
          <h2
            className="text-[16px] font-semibold leading-tight"
            style={{ color: 'var(--color-charcoal)' }}
          >
            Entry Form &amp; ID · #{booking.booking_code}
          </h2>
          <p className="text-[12px]" style={{ color: 'var(--color-graphite)' }}>
            Secure 60-second view links
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadUrls()}
            disabled={loadingUrls}
            aria-label="Refresh secure links"
            className="ops-btn-secondary !min-h-[36px] !px-3 !py-1 !text-[12px]"
          >
            <RefreshCw
              size={14}
              strokeWidth={2}
              className={loadingUrls ? 'animate-spin' : undefined}
              aria-hidden="true"
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ops-pressable flex h-9 w-9 items-center justify-center rounded-full border cursor-pointer"
            style={{
              backgroundColor: 'var(--color-bone)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div
        className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4"
        style={{ paddingBottom: 'max(28px, var(--safe-bottom))' }}
      >
        {urlError && (
          <div
            role="alert"
            className="rounded-[14px] px-3.5 py-2.5 text-[12.5px] font-medium"
            style={{ backgroundColor: 'var(--color-terracotta)', color: 'var(--color-deep-rust)' }}
          >
            {urlError}
          </div>
        )}

        {/* ID Photos Section */}
        <section className="ops-card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3
              className="text-[12px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              {conf.id_document_type === 'passport' ? 'Passport Photo' : 'Emirates ID Photos'}
            </h3>
            {conf.id_uploaded_by && (
              <span className="ops-pill ops-pill--sky">
                Uploaded by {conf.id_uploaded_by === 'staff' ? 'Staff' : 'Guest'}
              </span>
            )}
          </div>

          {conf.id_check_warning && hasStoredId && (
            <div
              className="rounded-[14px] border p-3 flex items-start gap-2"
              style={{ backgroundColor: 'var(--color-peach)', borderColor: '#d9a66c' }}
            >
              <AlertTriangle size={16} strokeWidth={2.2} className="mt-0.5 shrink-0" aria-hidden="true" />
              <div className="text-[12.5px] leading-snug" style={{ color: 'var(--color-charcoal)' }}>
                <span className="font-semibold">Check ID carefully: </span>
                {conf.id_check_note || 'On-device check flagged clarity or document type.'}
              </div>
            </div>
          )}

          {!hasStoredId ? (
            <div
              className="rounded-[14px] border p-4 text-center space-y-1"
              style={{ backgroundColor: 'var(--color-bone)', borderColor: 'var(--color-moss)' }}
            >
              <ShieldCheck
                size={20}
                strokeWidth={2}
                className="mx-auto"
                style={{ color: 'var(--color-forest-ink)' }}
                aria-hidden="true"
              />
              <p className="text-[13px] font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                {conf.id_deleted_at ? deletionLabel : 'No ID image stored yet'}
              </p>
              {conf.id_deleted_at && (
                <p className="ops-tabular text-[12px]" style={{ color: 'var(--color-graphite)' }}>
                  Deleted on {formatPaymentTimestamp(conf.id_deleted_at)}
                </p>
              )}
            </div>
          ) : loadingUrls ? (
            <div className="flex items-center justify-center gap-2 py-8">
              <Loader2 size={20} className="animate-spin" style={{ color: 'var(--color-forest-ink)' }} />
              <span className="text-[13px]" style={{ color: 'var(--color-graphite)' }}>
                Loading encrypted images...
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {frontUrl && (
                <div className="space-y-1.5">
                  <p className="text-[11.5px] font-semibold" style={{ color: 'var(--color-graphite)' }}>
                    {conf.id_document_type === 'passport' ? 'Passport Page' : 'Front Side'}
                  </p>
                  <a
                    href={frontUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block overflow-hidden rounded-[14px] border"
                    style={{ borderColor: 'var(--color-moss)', backgroundColor: '#fbfaf4' }}
                  >
                    <img
                      src={frontUrl}
                      alt="ID front"
                      className="h-44 w-full object-contain"
                    />
                  </a>
                </div>
              )}
              {backUrl && (
                <div className="space-y-1.5">
                  <p className="text-[11.5px] font-semibold" style={{ color: 'var(--color-graphite)' }}>
                    Back Side
                  </p>
                  <a
                    href={backUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block overflow-hidden rounded-[14px] border"
                    style={{ borderColor: 'var(--color-moss)', backgroundColor: '#fbfaf4' }}
                  >
                    <img
                      src={backUrl}
                      alt="ID back"
                      className="h-44 w-full object-contain"
                    />
                  </a>
                </div>
              )}
            </div>
          )}

          {hasStoredId && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setRejectOpen((v) => !v);
                  setConfirmDeleteOpen(false);
                }}
                className="ops-btn-secondary !min-h-[40px] !px-3.5 !py-1.5 !text-[12.5px] flex-1"
              >
                <MessageCircle size={14} strokeWidth={2} aria-hidden="true" />
                Reject &amp; Request Re-upload
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteOpen((v) => !v);
                  setRejectOpen(false);
                }}
                className="ops-pressable flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--color-terracotta)',
                  borderColor: 'var(--color-deep-rust)',
                  color: 'var(--color-deep-rust)',
                }}
              >
                <Trash2 size={14} strokeWidth={2} aria-hidden="true" />
                Delete ID Now
              </button>
            </div>
          )}

          {rejectOpen && (
            <div
              className="rounded-[16px] border p-3.5 space-y-2.5"
              style={{ backgroundColor: 'var(--color-bone)', borderColor: 'var(--color-moss)' }}
            >
              <p className="text-[12.5px] font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                Reason to send to guest (deletes current ID immediately):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REUPLOAD_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRejectReason(r)}
                    className="ops-pill cursor-pointer border"
                    style={{
                      backgroundColor:
                        rejectReason === r ? 'var(--color-forest-ink)' : 'var(--color-white)',
                      color:
                        rejectReason === r ? 'var(--color-bone)' : 'var(--color-charcoal)',
                      borderColor:
                        rejectReason === r ? 'var(--color-forest-ink)' : 'var(--color-moss)',
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Or enter a custom reason..."
                className="ops-input"
              />
              <button
                type="button"
                disabled={rejecting}
                onClick={() => void handleRejectAndRequestReupload()}
                className="ops-btn-primary w-full !min-h-[44px] !text-[13.5px]"
              >
                {rejecting ? 'Creating link...' : 'Delete Bad ID & Open WhatsApp'}
              </button>
            </div>
          )}

          {confirmDeleteOpen && (
            <div
              className="rounded-[16px] border p-3.5 space-y-2.5"
              style={{
                backgroundColor: 'var(--color-terracotta)',
                borderColor: 'var(--color-deep-rust)',
              }}
            >
              <p className="text-[12.5px] font-semibold" style={{ color: 'var(--color-deep-rust)' }}>
                Permanently delete stored ID photo(s)? The signed agreement will remain safely archived.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="ops-btn-secondary flex-1 !min-h-[40px] !text-[13px]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDeleteIdNow()}
                  className="ops-pressable flex-1 min-h-[40px] rounded-full border text-[13px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--color-deep-rust)',
                    borderColor: 'var(--color-deep-rust)',
                    color: 'var(--color-white)',
                  }}
                >
                  {deleting ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Signed Agreement Snapshot */}
        {conf.signed_at && (
          <section className="ops-card space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3
                className="text-[12px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--color-graphite)' }}
              >
                Signed Entry Agreement
              </h3>
              <button
                type="button"
                onClick={handlePrintAgreement}
                className="ops-btn-secondary !min-h-[36px] !px-3 !py-1 !text-[12px]"
              >
                <Printer size={14} strokeWidth={2} aria-hidden="true" />
                Print / Save PDF
              </button>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
              <div>
                <p className="text-[11px] font-semibold" style={{ color: 'var(--color-graphite)' }}>
                  Signer Name
                </p>
                <p className="font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                  {conf.signer_full_name || '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold" style={{ color: 'var(--color-graphite)' }}>
                  Nationality
                </p>
                <p className="font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                  {conf.guest_nationality || '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold" style={{ color: 'var(--color-graphite)' }}>
                  Guests
                </p>
                <p className="ops-tabular font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                  {conf.adults_count ?? '—'} Adults · {conf.children_count ?? 0} Children
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold" style={{ color: 'var(--color-graphite)' }}>
                  Signed On
                </p>
                <p className="ops-tabular font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                  {formatPaymentTimestamp(conf.signed_at)}
                </p>
              </div>
            </div>

            {conf.guest_requests && (
              <div
                className="rounded-[12px] border p-3 text-[12.5px]"
                style={{ backgroundColor: 'var(--color-bone)', borderColor: 'var(--color-moss)' }}
              >
                <span className="font-semibold" style={{ color: 'var(--color-graphite)' }}>
                  Guest Notes:{' '}
                </span>
                <span style={{ color: 'var(--color-charcoal)' }}>{conf.guest_requests}</span>
              </div>
            )}

            {signatureUrl && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold" style={{ color: 'var(--color-graphite)' }}>
                  Renter&apos;s Signature (Terms v{conf.terms_version ?? 1})
                </p>
                <div
                  className="rounded-[14px] border p-2 bg-[#fbfaf4]"
                  style={{ borderColor: 'var(--color-moss)' }}
                >
                  <img
                    src={signatureUrl}
                    alt="Guest signature"
                    className="h-24 w-auto object-contain"
                  />
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </FullScreenSheet>
  );
}
