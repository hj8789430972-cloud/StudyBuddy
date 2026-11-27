import { createContext, useContext, useEffect, useState } from 'react';
import { api, getStoredToken, setStoredToken } from '../api/client.js';
import { useTheme } from './ThemeContext.jsx';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [aiStatus, setAiStatus] = useState({ aiMode: 'mock', model: 'mock-local-engine' });
  const { setTheme } = useTheme();

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const health = await api.health().catch(() => null);
        if (active && health) {
          setAiStatus({ aiMode: health.aiMode, model: health.model });
        }
        const token = getStoredToken();
        if (token) {
          const data = await api.me();
          if (active) {
            setUser(data.user);
            if (data.user?.theme) setTheme(data.user.theme);
          }
        }
      } catch {
        setStoredToken(null);
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [setTheme]);

  async function login(email, password) {
    const data = await api.login({ email, password });
    setStoredToken(data.token);
    setUser(data.user);
    if (data.user?.theme) setTheme(data.user.theme);
    return data.user;
  }

  async function register(name, email, password) {
    const data = await api.register({ name, email, password });
    setStoredToken(data.token);
    setUser(data.user);
    return data.user;
  }

  async function loginDemo() {
    const data = await api.demoLogin();
    setStoredToken(data.token);
    setUser(data.user);
    if (data.user?.theme) setTheme(data.user.theme);
    return data.user;
  }

  async function updateUserSettings(updates) {
    const data = await api.updateSettings(updates);
    setUser(data.user);
    if (updates.theme) setTheme(updates.theme);
    return data.user;
  }

  function logout() {
    setStoredToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        aiStatus,
        login,
        register,
        loginDemo,
        updateUserSettings,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

