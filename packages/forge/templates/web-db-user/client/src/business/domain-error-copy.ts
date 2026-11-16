/** Product-readable Arabic/English copy for common server validation and permission failures. */
export function domainErrorCopy(
  cause: unknown,
  locale: string,
  labels: Record<string, string> = {}
): string {
  const text = (
    cause instanceof Error ? cause.message : String(cause ?? "")
  ).trim();
  const arabic = /^ar(?:-|$)/iu.test(locale);
  const field =
    /(?:Transition required field is missing:\s*|\b[A-Za-z_]\w*\.)([A-Za-z_]\w*)(?: is required)?$/u.exec(
      text
    )?.[1];
  if (
    field &&
    (/is required$/u.test(text) || text.startsWith("Transition required field"))
  ) {
    const label = labels[field] ?? field;
    return arabic
      ? `أكمل الحقل المطلوب: ${label}`
      : `Complete the required field: ${label}`;
  }
  const messages: Array<[RegExp, string, string]> = [
    [
      /Record version conflict/iu,
      "This record changed. Refresh it before saving again.",
      "تم تعديل هذا السجل. حدّث الصفحة قبل الحفظ مرة أخرى.",
    ],
    [
      /not allowed|forbidden/iu,
      "Your role cannot perform this operation.",
      "لا يسمح دورك بتنفيذ هذه العملية.",
    ],
    [
      /Invalid (?:action )?state transition/iu,
      "This change is unavailable from the current status.",
      "لا يمكن الانتقال إلى هذه الحالة من الحالة الحالية.",
    ],
    [
      /Sign in before|unauthorized/iu,
      "Sign in again to continue.",
      "سجّل الدخول مرة أخرى للمتابعة.",
    ],
    [
      /Record not found|Unknown record/iu,
      "This record is no longer available.",
      "هذا السجل لم يعد متاحًا.",
    ],
    [
      /Too many sign-in attempts/iu,
      "Too many attempts. Wait briefly, then try again.",
      "محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.",
    ],
    [
      /Failed to fetch|network error|fetch failed/iu,
      "Connection failed. Check your connection and retry.",
      "تعذّر الاتصال. تحقق من اتصالك ثم أعد المحاولة.",
    ],
  ];
  for (const [pattern, en, ar] of messages)
    if (pattern.test(text)) return arabic ? ar : en;
  if (text && (!arabic || /[\u0600-\u06ff]/u.test(text))) return text;
  return arabic
    ? "تعذّر إكمال الطلب. تحقق من البيانات وحاول مرة أخرى."
    : "The request could not be completed. Check the data and try again.";
}
