import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import {
  isAuthGateLoading,
  resolveNextSession,
  type ProfileLoadState,
} from './authState';
import type { UserProfile } from '../types/auth';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  profileError: string | null;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const INITIAL_PROFILE_STATE: ProfileLoadState = {
  userId: null,
  version: 0,
  status: 'idle',
};

async function fetchUserProfile(userId: string): Promise<{
  profile: UserProfile | null;
  error: string | null;
}> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, role, created_at')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      return {
        profile: null,
        error: error.message || 'Unable to load your operations profile.',
      };
    }

    if (!data) {
      return {
        profile: null,
        error:
          'No operations profile found for this account. Ask an administrator to provision your role.',
      };
    }

    if (data.role !== 'booking_manager' && data.role !== 'ceo') {
      return {
        profile: null,
        error: 'Invalid account role configured.',
      };
    }

    return {
      profile: data as UserProfile,
      error: null,
    };
  } catch (err) {
    return {
      profile: null,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to load your operations profile.',
    };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileState, setProfileState] = useState<ProfileLoadState>(
    INITIAL_PROFILE_STATE
  );
  const [refreshVersion, setRefreshVersion] = useState(0);

  const userId = session?.user?.id ?? null;

  useEffect(() => {
    let mounted = true;

    const applySession = (nextSession: Session | null) => {
      if (!mounted) return;
      setSession((previous) => resolveNextSession(previous, nextSession));
      setSessionReady(true);
    };

    supabase.auth
      .getSession()
      .then(({ data }) => {
        applySession(data.session);
      })
      .catch(() => {
        if (!mounted) return;
        setSessionReady(true);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      applySession(nextSession);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!sessionReady) {
      return;
    }

    if (!userId) {
      setProfile(null);
      setProfileError(null);
      setProfileState({
        userId: null,
        version: refreshVersion,
        status: 'idle',
      });
      return;
    }

    let cancelled = false;

    setProfile((previous) => (previous?.id === userId ? previous : null));
    setProfileError(null);
    setProfileState({
      userId,
      version: refreshVersion,
      status: 'loading',
    });

    void fetchUserProfile(userId).then((result) => {
      if (cancelled) return;
      setProfile(result.profile);
      setProfileError(result.error);
      setProfileState({
        userId,
        version: refreshVersion,
        status: result.profile ? 'loaded' : 'error',
      });
    });

    return () => {
      cancelled = true;
    };
  }, [sessionReady, userId, refreshVersion]);

  const loading = isAuthGateLoading({
    sessionReady,
    userId,
    profileState,
    refreshVersion,
  });

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      return error.message;
    }
    return null;
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setProfileError(null);
    setProfileState(INITIAL_PROFILE_STATE);
    setRefreshVersion(0);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    setRefreshVersion((version) => version + 1);
  }, [userId]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      loading,
      profileError,
      signIn,
      signOut,
      refreshProfile,
    }),
    [session, profile, loading, profileError, signIn, signOut, refreshProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
