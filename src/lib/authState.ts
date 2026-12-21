import type { Session } from '@supabase/supabase-js';

export type ProfileLoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

export interface ProfileLoadState {
  userId: string | null;
  version: number;
  status: ProfileLoadStatus;
}

/**
 * Returns the existing session reference when Supabase re-emits the same
 * session (for example on browser tab visibility/focus recovery) so React
 * avoids unnecessary state updates.
 */
export function resolveNextSession(
  previous: Session | null,
  next: Session | null
): Session | null {
  if (!next) {
    return null;
  }

  if (
    previous &&
    previous.access_token === next.access_token &&
    previous.refresh_token === next.refresh_token &&
    previous.expires_at === next.expires_at &&
    previous.user.id === next.user.id &&
    previous.user.email === next.user.email &&
    previous.user.updated_at === next.user.updated_at
  ) {
    return previous;
  }

  return next;
}

/**
 * Determines whether the top-level AuthGate should show the full-screen
 * loading view. Once the active user's profile has resolved for the current
 * refresh version, background session refreshes or tab refocus events keep
 * this false so the mounted workspace is never torn down.
 */
export function isAuthGateLoading(params: {
  sessionReady: boolean;
  userId: string | null;
  profileState: ProfileLoadState;
  refreshVersion: number;
}): boolean {
  const { sessionReady, userId, profileState, refreshVersion } = params;

  if (!sessionReady) {
    return true;
  }

  if (!userId) {
    return false;
  }

  if (
    profileState.userId !== userId ||
    profileState.version !== refreshVersion
  ) {
    return true;
  }

  return profileState.status === 'idle' || profileState.status === 'loading';
}
