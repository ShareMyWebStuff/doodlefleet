import "server-only";
import { notFound } from "next/navigation";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export async function collectionPageData<T>(read: () => Promise<T>): Promise<T> {
  try { return await read(); }
  catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
}
