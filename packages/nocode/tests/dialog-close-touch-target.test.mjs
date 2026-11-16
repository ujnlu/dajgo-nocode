// 弹窗关闭按钮会在新增、编辑、详情和导入流程里反复出现。页面静态扫描看不到它，
// 因为弹窗关闭时节点不在 DOM；真实评测打开弹窗后会直接量到图标本身的 16px 命中区。
// 这里钉共享模板而不是某个生成应用，保证每一种行业包都拿到同一条 44px 地板。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { forgeRoot } from '../scripts/lib/assets.mjs';

test('数据库应用的弹窗关闭按钮有 44px 命中区和可访问名称', async () => {
  const forge = await forgeRoot();
  const source = await readFile(
    path.join(forge, 'templates/web-db-user/client/src/components/ui/dialog.tsx'),
    'utf8',
  );
  const close = /showCloseButton[\s\S]*?<DialogPrimitive\.Close([\s\S]*?)<\/DialogPrimitive\.Close>/u
    .exec(source)?.[1] ?? '';

  assert.ok(close, '找不到 DialogContent 自带的关闭按钮');
  assert.match(close, /\bmin-h-11\b/u, '关闭按钮高度至少 44px');
  assert.match(close, /\bmin-w-11\b/u, '关闭按钮宽度至少 44px');
  assert.match(close, /<span className="sr-only">[^<]+<\/span>/u,
    '图标按钮必须保留屏幕阅读器可读名称');
});
