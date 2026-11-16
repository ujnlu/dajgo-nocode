export type DomainErrorCode =
  | 'BAD_REQUEST'
  | 'CONFLICT'
  | 'FORBIDDEN'
  | 'INTERNAL_SERVER_ERROR'
  | 'NOT_FOUND'
  // 配额超限(`quota.ts` 的 `assertRecordQuota`):不是这次输入的错,是这份套餐装不下了。
  | 'PRECONDITION_FAILED';

export class DomainRepositoryError extends Error {
  // Declared and assigned rather than written as a constructor parameter property.
  //
  // Identical at runtime, and the difference is what can run this file at all: a parameter
  // property is the one TypeScript construct in this whole adapter that cannot be *erased*
  // — it emits an assignment — so Node's built-in type stripping refuses the module and
  // takes every file that imports it with it. That is the entire adapter. Keeping this one
  // idiom out of the source is what lets `adapter-behaviour.test.mjs` execute the
  // repository instead of reading it as text, which is how a delivered defect gets an
  // assertion rather than a regular expression.
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
