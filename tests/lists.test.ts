import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { check } from '../lib/wishes/filter.ts';
import { needsCare } from '../lib/wishes/rude.ts';

// Les vœux de tests/lists sont rangés par famille. Le titre de chaque famille annonce le verdict attendu :
//   # ok | …        accepté
//   # mot | …       refusé avec ce code (ou lien, contact, bruit) ; « refus » : n'importe quel code
//   # douceur | …   refusé avec la réponse douce, celle du 3114
// Ensuite, une ligne par vœu ; « texte | prénom » remplit les deux champs. Pour surveiller un vœu de plus, il suffit de l'écrire là.
const folder = new URL('./lists/', import.meta.url);

/** Ce que reçoit vraiment le visiteur. */
function verdict(line: string): string {
  const [text = '', name] = line.split(' | ');
  const answer = check(text, name);
  if (answer.ok) return 'ok';
  return answer.code === 'mot' && needsCare(text) ? 'douceur' : answer.code;
}

for (const file of readdirSync(folder)) {
  describe(file, () => {
    for (const family of readFileSync(new URL(file, folder), 'utf8').split(/^# (?=\w+ \| )/m).slice(1)) {
      const [title = '', ...wishes] = family.trim().split(/\s*\n\s*/);
      const expected = title.split(' | ')[0]!;
      test(title, () => {
        const wrong = wishes.flatMap((wish) => {
          const got = verdict(wish);
          return got === expected || (expected === 'refus' && got !== 'ok') ? [] : [`${got} ← ${wish}`];
        });
        assert.ok(wishes.length > 0);
        assert.deepEqual(wrong, [], `attendu partout : ${expected}`);
      });
    }
  });
}
