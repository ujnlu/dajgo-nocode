// `Produto.ativo requires distinct media across initial records` -- on a boolean.
//
// The fixture validator decides "is this a picture column" from the field's name and label
// through `IMAGE_FIELD`, and the pattern had no boundaries: `logo` matched inside
// 「Ativo no catálogo」, so a boolean that is `true` on every product was refused for not
// varying its "media", and the message named the boolean, not the pattern. JavaScript's `\b`
// would not have helped -- it only knows ASCII word characters, and the `á` before `logo`
// is not one -- so the boundary is spelled as "not a letter or digit" on both sides, and a
// declared non-media type never counts whatever the column is called.
import assert from 'node:assert/strict';
import test from 'node:test';

const { looksLikeImageField } = await import('../../shared/scripts/generation-governance.mjs');

test('a word inside another word is not an image field, and a declared non-media type never is', () => {
  assert.equal(looksLikeImageField({ name: 'ativo', label: 'Ativo no catálogo', type: 'boolean' }), false);
  assert.equal(looksLikeImageField({ name: 'catalogo', label: 'Catálogo', type: 'text' }), false);
  assert.equal(looksLikeImageField({ name: 'catalogoUrl', label: 'Link do catálogo', type: 'url' }), false);
  assert.equal(looksLikeImageField({ name: 'coverage', label: 'Coverage ratio', type: 'percent' }), false);
  assert.equal(looksLikeImageField({ name: 'discovered', label: 'Discovered at', type: 'date' }), false);
  assert.equal(looksLikeImageField({ name: 'hasPhoto', label: 'Tem foto', type: 'boolean' }), false);
});

test('a picture column is still recognised by name, by label, in Chinese, and by declared type', () => {
  assert.equal(looksLikeImageField({ name: 'foto', label: 'Foto do produto', type: 'image' }), true);
  assert.equal(looksLikeImageField({ name: 'logoUrl', label: 'Logo da empresa', type: 'text' }), true);
  assert.equal(looksLikeImageField({ name: 'imagem', label: 'Imagem', type: 'image' }), true);
  assert.equal(looksLikeImageField({ name: 'photos', label: 'Product photos', type: 'text' }), true);
  assert.equal(looksLikeImageField({ name: 'cover', label: '封面', type: 'text' }), true);
  assert.equal(looksLikeImageField({ name: 'pic', label: '图片', type: 'text' }), true);
});
