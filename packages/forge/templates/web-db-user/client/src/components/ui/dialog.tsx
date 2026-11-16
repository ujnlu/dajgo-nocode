import { cn } from "@/lib/utils";
import { CONTRACT } from "@/contract";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";
import * as React from "react";

// Context to track composition state across dialog children
const DialogCompositionContext = React.createContext<{
  modal: boolean;
  isComposing: () => boolean;
  setComposing: (composing: boolean) => void;
  justEndedComposing: () => boolean;
  markCompositionEnd: () => void;
}>({
  modal: true,
  isComposing: () => false,
  setComposing: () => {},
  justEndedComposing: () => false,
  markCompositionEnd: () => {},
});

export const useDialogComposition = () =>
  React.useContext(DialogCompositionContext);

function Dialog({
  modal = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const composingRef = React.useRef(false);
  const justEndedRef = React.useRef(false);
  const endTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const contextValue = React.useMemo(
    () => ({
      modal,
      isComposing: () => composingRef.current,
      setComposing: (composing: boolean) => {
        composingRef.current = composing;
      },
      justEndedComposing: () => justEndedRef.current,
      markCompositionEnd: () => {
        justEndedRef.current = true;
        if (endTimerRef.current) {
          clearTimeout(endTimerRef.current);
        }
        endTimerRef.current = setTimeout(() => {
          justEndedRef.current = false;
        }, 150);
      },
    }),
    [modal]
  );

  return (
    <DialogCompositionContext.Provider value={contextValue}>
      <DialogPrimitive.Root data-slot="dialog" modal={modal} {...props} />
    </DialogCompositionContext.Provider>
  );
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  );
}

DialogOverlay.displayName = "DialogOverlay";

// 关闭按钮的无障碍名。
//
// 「弹窗关闭按钮读作英文"Close"」——一份中文控制台的验收评审。这个 sr-only 字符串是
// `components/ui/*` 里那批未本地化的 chrome 之一：眼睛看不见，屏幕阅读器每次都念，而产品
// 的语言早就写在 `CONTRACT.locale` 里。同一类缺陷 2026-08-24 在 structures/ 和两个页面上
// 修过一轮，当时把 `components/ui/*` 记为「等有证据再说」——这就是那份证据。
//
// 从两档改成一张表，因为「没有一份已审过的译文可抄」这句话不再成立：渲染器自己的
// `structures/copy.ts` 里就有这个词的十四种写法（`empty-state.tsx` 与 `record-image.tsx`
// 的 `close:` 逐字相同），全部随其余 380 条界面文案一起审过。这里抄的是那一份，不是新造的
// —— `NAV_COPY` 注释禁的是凭空造，不是复用。
//
// 抄成字面量而不是 `import { pick }`：这个文件属于模板，而 `structures/copy.ts` 属于片段。
// 一个只存在于装了片段的产品里的符号，在没装片段的产品里是构建错误，不是降级 —— 同一条
// 理由写在 `field-render.tsx` 的密文字段那里。
//
// 繁体单列：`zh-TW` 的子标签也是 `zh`，只按子标签查会把繁体产品读成简体，这正是
// `copy.ts` 的 `LOCALE_TAG` 存在的理由。
const CLOSE_LABELS: Readonly<Record<string, string>> = {
  in: 'Tutup', zh: '关闭', 'zh-tw': '關閉', pt: 'Fechar', ru: 'Закрыть', en: 'Close',
  fr: 'Fermer', de: 'Schließen', it: 'Chiudi', es: 'Cerrar', ja: '閉じる', ar: 'إغلاق',
  ko: '닫기', tr: 'Kapat',
};
const CLOSE_TAG = String(CONTRACT.locale ?? '').replace(/_/gu, '-').toLowerCase();
const CLOSE_LABEL = CLOSE_LABELS[CLOSE_TAG]
  ?? CLOSE_LABELS[CLOSE_TAG.split('-')[0]]
  ?? 'Close';

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onEscapeKeyDown,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
}) {
  const { isComposing, modal } = useDialogComposition();
  const returnFocusRef = React.useRef<HTMLElement | null>(null);
  const interactedOutsideRef = React.useRef(false);

  const handleEscapeKeyDown = React.useCallback(
    (e: KeyboardEvent) => {
      // Check both the native isComposing property and our context state
      // This handles Safari's timing issues with composition events
      const isCurrentlyComposing = (e as any).isComposing || isComposing();

      // If IME is composing, prevent dialog from closing
      if (isCurrentlyComposing) {
        e.preventDefault();
        return;
      }

      // Call user's onEscapeKeyDown if provided
      onEscapeKeyDown?.(e);
    },
    [isComposing, onEscapeKeyDown]
  );

  const handleOpenAutoFocus = React.useCallback(
    (event: Event) => {
      // Controlled dialogs do not always have a Radix `DialogTrigger`, so Radix has no
      // trigger ref to restore on close. Capture the actual opener before autofocus moves
      // into the content. Keeping this in the primitive covers every generated surface.
      const active = document.activeElement;
      interactedOutsideRef.current = false;
      returnFocusRef.current = active instanceof HTMLElement && active !== document.body
        ? active
        : null;
      onOpenAutoFocus?.(event);
    },
    [onOpenAutoFocus]
  );

  const handleInteractOutside: NonNullable<React.ComponentProps<
    typeof DialogPrimitive.Content
  >['onInteractOutside']> = React.useCallback(
    (event) => {
      onInteractOutside?.(event);
      if (!modal && !event.defaultPrevented) interactedOutsideRef.current = true;
    },
    [modal, onInteractOutside]
  );

  const handleCloseAutoFocus = React.useCallback(
    (event: Event) => {
      onCloseAutoFocus?.(event);
      const returnFocus = returnFocusRef.current;
      const interactedOutside = interactedOutsideRef.current;
      returnFocusRef.current = null;
      interactedOutsideRef.current = false;
      if (event.defaultPrevented || interactedOutside || !returnFocus?.isConnected) return;
      // Let Radix restore its registered trigger first. Only repair an actual loss of
      // focus; an outside interaction or a caller-selected destination must keep focus.
      queueMicrotask(() => {
        if (document.activeElement === document.body && returnFocus.isConnected) {
          returnFocus.focus();
        }
      });
    },
    [onCloseAutoFocus]
  );

  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg max-h-[90vh]",
          className
        )}
        onEscapeKeyDown={handleEscapeKeyDown}
        onOpenAutoFocus={handleOpenAutoFocus}
        onCloseAutoFocus={handleCloseAutoFocus}
        onInteractOutside={handleInteractOutside}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-1 right-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">{CLOSE_LABEL}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger
};
