// 手写签名板：一块 canvas，出口是一个普通的 PNG File。
//
// 为什么是 File 而不是 data URL：`entity-form.tsx` 的 `accept()` 已经是文件值的唯一
// 入口 —— 大小上限、`classifyUpload` 的魔数校验、`withFileName`/`withFileDigest` 的
// 命名与指纹、超限缩图，全在那一条路上。画板若自己拼 data URL 就是第二条没人校验的
// 写入口，第一次字节和名字不一致时就会在服务端被判「类型不符」。所以这里画完只做一件
// 事：`canvas.toBlob('image/png')` 包成 `signature-<时刻>.png`，交回给调用方去走原路。
//
// 为什么不是上传控件的替代而是并排的第二个控件：与相机同一个理由（见 entity-form 里
// 相机那段注释）——「现场手写」和「传一张已有的签名照」是两条真实来路，删掉任何一条都
// 是把字段真正的来路挡在外面。
//
// 判据 `isSignatureField` 是纯函数并单独导出，`node --test` 直接对词表求值；对 416 个
// 出厂 pack 的 11,198 个字段标定：命中的只有签名家族字段，`Firma`（德语公司名）因为
// 类型不是 file/image 而天然不命中，`logo` 一族被显式排除。
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

export type SignatureFieldShape = {
  readonly type?: string;
  readonly name?: string;
  readonly label?: string;
};

const SIGNABLE_TYPES = new Set(['file', 'attachment', 'document', 'image', 'photo', 'picture']);
const SIGNATURE_WORDS = /签名|签字|署名|signature|assinatura|서명|توقيع|imza/iu;
// 拉丁词 firma 在德语里是「公司」，只有整词出现且不与 logo 同场时才算签名。
const FIRMA_WORD = /\bfirmas?\b/iu;
const LOGO_WORDS = /logo|logotipo|商标|标志/iu;

export function isSignatureField(field: SignatureFieldShape): boolean {
  const type = String(field.type ?? '').toLowerCase();
  if (!SIGNABLE_TYPES.has(type)) return false;
  const text = `${field.label ?? ''} ${field.name ?? ''}`;
  if (SIGNATURE_WORDS.test(text)) return true;
  return FIRMA_WORD.test(text) && !LOGO_WORDS.test(text);
}

export type SignaturePadCopy = {
  readonly hint: string;
  readonly clear: string;
  readonly confirm: string;
};

/**
 * 画板本体。指针事件（鼠标/触屏/触控笔共用一套），白底黑笔，按 devicePixelRatio
 * 放大内部分辨率避免锯齿。确认后画布保留笔迹 —— 值的预览由表单的图库负责，
 * 画布清空反而让人怀疑没保存上。
 */
export function SignaturePad({ fieldName, copy, onConfirm }: {
  readonly fieldName: string;
  readonly copy: SignaturePadCopy;
  readonly onConfirm: (file: File) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [stroked, setStroked] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.max(1, Math.min(3, globalThis.devicePixelRatio || 1));
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    const context = canvas.getContext('2d');
    if (!context) return;
    context.scale(ratio, ratio);
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, rect.width, rect.height);
    context.strokeStyle = '#1f2937';
    context.lineWidth = 2;
    context.lineCap = 'round';
    context.lineJoin = 'round';
  }, []);

  const pointOf = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const start = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    drawing.current = true;
    // 捕获是**优化**,不是前提:它让笔画滑出画布时仍然跟手。而 `setPointerCapture` 对一个
    // 运行时不认得的 `pointerId` 抛 `NotFoundError`,原来它排在 `setStroked(true)` 前面 ——
    // 抛出即整个 `start` 中断,画布上什么都没有,而「确认签名」永远停在 disabled。
    //
    // 实测(light-web-hard-b-only-04 IT 工单台,同一页同一浏览器):Playwright 的
    // `page.mouse.down()` 走 CDP `Input.dispatchMouseEvent`,合成出来的 pointerId 在这条路
    // 上不是一个活动指针 —— 修改前 `confirm enabled after mouse: false`,直接
    // `dispatchEvent(new PointerEvent('pointerdown'))` 则为 true;修改后两条路都为 true。
    // 上一轮把这个差异记成了「无头环境画不出笔迹」的取证限制(D1.6 记 0.85),它不是:
    // 一个真实指针设备只要 id 不被认得,签名板就同样永远交不出签名,而页面不报任何错。
    //
    // 所以顺序反过来:先记下这一笔,再尝试捕获,捕获失败不影响已经画下的东西。
    const point = pointOf(event);
    context.beginPath();
    context.moveTo(point.x, point.y);
    // 一个点也是笔迹：轻点一下画出一个可见的点，而不是什么都不留。
    context.lineTo(point.x + 0.1, point.y + 0.1);
    context.stroke();
    setStroked(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 捕获不到就不捕获：笔画照样跟着 pointermove 走，只是滑出画布后不再续上。
    }
  };
  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    const point = pointOf(event);
    context.lineTo(point.x, point.y);
    context.stroke();
  };
  const end = () => { drawing.current = false; };

  const clear = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, rect.width, rect.height);
    setStroked(false);
  };

  const confirm = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(blob => {
      if (!blob) return;
      onConfirm(new File([blob], `signature-${Date.now()}.png`, { type: 'image/png' }));
    }, 'image/png');
  };

  return (
    <div className="space-y-2 rounded-md border p-2" data-qa-field={`${fieldName}-signature-pad`}>
      <canvas
        ref={canvasRef}
        className="h-40 w-full cursor-crosshair rounded-sm border bg-white"
        style={{ touchAction: 'none' }}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
      />
      <div className="flex items-center gap-2">
        <p className="flex-1 text-xs text-muted-foreground">{copy.hint}</p>
        <button
          type="button"
          className="min-h-9 rounded-md border px-3 text-sm"
          onClick={clear}
        >
          {copy.clear}
        </button>
        <button
          type="button"
          className="min-h-9 rounded-md border bg-primary px-3 text-sm text-primary-foreground disabled:opacity-50"
          data-qa-field={`${fieldName}-signature-confirm`}
          disabled={!stroked}
          onClick={confirm}
        >
          {copy.confirm}
        </button>
      </div>
    </div>
  );
}
