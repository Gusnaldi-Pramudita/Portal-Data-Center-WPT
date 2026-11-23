import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api("/api/auth/me")
      .then((result) => {
        setUser(result.user);
        setDemoEnabled(Boolean(result.demoEnabled));
      })
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);

  const value = useMemo(() => ({ user, setUser, demoEnabled, ready, logout: () => setUser(null) }), [user, demoEnabled, ready]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth harus digunakan di dalam AuthProvider.");
  return value;
}
