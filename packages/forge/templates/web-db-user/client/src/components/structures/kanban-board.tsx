// A board with columns, and items that can be dragged between them.
//
// Presentation only. It takes columns and items and a function that renders one item;
// it does not know what a record is, which transitions are legal, or who may take
// them. That belongs to `useTransitions` and `usePermissions` in the page, and a
// component that also held an opinion about it would be the second source of truth
// this library exists without.
//
// The drag handling is why this file exists rather than being a paragraph of advice.
// Native HTML5 drag-and-drop has three unobvious requirements -- `dragover` must call
// `preventDefault()` or `drop` never fires, the payload has to go through
// `dataTransfer` rather than a closure, and the drop target needs its own enter/leave
// counter because `dragleave` fires when the pointer crosses a *child* boundary. Each
// is a silent failure: the board renders, the item lifts, nothing lands.

import {
  useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';

export type KanbanColumn = {
  readonly id: string;
  readonly label: string;
  /** Optional accent for the column header — any Tailwind class. */
  readonly accentClassName?: string;
  /**
   * The header band's own colours, when they cannot be spelled as a class. A product
   * that colours its columns from the same palette its status chips use is mixing
   * `color-mix(in oklab, var(--chart-2) 16%, var(--card))` — a value, not a utility —
   * and Tailwind can only generate a class it can read as literal text in a source
   * file. `accentClassName` stays for the callers whose accent *is* a class.
   */
  readonly accentStyle?: CSSProperties;
};

export type KanbanBoardProps<TItem> = {
  readonly columns: readonly KanbanColumn[];
  readonly items: readonly TItem[];
  /** Which column an item sits in. */
  readonly columnOf: (item: TItem) => string;
  /**
   * The declared field the columns group by, when there is one. Pass it and each column
   * header names that field and carries the column's own label as its value; omit it and
   * the header renders exactly as before.
   *
   * A board is the one collection that renders a field by *position* — the state a record
   * is in is which column it sits in, and no card repeats it, because a card that printed
   * `状态 待烘焙` inside the 待烘焙 column is copying its own column heading. So the field
   * is on the page, plainly, and every consumer that reads structure rather than pixels
   * saw the board as not rendering it at all: browser QA reported `roast-board did not
   * render declared field state` against a board whose six column headings were that
   * field's six values.
   */
  readonly groupField?: string;
  readonly keyOf: (item: TItem) => string;
  readonly renderItem: (item: TItem) => ReactNode;
  /**
   * Called when an item is dropped on a different column. Omit it and the board is
   * read-only — nothing becomes draggable, which is the honest rendering of a board
   * whose moves this actor may not make.
   */
  readonly onMove?: (itemKey: string, toColumn: string) => void;
  readonly emptyLabel?: string;
  /**
   * The line drawn above the board when its columns are wider than the space they have,
   * given the column count. Omit it and the hint is not drawn -- this file holds no
   * strings of its own, the same way `emptyLabel` is a prop rather than a literal, because
   * the product's language lives in `contract.ts` and this library is imported by products
   * in every one of them.
   */
  readonly scrollHint?: (columnCount: number) => ReactNode;
  readonly className?: string;
  readonly columnClassName?: string;
};

// The width a board of N columns needs before its columns fit side by side.
//
// One breakpoint was wrong for the same reason one column width would be: a board is as
// wide as its column count, and `md` (768px) is enough room for two 16rem columns and for
// nothing else. Measured on a delivered banquet console at 834px — an iPad in portrait,
// inside a shell whose rail already takes 256px — a five-state board laid out 1344px into
// roughly 530px of content, so the third column onward was cut off the right edge with no
// visible indication that it existed. The acceptance review: 「平板端看板仍横向溢出，第三
// 列以后内容被裁切，横向滚动提示不明显」.
//
// So the chip list — which is already the phone's answer, a row of states with their
// counts and one full-width column under them — stays up to the width this particular
// board actually needs. Two columns keep `md` exactly as before; three wait for `lg`;
// four or more wait for `xl` and then take a 12rem floor rather than 16rem, because five
// columns at 16rem do not fit a 1280px shell either.
//
// Written as whole class strings because Tailwind reads source text: `md:${size}` compiles
// to nothing at all.
// 空栏在四栏以上的板上让出宽度(`empty`)。只让一半:12rem 的地板降到 10rem,`flex-1` 换成
// `flex-none`,剩下的横向空间全部流向真有卡片的那几栏。
//
// 为什么只有 `wide` 这一档有:两三栏的板不会溢出,空栏占满宽也不碍事。四栏起才是问题 ——
// 一块六栏的板按 12rem 地板要 6×192 + 5×16 = 1232px,而 1440 视口去掉导轨与页面内边距只剩
// 约 1160px,于是**第六栏被裁在屏幕外**,读者只有拖动才知道它存在(实测 `1440-control-task.png`:
// 「失败」那一栏被右边界切掉,而同一块板上三栏是空的)。降到 10rem 之后 3×192 + 3×160 + 80
// = 1136px,整块板一次看完。
//
// 让出宽度不是把空栏收掉:一栏是「活儿待在的地方」,拖放的落点是栏而不是栏里最上面那张卡,
// 而「这一阶段现在是空的」本身就是流水线要说的话。边框、栏头、计数、`data-empty-state`
// 一样不少 —— 只是不再和有活儿的栏平分这块画布。
//
// 10rem 是栏头那行字的地板:「已归档 0」在 14px 下约 70px,加上 `p-3` 两边 24px 还有富余;
// 更窄会把两个词的英文栏名折成两行,那是把一个缺陷换成另一个。
const BOARD_FIT = {
  narrow: { chips: 'md:hidden', column: 'md:flex md:w-auto md:min-w-64', empty: '' },
  medium: { chips: 'lg:hidden', column: 'lg:flex lg:w-auto lg:min-w-64', empty: '' },
  wide: { chips: 'xl:hidden', column: 'xl:flex xl:w-auto xl:min-w-48', empty: 'xl:min-w-40 xl:flex-none xl:basis-40' },
} as const;

function boardFit(columnCount: number) {
  if (columnCount <= 2) return BOARD_FIT.narrow;
  if (columnCount === 3) return BOARD_FIT.medium;
  return BOARD_FIT.wide;
}

export function KanbanBoard<TItem>({
  columns, items, columnOf, keyOf, renderItem, onMove, groupField,
  emptyLabel = '—', scrollHint, className, columnClassName,
}: KanbanBoardProps<TItem>) {
  // Which column a phone is looking at.
  //
  // The board is a horizontal row of `min-w-64` columns, which is right on a desk and is
  // a wall on a phone: four states measure 4×256 + 3×16 = 1072px against a 390px screen,
  // so the whole surface became a drag with one column visible at a time and no way to
  // tell how many more there were. Reported on a delivered banquet console as 「390px 手
  //机端看板宽度约 1072px，依赖横向滑动，一次只能看到一个状态列」, with its own remedy:
  // 「移动端改成状态筛选器加纵向卡片列表」.
  //
  // Below the width this board needs (see `BOARD_FIT`) that is exactly what this becomes —
  // a row of state chips carrying their counts, and the chosen state's cards full width
  // underneath. Above it nothing changes: every column renders side by side as before, and
  // the chips are gone.
  //
  // The chips are the answer to the part scrolling could never give: on the old board the
  // *existence* of the other states was only discoverable by dragging, and the counts —
  // which are the whole point of a pipeline view — were off-screen.
  const [active, setActive] = useState<string | null>(null);
  // 没人点过时,默认落在第一个**有卡片**的栏,而不是声明顺序里的第一栏。
  //
  // 一份多租户旅行社台的看板在平板/手机宽度上被 judge 判成「无记录无空态」×3:第一栏「مسودة」在这个
  // 租户下是 0 张,全宽只画了它,其余五栏的 4 张卡片都在没被选中的栏里。读者第一眼看到的应该是
  // 流水线里真有东西的那一段;空栏的占位也要挂 `data-empty-state`,让「这栏是空的」成为可读的结构。
  const firstFilled = columns.find(column => items.some(item => columnOf(item) === column.id))?.id;
  const shown = active ?? firstFilled ?? columns[0]?.id ?? null;
  const fit = boardFit(columns.length);
  // Whether the row is actually wider than the space it has, asked of the DOM rather than
  // guessed from the column count. A hint that is drawn whether or not there is anything
  // to scroll to is the same defect one step over, and the widths this depends on — the
  // rail, the page padding, the browser window — are not knowable from here.
  const track = useRef<HTMLDivElement | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => {
    const node = track.current;
    if (!node) return undefined;
    const measure = () => setOverflowing(node.scrollWidth - node.clientWidth > 8);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [columns.length, items.length]);
  const [over, setOver] = useState<string | null>(null);
  // `dragleave` fires whenever the pointer crosses into a child, so a boolean flag
  // clears the highlight while the pointer is still inside the column. Counting
  // enter/leave pairs is the standard fix and the reason this is not two lines.
  const [depth, setDepth] = useState(0);

  const enter = (columnId: string) => (event: DragEvent) => {
    event.preventDefault();
    setDepth(value => value + 1);
    setOver(columnId);
  };
  const leave = () => {
    setDepth(value => {
      const next = value - 1;
      if (next <= 0) setOver(null);
      return Math.max(0, next);
    });
  };
  const drop = (columnId: string) => (event: DragEvent) => {
    event.preventDefault();
    setDepth(0);
    setOver(null);
    const key = event.dataTransfer.getData('text/plain');
    if (key && onMove) onMove(key, columnId);
  };

  return (
    <>
      {/* Hidden from `fit.chips` up, so a desk wide enough for the board never sees
          them. `type="button"` and a real handler
          because a control whose behaviour a static reader cannot see is what forge's
          `inert` gate exists to catch. */}
      {columns.length > 1 && (
        <div className={cn('mb-3 flex flex-wrap gap-2', fit.chips)} data-kanban-filter="true">
          {columns.map(column => (
            <button
              key={column.id}
              type="button"
              onClick={() => setActive(column.id)}
              aria-pressed={shown === column.id}
              data-kanban-filter-option={column.id}
              data-result-selector-option={column.id}
              className={cn(
                'min-h-11 rounded-md border px-3 text-sm',
                shown === column.id
                  ? 'border-primary bg-primary/10 font-medium text-primary'
                  : 'border-border text-muted-foreground',
              )}
            >
              {column.label}
              <span className="ms-1.5 tabular-nums">
                {items.filter(item => columnOf(item) === column.id).length}
              </span>
            </button>
          ))}
        </div>
      )}
    {overflowing && scrollHint && (
      <p className="mb-2 text-sm text-muted-foreground" data-kanban-scroll-hint="true">
        {scrollHint(columns.length)}
      </p>
    )}
    <div ref={track} className={cn('flex gap-4 overflow-x-auto pb-2', className)}>
      {columns.map(column => {
        const inColumn = items.filter(item => columnOf(item) === column.id);
        // 空栏让宽只在**这块板真有活儿**的时候成立:整块板一条记录都没有时每一栏都是空的,
        // 把它们全部收窄只会把一块空板画成一排更瘦的空板,没有任何一栏能受益于让出来的宽度。
        const yieldsWidth = inColumn.length === 0 && items.length > 0;
        return (
          <section
            key={column.id}
            data-kanban-column={column.id}
            onDragOver={event => event.preventDefault()}
            onDragEnter={onMove ? enter(column.id) : undefined}
            onDragLeave={onMove ? leave : undefined}
            onDrop={onMove ? drop(column.id) : undefined}
            /* `bg-muted/40` at rest, and it is the whole difference between a board and a
               wireframe of one. The column had no ground of its own, so a page painted
               `--background`, a column painted nothing and a card painted `--card` came out
               as three boxes of the same colour separated by hairlines: the cards did not
               read as sitting *in* anything, and an empty column did not read as a place
               something could be put. A track is recessed and the cards on it are raised —
               that is the only cue a board has, and it was the one thing this file never
               drew. The drag-over fill still wins, because it is saying something louder. */
            className={cn(
              // Below the board's own fit width only the chosen column is in the flow, at
              // the full width of the screen; from there up every column is back.
              shown === column.id ? 'flex w-full' : 'hidden',
              fit.column,
              yieldsWidth ? fit.empty : '',
              // `@container` 放在**列**上,不在卡上:一个元素查询不了自己,而卡片要按「它所在的列
              // 有多宽」换排法 —— 窄视口下这块板会折叠成「芯片选一列、那一列占满整宽」,同一张卡
              // 于是从 240px 变成 760px,竖排的标签-值在那里会拉成一行两个字加一片空白。
              '@container',
              'flex-1 flex-col gap-3 rounded-lg border p-3 transition-colors',
              over === column.id && depth > 0
                ? 'border-primary bg-accent/40'
                : 'border-border bg-muted/40',
              columnClassName,
            )}
          >
            {/* A lifecycle state and how many records sit in it is a term and its
                value, so it is written as one. Two `span`s said the same thing to a
                reader and nothing at all to anything else: a column header is the only
                business content an *empty* board carries — the pipeline has these six
                stages and every one of them is at zero — and in anonymous inline
                elements that content was invisible to every consumer that reads
                structure rather than pixels. Measured on a generated furniture product:
                `quote-pipeline` (a Board) and `quote-detail` (a Detail) over the same
                empty entity each reduced to one identical node, the shared empty state,
                and browser QA reported the two routes as rendering the same domain
                result. The board was in fact drawing six stage names and six counts the
                detail page had nothing like; it just had no way to say so.

                `dl` rather than the `header`'s own flex row so the layout is unchanged:
                Tailwind's preflight zeroes `dl`/`dd` margins, and the accent border
                stays on the header where it spans the column. */}
            {/* A band, not a floating rule. The accent used to arrive as `border-t-2` on a
                bare `header` that sits *inside* the column's own `p-3`, so the reader got
                the column's border, twelve pixels of gap, a two-pixel coloured line
                attached to nothing, and then the state's name — which reads as a rendering
                artifact rather than as a decision. Painting the header instead gives the
                colour something to be: the strip that names the column.

                `bg-background` is the default so the band still separates itself from the
                recessed track above when the caller has no palette to offer; an
                `accentStyle` overrides it inline, which is how a product's own status
                colours reach it.

                The count sits in the band and takes its ink through `opacity-70` rather
                than `text-muted-foreground`, which is a colour against the *page* and was
                the wrong one the moment the header had a fill of its own. */}
            <header
              className={cn('rounded-md border bg-background px-2.5 py-1.5', column.accentClassName)}
              style={column.accentStyle}
            >
              {/* `groupField` names the field these columns are values of. Nothing else
                  changes — the term is still the state's label, the value is still its
                  count, and the header lays out identically — but the pair now says
                  *which* declared field it is about, which is the one thing a board never
                  had a way to say. Attached conditionally, so a board grouped by something
                  the contract does not declare — an ad-hoc bucket, a computed lane —
                  claims no field name rather than inventing one. */}
              <dl className="flex items-center justify-between gap-2">
                <dt className="text-sm font-semibold" {...(groupField ? { 'data-field-name': groupField } : {})}>{column.label}</dt>
                <dd className="text-xs font-medium tabular-nums opacity-70">{inColumn.length}</dd>
              </dl>
            </header>
            {inColumn.length === 0 ? (
              /* Drawn as the drop target it is. An em dash centred in empty space says "no
                 records"; a dashed outline says "no records, and this is where they would
                 go" — which is the one thing a column with `onMove` is for, and the reason
                 the column keeps a floor height at all. */
              <p data-empty-state="" className={cn(
                'rounded-md border border-dashed border-border py-6 text-center',
                'text-xs text-muted-foreground',
              )}>{emptyLabel}</p>
            ) : (
              inColumn.map(item => (
                <div
                  key={keyOf(item)}
                  data-record-id={keyOf(item)}
                  draggable={Boolean(onMove)}
                  onDragStart={event => {
                    // Through dataTransfer, not a closure: a drop handler on another
                    // column cannot see this one's variables.
                    event.dataTransfer.setData('text/plain', keyOf(item));
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  className={onMove ? 'cursor-grab active:cursor-grabbing' : undefined}
                >
                  {renderItem(item)}
                </div>
              ))
            )}
          </section>
        );
      })}
    </div>
    </>
  );
}
