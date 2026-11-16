"""Authenticated reminder runner: --once for Windows Task Scheduler, otherwise APScheduler."""
import argparse
import http.cookiejar
import json
import os
from pathlib import Path
import urllib.request


def sweep():
    base = os.environ['APP_URL'].rstrip('/')
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def call(name, payload, session=None):
        headers = {'Content-Type': 'application/json'}
        if session:
            headers['x-manus-test-persona'] = session
        request = urllib.request.Request(base + '/api/trpc/manusDomain.' + name,
            data=json.dumps({'json': payload}).encode(), headers=headers)
        with opener.open(request, timeout=30) as response:
            result = json.load(response)
        return result['result']['data']['json']
    login = call('evalSignIn', {'identifier': os.environ['SCHEDULER_IDENTIFIER'], 'passcode': os.environ['SCHEDULER_PASSCODE']})
    result = call('outboxSweep', None, login['session'])
    print(json.dumps({'reminderSweep': result}), flush=True)
    return result


def main():
    # The Windows task starts in the app directory; explicit environment values win.
    env_path = Path(__file__).resolve().parent.parent / '.env'
    if env_path.exists():
        for line in env_path.read_text(encoding='utf-8').splitlines():
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            key, value = line.split('=', 1)
            os.environ.setdefault(key.strip(), value.strip().strip('\"\''))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--once', action='store_true')
    args = parser.parse_args()
    if args.once:
        sweep()
        return
    from apscheduler.schedulers.blocking import BlockingScheduler
    scheduler = BlockingScheduler(timezone=os.environ.get('TZ', 'UTC'))
    scheduler.add_job(sweep, 'interval', seconds=60, max_instances=1, coalesce=True)
    sweep()
    scheduler.start()


if __name__ == '__main__':
    main()
