/** Shared checks used by forms (renderer) and by the main process. */

/** Keeps digits only. Spaces are allowed while typing; they are not stored. */
export function normaliseMobile(input: string): string {
  return input.replace(/[\s-]/g, '');
}

/** Shows 98400 00112 on screen. Anything that is not 10 digits is returned as typed. */
export function formatMobile(input: string): string {
  const digits = normaliseMobile(input);
  return /^\d{10}$/.test(digits) ? `${digits.slice(0, 5)} ${digits.slice(5)}` : input;
}

/** Returns the message from the design, or null when the number is fine. */
export function mobileError(input: string, digits = 10): string | null {
  const clean = normaliseMobile(input);
  if (!/^\d*$/.test(clean)) return 'A mobile number can only have digits.';
  if (clean.length === digits) return null;
  return `This number has only ${clean.length} digits. A mobile number needs ${digits}.`;
}

/** The link the Open map button opens, or null when the text is not a valid map link or coordinates. */
export function mapUrl(input: string): string | null {
  const text = input.trim();
  if (!isValidMapLink(text)) return null;
  if (/^-?\d/.test(text)) {
    const [lat, lng] = text.split(',').map((p) => p.trim());
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  return new URL(text).toString();
}

/** A map link (https) or "lat, lng". */
export function isValidMapLink(input: string): boolean {
  const text = input.trim();
  if (/^-?\d{1,3}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?$/.test(text)) {
    const [lat, lng] = text.split(',').map((p) => Number(p.trim()));
    return Math.abs(lat ?? 999) <= 90 && Math.abs(lng ?? 999) <= 180;
  }
  try {
    return new URL(text).protocol === 'https:';
  } catch {
    return false;
  }
}
