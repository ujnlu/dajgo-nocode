// A month grid with records placed on their day.
//
// Not `@/components/ui/calendar`, which is a date *picker* -- it answers "which day
// did you choose", and this answers "what is happening this month". The two get
// confused because they share a word, and a picker rendered where a schedule was
// wanted is a surface with no records on it.
//
// The grid arithmetic is the part worth having in a file: a month starts on an
// arbitrary weekday, needs leading days from the previous month and trailing days
// from the next to square off, and bucketing by date has to key on local Y-M-D rather
// than on a timestamp, or every record lands on the wrong day for half the world.
// Presentation only: no permissions, no transitions.

// 读**本地化后的**契约,不读声明的那一份:切换语言靠 `manus.language` 换整套标签,
// `translateContract` 连 `locale` 一起换;从 `@/contract` 读到的永远是产品声明的那一门,
// 于是一个切到阿拉伯语的界面里这一处仍是英文(实测:「Change my password」「+1 more」)。
import { CONTRACT } from '@/business/localized-contract';
import { useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type CalendarRecord = {
  readonly id: string;
  readonly date: Date | number | string;
  readonly label: string;
  readonly toneClassName?: string;
};

export type ScheduleCalendarProps = {
  /** Any date inside the month to draw. Defaults to the first record's month. */
  readonly month?: Date | number | string;
  readonly records: readonly CalendarRecord[];
  readonly weekStartsOn?: 0 | 1;
  readonly weekdayLabels?: readonly string[];
  /**
   * The grid's accessible name. Announcing a grid says a grid, not a grid *of what*,
   * and this file cannot supply the rest: the subject is the caller's and so is the
   * product's language -- the same reason `weekdayLabels` is a prop.
   */
  readonly label?: string;
  readonly renderRecord?: (record: CalendarRecord) => ReactNode;
  readonly onSelectDay?: (day: Date, records: readonly CalendarRecord[]) => void;
  readonly className?: string;
};

// Local, not ISO: `toISOString()` shifts by the timezone offset, so a 09:00 record in
// UTC+8 buckets onto the previous day.
function dayKey(value: Date): string {
  return `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
}

function asDate(value: Date | number | string): Date | null {
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

// 一天画几条。四条加一行「还有 N 条」在 `min-h-24` 的格子里放得下,再多就是让整周跟着长。
//
// 这个 4 是**折叠**的阈值,不是容量的上限 —— 两者的区别就是下面那个按钮。折叠成一行静态文字
// 时,第 5 条往后的记录在这个页面上没有任何出路:格子不可点、那行字不是控件、没人给
// `onSelectMonth`/`onSelectDay` 传过东西(适配器只传 `renderRecord`,并且在注释里写明了
// 为什么不传 `onSelectDay`)。于是一天 9 条的格子直显 4 条、剩下 5 条**静默不可达** ——
// 那不是密度取舍,那是数据不可见。
//
// 所以阈值留在 4(它那条「无上限会让整周跟着最满的一格长高」的论证仍然成立),而把那行字
// 换成一个真按钮:按下去这一格就地展开到全部,再按一次收回。展开只影响被按的那一格,
// 不改其余格子,也不需要离开这个页面。
const DAY_CAP = 4;
// 每一门这个渲染器说得出的语言,而不是「中文或英文」。
//
// `zh ? A : B` 是这个仓库明令反对的写法:除中文外的每一种语言都拿到英文,而页面上别的字
// 都是本地化过的 —— 一个阿拉伯语产品的月格里会冒出一句 `+3 more`。缺席的语言落回英文是
// 兜底,不是设计。
const MORE_COPY: Readonly<Record<string, (rest: number) => string>> = {
  zh: rest => `还有 ${rest} 条`,
  'zh-TW': rest => `還有 ${rest} 條`,
  pt: rest => `mais ${rest}`,
  es: rest => `${rest} más`,
  fr: rest => `+${rest} autres`,
  de: rest => `+${rest} weitere`,
  it: rest => `altri ${rest}`,
  ja: rest => `ほか ${rest} 件`,
  ko: rest => `외 ${rest}건`,
  ar: rest => `+${rest} أخرى`,
  tr: rest => `+${rest} daha`,
};
const moreLabel = (rest: number) => {
  const locale = String(CONTRACT.locale ?? '');
  const say = MORE_COPY[locale] ?? MORE_COPY[locale.split(/[-_]/u)[0].toLowerCase()];
  return say ? say(rest) : `+${rest} more`;
};

// 收回那一格。与 `MORE_COPY` 同一张表的形状、同一条兜底 —— 展开的按钮说得出十一种语言,
// 收回的按钮不能只会说英文。
const LESS_COPY: Readonly<Record<string, string>> = {
  zh: '收起', 'zh-TW': '收起',
  pt: 'mostrar menos', es: 'mostrar menos', fr: 'réduire', de: 'weniger',
  it: 'mostra meno', ja: '折りたたむ', ko: '접기', ar: 'إظهار أقل', tr: 'daha az',
};
const lessLabel = () => {
  const locale = String(CONTRACT.locale ?? '');
  return LESS_COPY[locale] ?? LESS_COPY[locale.split(/[-_]/u)[0].toLowerCase()] ?? 'show less';
};

export function ScheduleCalendar({
  month, records, weekStartsOn = 1, weekdayLabels, label,
  renderRecord, onSelectDay, className,
}: ScheduleCalendarProps) {
  // 被读者按开的那些格子。一格一个 key(`dayKey`),而不是一个「全部展开」的布尔:一天 9 条的
  // 那一格展开时,其余 41 格没有理由跟着变高。
  const [expanded, setExpanded] = useState<Readonly<Record<string, true>>>({});
  const anchor = useMemo(() => {
    const explicit = month === undefined ? null : asDate(month);
    if (explicit) return explicit;
    for (const record of records) {
      const date = asDate(record.date);
      if (date) return date;
    }
    return new Date();
  }, [month, records]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarRecord[]>();
    for (const record of records) {
      const date = asDate(record.date);
      if (!date) continue;
      const key = dayKey(date);
      map.set(key, [...(map.get(key) ?? []), record]);
    }
    return map;
  }, [records]);

  const cells = useMemo(() => {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    // How many days of the previous month to show so the first row starts on the
    // chosen weekday. The `+ 7` keeps it non-negative when the week starts on Monday
    // and the month starts on Sunday.
    const lead = (first.getDay() - weekStartsOn + 7) % 7;
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - lead);
    const total = 42; // six weeks: every month fits, and the grid never changes height
    return Array.from({ length: total }, (_, index) => {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      return {
        day,
        inMonth: day.getMonth() === anchor.getMonth(),
        records: byDay.get(dayKey(day)) ?? [],
      };
    });
  }, [anchor, byDay, weekStartsOn]);

  // Six rows of seven, because a month *is* rows of days and the flat 42-cell list could
  // not say so. Chunked here rather than in `cells` so the arithmetic above stays the one
  // thing it was: which days this month draws.
  const weeks = useMemo(
    () => Array.from({ length: Math.ceil(cells.length / 7) },
      (_, index) => cells.slice(index * 7, index * 7 + 7)),
    [cells],
  );

  const headings = weekdayLabels ?? (weekStartsOn === 1
    ? ['一', '二', '三', '四', '五', '六', '日']
    : ['日', '一', '二', '三', '四', '五', '六']);

  return (
    // A month is a table of days, and until this said so it was forty-three anonymous
    // `div`s. A screen reader read the dates as a run of loose numbers with no row, no
    // column and no weekday attached to any of them; the weekday row above them was
    // seven unrelated words. It also meant nothing on the page could be *found* as a
    // date grid -- browser QA looks for `[role="grid"]` to check that a View declaring a
    // calendar renders one, and reported `declares calendar task topology without a
    // visible date grid` against a page drawing a perfectly good calendar.
    //
    // `grid` and not `table`: the cells hold controls (`renderRecord` puts a button on
    // each record), and the grid pattern is the one that expects them.
    <div role="grid" aria-label={label} className={cn('w-full', className)}>
      <div role="rowgroup">
        <div
          role="row"
          className="grid grid-cols-7 border-b pb-1 text-center text-xs text-muted-foreground"
        >
          {headings.map(heading => <span key={heading} role="columnheader">{heading}</span>)}
        </div>
      </div>
      {/* The 1px rules between days were one grid's `gap-px` over `bg-border`. A row is a
          transparent box, so that background still shows through the gaps inside it: the
          week carries the column rules and the group carries the row rules, which draws
          the same lines the flat grid did. */}
      <div role="rowgroup" className="grid gap-px bg-border">
        {weeks.map(week => (
          <div key={dayKey(week[0].day)} role="row" className="grid grid-cols-7 gap-px">
            {week.map(cell => (
              <div
                key={dayKey(cell.day)}
                role="gridcell"
                data-calendar-day={dayKey(cell.day)}
                onClick={onSelectDay ? () => onSelectDay(cell.day, cell.records) : undefined}
                className={cn(
                  'min-h-24 space-y-1 bg-background p-1.5 align-top',
                  !cell.inMonth && 'opacity-40',
                  onSelectDay && 'cursor-pointer hover:bg-accent/40',
                )}
              >
                <span className="text-xs tabular-nums text-muted-foreground">{cell.day.getDate()}</span>
                {/* 一天最多画 `DAY_CAP` 条,其余折在下面那个按钮后面。
                    没有上限时,一天里的记录数直接决定它那一整周有多高 —— 一个 20 条的周二
                    把周一到周日全撑成 20 条那么高,而其余六格是空的。一份交付的账单产品的
                    验收把它记为「避免用整行无限加高…解决密度问题」。
                    折叠不是隐藏 —— 但那要求折起来的东西**打得开**。原先这里是一行静态
                    `<p>`:格子本身不可点(`onSelectDay` 从来没有调用方传过),那行字也不是控件,
                    于是第 5 条往后的记录在这个页面上没有任何出路,一天 9 条只有 4 条存在过。
                    现在按下去就地展开到全部,再按一次收回。 */}
                {cell.records.slice(0, expanded[dayKey(cell.day)] ? cell.records.length : DAY_CAP).map(record => (
                  <div key={record.id} data-record-id={record.id}>
                    {renderRecord ? renderRecord(record) : (
                      <p className={cn(
                        'truncate rounded px-1 py-0.5 text-xs',
                        record.toneClassName ?? 'bg-primary/10 text-foreground',
                      )}>
                        {record.label}
                      </p>
                    )}
                  </div>
                ))}
                {cell.records.length > DAY_CAP && (
                  // 一个真 `<button>`,不是一行带 `onClick` 的字:键盘要能到达它,读屏要把它
                  // 读成控件。`aria-expanded` 是这一格现在是全的还是折的 —— 那是读者按之前
                  // 需要知道的唯一一件事。
                  //
                  // `stopPropagation` 因为格子自己可能带着 `onSelectDay`:展开这一格和「选中
                  // 这一天」是两件事,一次点击不该同时做完两件。
                  <button
                    type="button"
                    className="w-full rounded px-1 text-start text-xs text-muted-foreground hover:bg-accent/40 hover:text-foreground"
                    data-day-overflow={cell.records.length - DAY_CAP}
                    data-day-expanded={expanded[dayKey(cell.day)] ? 'true' : 'false'}
                    aria-expanded={Boolean(expanded[dayKey(cell.day)])}
                    onClick={event => {
                      event.stopPropagation();
                      const key = dayKey(cell.day);
                      setExpanded(open => {
                        const next = { ...open };
                        if (next[key]) delete next[key];
                        else next[key] = true;
                        return next;
                      });
                    }}
                  >
                    {expanded[dayKey(cell.day)] ? lessLabel() : moreLabel(cell.records.length - DAY_CAP)}
                  </button>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
