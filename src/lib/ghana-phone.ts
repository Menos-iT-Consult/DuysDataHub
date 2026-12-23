export function normalizeGhanaPhoneNumber(value: string): string | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const compact = trimmed.replace(/[\s()-]/g, "");
  if (!/^(?:\+?233\d{9}|0\d{9})$/.test(compact)) return undefined;

  const digits = compact.replace(/\D/g, "");
  return digits.startsWith("0") ? `233${digits.slice(1)}` : digits;
}
