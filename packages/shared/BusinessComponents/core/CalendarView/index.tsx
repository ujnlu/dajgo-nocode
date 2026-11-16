import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";
import type { BusinessPermissions, BusinessValue } from "../../contracts";
import type {
  BatchBActions,
  BatchBAppearance,
  BatchBContentProps,
} from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";
import { coreRecords } from "../shared";

const recipe = {
  name: "CalendarView",
  role: "date-schedule",
  itemRole: "calendar-entry",
  capability: "date-planning",
  useWhen: "Dated work must be scanned by calendar period.",
  avoidWhen: "Resource occupancy is the primary decision.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Calendar",
} as const;
export type CalendarViewAppearance = BatchBAppearance;
export interface CalendarSelectionPayload {
  readonly entryId: string;
  readonly dateValue: BusinessValue;
}
export interface CalendarViewActions {
  readonly selectEntry: CalendarSelectionPayload;
}
export interface CalendarViewProps extends BatchBContentProps {
  readonly appearance?: CalendarViewAppearance;
  readonly optionLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly permissions: BusinessPermissions<CalendarViewActions>;
  readonly actions?: BatchBActions<CalendarViewActions>;
}
export function CalendarView({
  records: suppliedRecords = [],
  fields,
  state,
  labels,
  appearance,
  optionLabels,
  summary,
  permissions,
  actions,
}: CalendarViewProps) {
  const records = coreRecords(suppliedRecords);
  const datedRecords = records.flatMap((record) => {
    const value = batchBValue(record, fields);
    const date = typeof value === "string" || typeof value === "number" ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? [{ record, value, date }] : [];
  });
  // 月份控件过去什么都不驱动。`selected` 死钉在 `datedRecords[0]?.date`,翻月不改它,点日期
  // 也不改下面那张列表 —— 整份日历是装饰,记录一直是全量平铺。一次外部评审把它记成
  // 「日历周切换无响应且记录不可交互」并扣进交互与可用性那一栏;语料里 75/417 个包声明
  // CalendarView,所以这不是某一个产品的口味。
  //
  // 现在月份与选中日都是状态,并且**筛选**下面的记录:翻月看那个月,点一天看那一天,再点一次
  // 同一天回到整月。没有日期的记录始终在列 —— 它们放不进格子,被月份藏掉就等于丢了。
  const datedById = new Map(datedRecords.map((entry) => [entry.record.id, entry.date]));
  const [month, setMonth] = useState<Date | undefined>(undefined);
  const [selectedDay, setSelectedDay] = useState<Date | undefined>(undefined);
  const anchor = month ?? datedRecords[0]?.date ?? new Date();
  const sameDay = (left: Date, right: Date) => left.toDateString() === right.toDateString();
  const visibleRecords = records.filter((record) => {
    const date = datedById.get(record.id);
    if (!date) return true;
    if (selectedDay) return sameDay(date, selectedDay);
    return date.getFullYear() === anchor.getFullYear()
      && date.getMonth() === anchor.getMonth();
  });
  const items = visibleRecords.map((record) => {
    const value = batchBValue(record, fields);
    const displayRecord = fields?.status === undefined ? record : {
      ...record,
      values: {
        ...record.values,
        [fields.status]: optionLabels?.[fields.status]?.[String(record.values[fields.status])]
          ?? record.values[fields.status],
      },
    };
    return (
      <BatchBCard
        key={record.id}
        record={displayRecord}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          permissions.actions?.selectEntry &&
          actions?.custom?.selectEntry ? (
            <Button
              type="button"
              variant="outline"
              data-action="select-entry"
              onClick={() =>
                actions.custom?.selectEntry?.({
                  entryId: record.id,
                  dateValue: value,
                })
              }
            >
              {labels.action ?? "Open date"}
            </Button>
          ) : null
        }
      >
        <time data-content="calendar-entry">{String(value)}</time>
      </BatchBCard>
    );
  });
  const calendarState = state.status === "empty" ? { status: "ready" as const } : state;
  return (
    <BatchBFrame
      recipe={recipe}
      state={calendarState}
      labels={labels}
      appearance={appearance}
      summary={<>
        {summary}
        {state.status === "empty" ? (
          <section data-empty-state="true" className="mb-4 rounded-lg border border-dashed p-4">
            <p className="font-medium">{state.title}</p>
            <p className="mt-1 text-sm opacity-70">{state.description}</p>
          </section>
        ) : null}
        <Calendar
          mode="single"
          locale={labels.locale === "zh-CN" ? zhCN : undefined}
          labels={{
            labelPrevious: () => labels.previousMonth ?? "Previous month",
            labelNext: () => labels.nextMonth ?? "Next month",
            labelDayButton: (date, modifiers) => [
              modifiers.today ? labels.today ?? "Today" : undefined,
              format(date, labels.dateFormat ?? "PPP EEEE", labels.locale === "zh-CN" ? { locale: zhCN } : undefined),
              modifiers.selected ? labels.selected ?? "Selected" : undefined,
            ].filter(Boolean).join(", "),
          }}
          month={anchor}
          onMonthChange={(next) => {
            setMonth(next);
            setSelectedDay(undefined);
          }}
          // 哪几天有事,是「翻月」这个动作唯一能回答的问题。没有它,翻过去的那一屏和翻回来
          // 的这一屏长得一样,控件动了而页面没有说出任何新东西。
          modifiers={{ hasRecords: datedRecords.map((entry) => entry.date) }}
          modifiersClassNames={{ hasRecords: "font-semibold underline underline-offset-4" }}
          selected={selectedDay}
          onSelect={(date) => {
            // 再点一次已选中的那天 = 取消筛选。选中态本身就是那个开关,不需要第二个控件。
            const next = date && selectedDay && sameDay(date, selectedDay) ? undefined : date;
            setSelectedDay(next);
            const selected = next
              ? datedRecords.find((entry) => sameDay(entry.date, next))
              : undefined;
            if (selected && permissions.actions?.selectEntry) {
              actions?.custom?.selectEntry?.({
                entryId: selected.record.id,
                dateValue: selected.value,
              });
            }
          }}
        />
        {selectedDay ? (
          // 只在筛着的时候在场。缺席而不是禁用 —— 一个 disabled 控件会让浏览器审计等不到可
          // 交互而整页超时。
          <Button
            type="button"
            variant="outline"
            data-action="clear-day"
            className="mt-2"
            onClick={() => setSelectedDay(undefined)}
          >
            {labels.showAll ?? (labels.locale === "zh-CN" ? "本月全部" : "All of this month")}
          </Button>
        ) : null}
      </>}
      items={items}
    />
  );
}
export const calendarViewDescriptor = defineBatchBDescriptor(
  recipe,
  ["selectEntry"],
  ["Card", "Button", "Badge", "Calendar"],
);
