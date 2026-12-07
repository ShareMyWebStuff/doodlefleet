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

/** Default sign-in resumes a shop; explicit authorised app pages retain context. */
export function safeSignInReturnTo(value: string | null | undefined): string {
  if (!value) return "/seller-home";
  const invitation = safeInvitationReturnTo(value);
  if (invitation !== "/dashboard") return invitation;
  if (["/dashboard", "/dashboard#create-draft", "/seller-home", "/admin", "/work", "/service/assigned-work"].includes(value)) return value;
  if (value.length > 4096 || /[\\\u0000-\u0020\u007f]/u.test(value)) return "/seller-home";
  if (!/^\/workspaces\/[A-Za-z0-9_-]{1,200}(?:\/[A-Za-z0-9_-]{1,200})*$/u.test(value.split(/[?#]/u, 1)[0])) return "/seller-home";
  try {
    const url = new URL(value, "https://doodlefleet.invalid");
    if (url.origin !== "https://doodlefleet.invalid" || !/^\/workspaces\/[A-Za-z0-9_-]{1,200}(?:\/[A-Za-z0-9_-]{1,200})*$/u.test(url.pathname)) return "/seller-home";
    if (url.hash && !/^#[A-Za-z0-9_-]{1,100}$/u.test(url.hash)) return "/seller-home";
    return value;
  } catch { return "/seller-home"; }
}
