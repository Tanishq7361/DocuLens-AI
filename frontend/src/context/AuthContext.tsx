/**
 * AuthContext & Provider
 *
 * Assignee Task (Issue FE-11):
 * - Persist JWT token in localStorage under 'doculens_token'.
 * - Provide login, register, and logout functions.
 * - On initial load, fetch user profile via fetchCurrentUser().
 */

import React, { createContext, useContext, useEffect, useState } from "react";
import { UserProfile } from "../types";
import {
  clearAuthToken,
  fetchCurrentUser,
  getAuthToken,
  loginUser,
  registerUser,
  setAuthToken,
} from "../lib/api";
import {
  isLocalPreviewEnabled,
  LOCAL_PREVIEW_SESSION_TOKEN,
  LOCAL_PREVIEW_USER,
} from "../lib/localPreview";

const GUEST_MODE_KEY = "doculens_guest_mode";

export const GUEST_USER: UserProfile = {
  id: -1,
  email: "guest@doculens.ai",
  name: "Guest Visitor",
  avatar_url: null,
  auth_provider: "guest",
  is_active: true,
  created_at: new Date().toISOString(),
};

interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
  isGuest: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  enterGuestMode: () => void;
  logout: () => void;
  setSession: (token: string, user: UserProfile) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(getAuthToken());
  const [isGuest, setIsGuest] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    // Restore user session if token exists (or guest mode / local dev preview)
    const initAuth = async () => {
      const previewActive = isLocalPreviewEnabled();
      const existingToken = getAuthToken();
      if (!existingToken) {
        let guestStored = false;
        try {
          guestStored = sessionStorage.getItem(GUEST_MODE_KEY) === "true";
        } catch {
          guestStored = false;
        }
        if (guestStored) {
          setIsGuest(true);
          setUser(GUEST_USER);
        } else if (previewActive) {
          setToken(LOCAL_PREVIEW_SESSION_TOKEN);
          setUser(LOCAL_PREVIEW_USER);
        }
        setIsLoading(false);
        return;
      }
      if (previewActive && existingToken === LOCAL_PREVIEW_SESSION_TOKEN) {
        setUser(LOCAL_PREVIEW_USER);
        setIsLoading(false);
        return;
      }
      try {
        const profile = await fetchCurrentUser();
        setUser(profile);
      } catch (err) {
        if (previewActive) {
          clearAuthToken();
          setToken(LOCAL_PREVIEW_SESSION_TOKEN);
          setUser(LOCAL_PREVIEW_USER);
        } else {
          console.warn("Session restore failed, clearing token:", err);
          clearAuthToken();
          setToken(null);
          setUser(null);
        }
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);

  const clearGuestFlag = () => {
    setIsGuest(false);
    try {
      sessionStorage.removeItem(GUEST_MODE_KEY);
    } catch {
      // ignore storage errors
    }
  };

  const enterGuestMode = () => {
    clearAuthToken();
    setToken(null);
    setIsGuest(true);
    setUser(GUEST_USER);
    try {
      sessionStorage.setItem(GUEST_MODE_KEY, "true");
    } catch {
      // ignore storage errors
    }
  };

  const login = async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const data = await loginUser(email, password);
      clearGuestFlag();
      setAuthToken(data.access_token);
      setToken(data.access_token);
      setUser(data.user);
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (email: string, password: string, name?: string) => {
    setIsLoading(true);
    try {
      const data = await registerUser(email, password, name);
      clearGuestFlag();
      setAuthToken(data.access_token);
      setToken(data.access_token);
      setUser(data.user);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    clearGuestFlag();
    clearAuthToken();
    setToken(null);
    setUser(null);
  };

  const setSession = (newToken: string, newUser: UserProfile) => {
    clearGuestFlag();
    setAuthToken(newToken);
    setToken(newToken);
    setUser(newUser);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token && !!user,
        isGuest,
        isLoading,
        login,
        register,
        enterGuestMode,
        logout,
        setSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
