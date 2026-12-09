// Ported from frontend/apps/customer/features/session/view/profile-mark.tsx (the initials rule)

export function profileInitials(
  profile: { display_name?: string | null; full_name?: string | null } | null | undefined,
): string | null {
  const name = profile?.display_name?.trim() || profile?.full_name?.trim();
  if (!name) return null;

  // First letter or digit of each word, so punctuation never becomes an initial:
  // "Operations (dev)" -> "OD", not "O(".
  const initials = name
    .split(/\s+/)
    .map((part) => part.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "")
    .filter(Boolean)
    .slice(0, 2)
    .join("");
  return initials || null;
}
