"use client";

import { useEffect, useRef } from "react";

export function ListingFieldFocus({ field, tab }: { field?: string | string[]; tab: string }) {
  const scope = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (field === "destinations" || field === "processingEstimate") {
      const frame = requestAnimationFrame(() => { const control = scope.current?.closest("main")?.querySelector(`[name="${field}"]`); if (control instanceof HTMLElement) { control.focus({ preventScroll: true }); control.scrollIntoView({ block: "center" }); } });
      return () => cancelAnimationFrame(frame);
    }
    if (typeof field !== "string" || !/^(?:listing-(?:title|description|tags|product|shop|channel|market|currency|variants|media|(?:variant|price|approved-price|offer)-[a-zA-Z0-9_-]+)|publication-[a-zA-Z0-9_-]+)$/u.test(field)) return;
    const frame = requestAnimationFrame(() => {
      const control = scope.current?.closest("main")?.querySelector(`[id="${field}"]`);
      if (control instanceof HTMLElement) {
        control.focus({ preventScroll: true });
        control.scrollIntoView({ block: "center" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [field, tab]);
  return <span ref={scope} hidden aria-hidden="true" />;
}
