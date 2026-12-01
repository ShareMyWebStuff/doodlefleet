/** An owner returns to their personal Home; members keep the explicit shared workspace. */
export function workspaceHomeHref(workspaceId: string, ownerId: string, actorId: string): string {
  return ownerId === actorId ? "/dashboard" : `/workspaces/${encodeURIComponent(workspaceId)}`;
}
