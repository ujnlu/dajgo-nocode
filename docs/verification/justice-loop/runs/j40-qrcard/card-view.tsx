// 名片查看页（手写）：真正的画面在 `@/components/card-surface`，两页共用同一份实现，
// 区别只在选哪一张卡 —— `/card` 可切换，`/my-card` 只画当前账号自己那张。
import { useMemo } from 'react';
import type { DomainRecord } from '@/business';
import { ReadGate, ViewRoot, navigationRolesFor, useActor, useRecords, viewReachableBy } from '@/business';
import { viewById } from '@/contract';
import { CardSurface } from '@/components/card-surface';

const PICKABLE = true;

function CardViewBody() {
  const { role } = useActor();
  const { data, isLoading } = useRecords('EmployeeCard');
  const cards = (data ?? []) as DomainRecord[];
  const params = typeof window === 'undefined' ? '' : window.location.search;
  const wanted = useMemo(() => new URLSearchParams(params).get('id'), [params]);
  return (
    <ViewRoot viewId="card-view" className="py-4" data-card-role={role}>
      <CardSurface cards={cards} pickable={PICKABLE} wanted={wanted} loading={isLoading} />
    </ViewRoot>
  );
}

export default function CardViewPage() {
  const { role, visibleViewIds } = useActor();
  const view = viewById('card-view');
  if (!view) return null;
  if (!viewReachableBy(view.id, role, navigationRolesFor(view.id), visibleViewIds)) {
    return <p data-route-denied="" className="p-6 text-sm">这个页面对你的角色不可见。</p>;
  }
  return <ReadGate entity="EmployeeCard"><CardViewBody /></ReadGate>;
}
