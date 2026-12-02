"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

// Shared by workspace forms: unchanged retries keep their identity, and a
// response from an abandoned page cannot navigate or reset a later save.
export function useWorkspaceSave(failureMessage: string) {
  const router = useRouter(); const pending = useRef(false); const generation = useRef(0);
  const request = useRef<{ input: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  useLayoutEffect(() => { const active = generation.current + 1; generation.current = active; return () => { generation.current = active + 1; pending.current = false; setBusy(false); }; }, []);
  function requestKey(input: unknown) { const serialized = JSON.stringify(input) ?? ""; if (!request.current || request.current.input !== serialized) request.current = { input: serialized, key: crypto.randomUUID() }; return request.current.key; }
  async function save<T>(url: string, method: string, body: unknown, success: string, done?: (result: T) => void, refreshPage = true) {
    if (pending.current) return; const attempt = generation.current; pending.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(url, { method, ...(method === "GET" ? {} : body instanceof FormData ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), cache: "no-store" });
      const result = await response.json(); if (attempt !== generation.current) return;
      if (!response.ok) { setError(result.error ?? failureMessage); return; }
      setMessage(success); done?.(result as T); if (refreshPage) router.refresh();
    } catch { if (attempt === generation.current) setError(`${failureMessage} Check your connection and retry.`); }
    finally { if (attempt === generation.current) { pending.current = false; setBusy(false); } }
  }
  return { busy, error, message, save, requestKey, setError };
}
