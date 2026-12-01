const invitationPrefix = "/invitations/";

/** Only invitation pages may override the normal post-authentication destination. */
export function safeInvitationReturnTo(value: string | null | undefined): string {
  if (!value?.startsWith(invitationPrefix)) return "/dashboard";
  const token = value.slice(invitationPrefix.length);
  return token.length === 64 && /^[a-f0-9]+$/.test(token) ? value : "/dashboard";
}
