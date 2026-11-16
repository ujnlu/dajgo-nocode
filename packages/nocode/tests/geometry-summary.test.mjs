// A GeoJSON geometry in a text column reads as a place on a detail page; anything else is left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { geometrySummary } from '../template-fragment/structures/geometry-summary.ts';

test('a Point reads as latitude/longitude in the product language, rounded to three decimals', () => {
  const point = JSON.stringify({ type: 'Point', coordinates: [0.7241, 43.1084] });
  assert.equal(geometrySummary(point, 'zh-CN'), '纬度 43.108°, 经度 0.724°');
  assert.equal(geometrySummary(point, 'fr'), '43.108° N, 0.724° E');
  assert.equal(geometrySummary(point, 'en-GB'), '43.108° N, 0.724° E');
  assert.equal(geometrySummary({ type: 'Point', coordinates: [0.7, 43.1] }, 'zh'), '纬度 43.1°, 经度 0.7°');
});

test('a Polygon counts its vertices without the closing repeat; a MultiPolygon counts parts', () => {
  const ring = [[0.45, 42.72], [1.1, 42.72], [1.15, 43.05], [0.45, 42.72]];
  assert.equal(geometrySummary(JSON.stringify({ type: 'Polygon', coordinates: [ring] }), 'zh-CN'), '多边形 · 3 个顶点');
  assert.equal(geometrySummary(JSON.stringify({ type: 'MultiPolygon', coordinates: [[ring], [ring]] }), 'zh-CN'), '多边形 × 2');
  assert.equal(geometrySummary(JSON.stringify({ type: 'LineString', coordinates: [[0, 0], [1, 1], [2, 2]] }), 'en'), 'Line · 3 points');
});

test('ordinary text, JSON that is not a geometry, and malformed coordinates are not summarised', () => {
  assert.equal(geometrySummary('Saint-Gaudens', 'zh-CN'), null);
  assert.equal(geometrySummary('{"type":"Feature"}', 'zh-CN'), null);
  assert.equal(geometrySummary('{"name":"x"}', 'zh-CN'), null);
  assert.equal(geometrySummary('{"type":"Point","coordinates":["a","b"]}', 'zh-CN'), null);
  assert.equal(geometrySummary('{"type":"Point"', 'zh-CN'), null);
  assert.equal(geometrySummary(42, 'zh-CN'), null);
  assert.equal(geometrySummary(null, 'zh-CN'), null);
});
