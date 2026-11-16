#!/bin/bash
# 装回五张手写页 + 两道门。redomain / scaffold 会用默认渲染重写 pages/views 下的文件，
# 所以这一步在每次重派生之后都要重放一遍。
set -e
D=/tmp/j31/app/generated-app/client/src/pages/views
W=/home/ubuntu/lhs/dajago/wt-justice-r14
for f in wbs library-sync progress-board card-feed marketplace; do cp /tmp/j31/pages/$f.tsx $D/$f.tsx; done
cd $D
for f in wbs library-sync progress-board card-feed marketplace; do
  name=$(grep -oE "^function [A-Za-z]+ViewBody" $f.tsx | head -1 | awk '{print $2}')
  sed -i "s|^function ${name}() {|export default function ${name}() {|" $f.tsx
  sed -i "/^export default ${name};$/d" $f.tsx
done
# 工具接得住的两张先交给它
node $W/no-code/dajgo-nocode/nocode.mjs guard-pages /tmp/j31/app --apply >/dev/null 2>&1 || true
# 其余三张按同一形状手写守卫（工具拒绝的理由是它无从判断要加什么）
python3 - <<'PY'
import io
GUARD = '''
export default function {outer}() {{
  const view = viewById('{vid}');
  const {{ role, visibleViewIds }} = useActor();
  if (!view) return null;
  if (!viewReachableBy('{vid}', role, navigationRolesFor('{vid}'), visibleViewIds)) {{
    return (
      <div role="alert" data-route-denied="true" className="mx-auto max-w-xl p-6 sm:p-8">
        <p>
          {{pick({{
            zh: '当前角色无权查看此页面。导航中列出的，是这个角色可以打开的页面。',
            en: 'Your role cannot open this page. The navigation lists the ones it can.',
            ko: '현재 역할은 이 페이지를 열 수 없습니다. 내비게이션에는 열 수 있는 페이지가 표시됩니다.',
            tr: 'Rolünüz bu sayfayı açamıyor. Menüde açabildiği sayfalar listeleniyor.',
          }})}}
        </p>
      </div>
    );
  }}
  return (
    <ReadGate entity={{view.entities[0]}}>
      <{inner} />
    </ReadGate>
  );
}}
'''
for vid, outer in [('wbs','ScopeBreakdownViewBody'),('library-sync','LibrarySyncViewBody'),('marketplace','MarketplaceViewBody')]:
    p=f'{vid}.tsx'
    s=io.open(p,encoding='utf-8').read()
    if 'viewReachableBy' in s: continue
    inner=outer+'Body'
    s=s.replace(f'export default function {outer}() {{', f'function {inner}() {{',1)
    lines = s.split('\n')
    for i, line in enumerate(lines):
        if line.startswith('import {') and "from '@/business'" in line:
            lines[i] = line.replace(" } from '@/business';", ", useActor, navigationRolesFor, ReadGate, viewReachableBy } from '@/business';")
            lines.insert(i + 1, "import { viewById } from '@/contract';")
            lines.insert(i + 2, "import { pick } from '@/components/structures/copy';")
            break
    s = '\n'.join(lines)
    s=s.rstrip()+'\n'+GUARD.format(outer=outer,vid=vid,inner=inner)
    io.open(p,'w',encoding='utf-8').write(s)
PY
node $W/no-code/dajgo-nocode/nocode.mjs guard-pages /tmp/j31/app --apply 2>&1 | tail -1 | cut -c1-200
