// Один продукт показывал две разные недели.
//
// `month-scope.tsx` объявляет `WEEKDAY_LABELS` «Monday-first, matching `weekStartsOn`'s own
// default»; по нему рисуют адаптерный `CalendarView` и `MonthGridBand` на дашборде.
// А `TemporalCalendarView` — тот, который `ViewRenderer` подставляет, когда у вида есть
// `schedule`, то есть настоящий календарь продукта — брал индекс дня прямо из `getUTCDay()`
// (0 = воскресенье) и собирал свою шапку через `Intl.DateTimeFormat` с якорем на 2026-08-02,
// тоже воскресенье.
//
// Замерено на доставленном ru-RU планировщике (`/planner`, Playwright, тот же URL):
//   до  → weekdayHeader ["вс","пн","вт","ср","чт","пт","сб"], неделя 2026-09-06 – 2026-09-12
//   после → weekdayHeader ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"], неделя 2026-08-31 – 2026-09-06
// Воскресенье как первый день недели верно ровно для одной из 12 локалей этого рендерера.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structures = path.join(ROOT, 'template-fragment/structures');
const temporal = await readFile(path.join(structures, 'temporal-calendar-view.tsx'), 'utf8');
const scope = await readFile(path.join(structures, 'month-scope.tsx'), 'utf8');

test('шапка дней у настоящего календаря — тот же массив, что у двух других месячных сеток', () => {
  // Не «те же строки», а буквально один массив: разойтись они могут только пока их два.
  assert.match(temporal, /import \{ WEEKDAY_LABELS \} from '\.\/month-scope';/u);
  assert.match(temporal, /const weekdayLabels=WEEKDAY_LABELS;/u);
  assert.doesNotMatch(
    temporal, /new Intl\.DateTimeFormat\([^)]*\{weekday:'short'/u,
    'снова собирает свою шапку — она была привязана к воскресенью',
  );
});

test('индекс дня недели считается от понедельника — и в недельном окне, и в отступе месяца', () => {
  assert.match(temporal, /const weekdayIndex=\(day:string\)=>\(new Date\(day\+'T00:00:00Z'\)\.getUTCDay\(\)\+6\)%7;/u);
  assert.match(temporal, /const weekStartOf=\(day:string\)=>addDays\(day,-weekdayIndex\(day\)\);/u);
  assert.match(temporal, /const offset=mode==='month'\?weekdayIndex\(first\):0;/u);
  // Ни одного сырого getUTCDay() не осталось в коде: он и был единственным источником
  // воскресенья. Комментарии не считаем — там он назван как раз для того, чтобы объяснить.
  const code = temporal.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  const raw = code.match(/getUTCDay\(\)/gu) ?? [];
  assert.equal(raw.length, 1, 'getUTCDay() должен остаться только внутри weekdayIndex');
});

test('первая метка в общем массиве — понедельник, последняя — воскресенье', () => {
  const first = scope.slice(scope.indexOf('export const WEEKDAY_LABELS'));
  const labels = first.slice(0, first.indexOf('];'));
  const rows = labels.split('\n').filter(line => line.includes('pick({'));
  assert.equal(rows.length, 7);
  assert.match(rows[0], /ru: 'Пн'/u);
  assert.match(rows[0], /en: 'Mon'/u);
  assert.match(rows[6], /ru: 'Вс'/u);
  assert.match(rows[6], /en: 'Sun'/u);
});

// Арифметика, а не форма исходника: понедельник даёт 0, воскресенье — 6.
test('weekdayIndex переносит воскресенье в конец недели', () => {
  const weekdayIndex = day => (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;
  assert.equal(weekdayIndex('2026-08-31'), 0, 'понедельник');
  assert.equal(weekdayIndex('2026-09-06'), 6, 'воскресенье');
  const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000)
    .toISOString().slice(0, 10);
  // Неделя, в которую попадает воскресенье 2026-09-06, начинается в понедельник 2026-08-31.
  assert.equal(addDays('2026-09-06', -weekdayIndex('2026-09-06')), '2026-08-31');
});
