export function isPageLifecycleRequestCancellation(error: unknown, pageUnloading: boolean) {
  if (!pageUnloading || typeof error !== 'object' || error === null) return false;
  return 'message' in error && error.message === 'Failed to fetch';
}
