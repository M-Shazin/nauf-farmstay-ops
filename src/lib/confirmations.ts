import { supabase } from './supabase.ts';
import type {
  BookingConfirmationRecord,
  BookingTermsClause,
  BookingTermsTemplate,
  IdDocumentType,
} from '../types/bookings';

export {
  buildBookingConfirmedWhatsAppMessage,
  buildEntryFormWhatsAppMessage,
  buildIdReuploadWhatsAppMessage,
  getConfirmationBadgeMeta,
  getConfirmationBadgeState,
  hasBookingChangedSinceSigned,
  type ConfirmationBadgeMeta,
  type ConfirmationBadgeState,
} from './confirmationsLogic.ts';

export function getConfirmAppBaseUrl(): string {
  const envUrl = (import.meta.env?.VITE_CONFIRM_APP_URL ?? '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;
  return 'http://localhost:5174';
}

async function invokeStaffAction<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('booking-confirmation-staff', {
    body,
  });

  if (error) {
    let msg = error.message || 'Request failed.';
    if (
      'context' in error &&
      error.context &&
      typeof (error.context as Response).json === 'function'
    ) {
      try {
        const parsed = await (error.context as Response).json();
        if (parsed?.message) msg = parsed.message;
      } catch {
        // Ignore parse failure
      }
    }
    throw new Error(msg);
  }

  return data as T;
}

export async function createConfirmationLink(params: {
  bookingId: string;
  purpose?: 'full_confirmation' | 'id_reupload';
  reuploadReason?: string;
}): Promise<{
  url: string;
  expires_at: string;
  confirmation: BookingConfirmationRecord;
}> {
  return await invokeStaffAction({
    action: 'create_link',
    booking_id: params.bookingId,
    purpose: params.purpose ?? 'full_confirmation',
    reupload_reason: params.reuploadReason,
    base_url: getConfirmAppBaseUrl(),
  });
}

export async function getConfirmationSignedUrls(bookingId: string): Promise<{
  id_front_url: string | null;
  id_back_url: string | null;
  signature_url: string | null;
  expires_in: number;
}> {
  return await invokeStaffAction({
    action: 'get_signed_urls',
    booking_id: bookingId,
  });
}

export async function uploadIdManually(params: {
  bookingId: string;
  documentType: IdDocumentType;
  frontDataUrl: string;
  backDataUrl?: string;
}): Promise<{ confirmation: BookingConfirmationRecord }> {
  return await invokeStaffAction({
    action: 'upload_id_manual',
    booking_id: params.bookingId,
    document_type: params.documentType,
    front_data_url: params.frontDataUrl,
    back_data_url: params.backDataUrl,
  });
}

export async function deleteIdNow(bookingId: string): Promise<{
  confirmation: BookingConfirmationRecord;
}> {
  return await invokeStaffAction({
    action: 'delete_id_now',
    booking_id: bookingId,
  });
}

export async function markConfirmationMessageSent(bookingId: string): Promise<{
  confirmation: BookingConfirmationRecord;
}> {
  return await invokeStaffAction({
    action: 'mark_confirmation_sent',
    booking_id: bookingId,
  });
}

export async function fetchVapidPublicKey(): Promise<string | null> {
  const res = await invokeStaffAction<{ public_key: string | null }>({
    action: 'get_vapid_public_key',
  });
  return res.public_key ?? null;
}

export async function sendTestPush(): Promise<{
  configured: boolean;
  sent: number;
  failed: number;
}> {
  return await invokeStaffAction({
    action: 'test_push',
  });
}

export async function fetchActiveTermsTemplate(): Promise<BookingTermsTemplate> {
  const { data, error } = await supabase
    .from('booking_terms_templates')
    .select('id, version, title, clauses, is_active, updated_by, created_at, updated_at')
    .eq('is_active', true)
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to load booking terms template.');
  }

  return {
    ...(data as Omit<BookingTermsTemplate, 'clauses'>),
    clauses: Array.isArray(data.clauses) ? (data.clauses as BookingTermsClause[]) : [],
  };
}

export async function saveBookingTermsTemplate(
  title: string,
  clauses: Array<{ text: string }>
): Promise<BookingTermsTemplate> {
  const { data, error } = await supabase.rpc('save_booking_terms_template', {
    p_title: title,
    p_clauses: clauses,
  });

  if (error || !data) {
    throw new Error(error?.message || 'Unable to save booking terms template.');
  }

  const row = data as Omit<BookingTermsTemplate, 'clauses'> & { clauses: unknown };
  return {
    ...row,
    clauses: Array.isArray(row.clauses) ? (row.clauses as BookingTermsClause[]) : [],
  };
}
