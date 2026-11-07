// The token from a verification link's URL (?token=<id>.<secret>), with
// copy-and-paste leftovers removed: spaces or line breaks from a wrapped
// line, quotes or brackets around it, punctuation after it. The server
// forgives the same things; this only avoids sending an empty token.
export function tokenFromSearch(search) {
  const raw = new URLSearchParams(search).get('token') ?? '';
  return raw
    .replace(/\s+/g, '')
    .replace(/^["'<([]+/, '')
    .replace(/[.,;:!?"'>)\]]+$/, '');
}

// What the page says for each way a link can fail.
export const LINK_MESSAGES = {
  link_invalid: {
    title: 'This link isn’t valid.',
    body: 'It may be incomplete or changed. Open the whole link from the email (or copy all of it into the address bar), or send a new one.',
  },
  link_expired: { title: 'This link has expired.', body: 'Links work for 24 hours. Send a new one.' },
  link_used: { title: 'This link has already been used.', body: 'Each link works once.' },
};
