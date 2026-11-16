import { describe, expect, it } from 'vitest';
import { isPageLifecycleRequestCancellation } from './apiErrorReporting';

describe('isPageLifecycleRequestCancellation', () => {
  it.each([
    [{ message: 'Failed to fetch' }, true, true],
    [{ message: 'Failed to fetch' }, false, false],
    [{ message: 'Unauthorized' }, true, false],
    [new Error('Failed to fetch'), true, true],
  ])('classifies %o while unloading=%s as %s', (error, unloading, expected) => {
    expect(isPageLifecycleRequestCancellation(error, unloading)).toBe(expected);
  });
});
