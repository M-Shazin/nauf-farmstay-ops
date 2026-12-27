import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Loader2,
  MessageCircle,
  Send,
  Upload,
} from 'lucide-react';
import {
  buildBookingConfirmedWhatsAppMessage,
  buildEntryFormWhatsAppMessage,
  createConfirmationLink,
  getConfirmationBadgeMeta,
  hasBookingChangedSinceSigned,
  markConfirmationMessageSent,
  uploadIdManually,
} from '../lib/confirmations';
import { formatPaymentTimestamp, toWhatsAppUrl } from '../lib/format';
import { useToast } from '../lib/toast';
import type {
  BookingConfirmationRecord,
  BookingListItem,
  IdDocumentType,
} from '../types/bookings';
import { BookingConfirmationModal } from './BookingConfirmationModal';

interface BookingEntryFormCardProps {
  booking: BookingListItem;
  onConfirmationUpdated: (updated: BookingConfirmationRecord) => void;
}

function readAndCompressFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.84));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Unable to read image file.'));
    };
    img.src = url;
  });
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand when async gesture context expires.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function BookingEntryFormCard({
  booking,
  onConfirmationUpdated,
}: BookingEntryFormCardProps) {
  const toast = useToast();
  const [sendingLink, setSendingLink] = useState(false);
  const [copyingLink, setCopyingLink] = useState(false);
  const [copiedRecently, setCopiedRecently] = useState(false);
  const [latestLinkUrl, setLatestLinkUrl] = useState<string | null>(null);
  const [sendingConfirm, setSendingConfirm] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

  // Manual upload fallback
  const [manualOpen, setManualOpen] = useState(false);
  const [manualDocType, setManualDocType] = useState<IdDocumentType>('emirates_id');
  const [manualFront, setManualFront] = useState<string | null>(null);
  const [manualBack, setManualBack] = useState<string | null>(null);
  const [uploadingManual, setUploadingManual] = useState(false);
  const frontInputRef = useRef<HTMLInputElement | null>(null);
  const backInputRef = useRef<HTMLInputElement | null>(null);

  const conf = booking.confirmation;
  const badge = getConfirmationBadgeMeta(booking);
  const detailsChanged = hasBookingChangedSinceSigned(booking);
  const phone = booking.customer?.phone ?? '';
  const canViewModal = Boolean(
    conf && (conf.signed_at || conf.id_front_path || conf.id_back_path || conf.id_deleted_at)
  );
  const isFormReadyToConfirm =
    badge.state === 'received' ||
    badge.state === 'check_id' ||
    badge.state === 'needs_resign' ||
    badge.state === 'id_deleted';
  const confirmationSentForCurrentForm = Boolean(
    conf?.confirmation_message_sent_at &&
      (!conf.signed_at ||
        new Date(conf.confirmation_message_sent_at).getTime() >=
          new Date(conf.signed_at).getTime())
  );

  useEffect(() => {
    setLatestLinkUrl(null);
    setCopiedRecently(false);
  }, [booking.id]);

  useEffect(() => {
    if (!conf?.token_expires_at) {
      setLatestLinkUrl(null);
      setCopiedRecently(false);
    }
  }, [conf?.token_expires_at]);

  useEffect(() => {
    if (isFormReadyToConfirm) {
      setManualOpen(false);
    }
  }, [isFormReadyToConfirm]);

  if (booking.status === 'cancelled') return null;

  async function handleSendEntryFormWhatsApp() {
    setSendingLink(true);
    try {
      const result = await createConfirmationLink({
        bookingId: booking.id,
        purpose: 'full_confirmation',
      });
      setLatestLinkUrl(result.url);
      onConfirmationUpdated(result.confirmation);
      const msg = buildEntryFormWhatsAppMessage(booking, result.url);
      if (phone) {
        window.open(toWhatsAppUrl(phone, msg), '_blank', 'noopener,noreferrer');
        toast.success('Entry form link created & opened in WhatsApp');
      } else {
        const copied = await copyTextSafely(result.url);
        if (copied) {
          toast.success('Link copied (no guest phone found)');
        } else {
          toast.success('Link generated below — tap Copy or Open');
        }
      }
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Unable to create entry form link.');
    } finally {
      setSendingLink(false);
    }
  }

  async function handleCopyLink() {
    if (isFormReadyToConfirm && !latestLinkUrl) {
      return;
    }
    setCopyingLink(true);
    try {
      let url = latestLinkUrl;
      if (!url) {
        const result = await createConfirmationLink({
          bookingId: booking.id,
          purpose: 'full_confirmation',
        });
        url = result.url;
        setLatestLinkUrl(url);
        onConfirmationUpdated(result.confirmation);
      }
      const copied = await copyTextSafely(url);
      if (copied) {
        setCopiedRecently(true);
        window.setTimeout(() => setCopiedRecently(false), 2000);
        toast.success('Entry form link copied');
      } else {
        toast.warning('Link generated below — tap Copy or Open');
      }
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Unable to copy link.');
    } finally {
      setCopyingLink(false);
    }
  }

  async function handleSendBookingConfirmedWhatsApp() {
    if (!phone) {
      toast.warning('Add a guest phone number first.');
      return;
    }
    const msg = buildBookingConfirmedWhatsAppMessage(booking);
    window.open(toWhatsAppUrl(phone, msg), '_blank', 'noopener,noreferrer');

    setSendingConfirm(true);
    try {
      const res = await markConfirmationMessageSent(booking.id);
      onConfirmationUpdated(res.confirmation);
      toast.success('Confirmation message opened in WhatsApp');
    } catch {
      toast.warning('Opened WhatsApp, but failed to log timestamp.');
    } finally {
      setSendingConfirm(false);
    }
  }

  async function handlePickManualFile(
    e: ChangeEvent<HTMLInputElement>,
    side: 'front' | 'back'
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readAndCompressFile(file);
      if (side === 'front') setManualFront(dataUrl);
      else setManualBack(dataUrl);
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Unable to read image.');
    }
  }

  async function handleUploadManual() {
    if (!manualFront) {
      toast.warning('Select the front ID photo.');
      return;
    }
    if (manualDocType === 'emirates_id' && !manualBack) {
      toast.warning('Select the back Emirates ID photo.');
      return;
    }
    setUploadingManual(true);
    try {
      const res = await uploadIdManually({
        bookingId: booking.id,
        documentType: manualDocType,
        frontDataUrl: manualFront,
        backDataUrl: manualDocType === 'emirates_id' ? manualBack! : undefined,
      });
      onConfirmationUpdated(res.confirmation);
      setManualFront(null);
      setManualBack(null);
      setManualOpen(false);
      toast.success('ID uploaded securely (auto-deletes 2 days post-stay)');
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Manual ID upload failed.');
    } finally {
      setUploadingManual(false);
    }
  }

  return (
    <div className="ops-card space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          className="text-[13px] font-semibold uppercase tracking-wide"
          style={{ color: 'var(--color-graphite)' }}
        >
          Entry Form &amp; Emirates ID
        </h2>
        <span
          className={badge.pillClass}
          style={
            badge.state === 'not_sent'
              ? {
                  backgroundColor: 'var(--color-bone)',
                  color: 'var(--color-graphite)',
                  border: '1px solid var(--color-moss)',
                }
              : undefined
          }
        >
          {badge.label}
        </span>
      </div>

      {detailsChanged && (
        <div
          className="rounded-[14px] border p-3 flex items-start gap-2"
          style={{ backgroundColor: 'var(--color-peach)', borderColor: '#d9a66c' }}
        >
          <AlertTriangle size={15} strokeWidth={2.2} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p className="text-[12px] font-medium leading-snug" style={{ color: 'var(--color-charcoal)' }}>
            Property, dates, guests, amount, or security deposit changed since this form was signed. Send an updated link if the guest needs to re-sign.
          </p>
        </div>
      )}

      {conf?.id_check_warning && !conf.id_deleted_at && (
        <div
          className="rounded-[14px] border p-3 flex items-start gap-2"
          style={{ backgroundColor: 'var(--color-peach)', borderColor: '#d9a66c' }}
        >
          <AlertTriangle size={15} strokeWidth={2.2} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p className="text-[12px] font-medium leading-snug" style={{ color: 'var(--color-charcoal)' }}>
            On-device check flagged this ID photo. Please open and inspect it carefully before confirming.
          </p>
        </div>
      )}

      {/* Primary Action when Guest Form & ID Received: Send Official Booking Confirmation */}
      {isFormReadyToConfirm && (
        <div
          className="rounded-[16px] border p-3 space-y-2"
          style={{
            backgroundColor: 'var(--color-forest-ink)',
            borderColor: 'var(--color-forest-ink)',
            color: 'var(--color-bone)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12.5px] font-semibold" style={{ color: 'var(--color-vivid-lime)' }}>
              {confirmationSentForCurrentForm
                ? 'Booking confirmation sent'
                : 'Ready to send booking confirmation'}
            </p>
            {confirmationSentForCurrentForm && conf?.confirmation_message_sent_at && (
              <span className="ops-tabular text-[11px]" style={{ opacity: 0.85 }}>
                {formatPaymentTimestamp(conf.confirmation_message_sent_at)}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={sendingConfirm}
            onClick={() => void handleSendBookingConfirmedWhatsApp()}
            className="ops-pressable flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border-0 text-[13.5px] font-semibold cursor-pointer disabled:opacity-60"
            style={{
              backgroundColor: 'var(--color-vivid-lime)',
              color: 'var(--color-forest-ink)',
            }}
          >
            <Send size={15} strokeWidth={2.2} aria-hidden="true" />
            {confirmationSentForCurrentForm
              ? 'Resend Booking Confirmation'
              : 'Send Booking Confirmation'}
          </button>
        </div>
      )}

      {/* Entry Form Request Actions */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={sendingLink}
          onClick={() => void handleSendEntryFormWhatsApp()}
          className={`${isFormReadyToConfirm ? 'ops-btn-secondary' : 'ops-btn-primary'} flex-1 !min-h-[44px] !px-4 !text-[13.5px]`}
        >
          {sendingLink ? (
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          ) : (
            <MessageCircle size={15} strokeWidth={2} aria-hidden="true" />
          )}
          {detailsChanged
            ? 'Send Updated Form'
            : conf?.token_sent_at
              ? 'Resend Entry Form'
              : 'Send Entry Form'}
        </button>

        {!isFormReadyToConfirm && (
          <button
            type="button"
            disabled={copyingLink}
            onClick={() => void handleCopyLink()}
            aria-label="Copy entry form link"
            className="ops-btn-secondary !min-h-[44px] !px-3.5 !text-[13px]"
          >
            {copiedRecently ? (
              <Check size={15} strokeWidth={2.2} style={{ color: 'var(--color-forest-ink)' }} aria-hidden="true" />
            ) : (
              <Copy size={15} strokeWidth={2} aria-hidden="true" />
            )}
            {copiedRecently ? 'Copied' : 'Copy Link'}
          </button>
        )}

        {isFormReadyToConfirm && canViewModal && (
          <button
            type="button"
            onClick={() => setViewerOpen(true)}
            className="ops-btn-secondary flex-1 !min-h-[44px] !px-3.5 !text-[13px]"
          >
            <Eye size={15} strokeWidth={2} aria-hidden="true" />
            View ID &amp; Signed Form
          </button>
        )}
      </div>

      {/* Inline Active Guest Link box (avoids token rotation on copy/open) */}
      {latestLinkUrl && (
        <div
          className="rounded-[14px] border p-3 space-y-2"
          style={{ backgroundColor: 'var(--color-bone)', borderColor: 'var(--color-moss)' }}
        >
          <p
            className="text-[11.5px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--color-graphite)' }}
          >
            Active Guest Link
          </p>
          <div className="flex items-center gap-2">
            <p
              className="flex-1 min-w-0 select-all truncate rounded-[10px] border px-2.5 py-2 text-[12px] font-mono"
              style={{
                backgroundColor: 'var(--color-white)',
                borderColor: 'var(--color-moss)',
                color: 'var(--color-charcoal)',
              }}
              title={latestLinkUrl}
            >
              {latestLinkUrl}
            </p>
            {isFormReadyToConfirm && (
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                aria-label="Copy resent entry form link"
                className="ops-btn-secondary shrink-0 !min-h-[38px] !px-3 !text-[12.5px]"
              >
                {copiedRecently ? (
                  <Check size={14} strokeWidth={2.2} style={{ color: 'var(--color-forest-ink)' }} aria-hidden="true" />
                ) : (
                  <Copy size={14} strokeWidth={2} aria-hidden="true" />
                )}
                {copiedRecently ? 'Copied' : 'Copy'}
              </button>
            )}
            <a
              href={latestLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ops-btn-secondary shrink-0 !min-h-[38px] !px-3.5 !text-[12.5px] no-underline"
            >
              <ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
              Open
            </a>
          </div>
        </div>
      )}

      {/* View ID / Manual Upload row (before form is submitted) */}
      {!isFormReadyToConfirm && (
        <div className="flex flex-wrap gap-2">
          {canViewModal && (
            <button
              type="button"
              onClick={() => setViewerOpen(true)}
              className="ops-btn-secondary flex-1 !min-h-[42px] !px-3.5 !text-[13px]"
            >
              <Eye size={15} strokeWidth={2} aria-hidden="true" />
              View ID &amp; Signed Form
            </button>
          )}

          <button
            type="button"
            onClick={() => setManualOpen((v) => !v)}
            className="ops-btn-secondary flex-1 !min-h-[42px] !px-3.5 !text-[13px]"
          >
            <Upload size={15} strokeWidth={2} aria-hidden="true" />
            {manualOpen ? 'Cancel Upload' : 'Upload ID Manually'}
          </button>
        </div>
      )}

      {/* Manual Upload Fallback Panel */}
      {!isFormReadyToConfirm && manualOpen && (
        <div
          className="rounded-[16px] border p-3.5 space-y-3"
          style={{ backgroundColor: 'var(--color-bone)', borderColor: 'var(--color-moss)' }}
        >
          <p className="text-[12px] font-medium" style={{ color: 'var(--color-graphite)' }}>
            Use this if the guest sent their ID directly in WhatsApp chat. Auto-deleted 2 days after check-out.
          </p>

          <div
            className="flex gap-1 rounded-full border p-1"
            style={{ backgroundColor: 'var(--color-white)', borderColor: 'var(--color-moss)' }}
          >
            <button
              type="button"
              onClick={() => setManualDocType('emirates_id')}
              className="flex-1 min-h-[36px] rounded-full text-[12px] font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  manualDocType === 'emirates_id' ? 'var(--color-forest-ink)' : 'transparent',
                color:
                  manualDocType === 'emirates_id' ? 'var(--color-bone)' : 'var(--color-charcoal)',
              }}
            >
              Emirates ID
            </button>
            <button
              type="button"
              onClick={() => setManualDocType('passport')}
              className="flex-1 min-h-[36px] rounded-full text-[12px] font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  manualDocType === 'passport' ? 'var(--color-forest-ink)' : 'transparent',
                color:
                  manualDocType === 'passport' ? 'var(--color-bone)' : 'var(--color-charcoal)',
              }}
            >
              Passport
            </button>
          </div>

          <input
            ref={frontInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handlePickManualFile(e, 'front')}
            className="hidden"
          />
          <input
            ref={backInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handlePickManualFile(e, 'back')}
            className="hidden"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => frontInputRef.current?.click()}
              className="ops-btn-secondary !min-h-[42px] !text-[12.5px]"
              style={
                manualFront
                  ? { backgroundColor: 'var(--color-sage)', color: 'var(--color-forest-ink)' }
                  : undefined
              }
            >
              <Upload size={14} strokeWidth={2} aria-hidden="true" />
              {manualFront
                ? manualDocType === 'passport'
                  ? 'Passport Ready ✓'
                  : 'Front Ready ✓'
                : manualDocType === 'passport'
                  ? 'Pick Passport Photo'
                  : 'Pick ID Front'}
            </button>

            {manualDocType === 'emirates_id' && (
              <button
                type="button"
                onClick={() => backInputRef.current?.click()}
                className="ops-btn-secondary !min-h-[42px] !text-[12.5px]"
                style={
                  manualBack
                    ? { backgroundColor: 'var(--color-sage)', color: 'var(--color-forest-ink)' }
                    : undefined
                }
              >
                <Upload size={14} strokeWidth={2} aria-hidden="true" />
                {manualBack ? 'Back Ready ✓' : 'Pick ID Back'}
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={uploadingManual}
            onClick={() => void handleUploadManual()}
            className="ops-btn-primary w-full !min-h-[44px] !text-[13.5px]"
          >
            {uploadingManual ? 'Uploading securely...' : 'Save ID to Booking'}
          </button>
        </div>
      )}

      {viewerOpen && (
        <BookingConfirmationModal
          booking={booking}
          onConfirmationUpdated={(updated) => {
            if (updated.token_sent_at !== conf?.token_sent_at) {
              setLatestLinkUrl(null);
            }
            onConfirmationUpdated(updated);
          }}
          onClose={() => setViewerOpen(false)}
        />
      )}
    </div>
  );
}
