"use client";

import { useLayoutEffect, useRef } from "react";

// These records arrive in a streamed Suspense boundary, after the initial
// hash-scroll attempt. Follow the existing catalogue's exact-record pattern.
export function InvoiceRecordHashFocus({ contextId }: { contextId: string }) {
  const anchor = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    let frame = 0;
    function focusRecord() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const id = window.location.hash.slice(1);
        if (!/^(?:work|movement)-[a-f0-9-]{36}$/u.test(id)) return;
        const target = anchor.current?.closest("main")?.querySelector<HTMLElement>(`[id="${id}"]`);
        if (!target) return;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center" });
      });
    }
    focusRecord();
    window.addEventListener("hashchange", focusRecord);
    window.addEventListener("popstate", focusRecord);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", focusRecord);
      window.removeEventListener("popstate", focusRecord);
    };
  }, [contextId]);
  return <span hidden ref={anchor} />;
}
