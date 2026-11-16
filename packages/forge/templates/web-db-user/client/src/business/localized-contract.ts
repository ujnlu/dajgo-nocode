import { CONTRACT as DECLARED } from "@/contract";
import { translateContract } from "./contract-translation";

let locale = String(DECLARED.locale ?? "en-US");
try {
  const stored = localStorage.getItem("manus.language");
  if (
    stored &&
    (stored === locale || Object.hasOwn(DECLARED.translations ?? {}, stored))
  )
    locale = stored;
} catch {
  /* Browser storage can be unavailable; keep the declared language. */
}
export const CONTRACT = translateContract(DECLARED, locale);
