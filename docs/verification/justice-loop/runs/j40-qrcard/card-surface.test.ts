import { describe, expect, it } from 'vitest';
import { CARD_FIELD_ORDER, resolveTheme, splashOf } from './card-surface';

const companyTheme = { id: 't1', name: '\u661f\u94fe \u00b7 \u6df1\u7a7a\u84dd', company: 'c1', status: '\u542f\u7528', bgColor: '#0B1F3A', bgGradientEnd: '#1E3A8A', headingFont: 'Poppins' } as never;
const disabled = { id: 't3', name: '\u65e7\u7248', company: 'c1', status: '\u505c\u7528', bgColor: '#FFFFFF' } as never;

describe('resolveTheme', () => {
  it('prefers the company theme that is enabled', () => {
    const chosen = resolveTheme({ id: 'k1', company: 'c1' } as never, [disabled, companyTheme]);
    expect(chosen.source).toBe('\u516c\u53f8\u4e3b\u9898');
    expect(chosen.bgGradientEnd).toBe('#1E3A8A');
  });
  it('falls back to the employee theme when the company has none enabled', () => {
    const chosen = resolveTheme({ id: 'k2', company: 'c9', theme: 't3' } as never, [disabled]);
    expect(chosen.source).toBe('\u5458\u5de5\u4e3b\u9898');
    expect(chosen.bgColor).toBe('#FFFFFF');
  });
  it('leaves an old card with neither on the default theme', () => {
    const chosen = resolveTheme({ id: 'k3', company: 'c9' } as never, [disabled]);
    expect(chosen.source).toBe('\u9ed8\u8ba4\u4e3b\u9898');
    expect(chosen.bgGradientEnd).toBe('');
  });
  it('an enabled company theme never leaks onto another company', () => {
    const chosen = resolveTheme({ id: 'k4', company: 'c2' } as never, [companyTheme]);
    expect(chosen.source).toBe('\u9ed8\u8ba4\u4e3b\u9898');
  });
});

describe('splashOf', () => {
  it('prefers splash_page_picture', () => {
    expect(splashOf({ id: 'c', splashPagePicture: 'a.png', logo: 'b.png' } as never)).toEqual({ src: 'a.png', source: 'splash_page_picture' });
  });
  it('falls back to the company logo', () => {
    expect(splashOf({ id: 'c', logo: 'b.png' } as never)).toEqual({ src: 'b.png', source: 'company_logo' });
  });
  it('skips when neither exists', () => {
    expect(splashOf({ id: 'c' } as never).source).toBe('none');
    expect(splashOf(undefined).source).toBe('none');
  });
});

describe('field order', () => {
  it('is the order the request fixes, with no field added or dropped', () => {
    expect([...CARD_FIELD_ORDER]).toEqual(['name', 'title', 'companyName', 'email', 'companyPhone', 'employeePhone', 'fax', 'website', 'address']);
  });
});
