// Nigerian phone numbers: +234 followed by 10 digits, or 0 followed by 10
// digits. Spaces, dashes, dots and brackets are ignored. Stored as +234XXXXXXXXXX.
// Returns null for anything else.
export function normalizeNigerianPhone(input) {
  const compact = String(input ?? '').replace(/[\s().-]/g, '');
  const m = /^(?:\+234|0)(\d{10})$/.exec(compact);
  return m ? `+234${m[1]}` : null;
}

export const NIGERIAN_PHONE_MESSAGE = 'Enter a Nigerian phone number: +234 followed by 10 digits, or 0 followed by 10 digits (e.g. 0803 123 4567).';
