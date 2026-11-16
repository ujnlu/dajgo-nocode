// 种子数据给必填 file 字段造的那个值，服务端收不收。
//
// 判据不在这个文件里：它 `import` 服务端真正那一个校验函数
// (`upload-values.ts` 的 `uploadValueProblem`)，把 `valueForField` 造出来的值原样喂进去。
// 复制一份「要有 64 位 hex」的正则到这里是这套测试翻过好几次的错——判据一旦有两份，
// 服务端那份收紧之后，这里仍然是绿的，而每一行种子数据都写不进去。
//
// 修之前：`valueForField` 造 `data:text/plain;charset=utf-8;name=<n>;base64,<payload>`，
// 少 `;sha256=`，服务端最后第二道检查以 `模板文件 缺少 SHA-256 哈希` 拒绝——于是**每一个
// 带必填 file 字段的实体**种子行都进不去，`smoke` 在那种题上报一片假 blocked。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { valueForField } from '../scripts/fixtures.mjs';
import { sharedFile } from './paths.mjs';

const { uploadValueProblem } = await import(pathToFileURL(await sharedFile(
  'ProviderAdapters', 'local-sqlite', 'server', 'manus-domain', 'upload-values.ts',
)).href);

// 服务端按 `sourceType` 分支，契约那边叫 `type`。两个名字都带上，喂给各自的读取方。
const requiredFileField = (type = 'file') => ({
  name: 'template', label: '模板文件', type, sourceType: type, required: true,
});

for (const type of ['file', 'attachment', 'document']) {
  test(`必填 ${type} 字段的种子值能过服务端那道校验`, () => {
    const value = valueForField(requiredFileField(type), 0, true, null, '归档版式');
    assert.equal(typeof value, 'string', '必填的 file 字段不能没有值——种子门会拒掉这条记录');
    // 这一行是这个文件的全部意义：服务端自己说收不收。
    assert.equal(
      uploadValueProblem(requiredFileField(type), value), null,
      `服务端拒绝了种子数据造的值：${uploadValueProblem(requiredFileField(type), value)}`,
    );
  });
}

test('摘要是真算出来的，不是一个常量 hex', () => {
  // 两条记录的正文不同（identity 进了正文），所以摘要必须也不同。一个写死的常量在这里会
  // 被抓住，而它在服务端那边的表现是「摘要不匹配」而不是「缺摘要」——同样每行都写不进去。
  const first = valueForField(requiredFileField(), 0, true, null, '归档版式');
  const second = valueForField(requiredFileField(), 0, true, null, '发货单');
  const digestOf = value => /;sha256=([0-9a-f]{64})/u.exec(value)?.[1] ?? null;
  assert.notEqual(digestOf(first), digestOf(second), '两份不同的字节不该有同一个摘要');

  // 而且真的对得上它自己那段字节：解出负载重算一遍。
  for (const value of [first, second]) {
    const payload = value.slice(value.indexOf(';base64,') + ';base64,'.length);
    assert.equal(
      createHash('sha256').update(Buffer.from(payload, 'base64')).digest('hex'),
      digestOf(value),
      '摘要必须是对这一段负载算出来的',
    );
  }
});

test('值仍然是一个打得开的 data URL——加了参数没弄坏负载', () => {
  const value = valueForField(requiredFileField(), 0, false, null, 'Archive layout');
  assert.ok(value.startsWith('data:text/plain;charset=utf-8;'), value);
  assert.ok(value.includes(';base64,'), 'base64 段必须还在,否则这个附件下载不下来');
  const payload = value.slice(value.indexOf(';base64,') + ';base64,'.length);
  assert.match(Buffer.from(payload, 'base64').toString('utf8'), /Upload a real file to replace it\./u);
});

test('非必填的 file 字段照旧不造值——absent 才是诚实的答案', () => {
  assert.equal(
    valueForField({ ...requiredFileField(), required: false }, 0, true, null, '归档版式'),
    undefined,
  );
});
