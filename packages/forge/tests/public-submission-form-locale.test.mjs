// 编译器自己写标题的那一个 View —— 公开提交表单 —— 过去只会两种语言:locale 是 en 写英文,
// 其余一律写中文。实测(意大利餐厅站,it-IT):首屏主按钮、顶部导航、页面标题都是「提交Recensione」。
// 现在按 locale 查表,查不到的回落到英文,永远不回落到中文。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

const CJK = /[㐀-鿿]/u;

async function compiler() {
  const { assetPaths } = await import('../scripts/lib/assets.mjs');
  const { scripts } = await assetPaths();
  return import(path.join(scripts, 'create-vite-app.mjs'));
}

test('the generated submission form speaks the product locale, and never Chinese by accident', async () => {
  const { publicSubmissionCopy } = await compiler();
  assert.equal(publicSubmissionCopy('it-IT').title('Recensione'), 'Invia Recensione');
  assert.equal(publicSubmissionCopy('pt-BR').title('Comentário'), 'Enviar Comentário');
  assert.equal(publicSubmissionCopy('zh-CN').title('评论'), '提交评论');
  assert.equal(publicSubmissionCopy('zh-TW').title('評論'), '提交評論');
  assert.equal(publicSubmissionCopy(undefined).title('评论'), '提交评论', 'no locale keeps the historical default');
  assert.equal(publicSubmissionCopy('en-GB').title('Review'), 'Submit Review');
  assert.equal(publicSubmissionCopy('sv-SE').title('Recension'), 'Submit Recension', 'an unknown Latin locale falls back to English');
  for (const locale of ['it-IT', 'pt-BR', 'es-ES', 'fr-FR', 'de-DE', 'nl-NL', 'da-DK', 'tr-TR', 'ru-RU', 'ar-SA', 'sv-SE', 'en-US']) {
    const copy = publicSubmissionCopy(locale);
    assert.ok(!CJK.test(copy.title('X')), `${locale} title carries Chinese: ${copy.title('X')}`);
    assert.ok(!CJK.test(copy.description), `${locale} description carries Chinese`);
  }
});

test('ensurePublicSubmissionSurfaces titles the generated form in the locale', async () => {
  const { ensurePublicSubmissionSurfaces } = await compiler();
  const definition = {
    app: {
      locale: 'it-IT',
      entities: [{ name: 'Review', label: 'Recensione', fields: [{ name: 'autore', label: 'Autore', type: 'text' }, { name: 'testo', label: 'Testo', type: 'longText' }] }],
      roles: { defaultRole: 'visitor', roles: { visitor: { entities: { Review: { read: true, create: true } } } } },
      views: [{ id: 'recensioni', type: 'EntityList', title: 'Recensioni', entity: 'Review' }],
      navigation: [{ label: 'Recensioni', view: 'recensioni' }],
    },
  };
  const upgraded = ensurePublicSubmissionSurfaces(definition, 'it-IT');
  const form = (upgraded.app.views ?? []).find(view => view.id === 'review-submission-form');
  assert.ok(form, `no generated form: ${JSON.stringify((upgraded.app.views ?? []).map(view => view.id))}`);
  assert.equal(form.title, 'Invia Recensione');
  assert.ok(!CJK.test(form.description));
});
