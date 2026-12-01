const invitationPrefixes = ["/invitations/", "/service-invitations/"] as const;

/** Only invitation pages may override the normal post-authentication destination. */
export function safeInvitationReturnTo(value: string | null | undefined): string {
  if (!value) return "/dashboard";
  const invitationPrefix = invitationPrefixes.find((prefix) => value.startsWith(prefix));
  if (!invitationPrefix) return "/dashboard";
  const token = value.slice(invitationPrefix.length);
  return token.length === 64 && /^[a-f0-9]+$/.test(token) ? value : "/dashboard";
}
