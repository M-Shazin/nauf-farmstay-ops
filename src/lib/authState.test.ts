import assert from 'node:assert/strict';
import test from 'node:test';
import type { Session } from '@supabase/supabase-js';
import {
  isAuthGateLoading,
  resolveNextSession,
  type ProfileLoadState,
} from './authState.ts';

function makeSession(overrides: {
  userId?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  email?: string;
  updatedAt?: string;
} = {}): Session {
  return {
    access_token: overrides.accessToken ?? 'token-1',
    refresh_token: overrides.refreshToken ?? 'refresh-1',
    expires_in: 3600,
    expires_at: overrides.expiresAt ?? 1_800_000_000,
    token_type: 'bearer',
    user: {
      id: overrides.userId ?? 'user-1',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: '2026-01-01T00:00:00Z',
      email: overrides.email ?? 'ops@example.com',
      updated_at: overrides.updatedAt ?? '2026-01-01T00:00:00Z',
    },
  };
}

test('resolveNextSession keeps previous reference when tab refocus re-emits the same session', () => {
  const initial = makeSession();
  const reemitted = makeSession();

  assert.equal(resolveNextSession(initial, reemitted), initial);
});

test('resolveNextSession updates when tokens rotate or user changes', () => {
  const initial = makeSession();
  const refreshed = makeSession({
    accessToken: 'token-2',
    refreshToken: 'refresh-2',
    expiresAt: 1_800_003_600,
  });
  const otherUser = makeSession({ userId: 'user-2' });

  assert.equal(resolveNextSession(initial, refreshed), refreshed);
  assert.equal(resolveNextSession(initial, otherUser), otherUser);
  assert.equal(resolveNextSession(initial, null), null);
});

test('isAuthGateLoading blocks until initial session and profile resolve', () => {
  const idle: ProfileLoadState = { userId: null, version: 0, status: 'idle' };

  // Cold start before getSession / INITIAL_SESSION resolves
  assert.equal(
    isAuthGateLoading({
      sessionReady: false,
      userId: null,
      profileState: idle,
      refreshVersion: 0,
    }),
    true
  );

  // Signed-out user shows LoginPage immediately
  assert.equal(
    isAuthGateLoading({
      sessionReady: true,
      userId: null,
      profileState: idle,
      refreshVersion: 0,
    }),
    false
  );

  // Signed-in user before profile effect starts or while fetching
  assert.equal(
    isAuthGateLoading({
      sessionReady: true,
      userId: 'user-1',
      profileState: idle,
      refreshVersion: 0,
    }),
    true
  );
  assert.equal(
    isAuthGateLoading({
      sessionReady: true,
      userId: 'user-1',
      profileState: { userId: 'user-1', version: 0, status: 'loading' },
      refreshVersion: 0,
    }),
    true
  );
});

test('isAuthGateLoading stays false for the same user after profile loads (including token refreshes)', () => {
  const loaded: ProfileLoadState = {
    userId: 'user-1',
    version: 0,
    status: 'loaded',
  };

  assert.equal(
    isAuthGateLoading({
      sessionReady: true,
      userId: 'user-1',
      profileState: loaded,
      refreshVersion: 0,
    }),
    false
  );
});

test('isAuthGateLoading reloads when switching to a different user or explicitly retrying profile load', () => {
  const loadedUser1: ProfileLoadState = {
    userId: 'user-1',
    version: 0,
    status: 'loaded',
  };

  // Switching account must reload profile before rendering AppShell
  assert.equal(
    isAuthGateLoading({
      sessionReady: true,
      userId: 'user-2',
      profileState: loadedUser1,
      refreshVersion: 0,
    }),
    true
  );

  // Explicit Retry bumps refreshVersion and shows loading again
  const erroredUser1: ProfileLoadState = {
    userId: 'user-1',
    version: 0,
    status: 'error',
  };
  assert.equal(
    isAuthGateLoading({
      sessionReady: true,
      userId: 'user-1',
      profileState: erroredUser1,
      refreshVersion: 0,
    }),
    false
  );
  assert.equal(
    isAuthGateLoading({
      sessionReady: true,
      userId: 'user-1',
      profileState: erroredUser1,
      refreshVersion: 1,
    }),
    true
  );
});
