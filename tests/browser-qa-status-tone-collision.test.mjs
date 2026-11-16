import assert from 'node:assert/strict';
import test from 'node:test';
import { statusToneCollisionFailures } from '../packages/shared/scripts/browser-qa-collector.mjs';

const chip = (text, tone) => {
  const tones = {
    '': { color: 'rgb(90, 60, 10)', backgroundColor: 'rgb(230, 220, 200)' },
    warning: { color: 'rgb(140, 90, 0)', backgroundColor: 'rgb(255, 230, 180)' },
    danger: { color: 'rgb(160, 20, 20)', backgroundColor: 'rgb(255, 210, 210)' },
    success: { color: 'rgb(10, 110, 40)', backgroundColor: 'rgb(200, 240, 210)' },
  };
  return { text, ...tones[tone] };
};

// Reconstructed from the Turkish dealer-management app's real `StatusChip`
// (`client/src/pages/shared.tsx`): tone is picked by matching Chinese substrings
// (取消/拒绝/离线 -> danger, 待/进行 -> warning, 完成/交付/批准/是 -> success) against the
// rendered label, with no match falling through to the unstyled base `.status-chip`
// class. None of `Personel`/`Yönetici`/`Kurucu`/`Developer` contain any of those
// substrings, so all four render as the same neutral pill -- while the same
// component's approvalStatus column, whose Chinese labels do match, renders three
// distinct colors.
test('a keyword classifier that recognizes none of the options collapses them to one color', () => {
  const failures = statusToneCollisionFailures({
    viewId: 'users',
    columns: [
      {
        header: '角色',
        samples: [
          chip('Personel', ''),
          chip('Yönetici', ''),
          chip('Kurucu', ''),
          chip('Developer', ''),
        ],
      },
      {
        header: '审批状态',
        samples: [chip('待审批', 'warning'), chip('已批准', 'success'), chip('已拒绝', 'danger')],
      },
    ],
  });

  assert.equal(failures.length, 1, 'only the role column collides; approval status is genuinely coded');
  assert.match(failures[0], /^users:status-tone-collision:"角色":/u);
  assert.match(failures[0], /Personel/u);
  assert.match(failures[0], /Yönetici/u);
  assert.match(failures[0], /Kurucu/u);
  assert.match(failures[0], /Developer/u);
});

test('a boolean field whose keyword only covers one side is not flagged', () => {
  // '离线' matches a danger keyword; '在线' matches nothing and falls through to the
  // base tone -- a different color from danger, so this one is not a collision.
  const failures = statusToneCollisionFailures({
    viewId: 'users',
    columns: [{ header: '在线状态', samples: [chip('在线', ''), chip('离线', 'danger')] }],
  });
  assert.deepEqual(failures, []);
});

test('a column with only one distinct value has nothing to compare', () => {
  const failures = statusToneCollisionFailures({
    viewId: 'orders',
    columns: [{ header: '状态', samples: [chip('已交付', 'success'), chip('已交付', 'success')] }],
  });
  assert.deepEqual(failures, []);
});

// Avatar initials and a bucketed metric are excluded up front: many distinct raw
// values legitimately sharing one tone is how a threshold-coded number is supposed to
// work, and two different people's initials sharing a brand-colored circle is not a
// status field at all.
test('avatar initials and numeric metrics are not candidates', () => {
  const bg = { color: 'rgb(255,255,255)', backgroundColor: 'rgb(80, 60, 200)' };
  const failures = statusToneCollisionFailures({
    viewId: 'team',
    columns: [
      { header: '负责人', samples: [{ text: 'JD', ...bg }, { text: 'AM', ...bg }, { text: 'RK', ...bg }] },
      { header: '库存', samples: [{ text: '15', ...bg }, { text: '23', ...bg }, { text: '¥47.50', ...bg }] },
    ],
  });
  assert.deepEqual(failures, []);
});

// A badge with no fill at all (transparent background) never reaches this function --
// `collectStatusToneColumns` excludes it at collection time -- but the pure function
// is defensive on its own input regardless of how it produced samples with identical
// colors: two colliding values genuinely sharing a real fill is still reported.
test('three declared options colliding on the same tone are all named', () => {
  const failures = statusToneCollisionFailures({
    viewId: 'quotes',
    columns: [{
      header: '状态',
      samples: [chip('草稿', ''), chip('待审核', ''), chip('已过期', ''), chip('已签署', 'success')],
    }],
  });
  assert.equal(failures.length, 1);
  assert.match(failures[0], /草稿/u);
  assert.match(failures[0], /待审核/u);
  assert.match(failures[0], /已过期/u);
  assert.doesNotMatch(failures[0], /已签署/u);
});

test('no columns is not a failure', () => {
  assert.deepEqual(statusToneCollisionFailures({ viewId: 'x', columns: [] }), []);
  assert.deepEqual(statusToneCollisionFailures({ viewId: 'x' }), []);
});
