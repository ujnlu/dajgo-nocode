// 改写过状态的种子行，把进入那个状态的边所盖的时间戳一起补上。
//
// 洗车店实测：`reconcileFilteredRollups` 把两条 Recibido 改写成 Entregado，`entregadoEn` 仍空；
// `reports[]` 按 `entregadoEn` 分月，`period-report.ts` 对一条没日期的计入行整张报表 500，
// 「月度收入」页在交付产品上一片空白，fixtures 门只报「有一列没人填」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { stampTransitionTimestamps } from '../scripts/fixtures.mjs';

const machines = [{
  entity: 'Servicio', field: 'estado',
  transitions: [
    { from: ['Recibido'], to: 'Lavando', sideEffects: { lavandoDesde: '{{ $now }}' } },
    { from: ['Lavando'], to: 'Listo', sideEffects: { listoEn: '$now' } },
    { from: ['Listo'], to: 'Entregado', sideEffects: { entregadoEn: '{{ $now }}', notas: 'entregado' } },
  ],
}];

test('进入某状态的边盖的戳，在种子里处于该状态却空着的行上被补上', () => {
  const rows = [
    { folio: 'S1', estado: 'Entregado', recibidoEn: '2026-09-05T08:05:00.000Z' },
    { folio: 'S2', estado: 'Entregado', recibidoEn: '2026-09-05T09:00:00.000Z', entregadoEn: '2026-09-05T10:10:00.000Z' },
    { folio: 'S3', estado: 'Recibido', recibidoEn: '2026-09-05T09:15:00.000Z' },
    { folio: 'S4', estado: 'Listo' },
  ];
  const report = stampTransitionTimestamps([{ entity: 'Servicio', records: rows }], machines);
  assert.deepEqual(report, [{ entity: 'Servicio', stateField: 'estado', stamped: 2 }]);
  assert.equal(rows[0].entregadoEn, '2026-09-05T08:35:00.000Z', '取本行最晚时刻往后 30 分钟');
  assert.equal(rows[1].entregadoEn, '2026-09-05T10:10:00.000Z', '作者写过的值不动');
  assert.equal(rows[2].entregadoEn, undefined, '不在那个状态的行不盖');
  assert.equal(rows[3].listoEn, '2026-09-05T10:40:00.000Z', '一行一个日期都没有时取计划里同实体的最晚时刻（S2 的 10:10 往后 30 分钟）');
  assert.equal(rows[0].notas, undefined, '只有 $now 形状的 sideEffect 是时间戳，字面量不是');
});

test('没有 sideEffects 的状态机、没有记录的实体，一个字都不改', () => {
  const rows = [{ folio: 'S1', estado: 'Entregado' }];
  assert.deepEqual(stampTransitionTimestamps([{ entity: 'Servicio', records: rows }],
    [{ entity: 'Servicio', field: 'estado', transitions: [{ from: ['Listo'], to: 'Entregado' }] }]), []);
  assert.deepEqual(rows, [{ folio: 'S1', estado: 'Entregado' }]);
  assert.deepEqual(stampTransitionTimestamps([{ entity: 'Otro', records: [] }], machines), []);
});
