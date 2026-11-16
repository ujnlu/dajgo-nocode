# Development preview output failure

The development exception logger could repeatedly write to a broken stderr pipe. A local reproduction using the actual template handler produced 10,000 EPIPE exceptions in approximately 233 ms before its test monitor stopped the process. A live preview exhibited matching exception/logging stacks after losing its tool output connection; the first failing live write could not be recovered.

Both runtime templates now exit with status 1 when their stdout or stderr stream emits EPIPE in development. They do not attempt to report that failure through the broken output. Ordinary application errors, including an application-thrown error whose code is EPIPE, retain their existing logging behavior. Production behavior is unchanged. This is an explicit preview failure requiring restart, not automatic recovery.

The templates are independent: the normal scaffold uses `new-sKills/templates`, while the direct generator defaults to `assets/manus-web-dev/templates`. Separate minimal changes preserve their existing differences.

`node --test no-code/dajgo-nocode/tests/dev-output-pipe-runtime.test.mjs` passes all 16 cases. The tests execute handlers read from both actual templates and close real child-process output pipes. They also verify ordinary exceptions, rejected promises, application EPIPE, other stream errors, and production failure behavior. Child deadlines and an exception limit prevent a regression from creating an unbounded loop. The normal-completion timer begins after the parent triggers the case.

The affected local application was restarted through the normal preview launcher with its original data directory, seeding disabled, and persistent file logging. Browser login recovered, and all ten database tables remained identical, including 101 business records and 103 audit entries. This recovery does not constitute complete product acceptance.

Detailed evidence is retained under `temp/saas-batch-b/evidence/complex-saas-13/review26-pipe-loop` and `temp/saas-batch-b/evidence/complex-saas-26/custom-documents`.
