export interface GoogleContactResult {
  resourceName: string;
  displayName: string;
  /** First phone number, normalized to E.164 by the Edge Function (null if none) */
  phone: string | null;
}

export interface GoogleContactSyncResult {
  ok: boolean;
  action: 'created' | 'updated' | 'linked';
  resourceName: string;
  displayName: string;
}
