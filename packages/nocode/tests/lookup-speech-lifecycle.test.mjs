import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

// Execute the component's real speech controller against browser event/timer doubles.
const source = readFileSync(new URL('../template-fragment/structures/lookup-controls.tsx', import.meta.url), 'utf8');
const start = source.indexOf('  const speak = ');
const end = source.indexOf('  useEffect(', start);
const controller = stripTypeScriptTypes(source.slice(start, end));
function harness() {
  let now = 0, next = 0;
  const timers = new Map(), utterances = [], states = [];
  const synth = { cancel() {}, getVoices: () => [], speak: utterance => utterances.push(utterance) };
  const context = vm.createContext({
    window: { speechSynthesis: synth },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    policy: { speech: { rules: [{ field: 'silent', equals: true, silent: true }], defaultText: '{{plateNo}} vehicle' } },
    CONTRACT: { locale: 'en-US' }, pick: copy => copy.en,
    speechAttempt: { current: 0 }, speechTimeout: { current: null },
    setMessage() {}, setSpeechState: state => states.push(state),
    setTimeout: (fn, delay) => { const id = ++next; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout: id => timers.delete(id),
  });
  vm.runInContext(controller + '\nthis.run = speak;', context);
  return {
    run: row => context.run(row), states, utterances, timers,
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.fn(); }
    },
  };
}

test('speech with no browser events expires instead of remaining requested indefinitely', () => {
  const h = harness(); h.run({ plateNo: 'AA1234' });
  assert.equal(h.states.at(-1), 'requested');
  h.advance(8001);
  assert.equal(h.states.at(-1), 'error');
  h.utterances[0].onend();
  assert.equal(h.states.at(-1), 'error', 'late completion must not turn a timed-out attempt into success');
});

test('speech becomes completed only after its real end event', () => {
  const h = harness(); h.run({ plateNo: 'BB1234' });
  h.utterances[0].onstart();
  assert.equal(h.states.at(-1), 'playing');
  h.advance(9000);
  assert.equal(h.states.at(-1), 'playing');
  h.utterances[0].onend();
  assert.equal(h.states.at(-1), 'completed');
  h.advance(120000);
  assert.equal(h.states.at(-1), 'completed');
  assert.equal(h.timers.size, 0);
});

test('started speech that never ends has a bounded failure path', () => {
  const h = harness(); h.run({ plateNo: 'CC1234' }); h.utterances[0].onstart();
  h.advance(120001);
  assert.equal(h.states.at(-1), 'error');
});

test('a newer request and a silent category invalidate prior callbacks and timers', () => {
  const h = harness(); h.run({ plateNo: 'OLD1234' }); const old = h.utterances[0];
  h.run({ plateNo: 'NEW1234' }); old.onend();
  assert.equal(h.states.at(-1), 'requested');
  h.run({ silent: true });
  assert.equal(h.states.at(-1), 'silent');
  h.advance(120001); h.utterances[1].onend();
  assert.equal(h.states.at(-1), 'silent');
  assert.equal(h.timers.size, 0);
});

test('a browser error stays failed even if a later end event arrives', () => {
  const h = harness(); h.run({ plateNo: 'ERR1234' });
  h.utterances[0].onerror(); h.utterances[0].onend();
  assert.equal(h.states.at(-1), 'error');
  assert.equal(h.timers.size, 0);
});
