import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deliveryBoundaryAsked, localDataLayerAsked } from './request-stack.mjs';

export const requestHash = request => createHash('sha256').update(request, 'utf8').digest('hex');
const modes = new Set(['frontend-only', 'server']);
const scopes = new Set(['current', 'future', 'context']);
const purposes = new Set(['delivery', 'business-authority', 'cache', 'preferences', 'other']);
const blocked = (code, detail) => ({ status: 'blocked', stage: 'delivery-decision', code, detail });

// 三道前置门里那句「下一步做什么」。
//
// 这三道门原来只说「哪里不对」,不说「怎么走下去」:`DELIVERY_REQUEST_UNREADABLE` 回的是
// 一条裸 `ENOENT` 加一个绝对路径,而它恰恰是 PROTOCOL.md 记下来的那个坑 ——
// `delivery <root>` 必须在 derive/scaffold **之前**跑,否则 `render` 就以这个码拒绝。
// 那条信息里一个字都没提这件事,于是读到它的人只知道少了个文件,不知道少的是一个**步骤**。
// 按 R17-PLAN 第 5 条,一道拒绝而不给出路的门要补上出路。
const PROMPT_PATH = 'forge/user-prompt.md';
const DECISION_PATH = 'forge/delivery-decision.json';

// Offsets are UTF-16 code units (String.slice), not bytes. Preserve request bytes:
// newline conversion or trimming must invalidate the decision's SHA256 binding.
export function draftDeliveryDecision(request) {
  return {
    schemaVersion: 1, requestHash: requestHash(request), mode: null,
    evidence: [...request.matchAll(/\S[^\r\n]*/gu)].map(match => ({
      start: match.index, end: match.index + match[0].length, text: match[0],
      scope: 'current', purpose: 'other', mode: null,
    })),
  };
}

export function validateDeliveryDecision(request, decision) {
  if (!decision) return blocked('DELIVERY_DECISION_REQUIRED', `Author ${DECISION_PATH} from the frozen request. Storage names do not choose a delivery mode. Next: run \`nocode delivery <root>\` to get a draft with every span pre-split, annotate each span's scope/purpose/mode, then \`nocode delivery <root> --file <decision.json>\` to freeze it.`);
  if (decision.schemaVersion !== 1 || !modes.has(decision.mode) || !Array.isArray(decision.evidence))
    return blocked('DELIVERY_DECISION_INVALID', 'Require schemaVersion 1, mode frontend-only/server and an evidence array.');
  if (decision.requestHash !== requestHash(request))
    return blocked('DELIVERY_REQUEST_CHANGED', 'The decision does not match the exact current request bytes. Review and author it again.');
  let end = 0;
  for (const item of decision.evidence) {
    if (!item || !Number.isInteger(item.start) || !Number.isInteger(item.end) || item.start < end || item.end <= item.start || item.end > request.length ||
        request.slice(item.start, item.end) !== item.text || !item.text.trim() || request.slice(end, item.start).trim())
      return blocked('DELIVERY_EVIDENCE_INVALID', 'Evidence must be ordered, exact, non-overlapping spans covering all non-whitespace request text.');
    if (!scopes.has(item.scope) || !purposes.has(item.purpose) || !(item.mode === null || modes.has(item.mode)))
      return blocked('DELIVERY_EVIDENCE_INVALID', `Each span needs scope current/future/context, a supported purpose and mode null/frontend-only/server. purpose accepts exactly ${[...purposes].join('|')} — anything else, including a storage or product word taken from the request, is refused here. Use \`other\` when the span carries no storage meaning.`);
    if (item.mode !== null && !['delivery', 'business-authority'].includes(item.purpose))
      return blocked('DELIVERY_EVIDENCE_INVALID', 'Cache, preferences and other context cannot claim a delivery mode.');
    end = item.end;
  }
  if (request.slice(end).trim()) return blocked('DELIVERY_EVIDENCE_INCOMPLETE', 'Evidence omitted request text.');
  // Fail closed on explicit prohibitions, even if an author relabels them as future
  // or context. Semantic ambiguities require independent review, never a bypass flag.
  const exclusions = deliveryBoundaryAsked(request);
  if (decision.mode === 'server' && exclusions.length)
    return blocked('DELIVERY_SERVER_EXCLUDED', `The request explicitly excludes the server: ${exclusions.join('; ')}`);
  const claims = decision.evidence.filter(item => item.scope === 'current' && item.mode !== null);
  if (!claims.length) return blocked('DELIVERY_CURRENT_EVIDENCE_REQUIRED', 'At least one current delivery or business-authority span must support the mode; future plans cannot.');
  if (claims.some(item => item.mode !== decision.mode))
    return blocked('DELIVERY_CONFLICT', 'Current delivery claims conflict with the selected mode. Resolve the request, not the gate.');
  return { status: 'ok', delivery: decision.mode, requestHash: decision.requestHash,
    decisionHash: requestHash(JSON.stringify(decision)),
    semanticReview: 'required', limitations: 'Exact source coverage is verified; scope and business meaning are author judgments requiring independent review.' };
}

// 自动接受草稿 —— 只在这份请求自己不带任何要人判断的信号时。
//
// 这一步的成本实测过:每次运行 2m14s,**100% 是模型时间**,命令本身 0.0s。付出去的是一轮
// 「读草稿、逐行标注 scope/purpose、选 mode、写文件」,而下游只收到 `mode` 一个二值 ——
// `validateDeliveryDecision` 的返回里没有 `evidence`,`readDelivery` 唯一的消费点是
// nocode.mjs 那道 `delivery !== 'server'` 的门禁。逐行标注不进任何编译器。
//
// 标定过才敢自动:154 份冻结决定里 **154 份是 `server`,0 份 `frontend-only`**;其中 9 份
// 的请求里写着 IndexedDB / localStorage / 离线优先,作者**也**选了 `server` —— 与本文件
// `LOCAL_DATA_LAYER` 上面那句「Storage vocabulary is a review signal, never a delivery
// decision」一致。
//
// **但准确率不是这里的风险。** 唯一能拦住错误的门是 `DELIVERY_SERVER_EXCLUDED`,而它在
// 那 156 份请求里 **一次都没触发过** —— 它的真阳性率完全没有被检验。所以这条路不赌那道门:
// 只要请求里出现**任何一个**信号(明确排除后端,或把数据层写在浏览器里),就不自动接受,退回
// 人来判断。94.2% 的请求两个信号都没有,省下的就是那一轮;剩下 5.8% 一份也不放过。
//
// span 用整份请求一段,而不是草稿的逐行切分:逐行 span 里挑一行当 claim 是任意的,而一份
// 没有人逐行看过的决定不该长成逐行看过的样子。`autoAccepted` 把这件事写在结果里。
export function autoAcceptedDecision(request) {
  const exclusions = deliveryBoundaryAsked(request);
  const local = localDataLayerAsked(request);
  if (exclusions.length || local.length) return { refused: [...exclusions, ...local] };
  const text = request.replace(/\s+$/u, '');
  const start = request.length - request.trimStart().length;
  return {
    decision: {
      schemaVersion: 1, requestHash: requestHash(request), mode: 'server',
      evidence: [{
        start, end: text.length, text: request.slice(start, text.length),
        scope: 'current', purpose: 'business-authority', mode: 'server',
      }],
    },
  };
}

export async function readDelivery(root) {
  let request;
  try { request = await readFile(path.join(root, PROMPT_PATH), 'utf8'); }
  catch (error) {
    // 少的不是一个文件,是一个步骤 —— 所以这里把步骤说出来。
    //
    // `ENOENT` 时几乎总是同一件事:`delivery <root>` 还没跑,或者跑在了 derive/scaffold
    // 之后。原来只回 `error.message`(一条 `ENOENT` 加一个绝对路径),读的人拿不到「该先跑
    // 哪一条命令」。其它 errno(权限、是目录)保留原文,那些确实是文件系统的问题。
    const missing = error.code === 'ENOENT';
    return blocked('DELIVERY_REQUEST_UNREADABLE', missing
      ? `${PROMPT_PATH} is not in <root>, so there is no frozen request to bind a delivery decision to. `
        + 'Next: write the request bytes to that path, then run `nocode delivery <root>` — '
        + '**before** derive and scaffold, because `render` refuses with this same code afterwards. '
        + `(${error.message})`
      : error.message);
  }
  let decision;
  try { decision = JSON.parse(await readFile(path.join(root, DECISION_PATH), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') return blocked('DELIVERY_DECISION_UNREADABLE', error.message); }
  return validateDeliveryDecision(request, decision);
}

export async function deliveryCommand(root, filename, { acceptDraft = false } = {}) {
  const request = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8');
  if (acceptDraft && !filename) {
    const attempt = autoAcceptedDecision(request);
    if (attempt.refused) {
      return { status: 'needs-decision', code: 'DELIVERY_SIGNALS_NEED_AN_AUTHOR',
        draft: draftDeliveryDecision(request),
        signals: { explicitServerExclusions: deliveryBoundaryAsked(request), localStorage: localDataLayerAsked(request) },
        detail: `This request carries ${attempt.refused.length} signal(s) about where its data lives — `
          + `${attempt.refused.join('; ')} — so the mode is an author's call, not a default. `
          + 'Annotate the draft and freeze it with `--file`.',
        next: 'Annotate every span, choose a mode, then nocode delivery <root> --file <decision.json>. No source words imply a storage purpose.' };
    }
    const accepted = validateDeliveryDecision(request, attempt.decision);
    if (accepted.status !== 'ok') return accepted;
    await writeFile(path.join(root, 'forge/delivery-decision.json'), JSON.stringify(attempt.decision, null, 2));
    // 说清楚这份决定是怎么来的。`semanticReview` 照旧是 `required` —— 自动接受省掉的是
    // 那一轮**打字**,不是那份责任,而一份没人逐行看过的声明必须自己讲出这件事。
    return { ...accepted, autoAccepted: true, spans: 'whole-request',
      basis: 'no explicit server exclusion and no browser-local data layer in the request; 154/154 frozen decisions in this repo chose `server`',
      disclose: 'The delivery declaration was accepted from the draft without a per-span review. Say so where the decision is handed over.' };
  }
  if (!filename) return { status: 'needs-decision', draft: draftDeliveryDecision(request),
    signals: { explicitServerExclusions: deliveryBoundaryAsked(request), localStorage: localDataLayerAsked(request) },
    next: 'Annotate every span, choose a mode, then nocode delivery <root> --file <decision.json>. No source words imply a storage purpose.' };
  const decision = JSON.parse(await readFile(filename, 'utf8'));
  const result = validateDeliveryDecision(request, decision);
  if (result.status === 'ok') await writeFile(path.join(root, 'forge/delivery-decision.json'), JSON.stringify(decision, null, 2));
  return result;
}
