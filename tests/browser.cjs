async (page) => {
  const browser = page.context().browser();
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true,
    hasTouch: true, acceptDownloads: true});
  const app = await context.newPage();
  const errors = [];
  const external = [];
  const origin = new URL(page.url()).origin;
  app.on('pageerror', error => errors.push(error.message));
  app.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  context.on('request', request => { if (!request.url().startsWith(origin + '/')) external.push(request.url()); });
  const button = name => app.getByRole('button', {name, exact: true});
  const field = name => app.getByLabel(name, {exact: true});
  const sheet = () => app.getByRole('dialog');
  const assert = (test, message) => { if (!test) throw new Error(message); };
  const visible = locator => locator.waitFor({state:'visible', timeout:5000});
  const checked = value => visible(app.getByRole('button', {name:'喝一杯水打卡', pressed:value}));
  const importFile = (name, mimeType, text, input) => input.setInputFiles({
    name, mimeType, buffer: Buffer.from(text),
  });
  const day = new Date();
  const date = [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
  try {
    await app.goto(page.url());
    await visible(app.getByRole('heading', {name:'今天', exact:true}));
    await app.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {timeout:10000});
    await button('喝一杯水打卡').click();
    await checked(true);
    await app.reload();
    await checked(true);
    await button('喝一杯水打卡').click();
    await checked(false);
    await button('新建习惯').click();
    await field('名称').fill('模拟读书');
    await field('类别').selectOption('study');
    await button('保存').click();
    await visible(button('模拟读书打卡'));
    await button('管理习惯').click();
    await sheet().locator('.record-row').filter({hasText:'模拟读书'}).getByRole('button', {name:'编辑'}).click();
    await field('名称').fill('读书测试');
    await field('周日').uncheck();
    await button('保存').click();
    await visible(app.getByText('已保存习惯', {exact:true}));

    await app.getByRole('button', {name:/写下此刻的想法/}).click();
    await sheet().locator('textarea').fill('合成反思\n仅用于测试');
    await button('保存').click();
    await visible(app.getByText('查看或编辑反思'));

    await button('记录').click();
    await field('步行步数（步）').fill('2345');
    await button('保存').click();
    await visible(app.getByText('2,345', {exact:true}));

    await button('目标').click();
    await app.getByRole('button', {name:/新建目标/}).click();
    await field('目标名称').fill('测试目标');
    await field('目标数值').fill('3');
    await field('单位').fill('本');
    await button('保存').click();
    await button('更新进度').click();
    await field('当前进度').fill('3');
    await button('保存').click();
    await visible(app.getByText('已完成', {exact:true}));

    await button('日历').click();
    await visible(app.getByRole('button', {name:/有记录/}));
    await button('打开每日记录').click();
    await button('统计').click();
    await visible(app.getByText('打卡趋势'));
    await button('月').click();
    await button('年').click();
    await visible(app.getByText('12月', {exact:true}));

    await button('设置').click();
    await visible(sheet().getByText(/离线可用/));
    for (const format of ['JSON','CSV']) {
      const waiting = app.waitForEvent('download');
      await button('导出 ' + format).click();
      const download = await waiting;
      assert(download.suggestedFilename().endsWith('.' + format.toLowerCase()), '备份文件名');
    }
    await importFile('invalid.json', 'application/json', '{"version":2}', field('选择 My life 备份'));
    await button('检查备份').click();
    await visible(sheet().getByText('备份版本不受支持。'));
    await button('关闭').click();

    const data = {version:1, habits:[], checks:[], goals:[], reflections:[{date,note:'已恢复的反思'}], health:[]};
    for (const format of ['csv','json']) {
      await button('设置').click();
      const csv = await app.evaluate(async state => (await import('./model.js')).exportCsv(state), data);
      await importFile('restore.' + format, format === 'csv' ? 'text/csv' : 'application/json',
        format === 'csv' ? csv : JSON.stringify(data), field('选择 My life 备份'));
      await button('检查备份').click();
      await button('确认恢复').click();
      await visible(app.getByText('已恢复备份', {exact:true}));
    }
    await button('设置').click();
    await importFile('shortcuts.json', 'application/json',
      JSON.stringify({version:1,source:'shortcuts',records:[{date,metric:'steps',value:1000}]}),
      field('选择快捷指令导出的 JSON'));
    await button('导入健康数据').click();
    await visible(app.getByText('已处理 1 条健康记录', {exact:true}));

    await button('今日').click();
    await app.emulateMedia({colorScheme:'dark'});
    await app.setViewportSize({width:320,height:700});
    const dark = await app.evaluate(() => [getComputedStyle(document.body).backgroundColor,
      document.documentElement.scrollWidth === innerWidth]);
    assert(dark[0] === 'rgb(21, 19, 29)' && dark[1], '深色模式或 320px 布局');
    await context.setOffline(true);
    await app.reload();
    await visible(app.getByText('已恢复的反思', {exact:true}));
    await visible(app.getByText('1,000', {exact:true}));
    await app.getByRole('button', {name:/查看或编辑反思/}).click();
    await sheet().locator('textarea').fill('断网写入');
    await button('保存').click();
    await visible(app.getByText('断网写入', {exact:true}));
    await app.reload();
    await visible(app.getByText('断网写入', {exact:true}));

    assert(errors.length === 0, '浏览器错误：' + errors.join('; '));
    assert(external.length === 0, '发生外部请求：' + external.join(','));
    return '打卡与撤销、习惯编辑、反思、健康、目标、日历、周月年、JSON/CSV 恢复、离线重启和写入、320px 深色模式均通过，未观察到外部请求。';
  } finally {
    await context.close();
  }
}
