const invitationPrefixes = ["/invitations/", "/service-invitations/"] as const;

/** Only known invitation and recipient handover pages may override Home. */
export function safeInvitationReturnTo(value: string | null | undefined): string {
  if (!value) return "/dashboard";
  if (/^\/handover\/[A-Za-z0-9_-]{43}$/u.test(value)) return value;
  const invitationPrefix = invitationPrefixes.find((prefix) => value.startsWith(prefix));
  if (!invitationPrefix) return "/dashboard";
  const token = value.slice(invitationPrefix.length);
  return token.length === 64 && /^[a-f0-9]+$/.test(token) ? value : "/dashboard";
}
