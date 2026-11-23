import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";

export function useResource(endpoint, enabled = true) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError("");
    try {
      setData(await api(endpoint));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [endpoint, enabled]);

  useEffect(() => {
    if (enabled) reload();
    else {
      setLoading(false);
      setError("");
    }
  }, [enabled, reload]);
  return { data, loading, error, reload };
}
