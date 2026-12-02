"use client";

import { useState } from "react";
import Image from "next/image";
import { mediaButton, mediaKinds, orderedMedia } from "@/components/media-packs/shared";
import type { MediaPackItemRecord } from "@/lib/media-packs/service";

export function MediaGallery({ items, heroId, imageUrl }: { items: MediaPackItemRecord[]; heroId: string | null; imageUrl: (item: MediaPackItemRecord) => string }) {
  const [selectedId, setSelectedId] = useState(heroId); const ordered = orderedMedia(items, heroId); const selected = ordered.find((item) => item.id === selectedId) ?? ordered.find((item) => item.id === heroId) ?? ordered[0];
  if (!selected) return <p className="mt-4 text-sm text-muted-foreground">Add images to preview the buyer-facing gallery.</p>;
  return <div className="mt-4 space-y-4"><figure className="min-w-0 rounded-lg border p-3"><Image unoptimized src={imageUrl(selected)} width={selected.source.width} height={selected.source.height} alt={selected.altText || `Alt text not yet supplied: ${selected.source.label}`} className="max-h-[34rem] w-full object-contain" /><figcaption className="mt-3 text-sm [overflow-wrap:anywhere]">{selected.id === heroId ? "Hero · " : ""}{mediaKinds[selected.kind]} · {selected.altText || "Alt text still needed"}</figcaption></figure><ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">{ordered.map((item, index) => <li key={item.id} className="min-w-0"><button type="button" className={mediaButton + " w-full min-w-0 p-2 aria-[pressed=true]:border-primary aria-[pressed=true]:bg-accent"} aria-pressed={item.id === selected.id} aria-label={`Preview image ${index + 1}${item.id === heroId ? ", hero" : ""}: ${mediaKinds[item.kind]}`} onClick={() => setSelectedId(item.id)}><Image unoptimized src={imageUrl(item)} width={item.source.width} height={item.source.height} alt={item.altText || `${mediaKinds[item.kind]} awaiting alt text`} className="aspect-[4/3] w-full rounded object-contain" /><span className="mt-2 block text-xs">{index + 1}{item.id === heroId ? " · Hero" : ""} · {mediaKinds[item.kind]}</span></button></li>)}</ol>{!heroId && <p className="text-sm text-destructive">Choose a hero image. It will appear first in the buyer-facing gallery.</p>}</div>;
}
