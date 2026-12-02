"use client";

import { useLayoutEffect, useRef } from "react";

// The product arrives inside a streamed Suspense boundary, after Next's first
// hash-scroll attempt. Resolve the exact variant when that content is mounted.
export function VariantHashFocus({ productId }: { productId: string }) {
  const anchor = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    let frame = 0;
    function focusVariant() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const id = window.location.hash.slice(1);
        if (!/^variant-[a-f0-9-]{36}$/u.test(id)) return;
        const target = anchor.current?.closest("main")?.querySelector<HTMLElement>(`[id="${id}"]`);
        if (!target) return;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center" });
      });
    }
    focusVariant();
    window.addEventListener("hashchange", focusVariant);
    window.addEventListener("popstate", focusVariant);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", focusVariant);
      window.removeEventListener("popstate", focusVariant);
    };
  }, [productId]);
  return <span hidden ref={anchor} />;
}
