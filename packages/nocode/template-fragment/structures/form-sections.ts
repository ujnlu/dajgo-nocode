// What a record form is made of, decided without React.
//
// Three questions every mutation surface in this directory was answering separately, or
// not at all:
//
//   1. Which declared fields belong on a form. `entityFields` returns the entity's whole
//      projection, including the ones the *server* writes — `autonumber`, `createdTime`,
//      `formula`, `rollup`. Four copies of `toFormFields` handed all of them to
//      `EntityForm`, which dutifully rendered a date picker for 创建时间 and a number box
//      for 单号: controls whose value is discarded on save, above the fields that are not.
//      `browser-qa-collector.mjs` already knows better — `serverOwnedFieldTypes` there is
//      this same list, and its create-form audit does not expect them — so rendering them
//      was never something a gate asked for.
//
//   2. What order the rest go in. A twelve-field entity rendered as twelve stacked boxes
//      is the form equivalent of the twelve-column table `defaultProjection` exists to
//      prevent: a 200-character 备注 textarea sits between two one-line fields because
//      that is where the domain author happened to declare it.
//
//   3. Which required fields the browser will *not* enforce. `required` on an `<input>`
//      is enforced by the browser; a Radix `Select` is a button and a popover, so a
//      required option set or relation submits empty and the failure arrives from the
//      server, if it arrives visibly at all.
//
// None of this needs a DOM, so none of it is in a `.tsx` — `tests/nocode.test.mjs`
// imports this module and calls these functions on real inputs, rather than asserting
// that the source text looks right.

/**
 * The shape both `FieldContract` (what `entityFields` returns) and `FormField` (what
 * `EntityForm` accepts) satisfy. Declared structurally rather than imported so this
 * module has no imports at all and stays directly executable under `node --test`.
 */
export type DeclaredFormField = {
  readonly name: string;
  readonly label: string;
  readonly type?: string;
  readonly required?: boolean;
  readonly options?: readonly string[];
  readonly optionLabels?: Readonly<Record<string, string>>;
  readonly relationEntity?: string;
  /** The role that fills this in after the record exists. See `createFormFieldsFor`. */
  readonly filledBy?: string;
  /** The server recomputes it on every save — a 合计, a 人均, a 环比. */
  readonly derived?: boolean;
  /** The server writes it on insert, so a create form states it rather than collects it. */
  readonly generatedOnCreate?: boolean;
  /** Anything else the contract declares. See `formFieldsFor`: this projection carries the
   *  field through, it does not decide which keys a field is allowed to have. */
  readonly [key: string]: unknown;
};

// The field types whose value the server owns. Copied from `serverOwnedFieldTypes` in
// `assets/manus-web-dev/scripts/browser-qa-collector.mjs`, lowercased, because the two
// disagreeing is how a form comes to render a field QA does not expect or drop one it
// does. `tests/nocode.test.mjs` asserts the two lists still agree.
export const SERVER_OWNED_TYPES: ReadonlySet<string> = new Set([
  'autonumber', 'createdtime', 'updatedtime', 'createdby', 'updatedby',
  'formula', 'rollup', 'lookup',
]);

const lower = (value: unknown) => String(value ?? '').toLowerCase();

/** 同 `formula-preview.ts` 的判据:一句非空表达式,或 `{ op, left, right }`。 */
function hasLiveFormula(field: DeclaredFormField): boolean {
  const spec = field.formula;
  if (typeof spec === 'string') return spec.trim() !== '';
  return Boolean(spec && typeof spec === 'object');
}

export const isServerOwned = (type?: string) => SERVER_OWNED_TYPES.has(lower(type));

/**
 * The declared fields a person may actually fill, projected onto `FormField`.
 *
 * The one `toFormFields` the four surfaces used to keep a copy of each, plus the drop.
 * The drop is skipped when it would empty the form: an entity that is *entirely*
 * server-owned has nothing to render either way, and a form with no fields at all reads
 * to browser QA as `missing create fields: <every field>` — a worse answer than a
 * read-only box.
 */
export function formFieldsFor(
  fields: readonly DeclaredFormField[],
  identity?: string,
): DeclaredFormField[] {
  // Carried whole, with one override. This used to rebuild the field key by key, and the
  // comment below the rebuild called that a trap while the code went on setting it: a key
  // not named here reached `EntityForm` as `undefined`, so the *declaration* was intact in
  // `@/contract` and the *control* behaved as though nothing had been declared. Three keys
  // were lost that way and each cost a delivered defect — `filledBy` (a client's upload form
  // collecting 教练评语 and 动作技术评分), `generatedOnCreate` (a visitor asked to type the
  // 参考编号 the server stamps over), and `min`/`max` (a bounded number rendered as an
  // unbounded box, which `entity-form.tsx` reads and could not have known about).
  //
  // Spreading closes the class instead of the instance. The next key a contract learns to
  // declare arrives at the control without anybody remembering this line.
  const project = (field: DeclaredFormField): DeclaredFormField => ({
    ...field,
    // The identity is required whatever the contract says about it, and this is the one
    // place that overrides a declaration rather than reading it.
    //
    // A record with no identity is not a partial record, it is an unusable one: every
    // table cell, card title, board card, detail heading, relation option and delete
    // confirmation in this renderer prints that one field, so a blank one renders as a
    // dash in all of them and reads as data that failed to load. Measured on a delivered
    // hotel console compiled from a 59-route PRD whose field tables mark only
    // `id`/`tenantId`/`status` 必填 — none of them a control on any form — so *no* create
    // form in the product had a single required field: 「P0：空宴会订单可以成功写入。不填写
    // 任何字段也能保存，生成标题、宴会厅、金额均为空的草稿」.
    //
    // Only the identity. Requiring more would be inventing a policy the domain did not
    // state, which is the failure the same review's neighbouring finding is about.
    required: field.required || (identity !== undefined && field.name === identity),
  });
  const editable = fields.filter(field => !isServerOwned(field.type));
  return (editable.length > 0 ? editable : fields).map(project);
}

/**
 * The state a record is created in: the one no transition leads to.
 *
 * A lifecycle's start is a fact the machine already states. `待确认 → 已确认 → 已到店`
 * with a `待确认 → 已取消` branch names exactly one state nothing arrives at, and that is
 * where every record of this entity begins; the other three are reached by running a
 * transition, which is the whole reason the transitions are declared. Falls back to the
 * declared order's first state when the graph is a cycle and every state is a target.
 */
export function initialLifecycleState(
  states: readonly string[],
  transitions: readonly { readonly to?: string }[],
): string | null {
  const reached = new Set(transitions.map(transition => transition.to));
  return states.find(state => !reached.has(state)) ?? states[0] ?? null;
}

/**
 * 一条记录出生时,它**每一台**状态机各站在哪个状态 —— 不只是视图点名的那一台。
 *
 * `createFormFieldsFor` 只把生命周期那一台从建单表单里拿掉并预填初始态,第二台照旧画成
 * 必填的整段人生列表。实测一份处方台:Order 的 `status` 是生命周期,`paymentStatus`
 * (zahlung offen → zahlungseingang bestätigt)是第二台;建单被 「Bitte zuerst Zahlungsstatus
 * wählen.」 拦住,而它唯一诚实的答案就是那个没有任何迁移到达的 `zahlung offen`。
 * 起点是机器自己说出来的事实,对第二台和对第一台一样成立;只有带迁移的机器(`lifecycle`)
 * 算数,一个分类学(`category`)没有起点,照旧让人选。
 */
export function bornStatesOf(
  machines: readonly {
    readonly entity: string; readonly field: string; readonly lifecycle?: boolean;
    readonly states?: readonly string[]; readonly transitions: readonly { readonly to?: string }[];
  }[],
  entity: string,
): Record<string, string> {
  const born: Record<string, string> = {};
  for (const machine of machines) {
    if (machine.entity !== entity || !machine.lifecycle || (machine.states ?? []).length === 0) continue;
    const opening = initialLifecycleState(machine.states ?? [], machine.transitions);
    if (opening !== null) born[machine.field] = opening;
  }
  return born;
}

/**
 * The fields of a *create* form: `formFieldsFor` minus the lifecycle state.
 *
 * The state field is server-owned at create time in the same sense `createdTime` is,
 * and it is only the *type* list above that cannot see it — a lifecycle is declared as
 * an ordinary `status` enum, so every create surface rendered it as a required listbox
 * of the entity's whole life. Measured on a coffee-shop landing page: a visitor filling
 * the booking form the page's one call-to-action leads to was stopped by
 * 「请先选择预约状态。」 and had to classify their own not-yet-submitted request as
 * 待确认 / 已确认 / 已到店 / 已取消 before the shop could receive it. Choosing 已到店
 * there creates a booking that arrives already finished, and the stepper then offers
 * 确认 — a transition whose `from` no longer matches. Three unrelated generated products
 * had the same shape (`Tasting.status`, `BoardingBooking.status`, `Consultation.status`).
 *
 * `initialLifecycleState` supplies the value the control was collecting, so the record
 * still reaches the server with a state — `nullable: false` and no declared default
 * means dropping the control alone would turn the submit into a 400.
 *
 * The drop is skipped when it would empty the form, for the same reason the server-owned
 * drop above is: a form with no fields reads to browser QA as missing all of them.
 */
/**
 * The closed choices that are not choices: one declared option, so one possible answer.
 *
 * The lifecycle drop above only reaches a field the contract declares a *machine* for, and
 * a state field with no transitions is not one — `counts.lifecycles` was 1 across a
 * five-entity memorial. So `MemorialPhoto.status`, declared `options: ['Publicado']`
 * because published is the only thing a submitted photograph can be, rendered to a visitor
 * as a required listbox holding a single back-office word: 「照片提交表单允许访客选择
 * 『发布状态』」 in the acceptance review, beside the same complaint about a moderation flag.
 *
 * One option is the whole rule, and it is why this is safe to apply to every closed field
 * rather than only to state ones. `MemorialTribute.tributeType` is also a transition-less
 * `status`, and its options are Vela and Flor — the visitor's actual choice, the thing the
 * page exists to collect. A rule keyed on "status without transitions" would have taken it
 * away; a rule keyed on "nothing to choose between" cannot.
 *
 * Returned as values rather than just names because dropping the control alone turns a
 * `required` field into a 400 — the same reason `initialLifecycleState` exists beside the
 * lifecycle drop.
 */
export function settledChoicesIn(
  fields: readonly DeclaredFormField[],
): Record<string, string> {
  const settled: Record<string, string> = {};
  for (const field of fields) {
    const options = field.options ?? [];
    if (options.length === 1) settled[field.name] = options[0];
  }
  return settled;
}

/** Checkbox controls display an empty draft as unchecked; persist that same false value. */
export function uncheckedBooleansIn(fields: readonly DeclaredFormField[]): Record<string, boolean> {
  return Object.fromEntries(fields
    .filter(field => lower(field.type) === 'boolean' && !field.derived && !field.generatedOnCreate && !field.filledBy && !field.readOnly)
    .map(field => [field.name, false]));
}

/**
 * The third thing a create form does not collect: a field the contract says somebody else
 * fills in.
 *
 * The lifecycle drop and the settled-choice drop above are both inferred -- the contract
 * states a machine, or states one option, and the rule reads it. This one cannot be
 * inferred and the attempt is what makes it worth saying: on the entity this came from,
 * `question`（客户提问）and `coachFeedback`（教练评语）are both optional `longText` on the
 * same record, and any rule that dropped the second would drop the first. So `filledBy` is
 * a declaration, and this reads it.
 *
 * Dropped for everyone rather than for every role but one: whoever fills it does so after
 * the record exists, through the update form, where the server's own update permission
 * decides whether they may. That keeps this function free of the acting role, which it has
 * never needed and which three call sites would otherwise have to thread through.
 */
export function createFormFieldsFor(
  fields: readonly DeclaredFormField[],
  lifecycleField?: string | readonly string[] | null,
  identity?: string,
): DeclaredFormField[] {
  const editable = formFieldsFor(fields, identity);
  const settled = settledChoicesIn(editable);
  const dropped = new Set(Object.keys(settled));
  for (const field of editable) {
    if (typeof field.filledBy === 'string' && field.filledBy.trim() !== '') dropped.add(field.name);
    // A field the product computes has nothing to show on a record that does not exist
    // yet, and an input for it collects a value the first save overwrites. On *update* it
    // stays on the form and `EntityForm` prints the computed value read-only, which is
    // where a 人均 or a 环比 is worth reading — this drop is the create half only.
    //
    // 除了一条 formula:它只用这条记录自己的列,所以在保存之前、读的人还在打字的时候就算得
    // 出来,`EntityForm` 把它画成一格实时预览(`data-formula-preview`)—— 「输入短信内容时
    // 实时显示字符数、分段数和预计扣除」说的就是这一格。rollup / lookup 要别的行,表单上算
    // 不出来,照旧不画。
    if (field.derived === true && !hasLiveFormula(field)) dropped.add(field.name);
  }
  for (const name of typeof lifecycleField === 'string' ? [lifecycleField] : lifecycleField ?? []) dropped.add(name);
  if (dropped.size === 0) return editable;
  const kept = editable.filter(field => !dropped.has(field.name));
  // Same guard the lifecycle drop already carried: a form with no fields reads to browser
  // QA as missing all of them, so an entity whose every field is settled keeps its form.
  return kept.length > 0 ? kept : editable;
}

export type FormSectionId = 'details' | 'links' | 'media' | 'notes';

// Order on the page. Details first because that is what the record *is*; notes last
// because a paragraph field is the one thing that reads fine at the bottom and pushes
// everything below it off the fold when it is not.
export const SECTION_ORDER: readonly FormSectionId[] = ['details', 'links', 'media', 'notes'];

const LONG_TEXT = new Set(['richtext', 'longtext', 'textarea', 'markdown']);
const MEDIA = new Set(['file', 'attachment', 'document', 'image', 'photo', 'picture']);

/** Which section one field belongs to. By declared type only — never by name. */
export function sectionOf(field: DeclaredFormField): FormSectionId {
  const type = lower(field.type);
  if (LONG_TEXT.has(type)) return 'notes';
  if (MEDIA.has(type)) return 'media';
  if (field.relationEntity || type === 'relation') return 'links';
  return 'details';
}

/**
 * The field count at which a form stops being a short list and starts being a page.
 *
 * Below it nothing here applies: the fields render in the contract's own order, one
 * column, no headings — byte-identical to what these surfaces drew before, which is what
 * keeps a three-field 分类 form from growing two section rules and a second column it has
 * no use for. Eight is where a `sm:max-w-lg` dialog at `max-h-[90vh]` starts scrolling on
 * a laptop.
 */
export const LARGE_FORM = 8;

export type FormSection = {
  readonly id: FormSectionId;
  readonly fields: readonly DeclaredFormField[];
};

/**
 * The form's fields under headings, or `[]` when it should stay a flat list.
 *
 * Two conditions, both required. The form has to be large enough to be worth dividing,
 * and the division has to be real: an eight-field entity that is eight short text fields
 * is one section, and a lone heading reading 基本信息 above every field it has is a label
 * for the form itself, which the dialog title already is.
 *
 * Within a section the contract's own order survives. Grouping moves a field between
 * blocks; it never reorders the domain author's fields inside one.
 */
export function groupFormFields(fields: readonly DeclaredFormField[]): readonly FormSection[] {
  if (fields.length < LARGE_FORM) return [];
  const sections = SECTION_ORDER
    .map(id => ({ id, fields: fields.filter(field => sectionOf(field) === id) }))
    .filter(section => section.fields.length > 0);
  return sections.some(section => section.id !== 'details') ? sections : [];
}

// A heading is smuggled through `EntityForm` as a field whose name cannot collide with a
// declared one: `--` is not a legal identifier start in any contract this pipeline emits,
// and `EntityForm.renderField` is the documented hook for rendering a "field" yourself.
// The alternative was a second form component that duplicated the type dispatch, which is
// the one thing in this stack that must not exist twice.
export const SECTION_PREFIX = '--section:';

export const sectionHeadingName = (id: FormSectionId) => `${SECTION_PREFIX}${id}`;

/** The section a synthetic heading entry stands for, or `null` for a real field. */
export function headingSection(name: string): FormSectionId | null {
  if (!name.startsWith(SECTION_PREFIX)) return null;
  const id = name.slice(SECTION_PREFIX.length) as FormSectionId;
  return SECTION_ORDER.includes(id) ? id : null;
}

/**
 * The flat list to hand `EntityForm`: the fields, grouped, with one heading entry before
 * each group — or the fields exactly as given when grouping does not apply.
 *
 * Heading entries carry no `required`, no `options` and no `relationEntity`, so nothing
 * downstream mistakes one for something to validate or to submit.
 */
/**
 * The fields in the order a View's own `columns` states, with no sectioning — or `null`
 * when the View states no order to honour.
 *
 * `columns` is a projection *and* a sequence: the payload contract calls it "the exact
 * projection browser QA holds an EntityList to", and an author who writes eleven field
 * names in a row has written the eleven rows of the form in the order they want read.
 * Sectioning is a heuristic over field *types*, and a heuristic must not overrule a
 * statement. Measured on an inventory console declaring
 * `图片, 库存代码, 产品名称, 产品描述, 进货价格, 总数量, …`: the form drew 库存代码 first
 * and moved 图片 to a 「附件与图片」 block and 产品描述 to a 「备注」 block at the bottom,
 * so the one field the request put first rendered tenth and the price no longer sat under
 * the description it was declared beneath.
 *
 * Only the fields this form actually carries are ordered, and a field the projection does
 * not name keeps its contract order after them: `columns` may be narrower than the form
 * (it is a *list* projection), and dropping a field the form must submit would turn a
 * cosmetic declaration into a 400 on a required column.
 *
 * Silent unless the View declares one, so every product without `columns` renders exactly
 * as it does now. Page-level Form views are the surfaces that hold this declaration;
 * `RecordFormDialog` is opened from ten call sites with no View in hand and keeps the
 * type-based grouping.
 */
function inDeclaredOrder(
  fields: readonly DeclaredFormField[], declaredOrder?: readonly string[],
): DeclaredFormField[] | null {
  if (!declaredOrder || declaredOrder.length === 0) return null;
  const rank = new Map(declaredOrder.map((name, index) => [name, index]));
  const named = fields.filter(field => rank.has(field.name));
  if (named.length === 0) return null;
  const rest = fields.filter(field => !rank.has(field.name));
  return [...named].sort((a, b) => (rank.get(a.name) ?? 0) - (rank.get(b.name) ?? 0)).concat(rest);
}

export function withSectionHeadings(
  fields: readonly DeclaredFormField[], declaredOrder?: readonly string[],
): DeclaredFormField[] {
  const ordered = inDeclaredOrder(fields, declaredOrder);
  if (ordered) return ordered;
  const sections = groupFormFields(fields);
  if (sections.length === 0) return [...fields];
  return sections.flatMap(section => [
    { name: sectionHeadingName(section.id), label: '' },
    ...section.fields,
  ]);
}

/**
 * The required fields the browser will let a person submit empty.
 *
 * Deliberately narrow. `EntityForm` puts `required` on its `Input` and its `Textarea`, so
 * the browser already refuses those and says so beside the control — re-checking them
 * here would replace a message anchored to the field with one at the bottom of the form.
 * What it cannot put `required` on is a Radix `Select`, which is a `button` and a portal,
 * and that is every closed option set and every relation on the form.
 *
 * An option set is measured against its own options rather than against emptiness,
 * because `EntityForm` falls back to `''` for a value none of its `SelectItem`s match —
 * a state renamed since the record was written shows the placeholder, and a check that
 * only asked "is something set" would call that field filled while the person looks at
 * an empty box.
 */
export function missingRequiredChoices(
  fields: readonly DeclaredFormField[],
  values: Readonly<Record<string, unknown>>,
  choices?: Readonly<Record<string, readonly unknown[]>>,
  bound?: readonly string[],
): string[] {
  const boundFields = new Set(bound ?? []);
  const missing: string[] = [];
  for (const field of fields) {
    if (!field.required) continue;
    // A relation the server writes from the acting record is not this person's to
    // supply, so it is never missing. It holds no value in `values` either -- the form
    // renders it as a name, not a control -- and without this the one required field
    // nobody can fill would hold the form shut with 请先选择下单会员, which is the exact
    // dead end the binding exists to remove.
    if (boundFields.has(field.name)) continue;
    const raw = values[field.name];
    const text = raw === undefined || raw === null ? '' : String(raw).trim();
    const options = field.options ?? [];
    if (options.length > 0) {
      if (!options.includes(text)) missing.push(field.name);
      continue;
    }
    // A relation is only *answerable* when the page loaded something to answer it with.
    // `EntityForm` renders a relation it has no options for as a disabled input that says
    // so, and holding the form shut over a control nobody can operate turns an incomplete
    // page into an unusable one — with a message, 请先选择客户, naming a field that offers
    // no choices. Unblocked, the save reaches the server, is refused, and the refusal is
    // shown; that is the true account of what happened.
    if (field.relationEntity && text === '' && (choices?.[field.name]?.length ?? 0) > 0) {
      missing.push(field.name);
    }
  }
  return missing;
}

/** A field's label, for a message about it — never its identifier when a label exists. */
export function labelsFor(fields: readonly DeclaredFormField[], names: readonly string[]): string[] {
  return names.map(name => fields.find(field => field.name === name)?.label || name);
}

/**
 * The states an *update* form may offer, given where the record stands.
 *
 * The create form drops the lifecycle control outright (`createFormFieldsFor`) because a
 * record is born in one state. The update form kept it, and kept it whole: every state the
 * machine declares, in one listbox, on a record that stands in one of them. So the control
 * offered 招聘中 -> 已关闭 past the 暂停 the machine puts between them, and 草稿 -> 已批准 past
 * the approval the same contract requires — the acceptance review of a delivered HR console
 * recorded 「普通更新可绕过状态流转」 and scored the machines for it.
 *
 * `repository.update` now refuses the edges the machine has no path for, which is where the
 * authority belongs. This is the surface half: without it the form still draws the illegal
 * choices and the refusal arrives as a red message after a save. The reachable set is the
 * machine's own — every `to` whose `from` admits where the record is — plus the state it is
 * already in, which is what a form that changes nothing else has to be able to resubmit.
 *
 * A record whose state column is empty is being given its first value rather than moved off
 * one, and keeps the whole list.
 */
export function reachableStateFieldsFor(
  fields: readonly DeclaredFormField[],
  lifecycleField: string | null | undefined,
  transitions: readonly { readonly from?: readonly string[]; readonly to?: string }[],
  from: unknown,
): DeclaredFormField[] {
  const current = typeof from === 'string' ? from : '';
  if (!lifecycleField || current === '' || transitions.length === 0) return [...fields];
  const reachable = new Set<string>([current]);
  for (const transition of transitions) {
    const admits = (transition.from ?? []).includes('*') || (transition.from ?? []).includes(current);
    if (admits && typeof transition.to === 'string') reachable.add(transition.to);
  }
  return fields.map(field => (field.name === lifecycleField && (field.options ?? []).length > 0
    ? { ...field, options: (field.options ?? []).filter(option => reachable.has(option)) }
    : field));
}
