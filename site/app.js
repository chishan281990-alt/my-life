import {
  categories, metrics, units, weekdays, dateKey, parseDay, addDays, mondayIndex,
  periodBounds, dayRange, isDue, summarize, exportCsv, importBackup, importHealth, upsert,
} from './model.js';
import {openStore, changeState} from './storage.js';

const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const content = document.querySelector('#dialog-content');
const notice = document.querySelector('#notice');
const labels = {habit: '✦', health: '↗', study: '▤'};
const monthFormat = new Intl.DateTimeFormat('zh-CN', {year: 'numeric', month: 'long'});
const dayFormat = new Intl.DateTimeFormat('zh-CN', {month: 'long', day: 'numeric', weekday: 'long'});
const numberFormat = new Intl.NumberFormat('zh-CN');
let today = dateKey();
let selected = today;
let month = today;
let statsDate = today;
let period = 'week';
let tab = 'today';
let state;
let db;
let busy = false;
let readyOffline = Boolean(navigator.serviceWorker?.controller);
let offlineError = false;
let noticeTimer;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[character]);
const percent = (done, total) => total ? Math.min(100, Math.round(100 * done / total)) : 0;
const option = (value, current, label) => `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;
const action = (name, label, className = 'text-button', attributes = '') =>
  `<button type="button" class="${className}" data-action="${name}" ${attributes}>${label}</button>`;
const formatDay = day => dayFormat.format(parseDay(day));
const section = (label, button = '') => `<div class="section-head"><h2>${label}</h2>${button}</div>`;
const empty = message => `<p class="empty">${message}</p>`;

function announce(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  noticeTimer = setTimeout(() => { notice.textContent = ''; }, 4000);
}

function refreshDate() {
  const now = dateKey();
  if (now === today) return;
  if (selected === today) selected = now;
  if (month === today) month = now;
  if (statsDate === today) statsDate = now;
  today = now;
  render();
}

function moveMonth(day, offset) {
  const date = parseDay(day);
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  return dateKey(date);
}

function habitRows(day) {
  const checked = new Set(state.checks.filter(item => item.date === day).map(item => item.id));
  const habits = state.habits.filter(habit => isDue(habit, day) || checked.has(habit.id));
  return habits.length ? habits.map(habit => {
    const completed = checked.has(habit.id);
    return `<div class="record-row">
      <span class="tile ${habit.category}" aria-hidden="true">${labels[habit.category]}</span>
      <div class="row-copy"><strong>${escapeHtml(habit.name)}</strong><small>${categories[habit.category]}</small></div>
      ${action('toggle', completed ? '✓' : '', `check ${completed ? 'complete' : ''}`,
        `data-id="${habit.id}" aria-pressed="${completed}" aria-label="${escapeHtml(habit.name)}打卡"`)}
    </div>`;
  }).join('') : empty('这一天没有安排打卡。');
}

function reflectionCard(day) {
  const item = state.reflections.find(entry => entry.date === day);
  return `${section('每日反思')}
    <button type="button" class="card reflection" data-action="reflection">
      <span class="tile reflection-tile" aria-hidden="true">✎</span>
      <span class="row-copy"><strong>${item ? '查看或编辑反思' : '写下此刻的想法'}</strong>
        <small>${item ? escapeHtml(item.note) : '记录值得记住的一刻'}</small></span>
      <span class="chevron" aria-hidden="true">›</span>
    </button>`;
}

function healthCard(day) {
  const records = state.health.filter(item => item.date === day);
  return `${section('运动健康', action('health', '记录'))}
    <div class="card metrics">${Object.entries(metrics).map(([key, label]) => {
      const item = records.find(entry => entry.metric === key && entry.source === 'manual')
        || records.find(entry => entry.metric === key);
      return `<div><small>${label}</small><strong>${item ? numberFormat.format(item.value) : '—'}</strong><small>${units[key]}</small></div>`;
    }).join('')}</div>`;
}

function todayPage() {
  const checks = new Set(state.checks.filter(item => item.date === selected).map(item => item.id));
  const scheduled = state.habits.filter(item => isDue(item, selected));
  const done = scheduled.filter(item => checks.has(item.id)).length;
  const value = percent(done, scheduled.length);
  const [weekStart, weekEnd] = periodBounds(selected, 'week');
  return `
    <div class="page-heading"><p class="eyebrow">${formatDay(selected)}</p>
    <div class="heading-row"><h1>${selected === today ? '今天' : '每日记录'}</h1>
    ${selected === today ? action('new-habit', '<span aria-hidden="true">＋</span> 新建习惯', 'pill')
      : action('jump-today', '回到今天', 'pill')}</div></div>
    <div class="week-strip" aria-label="本周日期">${dayRange(weekStart, weekEnd).map((day, index) =>
      `<button type="button" data-action="select-day" data-day="${day}" class="week-day" aria-label="${formatDay(day)}"
        aria-pressed="${day === selected}" ${day > today ? 'disabled' : ''}>
        <small>周${weekdays[index]}</small><strong>${Number(day.slice(-2))}</strong>
      </button>`).join('')}</div>
    <div class="hero">
      <div><p>打卡进度</p><div class="hero-count"><strong>${done}</strong><span> / ${scheduled.length}</span></div>
      <small>${scheduled.length === 0 ? '当天没有计划' : value === 100 ? '当天计划已全部完成' : '已完成的计划'}</small></div>
      <div class="ring" style="--progress:${value}%" aria-label="完成率 ${value}%"><span><b>${value}<small>%</small></b></span></div>
    </div>
    ${section('每日打卡', action('manage', '管理习惯'))}
    <div class="card">${habitRows(selected)}</div>
    ${reflectionCard(selected)}${healthCard(selected)}`;
}

function calendarPage() {
  const [start, end] = periodBounds(month, 'month');
  const entries = new Set([...state.checks, ...state.reflections, ...state.health].map(item => item.date));
  return `<div class="page-heading"><h1>日历</h1></div>
    <div class="card calendar-card">
      <div class="heading-row calendar-heading">${action('month-prev', '‹', 'icon-button', 'aria-label="上个月"')}
        <h2>${monthFormat.format(parseDay(month))}</h2>
        ${action('month-next', '›', 'icon-button', 'aria-label="下个月"')}</div>
      <div class="calendar-grid">
        ${weekdays.map(day => `<span class="calendar-label">${day}</span>`).join('')}
        ${'<span></span>'.repeat(mondayIndex(start))}
        ${dayRange(start, end).map(day => `<button type="button" data-action="select-day" data-day="${day}"
          aria-label="${formatDay(day)}${entries.has(day) ? '，有记录' : ''}" aria-pressed="${selected === day}"
          class="calendar-day ${entries.has(day) ? 'has-record' : ''}" ${day > today ? 'disabled' : ''}>${Number(day.slice(-2))}</button>`).join('')}
      </div>
    </div>
    ${section(formatDay(selected), action('open-day', '打开每日记录'))}
    <div class="card">${habitRows(selected)}</div>
    ${reflectionCard(selected)}${healthCard(selected)}`;
}

function goalsPage() {
  return `<div class="page-heading heading-row"><h1>目标</h1>${action('new-goal', '＋ 新建目标', 'pill')}</div>
    ${state.goals.length ? `<div class="goal-list">${[...state.goals].sort((a, b) => a.date.localeCompare(b.date)).map(goal => {
      const complete = goal.value >= goal.target;
      const status = complete ? '已完成' : goal.date < today ? '已到期' : '进行中';
      return `<article class="card goal-card">
        <div class="heading-row"><span class="goal-status ${complete ? 'finished' : ''}">${status}</span>
        ${action('edit-goal', '编辑', 'text-button', `data-id="${goal.id}"`)}</div>
        <h2>${escapeHtml(goal.name)}</h2><p class="muted">截止 ${goal.date}</p>
        <progress max="${goal.target}" value="${Math.min(goal.value, goal.target)}" aria-label="目标进度"></progress>
        <div class="heading-row"><strong>${numberFormat.format(goal.value)} / ${numberFormat.format(goal.target)}
        ${escapeHtml(goal.unit)}</strong>${action('goal-progress', '更新进度', 'pill', `data-id="${goal.id}"`)}</div>
      </article>`;
    }).join('')}</div>` : `<div class="card">${empty('设定第一个目标，并随时记录进度。')}</div>`}`;
}

function statsPage() {
  const [start, end] = periodBounds(statsDate, period);
  const summary = summarize(state, start, end, today);
  const groups = new Map();
  for (const day of dayRange(start, end)) {
    const label = period === 'year' ? Number(day.slice(5, 7)) + '月'
      : period === 'month' ? (Math.floor((Number(day.slice(-2)) - 1) / 7) * 7 + 1) + '日'
      : weekdays[mondayIndex(day)];
    if (!groups.has(label)) groups.set(label, {total: 0, done: 0});
  }
  for (const day of summary.byDay) {
    const label = period === 'year' ? Number(day.date.slice(5, 7)) + '月'
      : period === 'month' ? (Math.floor((Number(day.date.slice(-2)) - 1) / 7) * 7 + 1) + '日'
      : weekdays[mondayIndex(day.date)];
    const group = groups.get(label);
    group.total += day.total;
    group.done += day.done;
  }
  return `<div class="page-heading"><h1>统计</h1></div>
    <div class="segmented" aria-label="统计周期">${Object.entries({week:'周',month:'月',year:'年'}).map(([key,label]) =>
      action('period', label, '', `data-period="${key}" aria-pressed="${key === period}"`)).join('')}</div>
    <div class="heading-row period-row">${action('stats-prev','‹','icon-button','aria-label="上一周期"')}
      <span>${start} 至 ${end}</span>
      ${action('stats-next','›','icon-button',`aria-label="下一周期" ${end >= today ? 'disabled' : ''}`)}</div>
    <div class="card metrics stats-metrics"><div><small>计划完成率</small><strong>${summary.total ? percent(summary.done, summary.total) + '%' : '—'}</strong></div>
      <div><small>完成打卡</small><strong>${summary.done}<small> / ${summary.total}</small></strong></div>
      <div><small>反思天数</small><strong>${summary.reflections}</strong></div></div>
    ${section('打卡趋势')}
    <div class="card chart" aria-label="各时段的计划完成率">${[...groups].map(([label, {done,total}]) => {
      const value = percent(done,total);
      return `<div class="chart-col" role="img" aria-label="${label}，${total ? '完成 ' + done + ' 项，共 ' + total + ' 项' : '无计划'}">
        <div class="chart-track"><div style="--bar:${value}%"></div></div><small aria-hidden="true">${label}</small>
      </div>`;
    }).join('')}</div>
    ${section('按类别')}
    <div class="card">${Object.entries(summary.byCategory).map(([key, value]) => `<div class="record-row">
      <span class="tile ${key}" aria-hidden="true">${labels[key]}</span><div class="row-copy"><strong>${categories[key]}</strong></div>
      <span class="muted">${value.done} / ${value.total}</span></div>`).join('')}</div>
    ${section('健康汇总')}
    <div class="card metrics">${Object.entries(metrics).map(([key,label]) => `<div><small>${label}</small>
      <strong>${summary.health[key] === undefined ? '—' : numberFormat.format(summary.health[key])}</strong><small>${units[key]}</small></div>`).join('')}</div>`;
}

function render() {
  if (!state) return;
  main.innerHTML = ({today: todayPage, calendar: calendarPage, goals: goalsPage, stats: statsPage})[tab]();
  for (const button of document.querySelectorAll('[data-tab]')) {
    if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function showTab(name) {
  tab = name;
  render();
  window.scrollTo(0, 0);
}

function openDialog(title, html) {
  content.innerHTML = `<div class="heading-row sheet-head"><h2 id="dialog-title">${title}</h2>
  ${action('close','×','icon-button','aria-label="关闭"')}</div>${html}`;
  if (!dialog.open) dialog.showModal();
  else content.querySelector('input:not([type="hidden"]), textarea, button').focus();
}

function form(name, fields, label = '保存') {
  return `<form data-form="${name}">${fields}<p class="form-error" role="alert"></p>
    <button type="submit" class="primary">${label}</button></form>`;
}

function manage() {
  const active = state.habits.filter(item => !item.archived);
  const archived = state.habits.filter(item => item.archived).length;
  openDialog('管理习惯', `<div class="card manage-list">${active.length ? active.map(item =>
    `<div class="record-row"><span class="tile ${item.category}" aria-hidden="true">${labels[item.category]}</span>
     <div class="row-copy"><strong>${escapeHtml(item.name)}</strong><small>${categories[item.category]}</small></div>
     ${action('edit-habit', '编辑', 'text-button', `data-id="${item.id}"`)}</div>`).join('') : empty('暂无启用的习惯。')}</div>
     ${archived ? `<p class="muted">已归档 ${archived} 项，历史记录仍可查看。</p>` : ''}
     ${action('new-habit', '＋ 新建习惯', 'primary')}`);
}

function habitEditor(habit) {
  const allDays = [0,1,2,3,4,5,6];
  const scheduled = habit?.cycles.at(-1).days ?? allDays;
  openDialog(habit ? '编辑习惯' : '新建习惯', form('habit', `
    <input type="hidden" name="id" value="${habit?.id ?? ''}">
    <label>名称<input name="name" maxlength="60" required value="${escapeHtml(habit?.name)}" placeholder="例如 散步 20 分钟"></label>
    <label><span id="habit-category-label">类别</span><select name="category" aria-labelledby="habit-category-label">${Object.entries(categories).map(([key,label]) => option(key, habit?.category, label)).join('')}</select></label>
    <fieldset><legend>每周打卡日</legend><div class="week-picker">${allDays.map(index =>
      `<label><input type="checkbox" name="days" value="${index}" ${scheduled.includes(index) ? 'checked' : ''}>
      <span>周${weekdays[index]}</span></label>`).join('')}</div></fieldset>
    ${habit ? '<p class="muted">周期调整从今天开始生效。</p>' : ''}
  `) + (habit ? action('archive', '归档习惯', 'danger', `data-id="${habit.id}"`) : ''));
}

function goalEditor(goal, progressOnly = false) {
  openDialog(progressOnly ? '更新目标进度' : goal ? '编辑目标' : '新建目标',
    form(progressOnly ? 'goal-progress' : 'goal', `<input type="hidden" name="id" value="${goal?.id ?? ''}">
    ${progressOnly ? `<p class="muted">${escapeHtml(goal.name)} · 目标 ${goal.target} ${escapeHtml(goal.unit)}</p>` : `
    <label>目标名称<input name="name" required maxlength="60" value="${escapeHtml(goal?.name)}" placeholder="例如 阅读 12 本书"></label>
    <label>截止日期<input name="date" required type="date" min="1900-01-01" max="9999-12-31" value="${goal?.date ?? today}"></label>
    <div class="form-columns"><label>目标数值<input name="target" required type="number" min="0.01" max="100000000" step="any" value="${goal?.target ?? ''}"></label>
    <label>单位<input name="unit" required maxlength="16" value="${escapeHtml(goal?.unit)}" placeholder="本、公里等"></label></div>`}
    <label>当前进度<input name="value" required type="number" min="0" max="100000000" step="any" value="${goal?.value ?? 0}"></label>`)
    + (goal && !progressOnly ? action('delete-goal', '删除目标', 'danger', `data-id="${goal.id}"`) : ''));
}

function settings() {
  const offline = readyOffline ? '离线可用' : offlineError ? '离线准备失败，请联网后重新打开' : '正在准备离线资源';
  openDialog('设置', `<p class="muted">${offline} · 数据仅保存在当前设备与应用地址下。</p>
    <h3>备份与恢复</h3><div class="button-grid">
      ${action('export-json','导出 JSON','pill')}${action('export-csv','导出 CSV','pill')}
    </div>
    ${form('import', `<label>选择 My life 备份<input name="file" type="file" accept=".json,.csv" required></label>
    <p class="muted">恢复将替换当前记录，请先保存现有备份。</p>`, '检查备份')}
    <h3>快捷指令健康数据</h3>
    ${form('health-import', `<label>选择快捷指令导出的 JSON<input name="file" type="file" accept=".json,application/json" required></label>
    <p class="muted">支持步数、运动分钟、睡眠分钟。重复导入会更新同一天的同一指标，手动记录优先显示。</p>`, '导入健康数据')}`);
}

function backupDownload(format) {
  const value = format === 'json' ? JSON.stringify(state, null, 2) : exportCsv(state);
  const file = new Blob([value], {type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `my-life-${dateKey()}.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  announce('已生成备份');
}

function confirmChange(title, message, label, operation) {
  openDialog(title, form('confirm', `<p>${message}</p>`, label));
  content.querySelector('form').operation = operation;
}

async function write(mutation, message) {
  state = await changeState(db, mutation);
  if (dialog.open) dialog.close();
  render();
  announce(message);
}

const actions = {
  close: () => dialog.close(),
  'jump-today': () => { selected = today; render(); },
  'select-day': button => { selected = button.dataset.day; render(); },
  'open-day': () => showTab('today'),
  'month-prev': () => { month = moveMonth(month, -1); render(); },
  'month-next': () => { month = moveMonth(month, 1); render(); },
  period: button => { period = button.dataset.period; render(); },
  'stats-prev': () => { statsDate = addDays(periodBounds(statsDate, period)[0], -1); render(); },
  'stats-next': () => { statsDate = addDays(periodBounds(statsDate, period)[1], 1); render(); },
  manage,
  'new-habit': () => habitEditor(),
  'edit-habit': button => habitEditor(state.habits.find(item => item.id === button.dataset.id)),
  archive: button => confirmChange('归档习惯', '归档后将从当天的计划中移除，已有记录会保留。', '确认归档',
    () => write(current => {
      const habit = current.habits.find(item => item.id === button.dataset.id);
      if (habit) habit.archived = today < habit.start ? habit.start : today;
    }, '已归档')),
  toggle: async button => {
    const day = selected;
    const id = button.dataset.id;
    await write(current => {
      const index = current.checks.findIndex(item => item.id === id && item.date === day);
      if (index >= 0) current.checks.splice(index, 1);
      else if (current.habits.some(item => item.id === id && isDue(item, day))) current.checks.push({id, date: day});
    }, button.getAttribute('aria-pressed') === 'true' ? '已撤销打卡' : '已打卡');
    main.querySelector(`[data-action="toggle"][data-id="${id}"]`)?.focus({preventScroll: true});
  },
  reflection: () => {
    const current = state.reflections.find(item => item.date === selected);
    openDialog('每日反思', form('reflection', `<input type="hidden" name="date" value="${selected}">
      <label>${formatDay(selected)}<textarea name="note" maxlength="5000" rows="6"
      placeholder="今天发生了什么？">${escapeHtml(current?.note)}</textarea></label>
      ${current ? '<p class="muted">清空内容并保存可移除反思。</p>' : ''}`));
  },
  health: () => {
    const records = state.health.filter(item => item.date === selected && item.source === 'manual');
    openDialog('记录健康数据', form('health', `<input type="hidden" name="date" value="${selected}">
      ${Object.entries(metrics).map(([key,label]) => `<label>${label}（${units[key]}）
        <input type="number" min="0" max="${key === 'steps' ? 1000000 : 1440}" name="${key}" inputmode="numeric"
        value="${records.find(item => item.metric === key)?.value ?? ''}"></label>`).join('')}
      <p class="muted">${formatDay(selected)} · 清空可移除手动记录。</p>`));
  },
  'new-goal': () => goalEditor(),
  'edit-goal': button => goalEditor(state.goals.find(item => item.id === button.dataset.id)),
  'goal-progress': button => goalEditor(state.goals.find(item => item.id === button.dataset.id), true),
  'delete-goal': button => confirmChange('删除目标', '这个目标及其当前进度将被删除。', '确认删除',
    () => write(current => { current.goals = current.goals.filter(item => item.id !== button.dataset.id); }, '已删除目标')),
  'export-json': () => backupDownload('json'),
  'export-csv': () => backupDownload('csv'),
};

async function readFile(file) {
  if (!file || file.size === 0 || file.size > 20 * 1024 * 1024) throw new Error('请选择 20 MB 以内的非空文件。');
  return file.text();
}

const submissions = {
  habit: data => {
    const days = data.getAll('days').map(Number);
    if (!days.length) throw new Error('请至少选择一天。');
    const id = data.get('id');
    return write(current => {
      const existing = current.habits.find(item => item.id === id && !item.archived);
      const name = data.get('name').trim();
      const category = data.get('category');
      if (!name) throw new Error('请输入习惯名称。');
      if (!id) {
        current.habits.push({id: crypto.randomUUID(), name, category, start: today, archived: '', cycles: [{from: today, days}]});
      } else {
        if (!existing) throw new Error('习惯已归档或移除。');
        Object.assign(existing, {name, category});
        const last = existing.cycles.at(-1);
        if (last.days.join() !== days.join()) {
          const from = today < existing.start ? existing.start : today;
          existing.cycles = existing.cycles.filter(cycle => cycle.from < from);
          existing.cycles.push({from, days});
        }
      }
    }, '已保存习惯');
  },
  goal: data => write(current => {
    const id = data.get('id') || crypto.randomUUID();
    const name = data.get('name').trim();
    const unit = data.get('unit').trim();
    if (!name || !unit) throw new Error('请输入目标名称和单位。');
    if (data.get('id') && !current.goals.some(item => item.id === id)) throw new Error('目标已移除。');
    upsert(current.goals, 'goals', {id, name, date: data.get('date'), target: Number(data.get('target')),
      value: Number(data.get('value')), unit});
  }, '已保存目标'),
  'goal-progress': data => write(current => {
    const goal = current.goals.find(item => item.id === data.get('id'));
    if (!goal) throw new Error('目标已移除。');
    goal.value = Number(data.get('value'));
  }, '已更新进度'),
  reflection: data => write(current => {
    const date = data.get('date');
    const note = data.get('note').trim();
    if (note) upsert(current.reflections, 'reflections', {date, note});
    else current.reflections = current.reflections.filter(item => item.date !== date);
  }, '已更新反思'),
  health: data => write(current => {
    const date = data.get('date');
    current.health = current.health.filter(item => item.date !== date || item.source !== 'manual');
    for (const metric of Object.keys(metrics)) {
      if (data.get(metric) !== '') current.health.push({date, metric, value: Number(data.get(metric)), source: 'manual'});
    }
  }, '已更新健康记录'),
  import: async data => {
    const file = data.get('file');
    const text = await readFile(file);
    let backup;
    try { backup = importBackup(text, file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json'); }
    catch (error) { throw new Error(error instanceof SyntaxError ? '备份文件无法解析。' : error.message); }
    const count = Object.values(backup).filter(Array.isArray).reduce((sum, list) => sum + list.length, 0);
    confirmChange('恢复备份', `已验证 ${count} 条记录。恢复将替换当前设备中的全部应用数据。`, '确认恢复',
      () => write(() => backup, '已恢复备份'));
  },
  'health-import': async data => {
    let records;
    try { records = importHealth(await readFile(data.get('file'))); }
    catch (error) { throw new Error(error instanceof SyntaxError ? '健康数据 JSON 无法解析。' : error.message); }
    await write(current => {
      for (const item of records) upsert(current.health, 'health', item);
    }, `已处理 ${records.length} 条健康记录`);
  },
  confirm: (_, formElement) => formElement.operation(),
};

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || !state || busy) return;
  if (button.id === 'settings') { settings(); return; }
  if (button.dataset.tab) {
    if (button.dataset.tab === 'today' && tab !== 'today') selected = today;
    if (button.dataset.tab === 'calendar' && tab !== 'calendar') month = selected;
    showTab(button.dataset.tab);
    return;
  }
  const handler = actions[button.dataset.action];
  if (!handler) return;
  busy = true;
  try {
    await handler(button);
    if (!button.isConnected && button.dataset.action !== 'toggle' && !dialog.open) {
      const selector = button.dataset.day ? `[data-day="${button.dataset.day}"]` : `[data-action="${button.dataset.action}"]`;
      main.querySelector(selector)?.focus({preventScroll: true});
    }
  } catch (error) { announce(error.message || '操作失败，请重试。'); }
  finally { busy = false; }
});

dialog.addEventListener('submit', async event => {
  event.preventDefault();
  const element = event.target;
  if (busy) return;
  busy = true;
  const button = element.querySelector('[type="submit"]');
  const errorLine = element.querySelector('.form-error');
  button.disabled = true;
  errorLine.textContent = '';
  try { await submissions[element.dataset.form](new FormData(element), element); }
  catch (error) { errorLine.textContent = error.message || '操作失败，请重试。'; }
  finally { busy = false; button.disabled = false; }
});
dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });

document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !db || !state || busy || dialog.open) return;
  refreshDate();
  try {
    const latest = await changeState(db);
    if (!busy && !dialog.open) {
      state = latest;
      render();
    }
  } catch { announce('读取本机记录失败，请重新打开应用。'); }
});
setInterval(() => { if (!busy && !dialog.open) refreshDate(); }, 30000);
try {
  db = await openStore();
  state = await changeState(db);
  render();
} catch {
  main.innerHTML = '<div class="card"><p class="empty">无法打开本机数据库。请确认浏览器允许存储，然后重新打开应用。</p></div>';
}
main.setAttribute('aria-busy', 'false');

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready)
    .then(() => { readyOffline = true; })
    .catch(() => { offlineError = true; });
} else {
  offlineError = true;
}
