import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { matchNames, nameParts } from '../src/utils/nameMatch.js';

const cases = [
  // [ID name, bank name, expected]
  ['John Adebayo', 'ADEBAYO JOHN OLU', 'match'], // order, extra middle name
  ['ADEBAYO JOHN OLU', 'John Adebayo', 'match'], // missing middle name
  ['Chinedu Okafor', 'O. Chinedu', 'match'], // one initial
  ['O. Chinedu', 'Chinedu Okafor', 'match'],
  ['Adaeze Okafor', 'OKAFOR ADAEZE CHIOMA', 'match'],
  ['Adébáyọ̀ Jòhn', 'ADEBAYO JOHN', 'match'], // accents and tone marks
  ['Mrs. Ngozi Okonjo-Iweala', 'OKONJO IWEALA NGOZI', 'match'], // title, hyphen
  ['ngozi  okonjo', 'NGOZI OKONJO', 'match'], // case, extra spaces
  ['Chinedu Okafor', 'CHINEDU', 'partial'], // one part only
  ['Chinedu Okafor', 'CHINEDU EZE', 'partial'],
  ['John Adebayo', 'J. ADEBAYO A.', 'match'], // only one initial counts, and once
  ['John Adebayo', 'J ADEBAYO', 'match'],
  ['Chinedu Okafor', 'C. O.', 'mismatch'], // initials alone never match a name
  ['Adaeze Okafor', 'Bola Tinubu', 'mismatch'], // completely different
  ['Adaeze Okafor', 'B. Tinubu', 'mismatch'],
  ['', 'ADAEZE OKAFOR', 'mismatch'], // empty values
  ['Adaeze Okafor', '', 'mismatch'],
  [null, undefined, 'mismatch'],
  ['--- ...', 'ADAEZE', 'mismatch'],
  ['Okafor Okafor', 'OKAFOR ADAEZE', 'partial'], // each part counts once
];

describe('matchNames', () => {
  for (const [id, bank, expected] of cases) {
    test(`"${id}" vs "${bank}": ${expected}`, () => assert.equal(matchNames(id, bank), expected));
  }

  test('nameParts drops accents, punctuation and titles', () => {
    assert.deepEqual(nameParts('Dr. Ọlá-Adébáyọ̀, J.'), ['OLA', 'ADEBAYO', 'J']);
  });
});
