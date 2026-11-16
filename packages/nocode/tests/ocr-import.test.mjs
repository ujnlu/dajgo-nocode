import test from 'node:test';
import assert from 'node:assert/strict';

test('low-confidence OCR is review-only', async () => {
  const { ocrReviewPlan } = await import('../template-fragment/structures/ocr-import.ts');
  const result = ocrReviewPlan({
    text: '姓名  金额\n张三  1?80',
    confidence: 42,
  }, 70);
  assert.equal(result.confirmable, false);
  assert.deepEqual(result.table.header, ['姓名', '金额']);
  assert.deepEqual(result.table.rows, [['张三', '1?80']]);
});
test('recognition is lazy and always terminates its worker', async () => {
  const { recognizeImportImage } = await import('../template-fragment/structures/ocr-import.ts');
  const calls = [];
  const worker = {
    recognize: async () => ({ data: { text: '姓名,金额\n张三,1980', confidence: 96 } }),
    terminate: async () => { calls.push('terminate'); },
  };
  const result = await recognizeImportImage(new Uint8Array([1]), {
    languages: ['chi_sim', 'eng'],
    createWorker: async languages => {
      calls.push(languages);
      return worker;
    },
  });
  assert.deepEqual(calls, [['chi_sim', 'eng'], 'terminate']);
  assert.equal(result.confirmable, true);
  assert.deepEqual(result.table.rows, [['张三', '1980']]);
});
