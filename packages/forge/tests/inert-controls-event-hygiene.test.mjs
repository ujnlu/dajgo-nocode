// 只做 `stopPropagation()` 的 handler 不是一条什么都不做的命令,它是事件卫生。
//
// `announceOnlyCommandsIn` 自己的注释早就写下了这件事 ——「`onClick={e =>
// e.stopPropagation()}` on a link inside a clickable row is the correct way to write
// that, and reporting it is the false positive this gate cannot afford」—— 但豁免只落在
// 带 `href` / `type=submit` / `disabled` 的元素上。一个手写的弹窗不长那样:背板接关闭,
// 内容区接 `stopPropagation` 挡住穿透,而内容区是 `<div>` 或 `<figure>`。
//
// 实测:一页手写落地页(灯箱 + 政策弹窗)让 `inert` 门整个失败,两条 finding 的 `announces`
// 都是空数组 —— 没有一次 toast、没有一次 console,门却报「every call it makes is a toast」。
// 空集合平凡地满足「全部都是通告」,这条判据在没有调用的时候说了一句它证不出来的话。
//
// 空 handler(`onClick={() => {}}`)仍旧要报:那是真的死控件,和这条豁免无关。
import test from 'node:test';
import assert from 'node:assert/strict';

test('a handler that only stops propagation is event hygiene, not an announcement', async () => {
  const { announceOnlyCommandsIn } = await import('../scripts/inert-controls.mjs');

  // 手写弹窗的两半:背板关闭,内容区挡住穿透。两个都不是命令。
  const overlay = `
    <div role="dialog" className="fixed inset-0" onClick={close}>
      <figure onClick={event => event.stopPropagation()}>
        <img src={src} alt={title} />
      </figure>
    </div>
    <div className="fixed inset-0" onClick={onClose}>
      <div className="max-w-lg bg-white p-8" onClick={event => event.stopPropagation()}>
        <h2>Privacy Policy</h2>
      </div>
    </div>
  `;
  assert.deepEqual(announceOnlyCommandsIn(overlay, 'p.tsx'), []);

  // `preventDefault` 单独出现是同一回事,组合出现也是。
  assert.deepEqual(
    announceOnlyCommandsIn('<div onClick={event => { event.preventDefault(); event.stopPropagation(); }}>x</div>'),
    [],
  );

  // 而空 handler 依然是死控件 —— 这条豁免只放行「做了事件卫生」的,不放行「什么都没做」的。
  const dead = announceOnlyCommandsIn('<button onClick={() => {}}>Nada</button>', 'p.tsx');
  assert.equal(dead.length, 1, '空 handler 仍旧要报');
  assert.deepEqual(dead[0].announces, []);

  // 只调 `String()` 之类的中性调用也仍旧要报:它既没有结果,也没有在处理事件。
  assert.equal(
    announceOnlyCommandsIn('<button onClick={() => String(value)}>Nada</button>', 'p.tsx').length,
    1,
    '中性调用不是事件卫生',
  );

  // 通告照报不误。
  const toast = announceOnlyCommandsIn(
    "<button onClick={event => { event.stopPropagation(); toast('Fatto'); }}>Vela</button>",
    'p.tsx',
  );
  assert.equal(toast.length, 1, 'stopPropagation 之外还喊了一声,那仍旧是只喊了一声');
  assert.deepEqual(toast[0].announces, ['toast']);
});
