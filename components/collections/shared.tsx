"use client";

import type { ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";

export const collectionField = "mt-2 min-h-11 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60";
export const collectionButton = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50";
export function CollectionField({ label, children }: { label: string; children: ReactNode }) { return <label className="block min-w-0 text-sm font-medium">{label}{children}</label>; }
export function CollectionFeedback({ error, message }: { error: string; message: string }) { return <>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}</>; }
export function useCollectionSave(failureMessage = "The collection or set could not be saved.") { return useWorkspaceSave(failureMessage); }
