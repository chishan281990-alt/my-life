export const categories = {habit: '生活习惯', health: '运动健康', study: '阅读学习'};
export const metrics = {steps: '步行步数', workoutMinutes: '运动时长', sleepMinutes: '睡眠时长'};
export const units = {steps: '步', workoutMinutes: '分钟', sleepMinutes: '分钟'};
export const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;

export function dateKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}
export function parseDay(key) {
  return new Date(key + 'T12:00:00');
}
export function addDays(key, offset) {
  const date = parseDay(key);
  date.setDate(date.getDate() + offset);
  return dateKey(date);
}
export function mondayIndex(key) {
  return (parseDay(key).getDay() + 6) % 7;
}
export function periodBounds(key, period) {
  const date = parseDay(key);
  const year = date.getFullYear();
  const month = date.getMonth();
  if (period === 'year') return [`${year}-01-01`, `${year}-12-31`];
  if (period === 'month') return [dateKey(new Date(year, month, 1)), dateKey(new Date(year, month + 1, 0))];
  return [addDays(key, -mondayIndex(key)), addDays(key, 6 - mondayIndex(key))];
}
export function dayRange(start, end) {
  const result = [];
  for (let day = start; day <= end; day = addDays(day, 1)) result.push(day);
  return result;
}
export function isDue(habit, day) {
  if (day < habit.start || (habit.archived && day >= habit.archived)) return false;
  const cycle = habit.cycles.findLast(revision => revision.from <= day);
  return Boolean(cycle?.days.includes(mondayIndex(day)));
}
export function emptyState() {
  return {version: 1, habits: [], checks: [], goals: [], reflections: [], health: []};
}
export function initialState(day = dateKey()) {
  return {...emptyState(), habits: [
    ['water', '喝一杯水', 'habit'],
    ['move', '动一动', 'health'],
    ['read', '阅读 20 分钟', 'study'],
  ].map(([id, name, category]) => ({
    id, name, category, start: day, archived: '', cycles: [{from: day, days: [0,1,2,3,4,5,6]}],
  }))};
}
export function dayProgress(state, day) {
  const checked = new Set(state.checks.filter(item => item.date === day).map(item => item.id));
  const planned = state.habits.filter(habit => isDue(habit, day));
  return {total: planned.length, done: planned.filter(habit => checked.has(habit.id)).length};
}
export function summarize(state, start, end, today = dateKey()) {
  const days = dayRange(start, end < today ? end : today);
  const checksByDay = new Map();
  for (const check of state.checks) {
    if (check.date < start || check.date > end) continue;
    if (!checksByDay.has(check.date)) checksByDay.set(check.date, new Set());
    checksByDay.get(check.date).add(check.id);
  }
  const byCategory = Object.fromEntries(Object.keys(categories).map(key => [key, {total: 0, done: 0}]));
  const byDay = days.map(date => {
    let total = 0;
    let done = 0;
    for (const habit of state.habits) {
      if (!isDue(habit, date)) continue;
      total++;
      byCategory[habit.category].total++;
      if (checksByDay.get(date)?.has(habit.id)) {
        done++;
        byCategory[habit.category].done++;
      }
    }
    return {date, total, done};
  });
  const health = {};
  const dailyHealth = new Map();
  for (const item of state.health.filter(item => item.date >= start && item.date <= end && item.date <= today)) {
    const key = item.date + ':' + item.metric;
    const previous = dailyHealth.get(key);
    if (!previous || item.source === 'manual') dailyHealth.set(key, item);
  }
  for (const item of dailyHealth.values()) health[item.metric] = (health[item.metric] || 0) + item.value;
  return {
    byDay, byCategory, health,
    total: byDay.reduce((sum, day) => sum + day.total, 0),
    done: byDay.reduce((sum, day) => sum + day.done, 0),
    reflections: state.reflections.filter(item => item.date >= start && item.date <= end && item.date <= today).length,
  };
}

const dateValid = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && value >= '1900-01-01' && value <= '9999-12-31'
  && !Number.isNaN(parseDay(value).getTime()) && dateKey(parseDay(value)) === value;
const idValid = value => typeof value === 'string' && idPattern.test(value);
const str = (value, max, min = 0) => typeof value === 'string' && value.length <= max && value.trim().length >= min;
const num = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const metricLimit = {steps: 1000000, workoutMinutes: 1440, sleepMinutes: 1440};
const validHealth = item => dateValid(item.date) && Object.hasOwn(metrics, item.metric)
  && ['manual', 'shortcuts'].includes(item.source) && Number.isInteger(item.value)
  && num(item.value, 0, metricLimit[item.metric]);

const rows = {
  habits: {fields: ['id','name','category','start','archived','cycles'], key: item => item.id,
    valid: item => idValid(item.id) && str(item.name, 60, 1) && Object.hasOwn(categories, item.category)
      && dateValid(item.start) && (item.archived === '' || dateValid(item.archived) && item.archived >= item.start)
      && Array.isArray(item.cycles) && item.cycles.length && item.cycles[0]?.from === item.start
      && item.cycles.every((cycle, index) => cycle && dateValid(cycle.from)
        && (!index || item.cycles[index - 1].from < cycle.from)
        && Array.isArray(cycle.days) && cycle.days.length && new Set(cycle.days).size === cycle.days.length
        && cycle.days.every(day => Number.isInteger(day) && day >= 0 && day <= 6))},
  checks: {fields: ['id','date'], key: item => item.date + ':' + item.id,
    valid: item => idValid(item.id) && dateValid(item.date)},
  goals: {fields: ['id','name','date','target','value','unit'], key: item => item.id,
    valid: item => idValid(item.id) && str(item.name, 60, 1) && dateValid(item.date)
      && num(item.target, 0.01, 1e8) && num(item.value, 0, 1e8) && str(item.unit, 16, 1)},
  reflections: {fields: ['date','note'], key: item => item.date,
    valid: item => dateValid(item.date) && str(item.note, 5000, 1)},
  health: {fields: ['date','metric','value','source'], key: item => [item.date,item.metric,item.source].join(':'),
    valid: validHealth},
};

export function validateState(raw) {
  if (!raw || raw.version !== 1) throw new Error('备份版本不受支持。');
  const result = emptyState();
  for (const [type, {fields, valid, key}] of Object.entries(rows)) {
    if (!Array.isArray(raw[type]) || raw[type].length > 200000) throw new Error('备份集合缺失或过大。');
    const keys = new Set();
    result[type] = raw[type].map(item => {
      if (!item || !valid(item)) throw new Error(`备份中的 ${type} 记录格式无效。`);
      const identity = key(item);
      if (keys.has(identity)) throw new Error(`备份中的 ${type} 记录重复。`);
      keys.add(identity);
      const copy = Object.fromEntries(fields.map(field => [field, item[field]]));
      if (type === 'habits') copy.cycles = item.cycles.map(({from, days}) => ({from, days: [...days]}));
      return copy;
    });
  }
  const habits = new Map(result.habits.map(item => [item.id, item]));
  if (result.checks.some(item => !habits.has(item.id) || item.date < habits.get(item.id).start)) {
    throw new Error('打卡记录缺少对应习惯，或早于习惯创建日期。');
  }
  return result;
}

export function upsert(list, type, item) {
  const {key} = rows[type];
  const index = list.findIndex(existing => key(existing) === key(item));
  if (index === -1) list.push(item);
  else list[index] = item;
}

const columns = ['type', ...new Set(Object.values(rows).flatMap(row => row.fields))];
const unsafeCell = /^[\s\uFEFF]*['=+@-]|^[\t\r\n]/;
function encodeCell(value) {
  const cell = String(value ?? '');
  const safe = unsafeCell.test(cell) ? "'" + cell : cell;
  return '"' + safe.replaceAll('"', '""') + '"';
}
function decodeCell(value) {
  return value.startsWith("'") && unsafeCell.test(value.slice(1)) ? value.slice(1) : value;
}
export function exportCsv(state) {
  const data = [columns, ['version:1']];
  for (const type of Object.keys(rows)) {
    for (const item of state[type]) {
      data.push(columns.map(column => column === 'type' ? type
        : column === 'cycles' && item.cycles ? JSON.stringify(item.cycles) : item[column]));
    }
  }
  return '\uFEFF' + data.map(row => row.map(encodeCell).join(',')).join('\r\n') + '\r\n';
}

function parseCsv(text) {
  const result = [];
  let row = [];
  let cell = '';
  let mode = 'start';
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (mode === 'quoted') {
      if (character === '"' && text[index + 1] === '"') { cell += '"'; index++; }
      else if (character === '"') mode = 'closed';
      else cell += character;
    } else if (character === ',' || character === '\r' || character === '\n') {
      row.push(decodeCell(cell));
      cell = '';
      mode = 'start';
      if (character !== ',') {
        if (character === '\r' && text[index + 1] === '\n') index++;
        result.push(row);
        row = [];
      }
    } else if (character === '"' && mode === 'start') mode = 'quoted';
    else {
      if (mode === 'closed' || character === '"') throw new Error('CSV 引号格式无效。');
      cell += character;
      mode = 'plain';
    }
  }
  if (mode === 'quoted') throw new Error('CSV 引号未闭合。');
  if (mode !== 'start' || row.length) result.push([...row, decodeCell(cell)]);
  return result;
}

export function importBackup(text, format) {
  const content = text.replace(/^\uFEFF/, '');
  if (format === 'json') return validateState(JSON.parse(content));
  const [header, version, ...data] = parseCsv(content);
  if (!header || header.length !== columns.length || new Set(header).size !== columns.length
      || !columns.every(column => header.includes(column)) || version?.[0] !== 'version:1') {
    throw new Error('CSV 备份表头或版本无效。');
  }
  const state = emptyState();
  for (const line of data) {
    if (line.length === 1 && !line[0]) continue;
    const type = line[header.indexOf('type')];
    if (!Object.hasOwn(rows, type) || line.length !== header.length) throw new Error('CSV 记录格式无效。');
    state[type].push(Object.fromEntries(rows[type].fields.map(field => {
      const value = line[header.indexOf(field)];
      if (field === 'cycles') return [field, JSON.parse(value)];
      if (field === 'target' || field === 'value') return [field, value.trim() ? Number(value) : NaN];
      return [field, value];
    })));
  }
  return validateState(state);
}

export function importHealth(text) {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (data?.version !== 1 || data.source !== 'shortcuts' || !Array.isArray(data.records)
      || !data.records.length || data.records.length > 10000) {
    throw new Error('请选择符合 My life 格式的快捷指令 JSON。');
  }
  return data.records.map(record => {
    const item = {date: record?.date, metric: record?.metric, value: record?.value, source: 'shortcuts'};
    if (!validHealth(item) || item.date > dateKey()) throw new Error('健康数据包含无效日期、指标或数值。');
    return item;
  });
}
