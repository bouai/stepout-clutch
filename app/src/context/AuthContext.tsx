import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import {
  ApiError,
  apiRequest,
  setAuthToken,
  setUnauthorizedHandler,
} from '../api';
import { clearResourceCache } from '../hooks/useCachedResource';

const SESSION_KEY = 'stepout_session_token';

export interface AuthUser {
  id: number;
  email: string;
}

/** Guests have a made-up address that no inbox can own; see the API's auth.py. */
export function isGuest(user: AuthUser): boolean {
  return user.email.endsWith('@guest.stepout.invalid');
}

interface RequestLinkResult {
  sent: boolean;
  emailEnabled: boolean;
  devToken: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  /** False until the stored session has been read and validated. */
  ready: boolean;
  /** Signed in, but the server could not be reached to confirm it. */
  offline: boolean;
  /** Try the stored session again after `offline`. */
  retry: () => Promise<void>;
  /** Start a new account with no email. It lives only on this phone. */
  startAsGuest: () => Promise<boolean>;
  /**
   * Start sign-in for an email. A local server returns a dev token so the app
   * can finish in one tap; a deployed one emails a code instead.
   */
  requestLink: (email: string) => Promise<RequestLinkResult | null>;
  /** Exchange a dev token, or an emailed code, for a session and sign in. */
  verify: (proof: { token: string } | { email: string; code: string }) => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(false);

  const signOut = useCallback(async () => {
    setUser(null);
    setAuthToken(null);
    // Never let one account's cached trips flash under the next account.
    clearResourceCache();
    try {
      await AsyncStorage.removeItem(SESSION_KEY);
    } catch {
      // Nothing stored.
    }
  }, []);

  // A 401 anywhere means the session is dead — drop to the login screen.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void signOut();
    });
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  // Restore a stored session on launch and confirm it still works.
  const restore = useCallback(async () => {
    setReady(false);
    setOffline(false);
    try {
      const token = await AsyncStorage.getItem(SESSION_KEY);
      if (token) {
        setAuthToken(token);
        setUser(await apiRequest<AuthUser>('/auth/me'));
      }
    } catch (error) {
      // Only a 401 means the session is gone, and the handler above has already
      // signed out. Anything else is the server being away. Showing the login
      // screen then would invite "Get Started", which makes a new account and
      // replaces the only key to this one.
      if (!(error instanceof ApiError && error.status === 401)) setOffline(true);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    restore();
  }, [restore]);

  async function requestLink(email: string): Promise<RequestLinkResult | null> {
    try {
      return await apiRequest<RequestLinkResult>('/auth/request-link', {
        method: 'POST',
        body: { email },
      });
    } catch {
      return null;
    }
  }

  async function openSession(path: string, body?: object): Promise<boolean> {
    try {
      const session = await apiRequest<{ sessionToken: string; user: AuthUser }>(path, {
        method: 'POST',
        body,
      });
      setAuthToken(session.sessionToken);
      await AsyncStorage.setItem(SESSION_KEY, session.sessionToken);
      setUser(session.user);
      return true;
    } catch {
      return false;
    }
  }

  const startAsGuest = () => openSession('/auth/guest');
  const verify: AuthContextValue['verify'] = (proof) => openSession('/auth/verify', proof);

  async function logout(): Promise<void> {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Even if the server call fails, drop the local session below.
    }
    await signOut();
  }

  return (
    <AuthContext.Provider value={{
        user,
        ready,
        offline,
        retry: restore,
        startAsGuest,
        requestLink,
        verify,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
