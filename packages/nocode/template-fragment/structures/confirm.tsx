import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useDialogReturnFocus } from './dialog-focus';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { pick } from './copy';

/**
 * 「确定吗？」这一问,用产品自己的组件问。
 *
 * 从前用的是 `window.confirm` —— 八处:删除一条、批量删除、不可逆的状态推进(三个表面)、
 * 保存一条标识重复的记录,还有日程和卡片各自的删除。一份交付的中葡纪念馆两次因此被扣分:
 * 「少数控件依赖浏览器原生确认…而非统一通知」(交互与反馈),以及「部分原生确认与其余精致
 * 组件略有落差」(组件纪律)。原生对话框拿的是操作系统的字体、按钮和排版,读起来不像这个
 * 产品的一部分,右上角还印着页面的 URL;它也不认识 `dir=rtl`,所以一份阿拉伯语产品的每一次
 * 确认都会左右翻回去。
 *
 * 做成模块级的单例而不是 React context,有两个理由,都不是风格问题:
 *
 *   1. `action-utils.ts` 的 `irreversibleTransitionPrompt` 是个普通函数,不是组件,拿不到
 *      hook。调用点在三个不同的表面里,让它们各自持有一份 context 消费者,等于把同一个判断
 *      抄三遍 —— 那正是这个文件要消掉的形状。
 *   2. Provider 的挂载顺序会变成一个新的失败模式:忘了包的那个表面不会报错,它只是安静地
 *      退回原生对话框,而那恰恰是这次要修的东西。
 *
 * **没有宿主时回退到 `window.confirm`。** 这个片段是按「装到哪个模板版本上都能编译」发布的
 * (同一条理由写在 `field-render.tsx` 的密文字段那里:只存在于新模板里的符号是一个构建错误,
 * 不是一个降级)。一个在 `ViewRenderer` 之外渲染的表面 —— 手写页面、旧模板 —— 仍然会问那一
 * 句,只是问得不好看。丢掉确认才是缺陷,问得朴素不是。
 */

type Request = {
  readonly message: string;
  readonly intent: 'confirm' | 'delete';
  readonly resolve: (accepted: boolean) => void;
};

/** 排队而不是丢弃。同时问两句在真实操作里几乎不会发生,但「几乎」不是一个可以静默返回
 *  `false` 的理由 —— 那会把一次没人回答的确认读成一次拒绝。 */
const queue: Request[] = [];
const listeners = new Set<() => void>();
/** 挂载中的宿主。第一个挂上的那个负责画,其余的只是存在 —— 一个页面渲染两个 View 的时候
 *  (布局里嵌了一个),两个宿主各画一遍就是同一句话问两遍。 */
const hosts: number[] = [];
let hostSeq = 0;

const emit = () => { for (const listener of listeners) listener(); };

/**
 * 没有宿主时,自己挂一个。
 *
 * 从前这里直接退回 `window.confirm`,理由写在文件顶上:片段要能装到任何一个模板版本上。
 * 那条理由仍然成立,退回的代价却是实测出来的:一个手写页面 —— `references/
 * changing-generated-code.md` 教的那条路,页面自己返回 `<ViewRoot>` 而不经过
 * `ViewRenderer` —— 拿不到宿主,于是它的每一次确认都变成操作系统的对话框。浏览器 QA 按
 * `[data-confirm-accept]` 找确认按钮(`browser-qa-collector.mjs` 的 `settleConfirmation`),
 * 原生对话框没有那个标记,Playwright 默认把没人接的 `confirm()` 判成「取消」:被确认拦下的
 * 删除,读起来和「按了没反应」一模一样。一次量测里的处理按钮就是这样静静地什么都没做。
 *
 * 所以改成按需挂载:`createRoot` 一个挂在 `body` 上的宿主。挂在应用树之外是可以的 ——
 * `ConfirmHost` 只用 React 自己的 hook,`AlertDialog` 本来就 portal 到 `body`,而样式是全局
 * 的。宿主注册表本来就只让第一个挂上的那个画(见 `hosts`),所以即使 `ViewRenderer` 稍后
 * 也挂了一个,两个宿主也只会问一遍。
 *
 * `window.confirm` 只剩下一个去处:没有 `document` 的地方(SSR),那里问不了也就不问。
 */
function ensureHost(): void {
  if (hosts.length > 0 || lazyHost !== null || typeof document === 'undefined') return;
  const node = document.createElement('div');
  node.setAttribute('data-confirm-host', 'lazy');
  document.body.appendChild(node);
  lazyHost = createRoot(node);
  lazyHost.render(<ConfirmHost />);
}

let lazyHost: ReturnType<typeof createRoot> | null = null;

export function requestConfirm(message: string, intent: Request['intent'] = 'confirm'): Promise<boolean> {
  if (hosts.length === 0 && typeof document === 'undefined') {
    return Promise.resolve(typeof window === 'undefined' ? true : window.confirm(message));
  }
  const answer = new Promise<boolean>(resolve => {
    queue.push({ message, intent, resolve });
    emit();
  });
  // 挂载之后才发生的 `emit` 到不了一个还没注册监听的宿主,所以宿主自己在挂上时重画一次
  // (见 `ConfirmHost` 的 effect)。这里的顺序是先排队再挂,反过来会丢掉第一句。
  ensureHost();
  return answer;
}

const COPY = {
  title: pick({ in: 'Konfirmasi', zh: '请确认', 'zh-TW': '請確認', pt: 'Confirmar', ru: 'Подтвердить', en: 'Confirm', pl: 'Potwierdź', fr: 'Confirmer', de: 'Bestätigen', it: 'Conferma', es: 'Confirmar', ja: '確認', ar: 'تأكيد', ko: '확인', tr: 'Onayla' }),
  cancel: pick({ in: 'Batal', zh: '取消', 'zh-TW': '取消', pt: 'Cancelar', ru: 'Отмена', en: 'Cancel', pl: 'Anuluj', fr: 'Annuler', de: 'Abbrechen', it: 'Annulla', es: 'Cancelar', ja: 'キャンセル', ar: 'إلغاء', ko: '취소', tr: 'Vazgeç' }),
  accept: pick({ in: 'Konfirmasi', zh: '确定', 'zh-TW': '確定', pt: 'Confirmar', ru: 'Подтвердить', en: 'Confirm', pl: 'Potwierdź', fr: 'Confirmer', de: 'Bestätigen', it: 'Conferma', es: 'Confirmar', ja: 'OK', ar: 'تأكيد', ko: '확인', tr: 'Onayla' }),
};

/**
 * 画那一句话的地方。`ViewRenderer` 渲染它一次,所以每个 View 表面都在它下面。
 *
 * `data-confirm-accept` 是浏览器 QA 的抓手。那一趟原本靠 `page.on('dialog')` 接管原生对话框
 * —— 没人接的 `confirm()` 被 Playwright 判成「取消」,于是被拦住的删除读起来和「按了没反应」
 * 一模一样。换成产品自己的对话框之后,那个监听器接不到任何东西了,所以 collector 改成看这个
 * 标记(见 `browser-qa-collector.mjs` 的 `settleConfirmation`)。
 */
export function ConfirmHost() {
  const focusReturn = useDialogReturnFocus();
  const [id] = useState(() => ++hostSeq);
  const [, force] = useState(0);
  useEffect(() => {
    hosts.push(id);
    const listener = () => force(tick => tick + 1);
    listeners.add(listener);
    // 排队在前、挂载在后的那一句:入队时这个宿主还不存在,它的 `emit` 打在空集合上。
    // 挂上之后重画一次,队首才画得出来。
    if (queue.length > 0) listener();
    return () => {
      listeners.delete(listener);
      const at = hosts.indexOf(id);
      if (at >= 0) hosts.splice(at, 1);
    };
  }, [id]);

  const request = hosts[0] === id ? queue[0] : undefined;
  const settle = (accepted: boolean) => {
    const pending = queue.shift();
    pending?.resolve(accepted);
    emit();
  };

  return (
    <AlertDialog
      open={request !== undefined}
      onOpenChange={open => { if (!open && request) settle(false); }}
    >
      <AlertDialogContent data-confirm-dialog="" {...focusReturn}>
        <AlertDialogHeader>
          <AlertDialogTitle>{COPY.title}</AlertDialogTitle>
          {/* 问句本身。标题是「请确认」,不是这句话 —— 一个把整段话塞进标题的对话框,在
              `sm:max-w-lg` 里会排成三行粗体,而下面的说明是空的。 */}
          <AlertDialogDescription>{request?.message ?? ''}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-action-intent="cancel" onClick={() => settle(false)}>{COPY.cancel}</AlertDialogCancel>
          <AlertDialogAction data-confirm-accept="" data-action-intent={request?.intent} onClick={() => settle(true)}>
            {COPY.accept}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
