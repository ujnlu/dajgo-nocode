import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { templateFile, tsxRuntimeTypeScript} from './paths.mjs';

const source = await templateFile('client/src/business/own-password-security.tsx');
const ts = tsxRuntimeTypeScript();
const runtime = ts ? {} : { skip: 'Set NOCODE_TSX_RUNTIME to an installed app with TypeScript; component behavior not verified.' };
test('self-password component exists', () => assert.ok(existsSync(source), 'self-service component is missing'));
// Execute real component handlers; only hooks, primitive UI and transport are replaced.
function harness(locale = 'en') {
  assert.ok(existsSync(source), 'self-service component is missing');
  const slots = []; let cursor = 0, pendingEffects = [], dirty = false;
  const h = { calls: [], signedOut: 0, props: { signedIn: true, canChangeOwnPassword: true, accountKey: 'account-a', signOut: async () => { h.signedOut++; } } };
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; dirty = true; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((v,j) => v !== slots[i].deps[j])) { pendingEffects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); } },
  };
  const externals = { react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' }, './localized-contract': { CONTRACT: { locale } },
    // `own-password-security.tsx` 用 `createPortal` 把弹窗挂到 body 外。这条判据只看返回的
    // 树,所以门户桩成「原地返回」—— 既不吞掉内容,也不需要一个真 DOM。
    'react-dom': { createPortal: node => node, flushSync: fn => fn() },
    '@/lib/trpc': { trpc: { useUtils: () => ({ client: { manusDomain: { changeOwnPassword: { mutate: input => { if (h.syncFailure) throw new Error('private transport detail'); h.calls.push(JSON.parse(JSON.stringify(input))); return new Promise((resolve,reject) => { h.resolve = resolve; h.reject = reject; }); } } } } }) } } };
  for (const [module, names] of Object.entries({ button: ['Button'], input: ['Input'], label: ['Label'], dialog: ['Dialog','DialogContent','DialogHeader','DialogTitle','DialogDescription'] })) {
    externals['@/components/ui/' + module] = Object.fromEntries(names.map(name => [name, name]));
  }
  const output = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  // `own-password-security.tsx` 找 `[data-own-account-slot]` 决定把入口挂在哪儿。这条判据
  // 不测挂载点,只测入口在什么条件下出现,所以给一个「找不到槽位」的 document 就够 ——
  // 没有它,组件在 vm 里死于 `document is not defined`,报得像产品坏了。
  vm.runInNewContext(`(function(require,module,exports){${output}\n})`,
    { document: { querySelector: () => null } })(
    name => { assert.ok(externals[name], name); return externals[name]; }, module, module.exports);
  h.render = () => { let tree; do { dirty = false; cursor = 0; tree = module.exports.OwnPasswordSecurity(h.props); const effects = pendingEffects; pendingEffects = []; effects.forEach(fn => fn()); } while (dirty); return tree; };
  h.nodes = (predicate, tree = h.render()) => {
    if (tree == null || typeof tree !== 'object') return [];
    if (Array.isArray(tree)) return tree.flatMap(n => h.nodes(predicate, n));
    if (tree.type === 'Dialog' && !tree.props.open) return predicate(tree) ? [tree] : [];
    return [...(predicate(tree) ? [tree] : []), ...h.nodes(predicate, tree.props.children ?? null)];
  };
  h.one = predicate => { const n = h.nodes(predicate); assert.equal(n.length, 1); return n[0]; };
  h.open = () => h.one(n => n.type === 'Button' && n.props.type === 'button').props.onClick();
  h.fill = (values = ['Old password','New password','New password']) => values.forEach((value, i) => h.nodes(n => n.type === 'Input')[i].props.onChange({ target: { value } }));
  h.submit = () => h.one(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  h.empty = () => h.nodes(n => n.type === 'Input').forEach(n => assert.equal(n.props.value, ''));
  return h;
}
test('entry is denied for unsigned users and old servers without explicit capability', runtime, () => {
  for (const props of [{ signedIn: false }, { canChangeOwnPassword: undefined }, { canChangeOwnPassword: false }]) { const h = harness(); Object.assign(h.props, props); assert.equal(h.nodes(n => n.type === 'Button').length, 0); }
});
test('validates all lengths, matching confirmation, and different old/new without sending', runtime, async () => {
  for (const values of [['','New password','New password'], ['Old password','short','short'], ['Old password','New password','mismatch'], ['Old password','Old password','Old password'], ['x'.repeat(201),'New password','New password'], ['Old password','x'.repeat(201),'x'.repeat(201)]]) {
    const h = harness(); h.open(); h.fill(values); await h.submit(); assert.equal(h.calls.length, 0); h.one(n => n.props.role === 'alert');
  }
});
test('legacy short current passwords can upgrade to a stronger new password', runtime, async () => {
  for (const current of ['a', 'old1234']) {
    const h = harness(); h.open(); h.fill([current, 'New password', 'New password']);
    const inputs = h.nodes(n => n.type === 'Input');
    assert.equal(inputs[0].props.minLength, 1);
    assert.equal(inputs[1].props.minLength, 8);
    assert.equal(inputs[2].props.minLength, 8);
    const pending = h.submit();
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].currentPassword, current);
    h.resolve({ ok: true }); await pending;
    assert.equal(h.signedOut, 1);
  }
});
test('busy blocks duplicate submit, clears fields immediately, preserves whitespace and signs out on success', runtime, async () => {
  const h = harness(); h.open(); h.fill([' Old password ',' New password ',' New password ']); const event = h.one(n => n.type === 'form').props.onSubmit;
  const first = event({ preventDefault() {} }); await event({ preventDefault() {} });
  assert.equal(h.calls.length, 1); assert.deepEqual(h.calls[0], { currentPassword: ' Old password ', newPassword: ' New password ' }); h.empty();
  assert.equal(h.one(n => n.type === 'Button' && n.props.type === 'submit').props.disabled, true);
  h.resolve({ ok: true }); await first; assert.equal(h.signedOut, 1); h.empty();
});
test('server failure clears secrets and displays safe error; unauthorized signs out', runtime, async () => {
  for (const code of ['BAD_REQUEST','UNAUTHORIZED']) { const h = harness(); h.open(); h.fill(); const pending = h.submit(); h.reject({ message: 'database secret token', data: { code } }); await pending; h.empty(); const alert = h.one(n => n.props.role === 'alert'); assert.ok(!JSON.stringify(alert).includes('database secret')); assert.equal(h.signedOut, code === 'UNAUTHORIZED' ? 1 : 0); }
});
test('closing and account changes clear passwords', runtime, () => {
  const h = harness(); h.open(); h.fill(); h.one(n => n.type === 'Dialog').props.onOpenChange(false); h.open(); h.empty(); h.fill(); h.props.accountKey = 'account-b'; h.render(); h.open(); h.empty();
});
test('a synchronous transport failure clears secrets and releases the submit guard', runtime, async () => {
  const h = harness(); h.open(); h.fill(); h.syncFailure = true;
  await h.submit(); h.empty();
  assert.ok(!JSON.stringify(h.one(n => n.props.role === 'alert')).includes('private transport detail'));
  assert.equal(h.one(n => n.type === 'Button' && n.props.type === 'submit').props.disabled, false);
  h.syncFailure = false; h.fill(); const pending = h.submit();
  assert.equal(h.calls.length,1); h.resolve({ok:true}); await pending;
});
test('all supported locales provide localized self-service labels', runtime, () => {
  const labels = new Set(); for (const locale of ['zh','en','tr','ar','de','es','fr','it','pt','ja','ko','ru']) { const h = harness(locale); labels.add(h.one(n => n.type === 'Button').props.children); h.open(); assert.equal(h.nodes(n => n.type === 'Input').length, 3); } assert.equal(labels.size, 12);
});
test('closing an in-flight request still signs out when its password change succeeds', runtime, async () => {
  const h = harness(); h.open(); h.fill(); const pending = h.submit();
  h.one(n => n.type === 'Dialog').props.onOpenChange(false);
  h.resolve({ ok: true }); await pending; assert.equal(h.signedOut, 1);
});
test('completion from a previous account cannot sign out the new account', runtime, async () => {
  const h = harness(); h.open(); h.fill(); const pending = h.submit();
  h.props.accountKey = 'account-b'; h.render(); h.resolve({ ok: true }); await pending;
  assert.equal(h.signedOut, 0); h.open(); h.empty();
});

test('a delayed sign-out response cannot clear a newer account binding', runtime, async () => {
  const actorSource = readFileSync(await templateFile('client/src/business/actor.tsx'), 'utf8');
  // Execute the real bind/signOut callbacks; network completion and query storage are controlled.
  const bindSource = actorSource.slice(actorSource.indexOf('const bind = useCallback'), actorSource.indexOf('const switchTo = useCallback'));
  const signOutSource = actorSource.slice(actorSource.indexOf('const signOut = useCallback'), actorSource.indexOf('// Settled:'));
  assert.ok(bindSource.includes('setSessionEpoch') && signOutSource.includes('mutateAsync'));
  const callbacks = ts.transpileModule(`${bindSource}\n${signOutSource}\nreturn {bind,signOut};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  let resolveLogout, clears = 0;
  const stored = new Map([['persona', 'old-ticket']]);
  const context = {
    useCallback: fn => fn, sessionGeneration: { current: 0 },
    setSessionEpoch() {}, setOptimisticRole() {}, setPendingRole() {},
    sessionStorage: {setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},
    PERSONA_KEY:'persona', CONTRACT:{defaultRole:'member'},
    utils:{invalidate(){}},refetch(){},queryClient:{clear(){clears++;}},
    signOutMutation:{mutateAsync:()=>new Promise(resolve=>{resolveLogout=resolve;})},
  };
  const {bind,signOut} = vm.runInNewContext(`(function(){${callbacks}})()`,context);
  const oldLogout = signOut();
  bind('new-ticket','member');
  resolveLogout(); await oldLogout;
  assert.equal(stored.get('persona'),'new-ticket');
  assert.equal(clears,0);
  const currentLogout = signOut(); resolveLogout(); await currentLogout;
  assert.equal(stored.has('persona'),false);
  assert.equal(clears,1);
});
