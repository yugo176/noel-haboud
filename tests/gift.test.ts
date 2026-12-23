import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstName, giftIn, linkTo, type Hung } from '../src/gift.ts';

const page = 'https://exemple.test/?utm=1#ancien';
const hash = (link: string) => new URL(link).hash;

test('un sapin offert arrive comme il est parti', () => {
  const balls: Hung[] = [[0, 0], [159, 3], [42, 1]];
  const link = linkTo({ palette: 1, balls, from: 'Marie-Ève' }, page);
  assert.ok(link.startsWith('https://exemple.test/#sapin='));
  assert.deepEqual(giftIn(hash(link)), { palette: 1, balls, from: 'Marie-Ève' });
});

test('un sapin complet tient dans un lien court', () => {
  const balls = Array.from({ length: 160 }, (_, i): Hung => [i, i % 5]);
  const link = linkTo({ palette: 2, balls, from: '' }, page);
  assert.ok(link.length < 360, String(link.length));
  assert.deepEqual(giftIn(hash(link)), { palette: 2, balls, from: '' });
});

test('une adresse abîmée donne le sapin de tout le monde', () => {
  const good = hash(linkTo({ palette: 0, balls: [[5, 1], [6, 2]], from: 'Léa' }, page));
  for (const bad of ['', '#', '#sapin=', '#sapin=%%%', '#sapin=AAAA', '#sapin=é', good.replace(/=(.{3}).*/, '=$1'), '#sapin=Fw']) assert.equal(giftIn(bad), null, bad);
});

test('le prénom ne laisse passer ni adresse, ni numéro, ni balise', () => {
  assert.equal(firstName('  Jean  Paul'), 'Jean Paul');
  assert.equal(firstName('<b>Léa</b> 06 12'), 'bLéab ');
  assert.equal(giftIn(`${hash(linkTo({ palette: 0, balls: [], from: '' }, page))}&de=${encodeURIComponent('http://x.fr/ 0612 '.repeat(9))}`)?.from.length! <= 24, true);
});
