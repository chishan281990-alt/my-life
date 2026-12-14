import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, isDue, emptyState, initialState, periodBounds, summarize,
  exportCsv, importBackup, importHealth, upsert,
} from '../site/model.js';

test('周从周一开始，支持闰日及跨年', () => {
  assert.deepEqual(periodBounds('2026-01-01', 'week'), ['2025-12-29', '2026-01-04']);
  assert.deepEqual(periodBounds('2024-02-01', 'month'), ['2024-02-01', '2024-02-29']);
  assert.deepEqual(periodBounds('2026-02-01', 'year'), ['2026-01-01', '2026-12-31']);
  assert.equal(addDays('2024-02-29', 1), '2024-03-01');
});

test('周期变动和归档保留历史计划，未来日期不计入统计', () => {
  const state = initialState('2026-12-07');
  const [habit] = state.habits;
  state.habits = [habit];
  habit.cycles.push({from: '2026-12-09', days: [2, 4]});
  habit.archived = '2026-12-13';
  assert.equal(isDue(habit, '2026-12-06'), false);
  assert.equal(isDue(habit, '2026-12-08'), true);
  assert.equal(isDue(habit, '2026-12-10'), false);
  assert.equal(isDue(habit, '2026-12-13'), false);
  state.checks.push({id: habit.id, date: '2026-12-08'});
  const summary = summarize(state, '2026-12-07', '2026-12-13', '2026-12-09');
  assert.equal(summary.total, 3);
  assert.equal(summary.done, 1);
  assert.equal(summary.byDay.length, 3);
});

test('JSON 与 CSV 完整备份可恢复，包含多行、引号、逗号和公式文本', () => {
  const day = '2026-12-14';
  const state = initialState(day);
  state.checks.push({date: day, id: 'water'});
  state.goals.push({id:'goal', name:'  =样本', date:day, target: 2, value:1, unit:'本'});
  state.reflections.push({date: day, note: "'=内容，\"引号\",\r\n第二行"});
  state.health.push({date: day, metric: 'steps', source: 'manual', value: 0});
  const csv = exportCsv(state);
  assert.ok(csv.includes("\"'  =样本\""));
  assert.deepEqual(importBackup(csv, 'csv'), state);
  assert.deepEqual(importBackup(JSON.stringify(state), 'json'), state);
  assert.deepEqual(importBackup(exportCsv(emptyState()), 'csv'), emptyState());
  assert.deepEqual(importBackup(csv.trimEnd(), 'csv'), state);
});

test('拒绝重复主键、无效日期、孤立打卡和破损 CSV', () => {
  const state = initialState('2026-01-01');
  state.checks = [{date:'2026-01-03', id:'missing'}];
  assert.throws(() => importBackup(JSON.stringify(state), 'json'), /对应习惯/);
  state.checks = [{date:'2026-02-31', id:'water'}];
  assert.throws(() => importBackup(JSON.stringify(state), 'json'), /格式无效/);
  state.checks = [];
  state.habits.push(state.habits[0]);
  assert.throws(() => importBackup(JSON.stringify(state), 'json'), /重复/);
  assert.throws(() => importBackup('"broken', 'csv'), /未闭合/);
});

test('健康导入可重复执行，手动记录覆盖统计中的同日同指标', () => {
  const state = emptyState();
  const date = '2024-01-02';
  const payload = {version:1, source:'shortcuts', records:[{date, metric:'steps', value:500}]};
  const records = importHealth(JSON.stringify(payload));
  upsert(state.health, 'health', records[0]);
  upsert(state.health, 'health', {...records[0], value:700});
  assert.equal(state.health.length, 1);
  upsert(state.health, 'health', {...records[0], value:0, source:'manual'});
  assert.deepEqual(summarize(state, date, date, date).health, {steps:0});
  payload.records[0].value = -1;
  assert.throws(() => importHealth(JSON.stringify(payload)), /无效/);
});
