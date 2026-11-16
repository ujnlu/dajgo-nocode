import { resolveWorkflowValue, workflowValueDefects, type WorkflowValueContext } from './workflow-values';

/** Public deployment address only; never inferred from request headers or other env keys. */
export function publicAppUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  const raw = env.APP_PUBLIC_URL?.trim();
  if (!raw) return undefined;
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('APP_PUBLIC_URL must be an absolute HTTP(S) base URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('APP_PUBLIC_URL must be an HTTP(S) base URL without credentials, query or fragment');
  }
  return url.href.replace(/\/+$/u, '');
}

type TemplateField = { name: string; valueTemplate?: string };

/** Evaluate against an already authorized projection; derived strings are never persisted. */
export function valueTemplateFields(fields: readonly TemplateField[], context: WorkflowValueContext): Record<string, unknown> {
  const derived = new Set(fields.filter(field => field.valueTemplate).map(field => field.name));
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    if (!field.valueTemplate || field.name.startsWith('_') || ['id', 'version'].includes(field.name)) continue;
    const bareSource = /^\$[\w.]+$/u.test(field.valueTemplate);
    const sources = bareSource ? [field.valueTemplate]
      : [...field.valueTemplate.matchAll(/\{\{([^}]*)\}\}/gu)].map(match => match[1].split('|')[0].trim());
    const unavailable = sources.some(source => {
      if (source === '$app.publicUrl') return !context.app?.publicUrl;
      if (!source.startsWith('$record.')) return false;
      const name = source.slice('$record.'.length);
      return derived.has(name) || !Object.hasOwn(context.record, name) || context.record[name] == null;
    });
    const checkedTemplate = bareSource ? `{{ ${field.valueTemplate} }}` : field.valueTemplate;
    result[field.name] = unavailable || workflowValueDefects(checkedTemplate, Object.keys(context.record)).length
      ? null : resolveWorkflowValue(field.valueTemplate, context);
  }
  return result;
}
