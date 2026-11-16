import { useState } from "react";
import { useLocation } from "wouter";
import {
  readableEntityFields,
  ReadGate,
  recordCan,
  usePermissions,
  useRecords,
  useUpdateRecord,
  ViewRoot,
} from "@/business";
import type { DomainRecord, ViewContract } from "@/business/types";
import { CONTRACT } from "./contract-i18n";
import { commandFailure } from "./command-outcome";
import { inboxCopy, inboxRows, inboxTarget } from "./inbox-model";
import { paginateRecords } from "./record-pagination";
import { LoadingLines } from "./loading-state";
import { LoadFailure } from "./load-failure";
import { cn } from "@/lib/utils";
import {
  BODY_MUTED,
  PAGE_PAD,
  PAGE_STACK,
  PAGE_WIDE,
  PRIMARY_ACTION,
  SECONDARY_ACTION,
  SURFACE,
  SURFACE_PAD,
  TITLE_PAGE,
} from "./design-system";

export function InboxView({
  view,
}: {
  view: ViewContract & { inbox: NonNullable<ViewContract["inbox"]> };
}) {
  const entity = view.entities[0] ?? "";
  const config = view.inbox;
  const permissions = usePermissions(entity);
  const fields = readableEntityFields(entity, permissions.readableFields);
  const readable = fields.map((field) => field.name);
  const target = CONTRACT.views.find(
    (candidate) => candidate.id === config.targetView,
  );
  const relation = fields.find(
    (field) => field.name === config.targetField && field.type === "relation",
  );
  const targetPermissions = usePermissions(relation?.relationEntity ?? "");
  const listing = useRecords(entity);
  const mutation = useUpdateRecord(entity);
  const [, navigate] = useLocation();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const arabic = String(CONTRACT.locale).startsWith("ar");
  const copy = arabic
    ? {
        all: "الكل",
        unread: "غير مقروءة",
        read: "مقروءة",
        mark: "تحديد كمقروء",
        open: "فتح السجل",
        refresh: "تحديث",
        empty: "لا توجد إشعارات",
        emptyUnread: "لا توجد إشعارات غير مقروءة",
        previous: "السابق",
        next: "التالي",
      }
    : {
        all: "All",
        unread: "Unread",
        read: "Read",
        mark: "Mark as read",
        open: "Open record",
        refresh: "Refresh",
        empty: "No notifications",
        emptyUnread: "No unread notifications",
        previous: "Previous",
        next: "Next",
      };
  const canReadFlag = readable.includes(config.readField);
  const canWriteFlag =
    permissions.canUpdate &&
    (permissions.updatableFields === true ||
      permissions.updatableFields.includes(config.readField));
  const rows = inboxRows(
    listing.data ?? [],
    canReadFlag ? config.readField : "",
    readable.includes(config.dateField) ? config.dateField : "",
    canReadFlag && unreadOnly,
  );
  const paged = paginateRecords(rows, page, view.pageSize ?? 20);
  const unread = (listing.data ?? []).filter(
    (row) => row[config.readField] !== true,
  ).length;
  const markRead = async (record: DomainRecord) => {
    setError("");
    try {
      await mutation.update(record, { [config.readField]: true });
      return true;
    } catch (cause) {
      setError(commandFailure(cause));
      return false;
    }
  };
  return (
    <ReadGate entity={entity}>
      <ViewRoot
        viewId={view.id}
        className={cn(PAGE_WIDE, PAGE_STACK, PAGE_PAD)}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className={TITLE_PAGE}>{view.title}</h1>
          <button
            type="button"
            className={SECONDARY_ACTION}
            disabled={listing.isFetching}
            onClick={() => {
              void listing.refetch();
            }}
          >
            {copy.refresh}
          </button>
        </div>
        {canReadFlag ? (
          <div className="flex flex-wrap gap-2" aria-label={view.title}>
            <button
              type="button"
              className={unreadOnly ? SECONDARY_ACTION : PRIMARY_ACTION}
              aria-pressed={!unreadOnly}
              onClick={() => {
                setUnreadOnly(false);
                setPage(0);
              }}
            >
              {copy.all} ({listing.data?.length ?? 0})
            </button>
            <button
              type="button"
              className={unreadOnly ? PRIMARY_ACTION : SECONDARY_ACTION}
              aria-pressed={unreadOnly}
              onClick={() => {
                setUnreadOnly(true);
                setPage(0);
              }}
            >
              {copy.unread} ({unread})
            </button>
          </div>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive p-3 text-destructive"
          >
            {error}
          </p>
        ) : null}
        {listing.isPending ? (
          <LoadingLines lines={5} />
        ) : listing.isError ? (
          <LoadFailure
            onRetry={() => {
              void listing.refetch();
            }}
          />
        ) : rows.length === 0 ? (
          <p className={cn(SURFACE, SURFACE_PAD, BODY_MUTED)}>
            {unreadOnly ? copy.emptyUnread : copy.empty}
          </p>
        ) : (
          <ol className="space-y-3" data-inbox={entity}>
            {paged.rows.map((record) => {
              const title = inboxCopy(
                record,
                config.titleFields,
                String(CONTRACT.locale),
                readable,
              );
              const body = inboxCopy(
                record,
                config.bodyFields,
                String(CONTRACT.locale),
                readable,
              );
              const isRead = record[config.readField] === true;
              const date = readable.includes(config.dateField)
                ? new Date(
                    typeof record[config.dateField] === "number"
                      ? (record[config.dateField] as number)
                      : String(record[config.dateField] ?? ""),
                  )
                : null;
              // 通知要能走到它绑的那张业务单。以前这条路要求作者声明的 `targetView` 正好列出
              // 关联实体,写偏一点(或压根没声明)`path` 就是 null —— 界面上只剩「标记已读」,
              // 于是「打开通知」变成一次死路。评测记的是:「打开通知 仅将未读改为已读并停留在
              // 通知列表,没有进入绑定业务单」。
              //
              // 声明对不上时不放弃,从契约里找一个真的列出该实体的视图 —— 那张单一定在某个
              // 视图里,否则它根本进不了导航。找的时候排掉收件箱自己,不然会跳回原地。
              const bound = relation?.relationEntity;
              const reachable =
                bound && target?.entities.includes(bound)
                  ? target
                  : bound
                    ? CONTRACT.views.find(
                        (candidate) =>
                          candidate.id !== view.id &&
                          candidate.inbox === undefined &&
                          (candidate.entities ?? []).includes(bound),
                      )
                    : undefined;
              const path =
                targetPermissions.canRead && bound && reachable
                  ? inboxTarget(record, config.targetField, reachable)
                  : null;
              const writable = canWriteFlag && recordCan(record, "update");
              return (
                <li
                  key={record.id}
                  data-record-id={record.id}
                  className={cn(
                    SURFACE,
                    SURFACE_PAD,
                    "space-y-3",
                    canReadFlag && !isRead ? "border-s-4 border-s-primary" : "",
                  )}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-base font-semibold">
                      {title || view.title}
                    </h2>
                    {date && Number.isFinite(date.getTime()) ? (
                      <time
                        className={cn(BODY_MUTED, "text-xs")}
                        dateTime={date.toISOString()}
                      >
                        {date.toLocaleString(
                          String(CONTRACT.locale ?? undefined),
                        )}
                      </time>
                    ) : null}
                  </div>
                  {body ? (
                    <p className="whitespace-pre-wrap break-words text-sm">
                      {body}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3">
                    {path ? (
                      <a
                        href={path}
                        data-view-target={reachable?.id}
                        className={cn(SECONDARY_ACTION, "min-h-11")}
                        onClick={async (event) => {
                          if (
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          event.preventDefault();
                          if (writable && !isRead && !(await markRead(record)))
                            return;
                          navigate(path);
                        }}
                      >
                        {copy.open}
                      </a>
                    ) : null}
                    {writable && !isRead ? (
                      <button
                        type="button"
                        data-business-action="update"
                        className={cn(SECONDARY_ACTION, "min-h-11")}
                        disabled={mutation.isPending}
                        onClick={() => {
                          void markRead(record);
                        }}
                      >
                        {copy.mark}
                      </button>
                    ) : null}
                    {canReadFlag ? (
                      <span className={cn(BODY_MUTED, "text-xs")}>
                        {isRead ? copy.read : copy.unread}
                      </span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {paged.pages > 1 ? (
          <nav
            className="flex items-center justify-between gap-3"
            aria-label={view.title}
          >
            <button
              type="button"
              className={SECONDARY_ACTION}
              disabled={paged.page === 0}
              onClick={() => setPage(paged.page - 1)}
            >
              {copy.previous}
            </button>
            <span className="text-sm tabular-nums">
              {paged.page + 1} / {paged.pages}
            </span>
            <button
              type="button"
              className={SECONDARY_ACTION}
              disabled={paged.page + 1 === paged.pages}
              onClick={() => setPage(paged.page + 1)}
            >
              {copy.next}
            </button>
          </nav>
        ) : null}
      </ViewRoot>
    </ReadGate>
  );
}
