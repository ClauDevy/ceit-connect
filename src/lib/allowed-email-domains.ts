export function parseAllowedEmailDomains(raw: string | undefined) {
  return (raw ?? "")
    .split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
}

export function getNormalizedEmailDomain(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const separator = normalizedEmail.lastIndexOf("@");

  if (
    separator <= 0 ||
    separator !== normalizedEmail.indexOf("@") ||
    separator === normalizedEmail.length - 1
  ) {
    return null;
  }

  return normalizedEmail.slice(separator + 1);
}

export function isEmailOnAllowedDomain(
  email: string | null | undefined,
  rawAllowedDomains: string | undefined = process.env.ALLOWED_EMAIL_DOMAINS,
) {
  if (typeof email !== "string") return false;
  const allowedDomains = parseAllowedEmailDomains(rawAllowedDomains);
  if (allowedDomains.length === 0) return false;
  const emailDomain = getNormalizedEmailDomain(email);
  return Boolean(emailDomain && allowedDomains.includes(emailDomain));
}
