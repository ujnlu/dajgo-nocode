import { transitionReceiptFor } from './declared-state';
// Reading and changing business records.
//
// Every mutation here invalidates the domain queries on success, because the
// contract the product is verified against says a visible command must produce an
// observable result -- a persisted change, a query, a navigation. A mutation that
// fires and leaves the list showing the old row satisfies none of them, and the
// browser pass reports it as an inert action rather than as a stale cache.

import { useCallback, useMemo } from 'react';
import { trpc } from '@/lib/trpc';
import { CONTRACT } from './localized-contract';
import { useActor, usePermissions } from './actor';
import { submittableUpdate } from './update-scope';
import { availableCommands, type AvailableCommand } from './available-commands';
import { relationLabel, relationRow, type RelationTarget } from './relation-display';
import {
  incomingRelations, outgoingRelations, recordsPointingAt,
  type IncomingRelation,
} from './relation-graph';
import type { ActionContract, DomainRecord, EntityContract, FieldContract, StateMachineContract, TransitionContract } from './types';
import {
  businessOperationKeys, definitiveOperationFailure,
} from './operation-idempotency';
import { publishInitialPassword } from './initial-password';
import { publishTransitionReceipt } from './transition-receipt';
import { actionNeedsPassword, transitionNeedsPassword, useSensitiveMutation } from './sensitive-operation-security';
import { requiredTransitionInputs, useTransitionInput } from './transition-input';

function sensitiveOperationDescription(entity: string, record: DomainRecord, command: string): string {
  const definition = entityContract(entity);
  const identity = definition?.primaryField ? record[definition.primaryField] : record.id;
  return `${command} · ${definition?.label ?? entity} · ${String(identity ?? record.id)}`;
}

async function operationWithStableKey<T>(
  fingerprint: string,
  invoke: (idempotencyKey: string) => Promise<T>,
): Promise<T> {
  const idempotencyKey = businessOperationKeys.for(fingerprint);
  try {
    const result = await invoke(idempotencyKey);
    businessOperationKeys.settle(fingerprint, true);
    return result;
  } catch (error) {
    businessOperationKeys.settle(fingerprint, definitiveOperationFailure(error));
    throw error;
  }
}

// An empty entity name is not "a list of nothing" -- it is a 400 from the domain API,
// which declares `entity` as a non-empty string server-side and answers a blank one with
// a Zod `too_small`. A caller that resolves the name from the contract (a relation
// field's `relationEntity`, a View's own `entity`) can legitimately hold `''` for a
// render or two before it settles, and a shared hook cannot be called conditionally --
// so the guard belongs here: no entity, no request. Measured on a real generated app: a
// dashboard whose entry rail read `relationEntity` off a field that had none yet sent
// `manusDomain.list` an empty `entity` on every load, failing every route that rendered
// through it.
//
// `isPending`/`isLoading` are corrected the same way `useRecord` below already corrects
// them, for the same reason: a disabled query never resolves on its own, so without the
// override a page reading `if (isPending) return <Loading />` over a permanently-empty
// entity spins forever instead of reading the empty result it actually has.
// `refreshMs`: re-read on a timer while the tab is in the foreground (react-query's
// `refetchIntervalInBackground` stays off), for a View that declared `refreshSeconds`.
// A dispatch queue or an approval board that only moves on a manual reload reads as
// 「状态不同步」 to the person waiting on it; nothing else polls, so the cost is per View.
export function useRecords(entity: string, options?: { query?: string; fields?: string[]; refreshMs?: number }) {
  const query = trpc.manusDomain.list.useQuery(
    { entity, query: options?.query, fields: options?.fields },
    { enabled: entity.length > 0, refetchOnWindowFocus: false, refetchInterval: options?.refreshMs && options.refreshMs > 0 ? options.refreshMs : false },
  );
  return {
    ...query,
    isPending: entity.length > 0 && query.isPending,
    isLoading: entity.length > 0 && query.isLoading,
  };
}

// 产品自己发出去的那些提醒 —— 到期的、发失败的。
//
// 这条链路一直是完整的,只差最后一步:载荷用 `reminders` 声明「这个日期前 N 天提醒一次」,
// `projectContract` 把它带进 `contract.ts`,服务端的 `reminders.ts` + `outbox-sweep.ts` 每
// 60 秒扫一趟把到期的写进发件箱,`router.ts` 用 `outbox` / `outboxRetry` / `outboxSweep`
// 三条过程把它暴露出来 —— 然后**没有任何一个页面读它**。声明、计算、接口都在,面没有。
//
// `integrations.ts` 自己写过这件事该怎么判:「一条集成如果只有『发出去』没有『看得见』,
// 它交付时的样子和没做过一模一样」。一份交付的验收把它记成
// 「把通知/搜索/账户形成更清晰的顶部工具层」—— 那不是要一个空铃铛,是要这一段已经在跑的东西
// 露出来。
//
// 只在契约真的声明了对外出口时才查:没有声明的产品发件箱恒空,而一个恒空的铃铛就是那个空铃铛。
// 判据在契约上,不在这个 hook 的调用方 —— 两个来源都算:`reminders` 是没人点的那一半,
// `integrations` 是一条 `notify` 命令按下去的那一半,任何一个存在都意味着这里会有东西。
//
// 一个 hook 供两种读者。顶栏角标读 `outstanding`,发件箱台账读 `messages` 加下面两个 mutation
// —— 两个名字指同一条过程,是让它们各自漂走的最短路径(两份实现在这个文件里同时存在过一小时,
// 一份按 `reminders` 判、一份按 `integrations` 判,同一个产品会得到两个不同的答案)。
export type OutboxMessage = {
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly id: string;
  readonly integration: string;
  readonly kind: string;
  /** 真正跑的适配器。`mock` 表示什么都没离开这台机器。 */
  readonly adapter: string;
  readonly title: string;
  readonly body: string;
  readonly status: 'pending' | 'sent' | 'failed';
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly nextAttemptAt: number | null;
  readonly lastError: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
};

export function useOutbox(limit = 50) {
  const declared = (CONTRACT.reminders ?? []).length > 0
    || (CONTRACT.integrations ?? []).length > 0;
  const query = trpc.manusDomain.outbox.useQuery(
    { limit },
    // `businessProcedure`:未登录会 401,而未登录本来也不该看别人的提醒。
    { enabled: declared, refetchOnWindowFocus: false, refetchInterval: 15000, retry: false },
  );
  const messages = (declared && Array.isArray(query.data)
    ? query.data
    : []) as readonly OutboxMessage[];
  return {
    ...query,
    declared,
    messages,
    /** 台账那一侧读的名字,与 `messages` 同一份数据。 */
    data: messages,
    // 「还需要有人管」的那些。已发出的留在列表里可读,但不计数 —— 一个把已办事项也算进去的
    // 角标读起来永远是红的,那和没有角标是一回事。
    outstanding: messages.filter(message => message.status !== 'sent').length,
    // 没声明时查询是关的,而一个永不 resolve 的查询会让页面上的 `isPending` 永远为真 ——
    // 与 `useRecords` 对空实体名的处理同一个理由。
    isPending: declared && query.isPending,
    isLoading: declared && query.isLoading,
  };
}

// One record, by its id or by its identity -- the value of the entity's `primaryField`,
// which is what a shared link carries: `/reports/BG-HD-2026-0815` is a 报告编号, never a
// `randomUUID()`. The domain API resolves either.
//
// The three states are all returned, because a detail page has three and a hook that
// hands back two is how one ships a permanent spinner. `notFound` is the third: the id
// in the URL resolves to no record, or there is no id in the URL at all. Both used to
// arrive as `isPending: true` forever -- react-query calls a disabled query pending, and
// `if (isPending) return <加载中 />` then renders for the life of the page. A delivered
// app's report route was exactly that: `正在加载尽调报告...`, at every reload, over a URL
// that carried the 报告编号 and a read that never matched it.
//
// Draw all three. The absent one is a real screen -- what was not found, and the way
// back to the list -- not a fallback.
export function useRecord(entity: string, id: string | null | undefined) {
  const query = trpc.manusDomain.get.useQuery(
    { entity, id: id ?? '' },
    {
      enabled: Boolean(id),
      refetchOnWindowFocus: false,
      // A record that is not there is an answer, not a request that failed to arrive.
      // Retried three times with backoff it is the same answer ~7 seconds later, and
      // the page spends those seconds in its loading branch.
      retry: (failureCount, error) => error.data?.code !== 'NOT_FOUND' && failureCount < 2,
    },
  );
  const absent = !id || query.error?.data?.code === 'NOT_FOUND';
  return {
    ...query,
    isPending: Boolean(id) && query.isPending,
    isLoading: Boolean(id) && query.isLoading,
    notFound: absent && !query.isFetching,
  };
}

// Nullable, and disabled when absent. A View that declares no query still has to call
// this hook — React forbids calling one conditionally — so the guard belongs here rather
// than at every call site, where the alternative is firing a request for `queryId: ''`.
//
// `options` is the pair `useRecords` takes, and a scoped View passes the same two values:
// the term typed into the search box and the columns on screen. A query-scoped surface
// that could not take them was a page with no way to find a record on it -- the defect a
// delivered vehicle console was scored `核心车牌查询无法执行` on, over a search box the
// surface hid because this hook had nowhere to put the term.
export function useDeclaredQuery(
  queryId: string | null | undefined,
  options?: { query?: string; fields?: string[]; refreshMs?: number },
) {
  return trpc.manusDomain.query.useQuery(
    { queryId: queryId ?? '', query: options?.query, fields: options?.fields },
    { enabled: Boolean(queryId), refetchOnWindowFocus: false, refetchInterval: options?.refreshMs && options.refreshMs > 0 ? options.refreshMs : false },
  );
}

export function useInvalidateDomain() {
  const utils = trpc.useUtils();
  return useCallback(async () => {
    // A router-level `manusDomain.invalidate()` looks like it covers these reads, but
    // tRPC's generated utility key does not refetch the active procedure queries in
    // this client. Measured after a successful `manusDomain.remove`: the row remained
    // in EntityList until a hard reload; create had the same stale-list window. Name
    // every record projection explicitly, and return the promise so React Query keeps
    // the mutation pending until the visible reads have caught up with the server.
    await Promise.all([
      utils.manusDomain.list.invalidate(),
      utils.manusDomain.get.invalidate(),
      utils.manusDomain.query.invalidate(),
      utils.manusDomain.history.invalidate(),
      // 这四个后来进了路由,却没有跟着进这份清单 —— 清单是手写的,漂移了。
      //
      // `report` 是最贵的一次漏:它喂汇总面板,而列表侧走 `list`、写入后会刷新。两个读讲的是
      // 同一个量,只有一个被失效,于是**同一页上出现两套对不上的数**。评测把这判成 major、
      // 打了 bug_penalty=0.8:「资产状态写入成功后,资产口径汇总随之变化,但同一库存总览中的
      // 库存类目汇总没有同步,导致核心库存剩余量在同页出现两套不一致结果」。
      //
      // `trash` 漏掉的后果是删完回收站还是旧的,而删除正是唯一会改它的动作。`activity` 有
      // 15 秒轮询兜底,所以它只是「晚一点才对」,可审计流要的就是写完立刻看见。`document`
      // 与记录同源,记录改了它就该重出。
      //
      // 失效只作用于**挂着的**查询:没有汇总面板的页面上这四行什么也不做,不多一次请求。
      utils.manusDomain.report.invalidate(),
      utils.manusDomain.document.invalidate(),
      utils.manusDomain.activity.invalidate(),
      utils.manusDomain.trash.invalidate(),
    ]);
    // 发件箱跟着写入走。服务端在写入后 250ms 扫一趟到期提醒(`sweepSoonFor`),这里晚一点再拉
    // 一次收件箱,让「日期设为今天」的待办保存后角标马上变,而不是等下一个 15 秒轮询。
    // 契约没声明提醒时这个查询是关的,失效一个关着的查询什么也不做。
    setTimeout(() => { void utils.manusDomain.outbox.invalidate(); }, 1500);
  }, [utils]);
}

export function useCreateRecord(entity: string) {
  const invalidate = useInvalidateDomain();
  const mutation = trpc.manusDomain.create.useMutation({ onSuccess: invalidate });
  // `batchUpload: "records"` 是另一种批量:挑几个文件,得几条记录 —— 一个上传台、一个
  // 档案室要的正是这个(每份文件自己的存储路径、自己的一行),与「一条记录持有一张图片列表」
  // 相反。两种拼法在契约里分开,这里按声明分流,不猜。
  const batch = trpc.manusDomain.createImageBatch.useMutation({ onSuccess: invalidate });
  const recordsBatchField = entityContract(entity)?.fields.find(field => field.batchUpload === 'records')?.name ?? null;
  return {
    ...mutation,
    isPending: mutation.isPending || batch.isPending,
    create: async (data: Record<string, unknown>) => {
      if (recordsBatchField && Array.isArray(data[recordsBatchField])) {
        const created = await batch.mutateAsync({ entity, data });
        // 调用方等的是「那条记录」;批量时给第一条,列表页随失效重读会看到全部。
        return created[0] ?? null;
      }
      // 一条记录持有这张列表，而不是一张图一条记录。
      //
      // `batchUpload` 的契约帮助原文写的是「true lets one record carry several
      // photographs … The field then holds the list」，而这里从前把数组路由到
      // `createImageBatch`，那个仓储方法做的是 `images.map(image => this.create(...))`
      // —— 一张图一条记录。实测（产品管理系统，`Product.images` 声明 batchUpload）：
      // 选两张图保存，列表从 7 条变 9 条，**新增 2 条**，而请求要的是一件商品的多张照片。
      //
      // 语料标定：417 个包里 **0 个**声明过 batchUpload（205 个 image 字段），
      // 所以没有任何既有产品依赖旧行为；而 101 份请求里 **10 份**明确要多图/画廊/轮播/相册。
      // 让实现追上它自己的文档，比再加一个键更诚实。
      //
      // `createImageBatch` 的仓储方法与 tRPC 过程原样留着（删掉会牵动 smoke 的动词正则
      // 与既有测试），只是这条通用渲染路径不再走它。
      const result = await mutation.mutateAsync({ entity, data });
      const password = typeof result?._initialPassword === 'string'
        ? result._initialPassword : '';
      const { _initialPassword: _discarded, ...record } = result ?? {};
      if (password) {
        publishInitialPassword(password);
        mutation.reset();
      }
      return record;
    },
  };
}

// `expectedVersion` is not optional anywhere in the domain API: the repository
// rejects a write whose version does not match, which is what makes two personas
// editing the same record fail loudly instead of silently overwriting.
export function useUpdateRecord(entity: string) {
  const invalidate = useInvalidateDomain();
  // The same answer `RecordFormDialog` narrows its controls with, asked again here so the
  // payload and the form agree even on a surface that builds its own edit UI.
  const { updatableFields } = usePermissions(entity);
  const mutation = trpc.manusDomain.update.useMutation({ onSuccess: invalidate });
  return {
    ...mutation,
    update: (record: DomainRecord, data: Record<string, unknown>) =>
      mutation.mutateAsync({
        entity,
        id: record.id,
        data: {
          ...submittableUpdate(data, updatableFields),
          ...(entityContract(entity)?.createAggregate && data._children ? {
            _children: data._children, _childVersions: data._childVersions,
          } : {}),
        },
        expectedVersion: record.version,
      }),
  };
}

export function useRemoveRecord(entity: string) {
  const invalidate = useInvalidateDomain();
  const mutation = trpc.manusDomain.remove.useMutation({ onSuccess: invalidate });
  return {
    ...mutation,
    remove: (record: DomainRecord) =>
      mutation.mutateAsync({ entity, id: record.id, expectedVersion: record.version }),
  };
}

export function useRunAction(entity: string) {
  const invalidate = useInvalidateDomain();
  const utils = trpc.useUtils();
  const sensitive = useSensitiveMutation();
  const mutation = trpc.manusDomain.action.useMutation({ onSuccess: invalidate });
  return {
    ...mutation,
    isPending: mutation.isPending || sensitive.isPending,
    error: sensitive.error ?? mutation.error,
    reset: () => { sensitive.reset(); mutation.reset(); },
    run: (record: DomainRecord, actionId: string) => {
      const fingerprint = `${entity}:${record.id}:action:${actionId}:${record.version}`;
      if (actionNeedsPassword(CONTRACT, entity, actionId)) {
        return sensitive.run(password => operationWithStableKey(fingerprint, idempotencyKey =>
          utils.client.manusDomain.action.mutate({ entity, id: record.id, actionId,
            expectedVersion: record.version, idempotencyKey, reauth: { password } })), invalidate,
          sensitiveOperationDescription(entity, record,
            CONTRACT.actions.find(action => action.entity === entity && action.id === actionId)?.label ?? actionId));
      }
      sensitive.reset();
      return operationWithStableKey(fingerprint, idempotencyKey => mutation.mutateAsync({
        entity, id: record.id, actionId, expectedVersion: record.version, idempotencyKey,
      }));
    },
  };
}

// The options every relation field on a form needs, fetched in one hook.
//
// `EntityForm` has always accepted `relationOptions` and renders a disabled input
// reading `需要 X 的可选项` when it is absent. Nothing passed it. So on a measured
// 44-entity app every one of 41 relation fields across 20 entities rendered as that
// disabled box: no create or update form in the product could set a relation at all.
// Browser QA saw the same thing from the outside and worse -- its probe calls
// `locator.fill` on the control, a disabled input never becomes editable, and the
// 5-second timeout aborted the *whole* view's mutation audit, so one unfillable field
// cost every other check on that route. 26 of the run's 32 form-projection findings
// were that one shape.
//
// `useQueries` rather than a loop of `useRecords`: it is one hook whatever the length
// of the list, which is what keeps the hook order stable when a form's field list is
// derived rather than literal.
// Several entities' records at once, keyed by entity name.
//
// A hook cannot be called once per element of a list whose length changes, which is why
// every surface in this renderer that needed more than one entity read only its first.
// `trpc.useQueries` is the escape hatch react-query provides for exactly this, and
// `useRelationOptions` below has used it since it was written — this is the same call
// with the relation-specific projection taken off, so a dashboard's month grid can read
// the whole operating chain rather than one entity of it.
function useListsAcross(
  entities: readonly string[],
  // 搜索用的两个可选项。默认不传时这个函数的行为一个字节都没变 —— 两个既有调用方
  // (`useRecordsAcross`、`useRelationLabelSources`) 要的是「把这些实体整个读回来」。
  //
  // `query` 交给服务端匹配,不在浏览器里过滤:`repository.list` 先按 `allowed()` 逐行过权限,
  // 再 `publicRecord` 脱敏,最后才 `recordMatchesQuery`。所以行级权限是白拿的,而客户端再过
  // 一遍反而会把 `restricted` 的掩码值和真值搞成两套判断。
  //
  // `fieldsBy` 是**每个实体自己的**投影。服务端把它和实体声明的字段求交集,交集为空时回退到
  // **搜全部字段** —— 所以传空数组是把搜索放宽,不是收窄,调用方必须自己保证非空。
  options?: {
    readonly query?: string;
    readonly fieldsBy?: Readonly<Record<string, readonly string[]>>;
  },
) {
  // Keyed on the joined names, not on the array: `entities` is a fresh array on nearly
  // every render (it is usually a `.filter()` of the contract), so a memo listing it as a
  // dependency is a memo that never holds.
  const key = entities.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const wanted = useMemo(() => [...new Set(entities.filter(Boolean))], [key]);
  // 读不到就不要问（同 `dashboard-summary` 瓦片那条）。关系目标、子实体、经营链上的实体
  // 都从这里读整表；一个这个角色读不到的实体，请求照发只换回一条 403 —— 实测一份企业管理
  // 台：技术人员打开自己的服务列表，控制台里稳定三条 403（客户、应收、工单：服务的关系目标
  // 与两个子实体），验收把它读成「阻断性控制台错误」，而页面本身一切正常。
  //
  // 靠收窄 `targets`，不靠 `enabled`：一个禁用的查询永远 pending（见 `useSearchAcross`），
  // 而这里的调用方按 `targets` 的下标读答案。读不到的那些单独报成 `withheld`，
  // `useRelationLabelSources` 把它们记成「已答、没有行」——引用值就是这个产品对它知道的全部。
  // actor 还在飞时 `permissions` 是空表，此时一个都不发、一个都不算 withheld：等它落地。
  const { permissions, loading } = useActor();
  const readableKey = wanted.map(entity => (permissions[entity]?.canRead === true ? '1' : '0')).join('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const targets = useMemo(() => wanted.filter(entity => permissions[entity]?.canRead === true), [wanted, readableKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const withheld = useMemo(() => (loading ? [] : wanted.filter(entity => permissions[entity]?.canRead !== true)), [wanted, readableKey, loading]);
  const query = options?.query;
  const fieldsBy = options?.fieldsBy;
  const results = trpc.useQueries(
    // 一个 hook,不管数组多长 —— 这正是 `trpc.useQueries` 在这里存在的理由。在 `.map()` 里调
    // `useRecords` 会在角色一变、列表长度一变的那一刻抛 "Rendered more hooks than during the
    // previous render",而这个仓库没有 eslint,`tsc` 和 vitest 都看不见它。
    //
    // term 用条件展开而不是恒传:空串会让 query key 和「没搜索的那次读」不同,于是同一份数据
    // 被缓存两份。这是 `entity-list-view.tsx` 自己的写法。
    resolver => targets.map(entity => resolver.manusDomain.list({
      entity,
      ...(query ? { query } : {}),
      ...(fieldsBy?.[entity]?.length ? { fields: [...fieldsBy[entity]] } : {}),
    })),
  );
  // Same reason as `useRelationOptions`: `results` is a new array every render and
  // `dataUpdatedAt` is the number that actually changes when an answer lands.
  const stamp = results.map(result => result.dataUpdatedAt ?? 0).join('|');
  // Whether each answer has *arrived* is a different fact from what it contains, and it
  // changes on a beat of its own — a failed query never updates `dataUpdatedAt`, so a
  // memo keyed on that alone would never see the failure land.
  // `failureCount` is part of the key: `useRelationLabelSources` reads it to call a
  // retrying query answered, and a memo keyed on pending/error alone would not recompute
  // until the last retry gave up.
  const status = results.map(result => `${result.isPending ? 'p' : ''}${result.isError ? 'e' : ''}${result.failureCount ?? 0}`).join('|');
  return { targets, results, stamp, status, withheld };
}

/**
 * 跨实体搜索:一个词,N 个实体,一趟回来。
 *
 * 和 `useRecordsAcross` 的区别只有两处,而这两处正是它不能拿来做搜索的原因:它**不发词**
 * (于是每个实体的全部可读行都被拉进浏览器,再在前端过滤),也**不发投影**(于是命中的可能是
 * 一个页面上根本不显示的字段,读的人看不出这一行为什么在这里)。
 *
 * 「一个请求都不发」靠的是空的 `targets`,不是 `enabled`:`useQueries` 在空数组上根本不开
 * 查询,所以没有 `enabled` 标志要维护、没有「禁用的查询永远 pending」那条坑要绕
 * (`useRecords` 为此专门重写了 `isPending`)。调用方把开关算进 `entities` 就行。
 *
 * 到达状态分开报,因为空数组是**四件事**的共同外观:还在飞、失败了、没权限、真的没有。
 * `useRecordsAcross` 有意把这四种合并,而对搜索来说合并就是错的 —— 一个没答的实体和一个
 * 没命中的实体,在屏幕上必须长得不一样,否则「没搜到」会盖住一次失败的请求。
 */
export function useSearchAcross(
  entities: readonly string[],
  options: { readonly query: string; readonly fieldsBy: Readonly<Record<string, readonly string[]>> },
): {
  readonly rows: Record<string, readonly DomainRecord[]>;
  readonly answered: Record<string, boolean>;
  readonly failed: readonly string[];
  readonly retry: () => void;
} {
  const { targets, results, stamp, status } = useListsAcross(entities, options);
  const retry = useCallback(() => {
    results.forEach(result => { if (result.isError) void result.refetch(); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  return useMemo(() => {
    const rows: Record<string, readonly DomainRecord[]> = {};
    const answered: Record<string, boolean> = {};
    const failed: string[] = [];
    targets.forEach((entity, index) => {
      const result = results[index];
      rows[entity] = (result?.data ?? []) as readonly DomainRecord[];
      answered[entity] = Boolean(result) && !result.isPending;
      if (result?.isError) failed.push(entity);
    });
    return { rows, answered, failed, retry };
  // `status` 和 `stamp` 都要:失败的查询永远不更新 `dataUpdatedAt`,只钉后者的 memo 看不见
  // 失败落地 —— 和 `useRelationLabelSources` 同一条。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets, stamp, status, retry]);
}

export function useRecordsAcross(
  entities: readonly string[],
): Record<string, readonly DomainRecord[]> {
  const { targets, results, stamp } = useListsAcross(entities);
  return useMemo(() => {
    const byEntity: Record<string, readonly DomainRecord[]> = {};
    targets.forEach((entity, index) => {
      byEntity[entity] = (results[index]?.data ?? []) as readonly DomainRecord[];
    });
    return byEntity;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets, stamp]);
}

/**
 * The same reads, plus the one fact a relation label needs and records alone cannot carry:
 * whether the answer for each target has arrived at all.
 *
 * `useRecordsAcross` collapses four different situations into one empty array — the request
 * is in flight, it failed, this role may not read that entity, and the entity genuinely has
 * no rows. A caller that only wants records is right not to care. A caller resolving a
 * *reference into a name* has to: with no labels to index, `field-render.tsx` printed the
 * stored reference, and an acceptance review read one off a delivered list — 「新建供应商付款
 * 在列表中显示 initial-supplier-1 而非 Baghdad Central Lab 标签」. The reference is an
 * internal identifier, and there is a moment on every freshly-created record when it is all
 * the page has.
 *
 * `answered` is that moment ending. Not "has rows" and not "succeeded": a target whose list
 * came back empty, or came back refused, has been answered — nothing further is coming, and
 * the reference is then genuinely all this product knows. What it excludes is the window in
 * which a name is still on its way.
 */
export function useRelationLabelSources(entities: readonly string[]): {
  rows: Record<string, readonly DomainRecord[]>;
  answered: Record<string, boolean>;
} {
  const { targets, results, stamp, status, withheld } = useListsAcross(entities);
  return useMemo(() => {
    const rows: Record<string, readonly DomainRecord[]> = {};
    const answered: Record<string, boolean> = {};
    targets.forEach((entity, index) => {
      rows[entity] = (results[index]?.data ?? []) as readonly DomainRecord[];
      // 「答复到了」有四种样子,不只一种:拿到了行、拿到了空表、被拒绝了、或者正在为一个
      // 已经失败过的请求重试。最后两种以前读成「还没答」:一个读不到关系目标的角色
      // (学生读不到教师表)让 `list` 答 403,而 tRPC 默认重试三次,重试期间 `isPending`
      // 一直是 true —— 于是 `FieldValue` 把「等名字」的空白印了整整一列,`judge --url`
      // 在四个视口上各记一条 `blankColumn major`:「teacher (0/4)」。这个引用就是这个
      // 产品所知道的全部,印它,不等一个不会来的名字。
      const result = results[index];
      answered[entity] = result
        ? !result.isPending || result.isError || (result.failureCount ?? 0) > 0
          || result.fetchStatus === 'idle'
        : true;
    });
    // 读不到的目标：已答，没有行。不发那条必 403 的请求，引用值就是这个产品对它知道的全部。
    for (const entity of withheld) {
      rows[entity] = [];
      answered[entity] = true;
    }
    return { rows, answered };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets, withheld, stamp, status]);
}

/**
 * 把这些关系字段的值翻成人话。
 *
 * 返回一个 `(field, value) => string`,以及一个 `rowOf` 给需要跳到目标记录的调用方。规则在
 * `relation-display.ts`(纯函数,单测跑的是它),这里只是接线:每个关系字段的目标实体、它的
 * 名字列和标识列,加上服务端答回来的行。
 *
 * 列表里的关系列一律走这个,别直接印 `record[field.name]` —— 表单写进去的是 id、种子写进去的
 * 是标识值,直接印的结果是同一列里一半是名字一半是内部 id。一份实验室控制台的验收记的就是
 * 这个:「新建供应商付款在列表中显示 initial-supplier-1 而非 Baghdad Central Lab 标签」。
 */
export function useRelationLabels(fields: readonly FieldContract[]): {
  labelOf: (field: string, value: unknown) => string;
  rowOf: (field: string, value: unknown) => DomainRecord | null;
} {
  const relations = useMemo(
    () => fields.filter(field => field.type === 'relation' && field.relationEntity),
    [fields],
  );
  const targetEntities = useMemo(
    () => [...new Set(relations.map(field => String(field.relationEntity)))],
    [relations],
  );
  const { rows } = useRelationLabelSources(targetEntities);
  const byField = useMemo(() => {
    const map = new Map<string, RelationTarget>();
    for (const field of relations) {
      const entity = String(field.relationEntity);
      const displayField = displayFieldNameOf(entity);
      const primaryField = entityContract(entity)?.primaryField ?? undefined;
      map.set(field.name, { displayField, primaryField, rows: rows[entity] ?? [] });
    }
    return map;
  }, [relations, rows]);
  return useMemo(() => ({
    labelOf: (field: string, value: unknown) => relationLabel(value, byField.get(field)),
    rowOf: (field: string, value: unknown) => relationRow(value, byField.get(field)),
  }), [byField]);
}

export type RelatedSection = IncomingRelation & {
  readonly records: readonly DomainRecord[];
  readonly loading: boolean;
};

/**
 * 这条记录的下游 —— 指着它的每一批记录,按契约声明的顺序。
 *
 * 详情页的「这个病人的检验、付款、结果」就是它。在这个 hook 之前,反方向没有任何读者:关系是
 * 单向声明的,顺着走是一次字段读取,反着走要把整份契约翻一遍,而没有人翻过。作者只能为每一个
 * 实体手写一遍那个查询,而一份 40 实体的契约里没有人手写 40 次 —— 于是一份实验室控制台的验收
 * 记下了「跨实体任务需自行寻找同名记录」和「患者详情没有下一步测试/付款动作」。
 *
 * 过滤在客户端,判据和 `relationLabel` 是同一条(id 或标识值都算)。服务端已经按角色过完一遍,
 * 所以这里读到的行本来就是这个人可以读的那些;它不是一个可以拿来看别人数据的旁路。代价是这一
 * 批实体各拉一次全表,与 `useRelationOptions` 一直以来的做法相同。
 */
export function useRelatedRecords(
  entity: string,
  record: DomainRecord | null | undefined,
): readonly RelatedSection[] {
  const sections = useMemo(() => incomingRelations(CONTRACT, entity), [entity]);
  const targets = useMemo(
    () => [...new Set(sections.map(section => section.entity))],
    [sections],
  );
  const { rows, answered } = useRelationLabelSources(targets);
  const identityField = useMemo(
    () => entityContract(entity)?.primaryField ?? null,
    [entity],
  );
  return useMemo(() => {
    if (!record) return [];
    return sections.map(section => ({
      ...section,
      records: recordsPointingAt(rows[section.entity] ?? [], section.field, record, identityField),
      loading: answered[section.entity] !== true,
    }));
  }, [sections, rows, answered, record, identityField]);
}

/**
 * 这条记录的上游,已经翻成人话 —— 面包屑和「上下文交接」走的方向。
 *
 * 一条付款回到它的病人,一条结果回到它的检验。验收记的是「付款详情没有通往结果或对账的上下文
 * 链接」和「没有患者就诊流程进度或面包屑」:两条都是这个方向,而它同样没有读者。
 *
 * `value` 是那一列存的原值(可能是 id,也可能是标识值),`label` 是读出来的名字,`row` 是目标
 * 那一行 —— 一个链接需要它的 `id`,而存的可能不是 id。目标读不到时 `row` 是 null,`label`
 * 退回原值:那是服务端该拒绝的事,不是这里该猜的。
 */
export function useRecordTrail(
  entity: string,
  record: DomainRecord | null | undefined,
): readonly {
  field: string;
  fieldLabel: string;
  entity: string;
  entityLabel: string;
  value: unknown;
  label: string;
  row: DomainRecord | null;
}[] {
  const links = useMemo(() => outgoingRelations(CONTRACT, entity), [entity]);
  const fields = useMemo(() => entityFields(entity), [entity]);
  const { labelOf, rowOf } = useRelationLabels(fields);
  return useMemo(() => {
    if (!record) return [];
    return links
      .map(link => ({
        ...link,
        value: record[link.field],
        label: labelOf(link.field, record[link.field]),
        row: rowOf(link.field, record[link.field]),
      }))
      // 没填的上游不是面包屑的一节 —— 一个空的「病人：—」在路径条里读起来像断了。
      .filter(link => link.label !== '');
  }, [links, record, labelOf, rowOf]);
}

export function useRelationOptions(
  fields: readonly FieldContract[],
): Record<string, readonly { id: string; label: string; identity?: string }[]> {
  // One list per (entity, declared query) pair: a field that names a `relationQuery` — open
  // slots, products on sale — asks the server for that query's rows, so a picker never offers
  // a booked slot the server would refuse a moment later. A field without one lists the entity.
  const pairKey = (field: FieldContract) => `${String(field.relationEntity)}\u0000${field.relationQuery ?? ''}`;
  const wanted = useMemo(
    () => [...new Set(
      fields
        .filter(field => field.type === 'relation' && field.relationEntity)
        .map(pairKey),
    )],
    [fields],
  );
  // 读不到的目标不问（同 `useListsAcross`）：表单上那一格照旧画成「需要 X 的可选项」的
  // 禁用框，而不是先换回一条 403 再画同一个框。
  const { permissions } = useActor();
  const entityOf = (key: string) => key.split('\u0000')[0];
  const queryOf = (key: string) => key.split('\u0000')[1] || undefined;
  const readableKey = wanted.map(key => (permissions[entityOf(key)]?.canRead === true ? '1' : '0')).join('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const targets = useMemo(() => wanted.filter(key => permissions[entityOf(key)]?.canRead === true), [wanted, readableKey]);
  // `list`'s `query` is a search string; a declared query runs through `manusDomain.query`,
  // the same procedure `useDeclaredQuery` uses, and answers `{ records }`.
  // Two procedures in one `useQueries` array: the generated option types differ per procedure,
  // so the array is widened to what the hook accepts and each answer is read back as unknown.
  const results = trpc.useQueries(
    resolver => targets.map(key => (queryOf(key)
      ? resolver.manusDomain.query({ queryId: String(queryOf(key)) })
      : resolver.manusDomain.list({ entity: entityOf(key) })) as never),
  ) as readonly { data?: unknown; dataUpdatedAt?: number }[];
  // `results` is a fresh array on every render, so listing it as a dependency would be a
  // memo that never holds. `dataUpdatedAt` is the thing that actually changes when an
  // answer arrives, and it is a number.
  const settled = results.map(result => result.dataUpdatedAt ?? 0).join('|');
  return useMemo(() => {
    const byEntity = new Map<string, { id: string; label: string; identity?: string }[]>();
    targets.forEach((key, index) => {
      const entity = entityOf(key);
      // What a person picking a relation reads is the target's *name*; what the record
      // stores is its id. Those are two different fields whenever an entity is identified
      // by a number and called something else, and this used to read `primaryField` for
      // both — so a delivered HR console offered 候选人 as a list of `CAN-0009`,
      // `CAN-0010`, `CAN-0011` and the person filling the form had to know the codes.
      // Falling back to the id keeps an option with no readable value selectable rather
      // than blank.
      const label = displayFieldNameOf(entity);
      // 标识另带一份:名字给人读,代码给人找。一个销售台「输入产品代码快速定位」——选择器只按
      // 名字过滤,PRD-00003 一个都搜不到;标识与名字是同一列时不重复带。
      const identityField = CONTRACT.entities.find(candidate => candidate.name === entity)?.primaryField;
      const answer: unknown = results[index]?.data;
      const rows = (Array.isArray(answer) ? answer
        : answer && typeof answer === 'object' && 'records' in answer
          ? ((answer as { records?: readonly DomainRecord[] }).records ?? []) : []) as readonly DomainRecord[];
      byEntity.set(key, rows.map(row => {
        const text = String((label ? row[label] : null) ?? row.id);
        const identity = identityField && identityField !== label ? row[identityField] : undefined;
        const code = identity === null || identity === undefined || String(identity) === text ? undefined : String(identity);
        return code === undefined ? { id: String(row.id), label: text } : { id: String(row.id), label: text, identity: code };
      }));
    });
    const options: Record<string, readonly { id: string; label: string }[]> = {};
    for (const field of fields) {
      if (field.type !== 'relation' || !field.relationEntity) continue;
      options[field.name] = byEntity.get(pairKey(field)) ?? [];
    }
    return options;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `settled` stands in for
  // `results`, whose identity changes every render; see above.
  }, [fields, targets, settled]);
}

// Reading the contract. Not hooks -- they take no state and are wanted inside
// callbacks and module scope as often as inside a component.
export function entityContract(entity: string): EntityContract | null {
  return CONTRACT.entities.find(candidate => candidate.name === entity) ?? null;
}

// The fields of an entity, in contract order. The single most common read on a list
// or form surface, and going through `CONTRACT.entities.find` for it every time is
// how a page ends up with a hand-typed field list that drifts from the schema.
export function entityFields(entity: string): readonly FieldContract[] {
  return entityContract(entity)?.fields ?? [];
}

/** Apply the server-issued field projection before a surface chooses columns or inputs. */
export function readableEntityFields(
  entity: string,
  readableFields: true | readonly string[],
): readonly FieldContract[] {
  const fields = entityFields(entity);
  if (readableFields === true) return fields;
  const allowed = new Set(readableFields);
  return fields.filter(field => allowed.has(field.name));
}

// Which field *names* a record, as against which one *identifies* it.
//
// `primaryField` answers the second: it is what a shareable URL carries and what a
// relation stores, and it is deliberately a value that is unique. A name is not — two
// candidates called 王芳 are two records — so an entity routinely declares both, and every
// surface that wanted a label reached for the identifier because it was the only answer
// available. Measured on a delivered HR console: the 申请 table's 候选人 column read
// `CAN-0009` down every row and its 职位 column read `JO-0009`, on a page whose whole
// subject is which person is up for which job.
//
// Both halves of the test are required. `orderNo` / `订单号` must not read as a name, and
// `customerName` / `客户编号` must not either — a field whose label says 编号 is an
// identifier whatever its name suggests.
//
// Calibrated over the 1,453 entities the 416 shipped packs declare: it moves the
// displayed field for 48 and leaves 1,405 exactly as they were, those being the entities
// whose identifier already is their name.
//
// `structures/field-render.tsx` in the nocode fragment carries the same rule, for the
// read side. The two are deliberately not imported across the package boundary — the
// fragment ships against whatever template version an app was scaffolded with, the same
// reasoning `fileNameOf` states there — and `tests/relation-display-name.test.mjs` asserts
// the two copies stay identical.
const CODE_FIELD = /(?:^|[^a-z])(?:no|num|number|code|sn|serial|sku|ref|id)(?:$|[^a-z])|编号|单号|工号|代码|编码|流水号|订单号|条码|序列号/iu;
// 边界写成显式的大小写，而不是靠 `i` 标志。
//
// `/i` 会让 `[^a-z]` **同时**排除 A-Z，所以 `(?:$|[^a-z])` 这个「词尾」在驼峰面前是永远为假的：
// `nameAr`、`nameEn`、`fullNameAr` 一个都不匹配，而这正是双语产品给「名字」列起名的方式。
// 后果是显示列回落到 `primaryField`，于是每一处关系都印标识符——实测一份阿拉伯语事件管理台，
// 详情页把 نوع البلاغ 印成 `IT-0001`、الموقع 印成 `SL-0001`、مقدّم البلاغ 印成 `EMP-0001`，
// 而契约里 `nameAr` / `fullNameAr` 一直都在。
//
// 收窄的只有边界，词表一个字没加：`(?![a-z])` 读作「`name` 这个词到此为止」，所以驼峰的大写
// 驼峰头（`nameAr`）算词尾，而 `names` / `nameplate` / `surname` 照旧不算。前置边界同样写成
// `[^A-Za-z]`，`productName` / `customerName` 于是仍然被拒——那是语料标定过并**否决**过的
// 加宽方向（1453 个实体里 104 个是「关联方的名字」顶掉「记录自己的名字」），这次不碰它。
//
// 语料标定：1,470 个实体里显示列改变 **0 个**。这条修复对已发布的 416 个包完全静默，
// 它服务的是 `derive` 那条路——真实项目走的那条。
// 罗曼语与土耳其语里「名字」那几个词。
//
// 这条模式此前只认英语和中文，于是每一个 pt/es/it/nl/tr 的派生产品都在关系选择器、筛选器和
// 卡片标题上印**标识列**：一份巴西理发店的服务筛选器逐行读作 `SRV-CORTE` / `SRV-BARBA`，
// 而同一批记录的 `nome` 一列写着 Corte、Barba、Corte + Barba。
//
// 语料上标定为 **0/1470** —— 416 个包只有中英文，所以这一条今天什么都不改，只在 `derive`
// 那条真实路径上生效；`<head> name` 那次英语加宽上面写的是同一句话。
// 词界是全部的分寸：`nominalValue`、`nomenclature`、`denominação`、`autonomia` 一个都不中，
// `Ad count` 也不中（`ad` 太短且英义是广告，故意不收）。
const NAME_FIELD = /(?:^|[^A-Za-z])(?:[Nn]ame|[Tt]itle|[Ff]ull[Nn]ame|[Dd]isplay[Nn]ame|[Ss]ubject|[Hh]eadline|[Nn]ombre|[Nn]ome|[Nn]aam|[Nn]om|[Tt]itolo|[Tt]itulo|[İIi]sim)(?![a-z])|名称|姓名|名字|标题|全名|昵称|品名/u;
const TEXTUAL_FIELD = /^(?:text|string|shorttext|longtext|richtext)$/iu;

function namesARecord(field: { name: string; label?: string }): boolean {
  const said = `${field.name ?? ''} ${field.label ?? ''}`;
  return NAME_FIELD.test(said) && !CODE_FIELD.test(said);
}

/** The field a person reads to know *which* record this is. */
export function displayFieldNameOf(entity: string): string {
  const fields = entityFields(entity);
  const identity = entityContract(entity)?.primaryField ?? fields[0]?.name;
  const declared = fields.find(field => field.name === identity);
  if (declared && namesARecord(declared)) return declared.name;
  const named = fields.find(
    field => TEXTUAL_FIELD.test(String(field.type ?? 'text')) && namesARecord(field),
  );
  return named?.name ?? identity ?? 'id';
}

// The product's language, for the lifecycle vocabulary below — the whole tag first, then
// the subtag. `zh-CN` -> `zh`; `zh-TW` -> `zh-TW`, which is the reason the pair exists:
// 简体 and 繁體 are both `zh`, and a Taiwanese product answered from the 简体 table is being
// written to in the other written form of its own language. Same resolution order as
// `copy.ts`'s `LOCALE_TAG` and `record-fields.tsx`'s yes/no table — three readers of one
// rule, and a fourth spelling of it would be a fourth thing to drift.
const LOCALE_TAG = String(CONTRACT.locale ?? '').replace(/_/gu, '-');
const LANGUAGE = LOCALE_TAG.split('-')[0].toLowerCase() || 'en';

// The lifecycle words every product spells the same way, in the language the product is
// written in.
//
// This function used to return the raw value whenever the pack declared no `optionLabels`
// and its own comment named the cost — "a badge reading `Draft` or `active` in a Chinese
// product is the most visible way a generated app reads as unfinished" — and then left it
// to "the author's copy". On the path most products actually take there is no such author:
// `derive` and `prd-payload` write enum values as ascii slugs because that is what a
// schema wants, and nothing downstream ever turns them into words. Measured on a delivered
// zh-CN console: a Kanban whose three column headings read `disabled` / `enabled` /
// `assigned` over cards titled 资料归档 and 流程节点确认, and a status rail reading
// `draft 2` / `active 1` / `inactive 1` / `archived 1`. Every other string on the page was
// Chinese.
//
// What is safe to translate here is exactly the vocabulary that means the same thing in
// every business: the states a record rests in and the switches it carries. `已归档` is
// `archived` in a hotel, a clinic and a factory alike. A domain's own words — `banquet_confirmed`,
// `triaged`, `awaiting_kitchen` — are **not** in this table and are returned untouched,
// because a renderer guessing at those would be inventing business vocabulary, which is
// the mistake this file's neighbours refuse by name (see `status-tone.tsx` on why tones
// are not assigned by lifecycle position).
//
// Declared copy always wins: a pack that writes `optionLabels` has said what it wants.
const LIFECYCLE_WORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zh: {
    // Lifecycle position
    draft: '草稿', new: '新建', open: '待处理', pending: '待处理', queued: '排队中',
    assigned: '已分配', inprogress: '进行中', processing: '处理中', running: '运行中',
    inservice: '服务中', preparing: '准备中', ready: '就绪', started: '已开始',
    scheduled: '已排期', booked: '已预订', seated: '已入座',
    // Review and approval
    review: '审核中', pendingreview: '待审核', submitted: '已提交', approved: '已通过',
    rejected: '已驳回', verified: '已核验', qualified: '已确认', contacted: '已联系',
    // Ending well, and ending badly
    confirmed: '已确认', signed: '已签约', completed: '已完成', done: '已完成',
    resolved: '已解决', closed: '已关闭', delivered: '已交付', received: '已接收',
    shipped: '已发货', settled: '已结算', won: '已成交',
    cancelled: '已取消', canceled: '已取消', terminated: '已终止', void: '已作废',
    invalid: '无效', lost: '已流失', failed: '失败', returned: '已退回',
    // Money and documents
    paid: '已支付', unpaid: '未支付', refunded: '已退款', invoiced: '已开票',
    // Sending
    sending: '发送中', sent: '已发送',
    // Switches and shelf state
    active: '生效中', inactive: '已停用', enabled: '已启用', disabled: '已停用',
    published: '已发布', unpublished: '未发布', archived: '已归档', deleted: '已删除',
    expired: '已过期', suspended: '已暂停', paused: '已暂停', onhold: '已挂起',
    locked: '已锁定', blocked: '已阻塞',
  },
  'zh-TW': {
    draft: '草稿', new: '新建', open: '待處理', pending: '待處理', queued: '排隊中',
    assigned: '已分配', inprogress: '進行中', processing: '處理中', running: '執行中',
    inservice: '服務中', preparing: '準備中', ready: '就緒', started: '已開始',
    scheduled: '已排程', booked: '已預訂', seated: '已入座',
    review: '審核中', pendingreview: '待審核', submitted: '已提交', approved: '已通過',
    rejected: '已駁回', verified: '已核驗', qualified: '已確認', contacted: '已聯絡',
    confirmed: '已確認', signed: '已簽約', completed: '已完成', done: '已完成',
    resolved: '已解決', closed: '已關閉', delivered: '已交付', received: '已接收',
    shipped: '已出貨', settled: '已結算', won: '已成交',
    cancelled: '已取消', canceled: '已取消', terminated: '已終止', void: '已作廢',
    invalid: '無效', lost: '已流失', failed: '失敗', returned: '已退回',
    paid: '已付款', unpaid: '未付款', refunded: '已退款', invoiced: '已開立發票',
    sending: '傳送中', sent: '已傳送',
    active: '生效中', inactive: '已停用', enabled: '已啟用', disabled: '已停用',
    published: '已發布', unpublished: '未發布', archived: '已封存', deleted: '已刪除',
    expired: '已過期', suspended: '已暫停', paused: '已暫停', onhold: '已擱置',
    locked: '已鎖定', blocked: '已阻擋',
  },
  pt: {
    draft: 'Rascunho', new: 'Novo', open: 'Em aberto', pending: 'Pendente', queued: 'Na fila',
    assigned: 'Atribuído', inprogress: 'Em andamento', processing: 'Em processamento',
    running: 'Em execução', inservice: 'Em atendimento', preparing: 'Em preparação',
    ready: 'Pronto', started: 'Iniciado', scheduled: 'Agendado', booked: 'Reservado',
    seated: 'Acomodado',
    review: 'Em revisão', pendingreview: 'Aguardando revisão', submitted: 'Enviado',
    approved: 'Aprovado', rejected: 'Recusado', verified: 'Verificado',
    qualified: 'Qualificado', contacted: 'Contatado',
    confirmed: 'Confirmado', signed: 'Assinado', completed: 'Concluído', done: 'Concluído',
    resolved: 'Resolvido', closed: 'Encerrado', delivered: 'Entregue', received: 'Recebido',
    shipped: 'Despachado', settled: 'Liquidado', won: 'Ganho',
    cancelled: 'Cancelado', canceled: 'Cancelado', terminated: 'Encerrado', void: 'Anulado',
    invalid: 'Inválido', lost: 'Perdido', failed: 'Falhou', returned: 'Devolvido',
    paid: 'Pago', unpaid: 'Não pago', refunded: 'Reembolsado', invoiced: 'Faturado',
    sending: 'Enviando', sent: 'Enviado',
    active: 'Ativo', inactive: 'Inativo', enabled: 'Habilitado', disabled: 'Desabilitado',
    published: 'Publicado', unpublished: 'Não publicado', archived: 'Arquivado',
    deleted: 'Excluído', expired: 'Expirado', suspended: 'Suspenso', paused: 'Pausado',
    onhold: 'Em espera', locked: 'Bloqueado', blocked: 'Bloqueado',
  },
  es: {
    draft: 'Borrador', new: 'Nuevo', open: 'Abierto', pending: 'Pendiente', queued: 'En cola',
    assigned: 'Asignado', inprogress: 'En curso', processing: 'En proceso',
    running: 'En ejecución', inservice: 'En servicio', preparing: 'En preparación',
    ready: 'Listo', started: 'Iniciado', scheduled: 'Programado', booked: 'Reservado',
    seated: 'Sentado',
    review: 'En revisión', pendingreview: 'Pendiente de revisión', submitted: 'Enviado',
    approved: 'Aprobado', rejected: 'Rechazado', verified: 'Verificado',
    qualified: 'Cualificado', contacted: 'Contactado',
    confirmed: 'Confirmado', signed: 'Firmado', completed: 'Completado', done: 'Completado',
    resolved: 'Resuelto', closed: 'Cerrado', delivered: 'Entregado', received: 'Recibido',
    shipped: 'Enviado', settled: 'Liquidado', won: 'Ganado',
    cancelled: 'Cancelado', canceled: 'Cancelado', terminated: 'Terminado', void: 'Anulado',
    invalid: 'No válido', lost: 'Perdido', failed: 'Fallido', returned: 'Devuelto',
    paid: 'Pagado', unpaid: 'No pagado', refunded: 'Reembolsado', invoiced: 'Facturado',
    sending: 'Enviando', sent: 'Enviado',
    active: 'Activo', inactive: 'Inactivo', enabled: 'Habilitado', disabled: 'Deshabilitado',
    published: 'Publicado', unpublished: 'No publicado', archived: 'Archivado',
    deleted: 'Eliminado', expired: 'Caducado', suspended: 'Suspendido', paused: 'En pausa',
    onhold: 'En espera', locked: 'Bloqueado', blocked: 'Bloqueado',
  },
  fr: {
    draft: 'Brouillon', new: 'Nouveau', open: 'Ouvert', pending: 'En attente',
    queued: "Dans la file", assigned: 'Affecté', inprogress: 'En cours',
    processing: 'En traitement', running: 'En exécution', inservice: 'En service',
    preparing: 'En préparation', ready: 'Prêt', started: 'Démarré', scheduled: 'Planifié',
    booked: 'Réservé', seated: 'Installé',
    review: 'En revue', pendingreview: 'À relire', submitted: 'Soumis', approved: 'Approuvé',
    rejected: 'Refusé', verified: 'Vérifié', qualified: 'Qualifié', contacted: 'Contacté',
    confirmed: 'Confirmé', signed: 'Signé', completed: 'Terminé', done: 'Terminé',
    resolved: 'Résolu', closed: 'Clôturé', delivered: 'Livré', received: 'Reçu',
    shipped: 'Expédié', settled: 'Réglé', won: 'Gagné',
    cancelled: 'Annulé', canceled: 'Annulé', terminated: 'Résilié', void: 'Annulé',
    invalid: 'Non valide', lost: 'Perdu', failed: 'Échoué', returned: 'Retourné',
    paid: 'Payé', unpaid: 'Impayé', refunded: 'Remboursé', invoiced: 'Facturé',
    sending: 'Envoi en cours', sent: 'Envoyé',
    active: 'Actif', inactive: 'Inactif', enabled: 'Activé', disabled: 'Désactivé',
    published: 'Publié', unpublished: 'Non publié', archived: 'Archivé', deleted: 'Supprimé',
    expired: 'Expiré', suspended: 'Suspendu', paused: 'En pause', onhold: 'En attente',
    locked: 'Verrouillé', blocked: 'Bloqué',
  },
  de: {
    draft: 'Entwurf', new: 'Neu', open: 'Offen', pending: 'Ausstehend',
    queued: 'In Warteschlange', assigned: 'Zugewiesen', inprogress: 'In Bearbeitung',
    processing: 'In Verarbeitung', running: 'Läuft', inservice: 'Im Einsatz',
    preparing: 'In Vorbereitung', ready: 'Bereit', started: 'Gestartet', scheduled: 'Geplant',
    booked: 'Gebucht', seated: 'Platziert',
    review: 'In Prüfung', pendingreview: 'Prüfung ausstehend', submitted: 'Eingereicht',
    approved: 'Genehmigt', rejected: 'Abgelehnt', verified: 'Verifiziert',
    qualified: 'Qualifiziert', contacted: 'Kontaktiert',
    confirmed: 'Bestätigt', signed: 'Unterzeichnet', completed: 'Abgeschlossen',
    done: 'Erledigt', resolved: 'Gelöst', closed: 'Geschlossen', delivered: 'Geliefert',
    received: 'Erhalten', shipped: 'Versendet', settled: 'Beglichen', won: 'Gewonnen',
    cancelled: 'Storniert', canceled: 'Storniert', terminated: 'Beendet', void: 'Ungültig',
    invalid: 'Ungültig', lost: 'Verloren', failed: 'Fehlgeschlagen',
    returned: 'Zurückgesendet',
    paid: 'Bezahlt', unpaid: 'Unbezahlt', refunded: 'Erstattet', invoiced: 'Berechnet',
    sending: 'Wird gesendet', sent: 'Gesendet',
    active: 'Aktiv', inactive: 'Inaktiv', enabled: 'Aktiviert', disabled: 'Deaktiviert',
    published: 'Veröffentlicht', unpublished: 'Nicht veröffentlicht', archived: 'Archiviert',
    deleted: 'Gelöscht', expired: 'Abgelaufen', suspended: 'Ausgesetzt', paused: 'Pausiert',
    onhold: 'Zurückgestellt', locked: 'Gesperrt', blocked: 'Blockiert',
  },
  it: {
    draft: 'Bozza', new: 'Nuovo', open: 'Aperto', pending: 'In attesa', queued: 'In coda',
    assigned: 'Assegnato', inprogress: 'In corso', processing: 'In elaborazione',
    running: 'In esecuzione', inservice: 'In servizio', preparing: 'In preparazione',
    ready: 'Pronto', started: 'Avviato', scheduled: 'Pianificato', booked: 'Prenotato',
    seated: 'Accomodato',
    review: 'In revisione', pendingreview: 'Da revisionare', submitted: 'Inviato',
    approved: 'Approvato', rejected: 'Respinto', verified: 'Verificato',
    qualified: 'Qualificato', contacted: 'Contattato',
    confirmed: 'Confermato', signed: 'Firmato', completed: 'Completato', done: 'Completato',
    resolved: 'Risolto', closed: 'Chiuso', delivered: 'Consegnato', received: 'Ricevuto',
    shipped: 'Spedito', settled: 'Saldato', won: 'Vinto',
    cancelled: 'Annullato', canceled: 'Annullato', terminated: 'Terminato', void: 'Nullo',
    invalid: 'Non valido', lost: 'Perso', failed: 'Fallito', returned: 'Restituito',
    paid: 'Pagato', unpaid: 'Non pagato', refunded: 'Rimborsato', invoiced: 'Fatturato',
    sending: 'Invio in corso', sent: 'Inviato',
    active: 'Attivo', inactive: 'Inattivo', enabled: 'Abilitato', disabled: 'Disabilitato',
    published: 'Pubblicato', unpublished: 'Non pubblicato', archived: 'Archiviato',
    deleted: 'Eliminato', expired: 'Scaduto', suspended: 'Sospeso', paused: 'In pausa',
    onhold: 'In sospeso', locked: 'Bloccato', blocked: 'Bloccato',
  },
  ja: {
    draft: '下書き', new: '新規', open: '未対応', pending: '保留中', queued: '待機中',
    assigned: '割り当て済み', inprogress: '進行中', processing: '処理中', running: '実行中',
    inservice: '対応中', preparing: '準備中', ready: '準備完了', started: '開始済み',
    scheduled: '予定済み', booked: '予約済み', seated: '着席済み',
    review: 'レビュー中', pendingreview: 'レビュー待ち', submitted: '提出済み',
    approved: '承認済み', rejected: '却下', verified: '確認済み', qualified: '適格',
    contacted: '連絡済み',
    confirmed: '確定', signed: '契約済み', completed: '完了', done: '完了',
    resolved: '解決済み', closed: 'クローズ', delivered: '納品済み', received: '受領済み',
    shipped: '発送済み', settled: '精算済み', won: '受注',
    cancelled: 'キャンセル', canceled: 'キャンセル', terminated: '終了', void: '無効',
    invalid: '無効', lost: '失注', failed: '失敗', returned: '返却済み',
    paid: '支払済み', unpaid: '未払い', refunded: '返金済み', invoiced: '請求済み',
    sending: '送信中', sent: '送信済み',
    active: '有効', inactive: '無効', enabled: '有効', disabled: '無効',
    published: '公開済み', unpublished: '非公開', archived: 'アーカイブ済み',
    deleted: '削除済み', expired: '期限切れ', suspended: '停止中', paused: '一時停止',
    onhold: '保留', locked: 'ロック済み', blocked: 'ブロック済み',
  },
  ko: {
    draft: '초안', new: '신규', open: '미처리', pending: '대기 중', queued: '대기열',
    assigned: '배정됨', inprogress: '진행 중', processing: '처리 중', running: '실행 중',
    inservice: '서비스 중', preparing: '준비 중', ready: '준비 완료', started: '시작됨',
    scheduled: '예약됨', booked: '예약 완료', seated: '착석',
    review: '검토 중', pendingreview: '검토 대기', submitted: '제출됨', approved: '승인됨',
    rejected: '반려됨', verified: '확인됨', qualified: '적격', contacted: '연락함',
    confirmed: '확정', signed: '계약 완료', completed: '완료', done: '완료',
    resolved: '해결됨', closed: '종료', delivered: '배송 완료', received: '수령함',
    shipped: '출고됨', settled: '정산 완료', won: '수주',
    cancelled: '취소됨', canceled: '취소됨', terminated: '종료됨', void: '무효',
    invalid: '유효하지 않음', lost: '실주', failed: '실패', returned: '반품됨',
    paid: '결제 완료', unpaid: '미결제', refunded: '환불됨', invoiced: '청구됨',
    sending: '전송 중', sent: '전송됨',
    active: '활성', inactive: '비활성', enabled: '사용', disabled: '사용 안 함',
    published: '게시됨', unpublished: '미게시', archived: '보관됨', deleted: '삭제됨',
    expired: '만료됨', suspended: '중지됨', paused: '일시 중지', onhold: '보류',
    locked: '잠김', blocked: '차단됨',
  },
  ar: {
    draft: 'مسودة', new: 'جديد', open: 'مفتوح', pending: 'قيد الانتظار',
    queued: 'في قائمة الانتظار', assigned: 'مُسند', inprogress: 'قيد التنفيذ',
    processing: 'قيد المعالجة', running: 'قيد التشغيل', inservice: 'قيد الخدمة',
    preparing: 'قيد التحضير', ready: 'جاهز', started: 'بدأ', scheduled: 'مجدول',
    booked: 'محجوز', seated: 'تم الإجلاس',
    review: 'قيد المراجعة', pendingreview: 'بانتظار المراجعة', submitted: 'مُرسل',
    approved: 'معتمد', rejected: 'مرفوض', verified: 'مُتحقق منه', qualified: 'مؤهل',
    contacted: 'تم التواصل',
    confirmed: 'مؤكد', signed: 'موقّع', completed: 'مكتمل', done: 'منجز',
    resolved: 'تم الحل', closed: 'مغلق', delivered: 'تم التسليم', received: 'تم الاستلام',
    shipped: 'تم الشحن', settled: 'تمت التسوية', won: 'تم الفوز',
    cancelled: 'ملغى', canceled: 'ملغى', terminated: 'منتهٍ', void: 'لاغٍ',
    invalid: 'غير صالح', lost: 'خسارة', failed: 'فشل', returned: 'مُرتجع',
    paid: 'مدفوع', unpaid: 'غير مدفوع', refunded: 'مسترد', invoiced: 'تمت الفوترة',
    sending: 'جارٍ الإرسال', sent: 'تم الإرسال',
    active: 'نشط', inactive: 'غير نشط', enabled: 'مُفعّل', disabled: 'مُعطّل',
    published: 'منشور', unpublished: 'غير منشور', archived: 'مؤرشف', deleted: 'محذوف',
    expired: 'منتهي الصلاحية', suspended: 'موقوف', paused: 'متوقف مؤقتًا',
    onhold: 'قيد الانتظار', locked: 'مقفل', blocked: 'محظور',
  },
  tr: {
    draft: 'Taslak', new: 'Yeni', open: 'Açık', pending: 'Beklemede', queued: 'Sırada',
    assigned: 'Atandı', inprogress: 'Devam ediyor', processing: 'İşleniyor',
    running: 'Çalışıyor', inservice: 'Hizmette', preparing: 'Hazırlanıyor', ready: 'Hazır',
    started: 'Başladı', scheduled: 'Planlandı', booked: 'Rezerve edildi',
    seated: 'Yerleştirildi',
    review: 'İncelemede', pendingreview: 'İnceleme bekliyor', submitted: 'Gönderildi',
    approved: 'Onaylandı', rejected: 'Reddedildi', verified: 'Doğrulandı',
    qualified: 'Nitelikli', contacted: 'İletişime geçildi',
    confirmed: 'Onaylandı', signed: 'İmzalandı', completed: 'Tamamlandı', done: 'Tamamlandı',
    resolved: 'Çözüldü', closed: 'Kapatıldı', delivered: 'Teslim edildi',
    received: 'Teslim alındı', shipped: 'Sevk edildi', settled: 'Mutabık kalındı',
    won: 'Kazanıldı',
    cancelled: 'İptal edildi', canceled: 'İptal edildi', terminated: 'Sonlandırıldı',
    void: 'Geçersiz', invalid: 'Geçersiz', lost: 'Kaybedildi', failed: 'Başarısız',
    returned: 'İade edildi',
    paid: 'Ödendi', unpaid: 'Ödenmedi', refunded: 'İade edildi', invoiced: 'Faturalandı',
    sending: 'Gönderiliyor', sent: 'Gönderildi',
    active: 'Etkin', inactive: 'Etkin değil', enabled: 'Etkinleştirildi',
    disabled: 'Devre dışı', published: 'Yayında', unpublished: 'Yayında değil',
    archived: 'Arşivlendi', deleted: 'Silindi', expired: 'Süresi doldu',
    suspended: 'Askıya alındı', paused: 'Duraklatıldı', onhold: 'Beklemede',
    locked: 'Kilitli', blocked: 'Engellendi',
  },
  in: {
    draft: 'Draf', new: 'Baru', open: 'Terbuka', pending: 'Menunggu', queued: 'Dalam antrean',
    assigned: 'Ditugaskan', inprogress: 'Sedang berjalan', processing: 'Diproses',
    running: 'Berjalan', inservice: 'Dalam layanan', preparing: 'Disiapkan', ready: 'Siap',
    started: 'Dimulai', scheduled: 'Dijadwalkan', booked: 'Dipesan',
    seated: 'Sudah duduk',
    review: 'Ditinjau', pendingreview: 'Menunggu tinjauan', submitted: 'Terkirim',
    approved: 'Disetujui', rejected: 'Ditolak', verified: 'Terverifikasi',
    qualified: 'Memenuhi syarat', contacted: 'Sudah dihubungi',
    confirmed: 'Dikonfirmasi', signed: 'Ditandatangani', completed: 'Selesai', done: 'Selesai',
    resolved: 'Terselesaikan', closed: 'Ditutup', delivered: 'Terkirim',
    received: 'Diterima', shipped: 'Dikirim', settled: 'Dilunasi',
    won: 'Dimenangkan',
    cancelled: 'Dibatalkan', canceled: 'Dibatalkan', terminated: 'Dihentikan',
    void: 'Batal', invalid: 'Tidak valid', lost: 'Hilang', failed: 'Gagal',
    returned: 'Dikembalikan',
    paid: 'Lunas', unpaid: 'Belum dibayar', refunded: 'Dana dikembalikan',
    invoiced: 'Difakturkan',
    sending: 'Mengirim', sent: 'Terkirim',
    active: 'Aktif', inactive: 'Tidak aktif', enabled: 'Diaktifkan',
    disabled: 'Dinonaktifkan', published: 'Diterbitkan', unpublished: 'Belum diterbitkan',
    archived: 'Diarsipkan', deleted: 'Dihapus', expired: 'Kedaluwarsa',
    suspended: 'Ditangguhkan', paused: 'Dijeda', onhold: 'Ditahan',
    locked: 'Terkunci', blocked: 'Diblokir',
  },
  ru: {
    draft: 'Черновик', new: 'Новый', open: 'Открыт', pending: 'Ожидает', queued: 'В очереди',
    assigned: 'Назначен', inprogress: 'В работе', processing: 'Обрабатывается',
    running: 'Выполняется', inservice: 'В обслуживании', preparing: 'Готовится', ready: 'Готов',
    started: 'Начат', scheduled: 'Запланирован', booked: 'Забронирован',
    seated: 'Размещён',
    review: 'На проверке', pendingreview: 'Ожидает проверки', submitted: 'Отправлен',
    approved: 'Утверждён', rejected: 'Отклонён', verified: 'Проверен',
    qualified: 'Квалифицирован', contacted: 'Связались',
    confirmed: 'Подтверждён', signed: 'Подписан', completed: 'Завершён', done: 'Готово',
    resolved: 'Решён', closed: 'Закрыт', delivered: 'Доставлен',
    received: 'Получен', shipped: 'Отгружен', settled: 'Погашен',
    won: 'Выигран',
    cancelled: 'Отменён', canceled: 'Отменён', terminated: 'Прекращён',
    void: 'Аннулирован', invalid: 'Недействителен', lost: 'Потерян', failed: 'Не удалось',
    returned: 'Возвращён',
    paid: 'Оплачен', unpaid: 'Не оплачен', refunded: 'Возвращены средства', invoiced: 'Выставлен счёт',
    sending: 'Отправляется', sent: 'Отправлен',
    active: 'Активен', inactive: 'Неактивен', enabled: 'Включён',
    disabled: 'Отключён', published: 'Опубликован', unpublished: 'Не опубликован',
    archived: 'В архиве', deleted: 'Удалён', expired: 'Истёк',
    suspended: 'Приостановлен', paused: 'На паузе', onhold: 'Отложен',
    locked: 'Заблокирован', blocked: 'Заблокирован',
  },
  pl: {
    draft: 'Szkic', new: 'Nowy', open: 'Otwarty', pending: 'Oczekuje', queued: 'W kolejce',
    assigned: 'Przypisany', inprogress: 'W toku', processing: 'Przetwarzany',
    running: 'Uruchomiony', inservice: 'W obsłudze', preparing: 'W przygotowaniu', ready: 'Gotowy',
    started: 'Rozpoczęty', scheduled: 'Zaplanowany', booked: 'Zarezerwowany',
    seated: 'Posadzony',
    review: 'W przeglądzie', pendingreview: 'Oczekuje na przegląd', submitted: 'Przesłany',
    approved: 'Zatwierdzony', rejected: 'Odrzucony', verified: 'Zweryfikowany',
    qualified: 'Zakwalifikowany', contacted: 'Skontaktowano się',
    confirmed: 'Potwierdzony', signed: 'Podpisany', completed: 'Ukończony', done: 'Gotowe',
    resolved: 'Rozwiązany', closed: 'Zamknięty', delivered: 'Dostarczony',
    received: 'Odebrany', shipped: 'Wysłany', settled: 'Rozliczony',
    won: 'Wygrany',
    cancelled: 'Anulowany', canceled: 'Anulowany', terminated: 'Zakończony',
    void: 'Unieważniony', invalid: 'Nieprawidłowy', lost: 'Utracony', failed: 'Nieudany',
    returned: 'Zwrócony',
    paid: 'Opłacony', unpaid: 'Nieopłacony', refunded: 'Zwrócono środki', invoiced: 'Zafakturowany',
    sending: 'Wysyłanie', sent: 'Wysłany',
    active: 'Aktywny', inactive: 'Nieaktywny', enabled: 'Włączony',
    disabled: 'Wyłączony', published: 'Opublikowany', unpublished: 'Nieopublikowany',
    archived: 'Zarchiwizowany', deleted: 'Usunięty', expired: 'Wygasły',
    suspended: 'Zawieszony', paused: 'Wstrzymany', onhold: 'Wstrzymany',
    locked: 'Zablokowany', blocked: 'Zablokowany',
  },
};

// A slug rendered as a sentence, for the languages the table above does not cover.
// `in_progress` -> `In progress`. Left alone when the value already carries a capital or
// a space, which is what a pack that wrote real copy into its enum looks like.
function humanised(value: string): string {
  if (!/^[a-z][a-z0-9_-]*$/u.test(value)) return value;
  const words = value.replace(/[_-]+/gu, ' ');
  return words.charAt(0).toLocaleUpperCase('en') + words.slice(1);
}

// What to show for a closed option's value.
//
// The pack's copy when it has any, then the lifecycle vocabulary above, then the value
// made readable. Nothing here invents a word for a state this product named itself.
export function optionLabel(entity: string, field: string, value: string): string {
  const contract = fieldContract(entity, field);
  if (contract?.optionLabels?.[value]) return contract.optionLabels[value];
  // Este campo conoce el valor, así que aquí se acaba la búsqueda. `stateLabel` recorre
  // TODAS las entidades buscando un rótulo para ese valor — la salida correcta cuando
  // nadie sabe de qué campo se trata, y la equivocada cuando sí se sabe. Medido en un POS:
  // `Caja.estado` rebautiza `Pendiente` como «Pendiente de apertura» y `Compra.estado` deja
  // el valor tal cual, de modo que el compilador emite un único `optionLabels` para ese
  // valor, el conjunto del recorrido tiene tamaño 1 y la página de compras salía rotulada
  // con el nombre que le puso la caja. Los dos contratos eran correctos; la búsqueda no.
  if ((contract?.options ?? []).includes(value)) return lifecycleWord(value);
  return stateLabel(value);
}

/**
 * The same reading for a value whose entity and field are not in hand.
 *
 * A status chip is handed a value and a list of sibling values and nothing else on four
 * of its eight call sites, and a Kanban column heading is a bare state. Those cannot ask
 * for declared copy, so they get the vocabulary and the slug reading — which is the whole
 * of what was missing on the screens this fixes. A caller that *does* know the entity and
 * field should call `optionLabel`, because a pack's own copy outranks this table.
 */
// La mitad de `stateLabel` que no mira a las demás entidades: el vocabulario de ciclo de
// vida y, si no está ahí, el valor tal como se escribió. `optionLabel` usa sólo esto
// cuando el campo ya reconoce el valor.
export function lifecycleWord(value: string): string {
  // 全大写下划线的值是协议里的代码,不是一个词:`REJECTED` / `WAITING_FOR_REVIEW` / `READY_FOR_SALE`
  // 是 App Store Connect 自己的状态名,作者照抄进契约就是要它原样出现。这张表是给包里那些
  // 小写英文状态(`rejected`)配中文的;把 `REJECTED` 也翻成「已驳回」,读者在同一列里看到
  // 「已驳回」和 `IN_REVIEW` 并排 —— 一个被翻了、五个没翻,谁都不知道原文是什么。
  if (/^[A-Z][A-Z0-9_]{2,}$/u.test(value.trim())) return value;
  // 整个标签优先,子标签兜底。表里的键按 BCP-47 的习惯写成 `zh-TW`,而产品的 locale 可能是
  // `zh_TW` 或 `zh-tw`,所以比对忽略大小写。
  const tagged = Object.keys(LIFECYCLE_WORDS)
    .find(key => key.toLowerCase() === LOCALE_TAG.toLowerCase());
  const table = (tagged ? LIFECYCLE_WORDS[tagged] : undefined) ?? LIFECYCLE_WORDS[LANGUAGE];
  if (!table) return humanised(value);
  // `in-progress`, `in_progress` and `inprogress` are one word wearing three spellings.
  const key = value.trim().toLowerCase().replace(/[\s_-]+/gu, '');
  // Not in the vocabulary: this product's own word, returned as it was written. A Chinese
  // product whose states are already Chinese lands here, unchanged.
  return table[key] ?? value;
}

export function stateLabel(value: string): string {
  const labels = new Set(CONTRACT.entities.flatMap(entity => entity.fields.map(field => field.optionLabels?.[value]).filter(Boolean)));
  if (labels.size === 1) return String([...labels][0]);
  return lifecycleWord(value);
}

export function fieldContract(entity: string, field: string): FieldContract | null {
  return entityFields(entity).find(candidate => candidate.name === field) ?? null;
}

// The machine that *is* this entity's lifecycle, when it declares more than one.
//
// This took the first match, and a furniture catalogue's `Product` compiles to two
// machines: `category` (Sofa/Chair/Table -- a taxonomy, no transitions) declared first,
// and `publishState` carrying the three transitions that are the actual lifecycle. So
// `useTransitions` below read the taxonomy, saw `lifecycle: false`, returned nothing,
// and four of the product's five roles opened a Product with no lifecycle controls at
// all -- browser QA recorded it as `the opened record offers no transition or custom
// command` on every one of them.
//
// A field with transitions is a lifecycle; a field with only options is a taxonomy. The
// same rule decides the contract's `stateField`, so the column this drives and the
// column the contract names are the same column. Asked for a machine by name, that is
// the one returned: a badge over a taxonomy is a real thing to draw, it is just not
// something to drive.
//
// Three readings in order, and the order is the point. A caller that names a field gets
// that field. Otherwise the entity's own declared `stateField` wins -- it is the
// author's answer, and an inference that outranks it is an inference that cannot be
// overridden: an entity carrying two lifecycles, one of them named in the contract,
// would have had the *other* one driven on every surface. Only when nothing is declared
// does the transitions-carrying machine win over the taxonomy beside it.
export function stateMachineFor(entity: string, field?: string): StateMachineContract | null {
  const candidates = CONTRACT.stateMachines.filter(
    machine => machine.entity === entity && (field ? machine.field === field : true),
  );
  if (field) return candidates[0] ?? null;
  const declared = CONTRACT.entities.find(candidate => candidate.name === entity)?.stateField;
  const named = declared ? candidates.find(machine => machine.field === declared) : undefined;
  return named ?? candidates.find(machine => machine.lifecycle) ?? candidates[0] ?? null;
}

export type AvailableTransition = TransitionContract & { readonly allowed: boolean };

/**
 * What to print on the control that takes a transition.
 *
 * A transition carries a `label`, and on every domain `derive` or `prd-payload` authored
 * that label *is the target state's enum value* — the payload has no separate command name
 * to give it. So the button read `enabled` / `assigned` in a zh-CN product, beside cards
 * whose every other word was Chinese. Where a pack did name the command (`归档任务`,
 * `确认宴会`) the label differs from `to` and is returned untouched, because that name is
 * the business's own and outranks anything a renderer knows.
 */
export function transitionLabel(step: { readonly label?: string; readonly to: string }): string {
  const label = String(step.label ?? '').trim();
  return label && label !== step.to ? label : stateLabel(step.to);
}

// The names a transition answers to, in the order `recordTransitionAllowed` lists them.
// A role's `transitions` grant may name any one of them, and the server accepts a match
// on any; reading `to` alone is a different, stricter rule wearing the same name.
//
// It refused real grants, not hypothetical ones. `warehouse-wms-fulfillment` grants
// `reserve-location` / `release-location` / `block-location` -- the transition ids -- to
// three of its four roles, whose targets are `reserved` / `free` / `blocked`. Every one
// of those nine grants missed, so the three roles that hold them saw three permanently
// disabled buttons. Across the 416 packs, 648 of 691 transition grants name something
// other than `to`.
function transitionNames(transition: TransitionContract): readonly string[] {
  return [transition.id, transition.label, transition.action, transition.to]
    .filter((name): name is string => typeof name === 'string' && name.length > 0);
}

// The transitions declared from this record's current state, each marked with
// whether this actor may take it.
//
// Both halves are returned rather than the allowed ones alone. A lifecycle whose
// disallowed steps simply vanish reads as a shorter lifecycle, and the difference
// between "you cannot do this" and "this does not exist" is the whole point of a
// role. Render the refusal however you like -- disabled, hidden, explained -- but
// decide it here rather than discovering it from a server error.
// La misma respuesta sin el hook, para quien ya tiene los permisos en la mano.
//
// `useTransitions` es un hook, así que una tabla no podía preguntarlo **por renglón** — y
// por eso los botones de ciclo de vida existían sólo en el detalle. El cuerpo siempre fue
// puro dado `permissions.transitions`; lo único que faltaba era poder llamarlo.
export function availableTransitions(
  entity: string,
  record: DomainRecord | null | undefined,
  granted: readonly string[] | true,
  role: string | null | undefined = undefined,
): readonly AvailableTransition[] {
  const machine = stateMachineFor(entity);
  if (!machine || !machine.lifecycle || !record) return [];
  const current = record[machine.field];
  if (typeof current !== 'string') return [];
  // The row's own answer where the server sent one. `permissions.transitions` is per
  // entity and cannot see a transition's `ownerOnly`, so an owner-only step was drawn
  // on every row and refused on the ones that were not the reader's — the transition
  // half of the same defect `recordCan` answers for edit and delete.
  const stamped = record._transitions;
  const allowedTargets = Array.isArray(stamped) ? stamped as readonly string[] : granted;
  return machine.transitions
    // `'*'` is "from anywhere", and the server reads it that way in all four places it
    // judges an edge (`transition`, `applyStateMove`, `rowTransitions`,
    // `unreachableStateEdit`). Reading it as a literal state name here meant a wildcard
    // transition matched nothing the record could ever hold, so the control for it was
    // never drawn -- a lifecycle the server would run and the product never offered.
    .filter(transition => transition.from.includes('*') || transition.from.includes(current))
    .map(transition => ({
      ...transition,
      allowed: allowedTargets === true
        || transitionNames(transition).some(name => allowedTargets.includes(name)),
    }))
    // An edge that names its `allowedRoles` refuses every other role on the server
    // *before* the entity grant is consulted (`evaluateTransitionConstraints`), so a
    // grant of `true` is not enough to draw it. The row stamp already excludes such
    // edges; this is the same rule for the grant fallback, which used to offer every
    // role every edge and let the 403 explain. Without a role to compare, nothing changes.
    .map(transition => (
      typeof role === 'string' && role
        && Array.isArray(transition.allowedRoles) && transition.allowedRoles.length > 0
        && !transition.allowedRoles.includes(role)
        ? { ...transition, allowed: false }
        : transition
    ));
}

export function useTransitions(entity: string, record: DomainRecord | null | undefined) {
  const permissions = usePermissions(entity);
  const { role } = useActor();
  return useMemo<readonly AvailableTransition[]>(
    () => availableTransitions(entity, record, permissions.transitions, role),
    [entity, record, permissions.transitions, role],
  );
}

// The declared commands worth drawing on this record, each marked with whether this actor
// may run it.
//
// The command half of `useTransitions`, and it had no half until now. The rule lives in
// `available-commands.ts` (pure, and unit-tested for what it does); this is the wiring:
// the entity's declared actions, its machines, and the row's own `_actions` stamp.
//
// Read this rather than filtering `CONTRACT.actions` by entity in the page. That is what
// every generated product did, and it draws a later approval node's command on a record
// standing at an earlier one — which is how a delivered contract console shipped a
// blocker reading 「在'业务确认'状态直接点击'财务操作完成'…绕过业务确认」.
export function useRecordActions(
  entity: string,
  record: DomainRecord | null | undefined,
): readonly AvailableCommand[] {
  const permissions = usePermissions(entity);
  return useMemo(() => {
    const declared = (CONTRACT.actions as readonly ActionContract[])
      .filter(action => action.entity === entity);
    if (declared.length === 0) return [];
    const machines = CONTRACT.stateMachines.filter(machine => machine.entity === entity);
    return availableCommands(declared, record, machines, permissions.actions);
  }, [entity, record, permissions.actions]);
}

// 失效返回 promise,不是 `void` 掉 —— 与 `useInvalidateDomain` 同一个理由:让 mutation 一直
// 挂到看得见的那份读追上服务端为止,否则按下「重试」之后那一行还印着旧的 `failed`。
// 按过程名失效而不是 `manusDomain.invalidate()`,理由也在那个函数的注释里。
export function useOutboxRetry() {
  const utils = trpc.useUtils();
  const mutation = trpc.manusDomain.outboxRetry.useMutation({
    onSuccess: () => utils.manusDomain.outbox.invalidate(),
  });
  return { ...mutation, retry: (id: string) => mutation.mutateAsync({ id }) };
}

export function useOutboxSweep() {
  const utils = trpc.useUtils();
  const mutation = trpc.manusDomain.outboxSweep.useMutation({
    onSuccess: () => utils.manusDomain.outbox.invalidate(),
  });
  return { ...mutation, sweep: () => mutation.mutateAsync() };
}

/**
 * 这条记录都经历过什么。
 *
 * `manus_audit` 每次写入都记一行,而在这个 hook 之前没有任何读路径 —— 于是产品里没有
 * 「谁在什么时候把它推到了哪一步」,验收判「错误恢复 1/4:无状态撤销、失败处理和
 * 完整流程历史入口」。撤销做不出来(不可逆的流转本来就回不去,那一条由事前确认答),
 * 但历史做得出来,而且它就在库里。
 *
 * 只在需要时取:详情打开才拉,列表不拉。`enabled` 而不是条件调用 hook。
 */
export function useRecordHistory(entity: string, id: string | null | undefined) {
  return trpc.manusDomain.history.useQuery(
    { entity, id: String(id ?? '') },
    { enabled: Boolean(entity && id) },
  );
}

export function useTransitionRecord(entity: string) {
  const invalidate = useInvalidateDomain();
  const utils = trpc.useUtils();
  const sensitive = useSensitiveMutation();
  const inputs = useTransitionInput();
  const permissions = usePermissions(entity);
  const mutation = trpc.manusDomain.transition.useMutation({ onSuccess: invalidate });
  return {
    ...mutation,
    isPending: mutation.isPending || sensitive.isPending || inputs.isPending,
    error: sensitive.error ?? mutation.error,
    reset: () => { sensitive.reset(); mutation.reset(); },
    transition: async (record: DomainRecord, to: string, data?: Record<string, unknown>) => {
      const fields = requiredTransitionInputs(CONTRACT, entity, record, to, data ?? {}, permissions);
      if (fields.length) data = { ...data, ...await inputs.collect(fields) };
      // The caller resumes in a later microtask than the collector's own check.
      // Re-check this originating hook before using any collected account-bound data.
      if (fields.length) inputs.assertCurrent();
      const fingerprint = `${entity}:${record.id}:transition:${to}:${record.version}:${JSON.stringify(data ?? {})}`;
      if (transitionNeedsPassword(CONTRACT, entity, to)) {
        return sensitive.run(password => operationWithStableKey(fingerprint, idempotencyKey =>
          utils.client.manusDomain.transition.mutate({ entity, id: record.id, to, data,
            expectedVersion: record.version, idempotencyKey, reauth: { password } })), invalidate,
          sensitiveOperationDescription(entity, record, transitionLabel(
            CONTRACT.stateMachines.filter(machine => machine.entity === entity)
              .flatMap(machine => machine.transitions).find(edge => edge.to === to) ?? { to }))).then(result => {
          const receipt = transitionReceiptFor(CONTRACT.stateMachines, entity, record, to);
          if (receipt) publishTransitionReceipt(receipt, entity, result as DomainRecord);
          return result;
        });
      }
      sensitive.reset();
      return operationWithStableKey(fingerprint, idempotencyKey => {
        if (fields.length) inputs.assertCurrent();
        return mutation.mutateAsync({
          entity, id: record.id, to, data, expectedVersion: record.version, idempotencyKey,
        });
      }).then(result => {
        const receipt = transitionReceiptFor(CONTRACT.stateMachines, entity, record, to);
        if (receipt) publishTransitionReceipt(receipt, entity, result as DomainRecord);
        return result;
      });
    },
  };
}

/**
 * Why a relation control has nothing in it -- which is three different situations that
 * looked identical to every form in this template, and to browser QA reading it.
 *
 *   `available`   the target has rows this actor may read. Render the select.
 *   `bound`       this actor *is* the target. The value is not theirs to choose; the
 *                 server writes their own record and this carries its human label.
 *   `denied`      the contract refuses this role read on the target, and the role is not
 *                 the target either. Nothing can be picked and nothing can be bound.
 *   `empty`       the actor may read the target and it has no rows at all. Measured on a
 *                 furniture product whose `Customer` table the fixture stage leaves
 *                 deliberately unseeded: `manager`, a role holding `access: "*"`, saw
 *                 zero options on `CustomOrder.customer`. No identity helps here; the
 *                 honest answer names the empty entity so somebody can go fill it.
 *
 * Both unavailable states used to render as one disabled box reading
 * `需要 Member 的可选项` -- a sentence that is true of all three and actionable in none.
 */
export type RelationState =
  | { readonly kind: 'available' }
  | { readonly kind: 'bound'; readonly label: string }
  | { readonly kind: 'denied'; readonly entity: string }
  | { readonly kind: 'empty'; readonly entity: string };

/**
 * `RelationState` per relation field, from what the client already knows.
 *
 * Deliberately no new server call. `denied` versus `empty` is decided by
 * `permissions[target].canRead`, which the actor query has always returned, so this
 * discloses nothing that was not already disclosed -- in particular it never reveals how
 * many rows an entity the actor cannot read holds.
 */
export function useRelationStates(
  fields: readonly FieldContract[],
  sourceEntity?: string,
): Record<string, RelationState> {
  const { subject, permissions } = useActor();
  const options = useRelationOptions(fields);
  return useMemo(() => {
    const states: Record<string, RelationState> = {};
    for (const field of fields) {
      if (field.type !== 'relation' || !field.relationEntity) continue;
      const entity = String(field.relationEntity);
      const bound = sourceEntity ? permissions[sourceEntity]?.boundRelationFields : undefined;
      if (subject && subject.entity === entity && (bound === undefined || bound.includes(field.name))) {
        states[field.name] = { kind: 'bound', label: subject.label };
      } else if ((options[field.name] ?? []).length > 0) {
        states[field.name] = { kind: 'available' };
      } else {
        states[field.name] = permissions[entity]?.canRead
          ? { kind: 'empty', entity }
          : { kind: 'denied', entity };
      }
    }
    return states;
  }, [fields, options, subject, permissions, sourceEntity]);
}

/**
 * The relation fields on this list whose value the *server* writes, so a create form can
 * leave them out the way it already leaves out `createdTime`.
 */
export function boundRelationFields(states: Readonly<Record<string, RelationState>>): string[] {
  return Object.entries(states).filter(([, state]) => state.kind === 'bound').map(([name]) => name);
}

/**
 * Whether this actor may update or delete *this row*.
 *
 * `usePermissions(entity)` answers per entity, and that is the wrong question wherever a
 * role's grant is a row scope. A payload writes 「members manage their own expenses」 as
 * `"record.spender == user.id"`; by the time the actor query has answered, that is one
 * boolean for the whole entity, so a list drew 编辑 and 删除 on every row and the server
 * refused the ones that were not the reader's. An acceptance review of a generated
 * household product recorded it as 「成员…仍能编辑、删除所有人的费用，没有落实"仅管理自己的
 * 费用"」 — the page offering an authority the product does not grant, which is the same
 * class of defect as an inert button and reads worse.
 *
 * The row's own answer comes from the server (`publicRecord` stamps `_canUpdate` /
 * `_canDelete` using the same `allowed()` the mutation goes through), so this never
 * re-implements the expression language — a second evaluator is a second answer.
 *
 * Absent means yes: a record from a server that does not stamp them, an optimistic row
 * that has not been read back, a fixture in a test. The entity-level check is still the
 * outer gate at every call site, so absent-means-yes cannot widen anything on its own —
 * it only declines to narrow what the contract already allowed.
 */
export function recordCan(record: DomainRecord | null | undefined, verb: 'update' | 'delete'): boolean {
  const stamped = verb === 'update' ? record?._canUpdate : record?._canDelete;
  return stamped ?? true;
}

/**
 * Apply several writes in one server transaction; a refused row writes nothing at all.
 *
 * 也是「一张单加它的 N 条明细,一次提交」的那条路。明细行的关系列要的是父的 id,而那个 id
 * 在这个请求发出时还不存在 —— 所以后面的写入可以拿 `$new.<序号>` 当**整个**值,填第 <序号>
 * 条操作产生的那一行的 id:
 *
 * ```ts
 * await write([
 *   { entity: 'Sale', data: { customer, soldAt } },              // #0
 *   { entity: 'SaleItem', data: { sale: '$new.0', product, qty } },
 *   { entity: 'SaleItem', data: { sale: '$new.0', product: other, qty: 2 } },
 *   { entity: 'Payment', data: { sale: '$new.0', method, amount } },
 * ]);
 * ```
 *
 * 别用 `useCreateRecord` 循环替代它。循环不是事务:父落了库、第二条明细被必填或唯一约束
 * 拒掉,屏幕上是一句红字而库里是一张没有明细的单 —— 一份收银交付的判词逐字就是
 * `partial-composite-result`。
 */
export function useWriteRecordBatch() {
  const invalidate = useInvalidateDomain();
  const mutation = trpc.manusDomain.writeBatch.useMutation({onSuccess:invalidate});
  return { ...mutation, write: (operations: Array<{entity:string;data:Record<string,unknown>;id?:string;expectedVersion?:number}>) => mutation.mutateAsync({operations}) };
}
