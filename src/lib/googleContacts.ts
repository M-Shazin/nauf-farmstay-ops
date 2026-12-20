import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type {
  GoogleContactResult,
  GoogleContactSyncResult,
} from '../types/googleContacts';

// All Google credentials live in the `google-contacts` Edge Function secrets.
// The browser only sends the signed-in user's Supabase JWT (attached automatically).

async function invokeGoogleContacts<T>(
  body: Record<string, unknown>
): Promise<T> {
  const { data, error } = await supabase.functions.invoke('google-contacts', {
    body,
  });

  if (error) {
    let message = error.message || 'Google Contacts request failed.';
    if (error instanceof FunctionsHttpError) {
      try {
        const payload = (await error.context.json()) as { message?: string };
        if (payload?.message) message = payload.message;
      } catch {
        // keep generic message
      }
    }
    throw new Error(message);
  }

  return data as T;
}

export async function searchGoogleContacts(
  query: string
): Promise<GoogleContactResult[]> {
  const result = await invokeGoogleContacts<{
    contacts: GoogleContactResult[];
  }>({ action: 'search', query });
  return result.contacts ?? [];
}

export async function syncGoogleContact(
  customerId: string
): Promise<GoogleContactSyncResult> {
  return invokeGoogleContacts<GoogleContactSyncResult>({
    action: 'sync',
    customer_id: customerId,
  });
}
