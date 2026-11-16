// 一条记录的孩子们 —— 从这个文件里搬出来的,因为**弹窗也欠这一段**。
//
// 从前它只长在 `EntityDetailView` 上,而一条记录最常被打开的地方不是那个页面,是列表行点开的
// 那个弹窗(`record-detail-dialog.tsx`,每个 List / Board / Calendar / Gallery 都用它)。于是
// 同一条销售单,从「销售明细」页进去看得见它的条目和付款,从销售列表点进去只有它自己的字段。
//
// 一份交付的经销商销售系统在这上面拿了整份评审的最低分(D8.2「核心旅程与任务完成」0.25,权重
// 20%):「完成 客户-产品-价格-付款-销售 这条链需要大量跨页手工操作,而且从来得不到一个完整的
// 合并详情视图」,证据是「产品与付款必须从各自的顶层页面添加,销售详情不回显它们」。上一份纪念馆
// 评审提的是同一件事:「患者详情没有下一步测试/付款入口;付款详情也没有通向结果或对账的链接」。
//
// 搬出来而不是在弹窗里另写一份:两处画同一件事、写法不同,正是这个仓库反复付过学费的形状。

import { useMemo, useState } from 'react';
import {
  ActionButton, entityFields, readableEntityFields, useCreateRecord, usePermissions, useRecords,
  useRelationOptions, useRelationStates, useRecordHistory,
} from '@/business';
import type { DomainRecord } from '@/business/types';
import { fieldContract, optionLabel } from '@/business';
import { formatFieldValue, RecordFields } from '@/components/structures';
import { createFormFieldsFor, settledChoicesIn } from './form-sections';
import { CONTRACT } from './contract-i18n';
import { cn } from '@/lib/utils';
import {
  BODY_MUTED, INLINE_GAP, MICRO_LABEL, PANEL_PAD, PRIMARY_ACTION, SECONDARY_ACTION,
  SURFACE_QUIET, SURFACE_RADIUS, TITLE_SECTION,
} from './design-system';
import { displayFieldNameOf, externalHrefOf, isLinkField, LinkIcon, primaryFieldNameOf } from './field-render';
import { imageFitOf, NoPhoto, RecordThumb } from './record-image';
import { imageFieldOf } from './record-image';
import { LoadingLines } from './loading-state';
import { LoadFailure } from './load-failure';
import { RecordFormDialog } from './record-form-dialog';
import { relatedCreateAllowed } from './periodic-grid';
import { DialogTrigger } from '@/components/ui/dialog';
import { pick } from './copy';
import { contributionBodyField, newestContributions, oneChoiceSubmission } from './related-content';
import { optionCopy } from './option-copy';
import { reportFailure, reportCreated } from './command-outcome';
import { contributionAuthor } from './contribution-author';

// 这两句原本住在 `entity-detail-view.tsx` 的 COPY 里,跟着用它们的组件一起搬过来。
const COPY = {
  create: pick({ in: 'Baru', zh: '新建', 'zh-TW': '新建', pt: 'Novo', ru: 'Создать', en: 'New', pl: 'Nowy', fr: 'Nouveau', de: 'Neu', it: 'Nuovo', es: 'Nuevo', ja: '新規', ar: 'جديد', ko: '새로 만들기', tr: 'Yeni' }),
  nothingYet: pick({ in: 'Belum ada.', zh: '暂无记录。', 'zh-TW': '暫無記錄。', pt: 'Nada ainda.', ru: 'Пока пусто.', en: 'Nothing yet.', pl: 'Jeszcze nic.', fr: 'Rien pour l’instant.', de: 'Noch nichts.', it: 'Ancora nulla.', es: 'Nada todavía.', ja: 'まだありません。', ar: 'لا شيء بعد.', ko: '아직 없습니다.', tr: 'Henüz yok.' }),
};

export function inboundRelationsTo(entity: string) {
  if (!entity) return [];
  return (CONTRACT.entities ?? []).flatMap(candidate => entityFields(candidate.name)
    .filter(field => field.type === 'relation' && field.relationEntity === entity)
    .map(field => ({
      entity: candidate.name,
      label: candidate.label ?? candidate.name,
      field: field.name,
    })));
}

// Whether a child row belongs to this parent.
//
// Two forms, because two writers disagree and both are legitimate. `useRelationOptions`
// offers the target's `id` as the option value, so anything created through a form stores
// an id; `fixtures --apply` writes the target's identity string, which is what makes a
// seeded relation readable in a table instead of an opaque uuid. A matcher that knew only
// one of them would show an empty gallery on exactly one of those two histories, and which
// one depends on whether a record was seeded or typed.
function pointsAt(
  row: DomainRecord, field: string, parent: DomainRecord, parentPrimary: string,
): boolean {
  const value = String(row[field] ?? '');
  if (!value) return false;
  return value === String(parent.id) || value === String(parent[parentPrimary] ?? '');
}

// Who said it and when, for an entry whose body is already drawn above.
//
// Short scalars only: a second longText under the first is two bodies and no byline, and a
// relation is the parent this whole section is standing inside. The relation field is
// excluded for that reason and the primary because it *is* the body.
function bylineOf(
  relation: { entity: string; field: string },
  fields: readonly { name: string; type?: string; label?: string }[],
  row: DomainRecord,
  primary: string,
): string[] {
  const SHORT = new Set(['text', 'date', 'datetime', 'timestamp', 'number', 'email', 'phone', 'status', 'boolean']);
  return fields
    .filter(field => field.name !== relation.field && field.name !== primary)
    .filter(field => SHORT.has(String(field.type ?? '').toLowerCase()))
    // 闭集列打印它的**标签**，不是它的存储值。
    //
    // `formatFieldValue` 只拿到值和类型，拿不到实体和字段，所以解析不了 `optionLabels`，
    // 一个 `status` 列就按库里存的 slug 印出来。而这一行是知道实体和字段的 —— `optionLabel`
    // 的注释里写的正是这句：「拿得到实体和字段的调用方应该调 `optionLabel`，因为包自己的
    // 文案压过那张词表」。这里就是拿得到却没调的那个调用方。
    //
    // 实测一台土耳其语训练计划台：会话行印着 `PS-0002 · sali · Akşam antrenmanı`，练习行印着
    // `SD-0001 · Koni slalom · 10 · isinma`，而同一个值在筛选器、状态芯片和看板列头上都是
    // `Salı` / `Isınma`。同一屏上同一件事两种写法，其中一种不是给读者看的。
    .map(field => (String(field.type ?? '').toLowerCase() === 'status'
      ? optionLabel(relation.entity, field.name, String(row[field.name] ?? ''))
      : formatFieldValue(row[field.name], { type: field.type, emptyValue: '' })))
    .filter(value => value !== '');
}

function ContributionByline({ entity, id, detail }: { entity: string; id: string; detail: string }) {
  const history = useRecordHistory(entity, id);
  const author = contributionAuthor(history.data);
  // `data-record-text`：这一行是把这条记录的几列值拼起来的，所以它和一个字段值一样可能是
  // 一串没有空格的东西 —— 一张巴西发票的 44 位访问密钥、一个签名 URL、一个哈希。带上这个
  // 标记，`index.css` 的 `overflow-wrap: anywhere` 才够得到它。实测（Farma B2B，390px 的
  // 「Minha empresa」详情页）：这一行的 min-content 是 344px，容器 290px，整页横向滚动，
  // `judge --url` 记成 blocker，而每个字段值自己早就不会这样了 —— 缺的只是这一处的标记。
  return <p data-record-text className={BODY_MUTED}>{[author, detail].filter(Boolean).join(' · ')}</p>;
}

export function RelatedRecords({ parent, parentPrimary, relation, mayLead = false }: {
  readonly parent: DomainRecord;
  readonly parentPrimary: string;
  readonly relation: { entity: string; label: string; field: string };
  /** True on at most one section, and only when nothing above it is already the page's
   *  primary — see `leadCommand` and the note on the record's action bar. The section
   *  still has to hold the grant, so a role that cannot contribute here promotes nothing
   *  and the page reads exactly as it did. */
  readonly mayLead?: boolean;
}) {
  const permissions = usePermissions(relation.entity);
  // 「新增」读的是**这条宿主行**上的授权(服务端随记录下发的 `_createRelated["<子>.<字段>"]`),不是
  // 实体级的「这个角色有没有可能建」:后者对任何带作用域的授权都答 true。实测外部评审(2026-09-09,
  // 经销商销售台)把它记成 D0 blocker —— Personel 的销售单详情画了「新增商品」,填完提交 403
  // `Role is not allowed to create SaleItem`。`periodic-grid.tsx` 早就按逐行授权画格子,这里同一读法。
  const mayCreate = relatedCreateAllowed(parent, `${relation.entity}.${relation.field}`, permissions.canCreate);
  const fields = readableEntityFields(relation.entity, permissions.readableFields);
  // `isError` 和 `refetch` 一起读。只读 `data` 的话，一次失败的查询和「还没有记录」在页面上
  // 长得一模一样 —— 下面那条 `rows.length === 0` 会把它画成空态,而这一段正是这个文件从
  // `entity-detail-view.tsx` 抽出来时丢掉的:原处在待办名单上,新文件不在,于是门重新亮了。
  const { data, isPending, isError, refetch } = useRecords(relation.entity);
  const { create, isPending: creating } = useCreateRecord(relation.entity);
  const relationOptions = useRelationOptions(fields);
  const relationStates = useRelationStates(fields, relation.entity);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, unknown>>({});

  // Two answers, because two questions. `primary` is the child's *identifier* — what
  // `pointsAt` matches a row by and what the create form treats as its title field —
  // and `display` is what the entry is printed as. They are the same field for most
  // entities and different for every entity identified by a code; see record-naming.ts.
  const primary = primaryFieldNameOf(relation.entity);
  const display = displayFieldNameOf(relation.entity);
  const body = contributionBodyField(fields, display);
  const imageField = imageFieldOf(relation.entity, permissions.readableFields);
  // 一张相关记录卡片上，`url` 字段是读者唯一能「做」的事（去买、去看主页）。分类详情页的
  // 商品卡原来只有图和名字，购买链接整个不出现 —— 与 landing 卡片同一个缺口，同一种画法。
  const linkField = fields.find(field => field.name !== display && isLinkField(field.type)) ?? null;
  const rows = useMemo(
    () => newestContributions(((data ?? []) as readonly DomainRecord[])
      .filter(row => pointsAt(row, relation.field, parent, parentPrimary)), fields),
    [data, relation.field, parent, parentPrimary],
  );

  // The relation is bound, not offered. This section is already standing inside the parent
  // it would ask about, so a select repeating it is a question with one answer — and the
  // one answer a visitor could get wrong.
  // What the form no longer asks and the server still needs: a closed field with one
  // option is not a question, and the relation is answered by where this section stands.
  const formFields = createFormFieldsFor(fields, null, primary);
  const quickChoice = oneChoiceSubmission(formFields, relation.field);
  const openCreate = () => {
    setValues({ ...settledChoicesIn(fields), [relation.field]: String(parent.id) });
    setOpen(true);
  };

  // Nothing to read and nothing this actor may add: the section would be a heading over a
  // permanent empty state, which is worse than the absence of the section.
  if (!permissions.canRead && !mayCreate) return null;

  return (
    <section
      className={cn('flex flex-col gap-4', SURFACE_QUIET, PANEL_PAD)}
      data-related-entity={relation.entity}
    >
      <div className={cn('flex flex-wrap items-center', INLINE_GAP)}>
        <h2 className={TITLE_SECTION}>{relation.label}</h2>
        <span className={MICRO_LABEL}>{rows.length}</span>
        {mayCreate && quickChoice ? quickChoice.options?.map(option => (
          <ActionButton key={option} action="create" disabled={creating}
            className={cn(SECONDARY_ACTION, 'min-h-11')}
            onAction={() => { void reportFailure(() => create({ ...settledChoicesIn(fields), [relation.field]: String(parent.id), [quickChoice.name]: option })); }}>
            {String(optionCopy(fields.find(field => field.name === quickChoice.name), option))}
            <span aria-live="polite">{rows.filter(row => row[quickChoice.name] === option).length}</span>
          </ActionButton>
        )) : mayCreate && (
          <RecordFormDialog
            entity={relation.entity}
            mode="create"
            open={open}
            onOpenChange={setOpen}
            fields={formFields}
            relationOptions={relationOptions}
            relationStates={relationStates}
            values={values}
            onChange={(name: string, value: unknown) => setValues(prev => ({ ...prev, [name]: value }))}
            onSubmit={async () => {
              await create(values);
              reportCreated();
              setOpen(false);
              setValues({});
            }}
            pending={creating}
            trigger={(
              <DialogTrigger asChild>
                <ActionButton
                  action="create"
                  className={cn(mayLead ? PRIMARY_ACTION : SECONDARY_ACTION, 'sm:ms-auto')}
                  onAction={openCreate}
                >
                  {`${COPY.create} · ${relation.label}`}
                </ActionButton>
              </DialogTrigger>
            )}
          />
        )}
      </div>
      {isPending ? <LoadingLines lines={2} /> : isError ? (
        // 知道失败了,并且给得出一条出路 —— 两件事都要,只说前一句会把读者困在那儿。
        <LoadFailure compact onRetry={() => { void refetch(); }} />
      ) : rows.length === 0 ? (
        <p className={BODY_MUTED}>{COPY.nothingYet}</p>
      ) : imageField ? (
        // A picture-bearing child is a gallery: the photograph is the record, and a row of
        // field labels beside it would bury the one thing a reader came for.
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {rows.map(row => (
            <li key={String(row.id)} data-record-id={String(row.id)} className={cn(SURFACE_QUIET, SURFACE_RADIUS, 'overflow-hidden')}>
              {/* `value`, not the record: `RecordThumb` takes one field's value and knows
                  nothing about entities — `imageFieldOf(relation.entity)` is already
                  resolved into `imageField` above, and it is what guards this branch, so
                  the field is in hand. Written as `entity`/`record` it typechecked
                  nowhere and rendered nothing.

                  The `fallback` is not optional here, for the reason `record-image.tsx`
                  states about a media band that collapses: this is a fixed grid of square
                  cards with a caption under each, so one unreachable photograph would
                  take that card's top away and drop its caption up against the frame
                  while its neighbours kept theirs. */}
              <RecordThumb
                value={row[imageField]} fit={imageFitOf(relation.entity, imageField)}
                className="aspect-square w-full"
                fallback={<NoPhoto className="aspect-square w-full" />}
              />
              <p className={cn(BODY_MUTED, 'px-2 py-1.5')}>
                {formatFieldValue(row[display], { type: fieldContract(relation.entity, display)?.type, currency: fieldContract(relation.entity, display)?.currency })}
              </p>
              {linkField && externalHrefOf(row[linkField.name]) && (
                <a
                  href={externalHrefOf(row[linkField.name])!} target="_blank" rel="noreferrer"
                  title={externalHrefOf(row[linkField.name])!}
                  data-field-value={linkField.name} data-external-link=""
                  className={cn(SECONDARY_ACTION, 'mx-2 mb-2 min-h-11 justify-center gap-2')}
                >
                  <LinkIcon href={externalHrefOf(row[linkField.name])!} className="size-4 shrink-0" />
                  {linkField.label ?? linkField.name}
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : (
        // A memory or a comment is prose with a byline, not a grid of labelled fields.
        // `RecordFields` is the right component for the record this page is *about* and the
        // wrong one for a list of contributions to it: 「Nome: Lucas Silva」 over every entry
        // is chrome nobody reads twice, and it buries the sentence somebody wrote.
        <ul className="flex flex-col divide-y divide-border">
          {rows.map(row => (
            <li key={String(row.id)} data-record-id={String(row.id)} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <p data-field-value={body} className="whitespace-pre-line text-sm">
                {formatFieldValue(row[body], { type: fieldContract(relation.entity, body)?.type, currency: fieldContract(relation.entity, body)?.currency })}
              </p>
              <ContributionByline entity={relation.entity} id={String(row.id)} detail={bylineOf(relation, fields, row, body).join(' · ')} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
