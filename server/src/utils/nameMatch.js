// Compares the name a bank holds for an account with the legal name on the
// seller's verified ID. Pure: no database, no network.
//
//   match     at least 2 name parts agree
//   partial   exactly 1 agrees
//   mismatch  none agree, or a name is missing
//
// Case, accents, punctuation and word order are ignored, and extra or missing
// middle names don't count against a match ("ADEBAYO JOHN OLU" = "John
// Adebayo"). One initial may stand for a name ("O. Chinedu" = "Chinedu Okafor").
// Titles (Mr, Mrs, Dr, Chief, ...) are left out.
export const NAME_MATCH_RESULTS = ['match', 'partial', 'mismatch'];

const TITLES = new Set(['MR', 'MRS', 'MS', 'MISS', 'DR', 'PROF', 'CHIEF', 'ENGR', 'SIR', 'MADAM']);

export function nameParts(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '') // accents and tone marks: é -> e, ọ -> o
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .split(' ')
    .filter((w) => w && !TITLES.has(w));
}

export function matchNames(idName, bankName) {
  const a = nameParts(idName);
  const b = nameParts(bankName);
  const fullA = a.filter((w) => w.length > 1);
  const fullB = b.filter((w) => w.length > 1);
  if (!fullA.length || !fullB.length) return 'mismatch';

  // Whole names first, each part used once.
  const leftB = [...fullB];
  const leftA = [];
  let matched = 0;
  for (const w of fullA) {
    const i = leftB.indexOf(w);
    if (i >= 0) {
      leftB.splice(i, 1);
      matched++;
    } else leftA.push(w);
  }

  // Then at most one initial, against a name on the other side not matched yet.
  const initialFits = (initials, names) => initials.some((i) => names.some((n) => n[0] === i));
  const initialsA = a.filter((w) => w.length === 1);
  const initialsB = b.filter((w) => w.length === 1);
  if (initialFits(initialsA, leftB) || initialFits(initialsB, leftA)) matched++;

  return matched >= 2 ? 'match' : matched === 1 ? 'partial' : 'mismatch';
}
