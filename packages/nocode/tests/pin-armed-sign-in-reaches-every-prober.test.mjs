// 一扇要第二个因子的门,只有一个驱动认得它。
//
// `evalAccess.pinHash` 把 `evalSignIn` 变成三元组:标识 + 口令 + PIN(`router.ts` 的
// `credentialStore.verify`)。`visual-judge.mjs` 的 `evalCredentialsFor` 早就把 PIN 从
// `NOCODE_EVAL_PIN` 读进 `credentials.pin` —— 而读它的只有 judge 自己和 smoke 的收据探针。
// 另外四个换票点(smoke 的 `moveRecordViaApi`、receipt-prober 的 `signIn` 与
// `signInOutcome`、browser-qa-collector 的 `bindRoleWithoutSwitcher`)只送标识和口令,
// 于是这一族产品上每一次绑定都答 401,而报出来的是「could not sign in」
// 「role-switcher-not-usable」—— 一扇好的门被读成一个坏的产品。
//
// 在一份真产品上量过(Pioneer 医疗实验室,ar-SA,`pinHash` + `idleMs: 120000`),同一个
// URL 两臂:
//   带 PIN   smoke 10 项 9 pass / 1 skip,receipts { probed: 6, banked: 13 }
//   不带 PIN smoke 10 项 8 pass / 2 skip(多出的那条写着 `subadmin could not sign in (401)`),
//            `receipts` 这个键整个不出现 —— 0 张回执。
//
// 这条测试钉两件事:换票函数真的把 PIN 送出去(行为),以及**没有一个换票点被漏掉**(结构)。
// 后者是这个缺陷本来的形状 —— 能力早就实现了,只有一端接了线。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bankableProbes, doorProbePlan, runDoorProbes } from '../scripts/lib/receipt-prober.mjs';
import { repoFile } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const ledger = {
  requirements: [
    {
      id: 'r-pin', state: 'needs-ai', family: 'authorization', contractKeys: ['auth:primary', 'role:admin'],
      text: '密码和PIN双重安全，2分钟无操作需重新输入PIN',
    },
  ],
};
const withPin = {
  passcode: 'EvalOnly!2026', pin: '2468',
  byRole: new Map([['admin', 'eval.admin@pioneer.example.test']]),
  passcodeByRole: new Map([['admin', 'EvalOnly!2026']]),
};
const withoutPin = { ...withPin, pin: undefined };

/** 一台真的要第二个因子的服务器:口令对而 PIN 缺席或不对,一样是 401。 */
const pinArmedServer = seen => async (address, init) => {
  const body = JSON.parse(init.body).json;
  seen.push(body);
  const ok = body.passcode === 'EvalOnly!2026' && body.pin === '2468';
  return ok
    ? { status: 200, text: async () => JSON.stringify({ result: { data: { json: { session: 'tok', role: 'admin' } } } }) }
    : {
      status: 401,
      text: async () => JSON.stringify({ error: { json: { message: 'no', code: -32001, data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }),
    };
};

test('门要 PIN 时,换票带上它 —— 正确口令放行、错口令被拒,两张回执都在', async () => {
  const seen = [];
  const rows = await runDoorProbes(doorProbePlan(ledger), {
    url: 'http://x', credentials: withPin, fetchImpl: pinArmedServer(seen),
  });
  // 两臂都送了 PIN:被拒的那一臂拒的必须是**口令**,不是缺了第二个因子,否则这条探针
  // 证明的是自己没带钥匙,而不是门在工作。
  assert.deepEqual(seen.map(body => body.pin), ['2468', '2468']);
  assert.deepEqual([...rows[0].receipts].sort(), ['allowed', 'denied']);
  assert.deepEqual(bankableProbes(rows), [{ requirementId: 'r-pin', receipts: rows[0].receipts }]);
});

test('反验:同一台服务器上不带 PIN —— 两臂都被拒,一张回执也入不了账', async () => {
  const seen = [];
  const rows = await runDoorProbes(doorProbePlan(ledger), {
    url: 'http://x', credentials: withoutPin, fetchImpl: pinArmedServer(seen),
  });
  assert.deepEqual(seen.map(body => body.pin), [undefined, undefined]);
  // 两臂同一个答案 —— 「对的口令」也被拒,于是只剩一张 `denied`,而入账要两张。
  assert.deepEqual(rows[0].receipts, ['denied']);
  assert.deepEqual(bankableProbes(rows), []);
});

// 另外两个换票点住在不导出的函数里(`smoke.mjs` 的 `moveRecordViaApi`、
// `browser-qa-collector.mjs` 的 `bindRoleWithoutSwitcher`),而这条缺陷的形状正是
// 「某一个换票点被漏掉」。所以这里钉的是**没有一个被漏掉**:每一处 `evalSignIn` 的请求体
// 都要能带上 PIN。加第五个换票点而忘了它,这条会红。
test('每一个 evalSignIn 换票点都能带上 PIN —— 一个都不漏', async () => {
  // 每个文件里换票请求体应有的条数,逐个数过。数量变了这条也会红 —— 加了第五个换票点
  // 而忘了 PIN,正是这个缺陷本来的形状。
  //
  // `smoke.mjs` 从 2 变 3:第三个是角色×流转授权探针的换票点(`runTransitionAuthorityFlow`)。
  // 它必须自己换一次票,因为这条探针的判据是「同一条边上,该放行的角色放行、该拒的角色被拒」,
  // 两臂得用**不同角色**的会话去按 —— 借用别处的 token 就只按得到一臂。数字改了但不变式没松:
  // 下面那圈 `\bpin\b` 仍然逐个请求体查,而这第三个走的是 `evalPinFor(credentials, role)`
  // 配 `passcodeByRole`,比前两个还严。真正要防的是「带不上 PIN 的换票点」:那种探针被拒时,
  // 拒的是缺了第二个因子而不是口令不对,于是它证明的是自己没带钥匙,不是门在工作(见第 62 行)。
  const files = [
    ['no-code/dajgo-nocode/scripts/smoke.mjs', 3],
    ['no-code/dajgo-nocode/scripts/lib/receipt-prober.mjs', 2],
    ['assets/manus-web-dev/scripts/browser-qa-collector.mjs', 1],
  ];
  // 一个换票请求体的两种写法:tRPC 的 `{ json: { identifier … passcode … } }`,
  // 和 smoke 自己那个把过程名抽出去的 `post('evalSignIn', { identifier, passcode … })`。
  const BODY = /(?:json: *\{ *identifier|post\('evalSignIn', *\{ *identifier)[\s\S]{0,220}/gu;
  let checked = 0;
  for (const [relative, expected] of files) {
    const source = await readFile(await repoFile(relative), 'utf8').catch(() => null);
    if (source === null) continue; // 装好的技能里目录形状不同,缺席就跳过,不假红。
    checked += 1;
    const bodies = [...source.matchAll(BODY)].map(match => match[0]);
    assert.equal(bodies.length, expected,
      `${relative}: 换票请求体数量变成 ${bodies.length},这条断言要跟着改`);
    for (const body of bodies) {
      assert.match(body, /\bpin\b/u,
        `${relative}: 有一个换票请求体没有带 PIN —— ${body.split('\n')[0].slice(0, 140)}`);
    }
  }
  assert.ok(checked > 0, '一个源文件都没读到 —— 路径解析坏了,这条测试等于没跑');
});
