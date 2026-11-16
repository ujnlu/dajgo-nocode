# Changing the generated app: which files are yours, and what a fork costs

> **Owns:** The three files the compiler stops writing once you have (`pages/views/<id>.tsx`, `SignIn.tsx`, `business-rules.ts`) and what forking one costs.
> **Read when:** You are about to edit a file in the generated app or author a page by hand, or `scaffold` ran in another session and the app has to change.
> **Never:** Never edit `components/structures/*`, `App.tsx` or other `server/manus-domain/` files; never move a declarable rule into `business-rules.ts`.

Read this before editing any file in a generated app, and before authoring a page by
hand. Routed from SKILL.md's progressive context routing table.

## Changing one page

Three files the compiler stops writing once a person has written them, and nothing else:

| you write | what it takes over | what it costs |
| --- | --- | --- |
| `client/src/pages/views/<id>.tsx` | that one route | that page stops following the renderer |
| `client/src/pages/SignIn.tsx` | `/sign-in` | nothing; the built-in one is not routed |
| `server/manus-domain/business-rules.ts` | the server's own write hooks | nothing; the stub is empty. **`--restart` / `redomain` used to reset it** — the copy filter that protects it asks whether the *output root* already has one, and a restart builds a fresh root, so the stub came back and forge's restore list never named it (measured: 146 lines to 69 across one `redomain`). `nocode` now copies the archived file back and says so under `businessRulesRestored`; re-read it when the domain changed, because a rule naming a dropped entity fails typecheck. |
| anything under `pages/`, `components/`, `index.css` | itself | nothing; the compiler never wrote it — and since it never wrote it, **forge's `--restart` restore list does not name it either**. `nocode` now copies these back off the archive and reports them under `authoredFilesRestored`; a page under `pages/views/` is deliberately not carried, because absent there means the re-derived contract dropped that View. |

Everything else is the compiler's — including **every other file under
`server/manus-domain/`**, which is copied out of the provider adapter with `force: true` on
each scaffold: `components/structures/*`, `App.tsx`, `view-registry.ts`
and any `pages/views/<id>.tsx` still identical to its generated form are rewritten on every
render. That is deliberate and it is what carries a fix to every app that re-scaffolds —
editing one of them is not overwritten so much as reverted, and `pages/views` was
`rm -rf`'d, so an edit there was deleted outright.

A View page is compared against **what this render would have written**, not against a
marker: revert it byte-for-byte and it is the compiler's again, with no flag to clear.
`scaffold` reports the ones it kept under `authoredPages` — a fork that nothing names is
one nobody remembers to reconcile.

Change the *structure* instead when the answer is the same for every View of that kind —
`entity-list-view.tsx` draws forty pages on a real console, which is the point of it and
the reason a per-page need does not belong there. `nocode compose` covers density and
emphasis without forking anything at all.

One more thing to know before touching a structure component: **every class it draws with
comes from `structures/design-system.ts`**, the shared visual vocabulary — controls,
surfaces, spacing rhythm, the type ladder, focus rings, elevation. Spelling a button or a
page shell inline is how the fragment ended up with 26 controls in 17 spellings, and it
also skips the pack's compiled spacing, radius, typography and shadow tokens, which
nothing read before that file existed. Three rules govern it: a pack may loosen the rhythm
but never collapse it, colour flows only through semantic tokens (no `dark:` anywhere),
and a class must be a complete literal or Tailwind never compiles it.
`references/visual-foundation.md` documents the decisions and the measurements behind
them; six tests in `tests/nocode.test.mjs` hold them.

## Authoring a page by hand on top of this skeleton (the ToC case)

### The first error a hand-authored page hits

`{record.plateNumber}` does not compile:

    error TS2322: Type 'unknown' is not assignable to type 'ReactNode'

**This is not a bug to work around, and `as string` is the wrong answer.** `DomainRecord`
is `Record<string, unknown> & { id, version, createdAt, updatedAt, … }` because a record's
field set is contract data rather than a type — the entities differ per product, so there
is no interface to widen. Every generated surface renders values through one component,
and a hand-authored page should reach for the same one:

```tsx
import { FieldValue } from '@/components/structures/field-render';
import { entityFields, useRecords } from '@/business/records';

const { data } = useRecords('Vehicle');           // `data`, not `records`
const fields = entityFields('Vehicle');
…
<FieldValue field={field} value={record[field.name]} />   // unknown → ReactNode
```

`FieldValue` is where money, dates, people, files, images, links, relation labels and
masked secrets are decided — writing `String(record.x)` instead gets a compiling page that
prints `1699920000000` where the structures print a date, and prints a secret the
structures mask. Use `String(record.x ?? '')` only for a value that is a plain string and
is meant to stay one.

Measured, not guessed: reproduced in a scaffolded app in three lines, and both forms above
were compiled against the real `tsc`. `nocode verify` now attaches this fix to that error
when the gate fails — the compiler message alone does not name the helper.


A generated skeleton whose landing page is then authored by hand is a reasonable thing to
want, and it is not free: replacing a page file drops the two authorization gates
`capabilities.unguarded` names (`references/verify-waivers.md`)
and takes that page outside everything this skill checks by construction. Both halves are
now visible rather than silent — the reinstated `projection` findings say what the page
owes (`missing create entry`, `missing empty state`, `missing create fields`), and
`capabilities.unguarded` says what it stopped enforcing.

Two more arrive with them, and both were measured on one run's hand-authored console:
`photographs` (the structure drew the record's picture through `RecordThumb`; the authored
page renders text, and the waiver does not cover a page that no longer passes through) and
`locale` — every string a page invents is checked against the product's own language, so a
`ko-KR` product whose bespoke page says `AUTHORIZED PERSONNEL ONLY` fails on it. A label
that belongs to the contract is not authored at all: read it from `@/contract` and it
stays translated. That last one applies to any file under `pages/`, including the ones the
table above says cost nothing — those cost no *gate waiver*, and they are still pages.

The two authorization gates are the half worth writing up front, because the loop of
authoring six pages and then repairing six findings is one this file can spend four lines
avoiding. Both go at the top level of the page's own `export default` function, in this
shape and only in it:

```tsx
export default function EmployeeVehicles() {
  const { role, visibleViewIds } = useActor();
  if (!viewReachableBy(view.id, role, navigationRolesFor(view.id), visibleViewIds)) {
    return <YourDenial />;   // your own copy; `RouteDenied` is local to ViewRenderer
  }
  return <ReadGate entity="Vehicle">{/* the bespoke page */}</ReadGate>;
}
```

`viewReachableBy`, `navigationRolesFor`, `useActor` and `ReadGate` all come from
`@/business`. The check reads control flow rather than words, so an import, a comment or a
dead branch naming these proves nothing — and one shape is worth naming because it is the
one a careful author arrives at by reading the code it is told to imitate: `ViewRenderer`
guards with `!loading && !viewReachableBy(…)`, and copying that conjunct reports as
unguarded. It is accepted there because what follows it is `ReadGate`'s loading skeleton
rather than the data — a fact about the rest of that file, not about the condition. Refuse
first; `ReadGate` does the waiting.

So: author the page, then read those findings, then either satisfy them in the page or
move the bespoke markup down into the structure `ViewRenderer` dispatches to — which keeps
the gates and still gives the page its own design. And note what this skill still does not
run for it: the browser pass that measures `fillTarget` (the first-screen fill floor) is
opt-in here (`verify --browser`) and is the only mechanical check on whether a designed
page actually fills its viewport. For a product whose whole point is bespoke per-page
design, that is an argument for dajgo-forge rather than for this skill plus a manual pass.

## The rule the contract cannot state

A refusal that has to read other rows (does this appointment overlap another one for the
same barber), a value derived from a related record (the end time is the slot's start plus
the service's duration), a side effect on a *different* record (the slot a booking
consumes) — none of that is expressible in a payload, and all of it is server-side or it is
not enforced. `server/manus-domain/business-rules.ts` is where it goes. `repository.ts`
calls five hooks — `beforeCreate` / `afterCreate` / `beforeUpdate` / `beforeTransition` /
`afterTransition` — and refusing is `throw new DomainRepositoryError('CONFLICT', …)`, whose
code picks the status the client sees. `beforeTransition` is called from both doors into a
state move, `transition` and a command whose workflow moves the state, so a rule written
once is not half-applied.

The reason it is a file the compiler never writes rather than a licence to edit one it
does: a delivered barbershop console put exactly these rules into `repository.ts`, which
the next scaffold overwrites, and only survived two rebuilds because the run copied the
file to /tmp and back by hand. Every static gate passed either way — the rules are not in
the contract, so nothing measures them, and nothing would have reported their absence.

What does *not* belong here is anything the payload can already declare: permissions, state
machines, assignment rules, `generatedOnCreate`, workflow steps. A rule written here is
invisible to `verify`, so moving a declarable rule into it is trading a checked
declaration for an unchecked one.

## 服务端：唯一属于你的那个文件

`server/manus-domain/` 里的每个文件都在每次 `scaffold` 时被编译器重写，**只有
`business-rules.ts` 例外**。写在那个目录其它地方的规则不是被覆盖，是被删除，而且没有任何东西
报告它们不见了。

五个 hook 的签名、`BusinessRuleContext` 的形状，以及 `DomainField` / `DomainEntity` /
`DomainActor` 的键，由 `scaffold` 从生成应用自己的源码里读出来，写进 `forge/brief.md` 的
*The one server file that is yours* 一节：

```bash
nocode facts <root> --section "The one server file that is yours"
```

**读这一节，不要打开那个目录。** 一趟实测为了写约 200 行业务规则，读了 `repository.ts`（分三段）、
`demo-fixtures.ts`、`demo-seed.ts`、`database.ts`、`actor-subject.ts`、`router.ts`、`context.ts`
和 `types.ts` 共约 4000 行，然后仍然写错了字段键——一轮 `tsc` 报了 12 个 `TS2339`，每一个都是
`field.type` 或 `field.required`。

那两个键不存在。同一个概念在这条链上有三个名字：payload 写 `type`，编译后的 plan 同时带
`sourceType`（`currency` / `number` / `percent`）和 `logicalType`（`decimal` / `number`），
而「必填」拼作 `nullable` 取反。上面那一节把三个都印出来，这是它们唯一被印出来的地方。

什么该写进 `business-rules.ts`：契约说不出来的东西——需要读其它行才能下的拒绝、从关联记录推出
的值、落在**另一条**记录上的副作用。什么不该：payload 已经能声明的一切——权限、状态机、赋值
规则、`generatedOnCreate`、工作流步骤。写在这里的规则 `nocode verify` 看不见，所以一条本可以由
契约携带的规则，写到这里就等于让所有门不再检查它。

## 手写的拒绝要自己带一条测试

上面那句「写在这里的规则 `nocode verify` 看不见」有一个后果，交付时是要付钱的：**交付里跑得
起来的测试，一条都测不到这个文件。**

`server/manus-domain/` 下的 `domain.behaviour.test.ts` 和 `contract.conformance.test.ts` 是
编译器从**契约**写出来的。它们覆盖得相当全——CRUD 往返、必填、注入、唯一约束、金额上限、
状态机画得出的每条边、越权被拒——但覆盖的全是契约声明过的东西。而写进这个文件的，按定义
就是契约声明不了的那些。于是一份把二十条门禁写全的交付，和一份把它们写在永远走不到的分支里的
交付，在 27 道静态门下读起来一模一样。

rubric 的 D3 就是逐字问这一句的。11 份交付里 8 份被判：

> 测试可运行且有真实数据库断言，但只覆盖通用 CRUD、唯一性、金额上限和状态边，未断言关键
> 余额交付门禁、收据取消过滤、通知或财务贯通。

被点名的那四样，全部只住在这个文件里。所以 `verify` 的 `critical-path-tests` 门现在会拦：
`business-rules.ts` 里有 `throw`，而 `server/manus-domain/` 下没有任何一份产品自己的测试
断言过一次拒绝时，交付不放行。

写法——`server/manus-domain/<产品>-rules.test.ts`，和那两份探针并排，`vitest run` 一起跑：

```ts
import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'rules-test-admin', role: 'admin' };
let seq = 0;
const suffix = () => `${Date.now().toString(36)}${(seq += 1)}`;

describe('结算门禁', () => {
  it('余额未结清不能交付，且状态没有被改动', () => {
    const order = domainRepository.create('Order', { code: `O-${suffix()}`, balanceCleared: false, status: '待交付' }, admin);
    expect(() => domainRepository.transition('Order', order.id, '已交付', order.version, admin))
      .toThrow(/余额/u);
    // 断言读回来的记录，不是上面那个返回值：拒绝要真的没落库。
    expect(domainRepository.get('Order', order.id, admin).status).toBe('待交付');
  });

  it('余额结清后同一条边走得通', () => {
    const order = domainRepository.create('Order', { code: `O-${suffix()}`, balanceCleared: true, status: '待交付' }, admin);
    domainRepository.transition('Order', order.id, '已交付', order.version, admin);
    expect(domainRepository.get('Order', order.id, admin).status).toBe('已交付');
  });
});
```

四件事照做，少一件这条测试就证明不了它想证明的：

- **反例和正例各一条。** 只断言被拒证明不了这条路本来走得通——一个写错了 `from` 的守卫会把
  两个方向一起拒掉，而只有反例的测试对它是绿的。
- **断言读回来的记录**（`domainRepository.get(...)`），不是驱动函数的返回值。「被拒了」和
  「被拒了并且什么都没落库」是两件事，rubric 问的是后一件。
- **驱动那个钩子，不要直接调它。** `beforeCreate` 用 `create`、`beforeUpdate` 用 `update`、
  `beforeRemove` 用 `remove`、`beforeTransition` 用 `transition`（命令若会推状态，走命令也会
  经过它）。直接 import 钩子来调，测的是那个函数，不是这条路。
- **同步抛的路径用 `try/catch` 接。** `create` 在若干路径上是同步抛的，`await
  expect(...).rejects` 接不住它，那道门认得出这种写法：

  ```ts
  let refused: unknown;
  try { domainRepository.create('Project', { code: 'ABCDE' }, admin); }
  catch (error) { refused = error; }
  expect(String((refused as Error | undefined)?.message ?? '')).toMatch(/最多 4 位数字/u);
  ```

每条 `it` 自己造数据、名字带 `suffix()`。种子记录是共享的，两条测试抢同一条记录时先跑的那条
会赢，而哪条先跑取决于 vitest 的排序。

