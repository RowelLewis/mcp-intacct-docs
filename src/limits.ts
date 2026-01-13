/**
 * Utility helpers for response size limits.
 */
export function truncateContent(text: string, maxChars: number): string {
  if (!Number.isFinite(maxChars) || maxChars <= 0) return text;
  if (text.length <= maxChars) return text;

  const notice = `\n\n[output truncated to ${maxChars} characters]`;
  const sliceLength = Math.max(0, maxChars - notice.length);

  if (sliceLength === 0) {
    // If the notice alone exceeds the limit, return the tail of the notice within the limit
    return notice.slice(notice.length - maxChars);
  }
  
  const clipped = text.slice(0, sliceLength) + notice;
  return clipped.length > maxChars ? clipped.slice(0, maxChars) : clipped;
}

export function clampLimit(value: unknown, fallback: number): number {
  const parsed = typeof value === 'string' ? Number.parseInt(value, 10) : Number(value);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return fallback;
}