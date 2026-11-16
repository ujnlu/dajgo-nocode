import { spawn, type ChildProcess } from 'node:child_process';
let worker: ChildProcess | null = null;
/** Opt-in Python worker; ordinary applications retain the existing in-process sweep. */
export function startPythonReminderScheduler(url: string) {
  const python = process.env.MANUS_SCHEDULER_PYTHON;
  if (!python || worker) return;
  worker = spawn(python, ['scripts/reminder_scheduler.py'], {
    env: { ...process.env, APP_URL: url }, stdio: ['ignore', 'inherit', 'inherit'],
  });
  worker.on('error', error => console.error('[reminders] scheduler could not start:', error.message));
  worker.on('exit', code => { worker = null; console.warn('[reminders] scheduler exited:', code); });
  process.once('exit', () => worker?.kill());
}
