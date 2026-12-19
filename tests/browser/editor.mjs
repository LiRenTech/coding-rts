import assert from 'node:assert/strict'
import { controls, sidebarControls, camera } from './setup.mjs'

export async function editor(page) {
  const { click, title, field, choose, snap, join, drag, completed, waitForLine } = controls(page)
  const { setSidebar } = await sidebarControls(page)
  await click('AI 观战')
  await title('增加玩家')
  await title('减少玩家')
  await click('分队')

  await join(3, 'A')
  await join(4, 'B')
  await join(2, 'A')
  await join(4, 'A')
  assert.equal(await page.locator('.team-status span').innerText(), '至少需要两支队伍')
  await click('完成')
  assert.equal(await page.getByText('开始观战').isDisabled(), true)
  await click('分队')
  await join(2, 'B')
  await join(4, 'B')
  await click('完成')
  await field('P1 控制方式').click()
  assert.deepEqual(await page.getByRole('option').allTextContents(), [
    '简单 AI',
    '中等 AI',
    '强力 AI',
    '自编 AI',
  ])
  await page.getByRole('option', { name: '强力 AI' }).click()
  assert.equal(await field('P1 控制方式').innerText(), '强力 AI')
  await title('编辑 P1 的强力 AI 脚本')
  const source = field('脚本来源')
  assert.equal(await source.innerText(), '强力 AI')
  const script = page.locator('.cm-content')
  assert.match(await script.innerText(), /assessDefense: true/)
  await choose('脚本来源', '简单 AI')
  assert.match(await script.innerText(), /const interval = 3/)
  await choose('脚本来源', '中等 AI')
  assert.match(await script.innerText(), /assessDefense: false/)
  await page.getByRole('dialog').getByTitle('关闭').click()
  await choose('P1 控制方式', '自编 AI')
  await page.waitForSelector('.cm-content')
  const player = field('脚本玩家')
  await player.click()
  await player.press('Escape')
  assert.ok(await page.getByRole('dialog').isVisible())
  await choose('脚本玩家', 'P2 · B 队')
  await page.getByText('P2 · AI 脚本', { exact: true }).waitFor()
  await page.getByRole('dialog').getByTitle('关闭').click()
  await click('编写 AI 脚本')
  await page.waitForSelector('.cm-content')
  assert.equal(await source.innerText(), '强力 AI')
  await snap('editor')
  // The standalone manual must work on the Pages subpath without losing the open draft.
  await page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin })
  await script.click()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.insertText('// private draft\n')
  const [manual] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link', { name: 'API 手册' }).click(),
  ])
  assert.equal(manual.url(), new URL('./api.html', page.url()).href)
  await manual.getByRole('heading', { name: 'AI 脚本 API 手册' }).waitFor()
  const starter = manual.locator('#start .snippet')
  await starter.getByRole('button', { name: '复制代码' }).click()
  await manual.getByText('已复制').waitFor()
  assert.equal(
    await manual.evaluate(() => navigator.clipboard.readText()),
    await starter.locator('code').textContent(),
  )
  await manual.getByRole('link', { name: /地图与建造/ }).click()
  for (const d of [16, 8, 24]) {
    await manual.getByRole('button', { name: d + ' 格', exact: true }).click()
    assert.ok((await manual.locator('output').innerText()).endsWith(String(d > 16)))
  }
  const mineCode = await manual.locator('#map .snippet code').textContent()
  await manual.setViewportSize({ width: 360, height: 740 })
  await manual.getByLabel('跳转到章节').selectOption('catalog')
  assert.equal(await manual.locator('#catalog tbody tr').count(), 24)
  for (const name of ['防空坦克', '远程火炮', '轰炸机', '拦截机', '驱逐舰']) {
    assert.equal(await manual.locator('#catalog tbody th').filter({ hasText: name }).count(), 1)
  }
  assert.match(
    await manual.locator('#catalog tr').filter({ hasText: '维修塔楼' }).innerText(),
    /repairTower.*3×3.*半径 9 格/s,
  )
  assert.match(await manual.locator('#catalog tbody tr').nth(1).innerText(), /12 秒.*每秒 \+6 金币/)
  assert.match(
    await manual.locator('#catalog tbody tr').first().innerText(),
    /不可建造.*金币.*自动狙击.*射程 16 格/,
  )
  assert.ok(await manual.evaluate(() => document.body.scrollWidth <= innerWidth))
  await manual.close()
  await page.bringToFront()
  await click('获取 AI 提示词')
  const prompt = page.getByRole('dialog', { name: '获取 AI 提示词' })
  const preview = prompt.getByLabel('完整提示词', { exact: false })
  assert.match(await preview.inputValue(), /function onTick\(state\)/)
  await prompt.getByLabel('战术要求', { exact: false }).fill('先造两座金矿')
  await click('复制提示词')
  await prompt.getByText('已复制', { exact: true }).waitFor()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  assert.equal(copied, await preview.inputValue())
  assert.match(copied, /先造两座金矿/)
  assert.match(copied, /buildRemaining/)
  assert.doesNotMatch(copied, /private draft|assessDefense/)
  await page.keyboard.press('Escape')
  await prompt.waitFor({ state: 'detached' })
  assert.match(await script.innerText(), /private draft/)
  await click('获取 AI 提示词')
  // If both copy methods fail, the user can still copy the selected prompt.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    document.execCommand = () => false
  })
  await click('复制提示词')
  await prompt.getByText('已全选，请手动复制').waitFor()
  assert.ok(
    await preview.evaluate((el) => el.selectionStart === 0 && el.selectionEnd === el.value.length),
  )
  await page.evaluate(() => {
    delete navigator.clipboard
    delete document.execCommand
  })
  // The failure is deliberately delayed so a syntax-only or single-tick check cannot pass.
  const settingsBeforeTrial = await page.evaluate(() => localStorage.getItem('coding-rts.settings.v1'))
  await click('返回并全选代码')
  await page.waitForFunction(() => document.activeElement.matches('.cm-content'))
  await page.keyboard.insertText(
    'function onTick(state) {\n  if (state.time === 3) missingFunction()\n  return []\n}',
  )
  await click('测试运行')
  const trial = page.locator('.test-result')
  await trial.getByText('测试未通过').waitFor()
  const report = await trial.locator('pre').textContent()
  assert.match(report, /第 3 秒.*第 2 行\nReferenceError:.*missingFunction/)
  await click('复制报错')
  await trial.getByText('已复制').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), report)
  await click('定位第 2 行')
  await page.keyboard.press('ControlOrMeta+c')
  assert.equal(
    (await page.evaluate(() => navigator.clipboard.readText())).trim(),
    'if (state.time === 3) missingFunction()',
  )
  await page.keyboard.insertText('  // fixed')
  await trial.waitFor({ state: 'detached' })
  await click('获取 AI 提示词')
  await page.evaluate(
    (code) => navigator.clipboard.writeText('```javascript\n' + code + '\n```'),
    mineCode,
  )
  await click('返回并全选代码')
  await page.waitForFunction(() => document.activeElement.matches('.cm-content'))
  await page.keyboard.press('ControlOrMeta+v')
  await page.waitForFunction(() =>
    document.querySelector('.cm-content').innerText.includes('const mines ='),
  )
  await click('测试运行')
  await trial.getByText('测试通过').waitFor()
  assert.match(await trial.innerText(), /onTick 10 次，提交 1 条指令/)
  assert.equal(
    await page.evaluate(() => localStorage.getItem('coding-rts.settings.v1')),
    settingsBeforeTrial,
  )
  await click('保存并使用')
  assert.equal(await field('P1 控制方式').innerText(), '自编 AI')
  // CodeMirror renders blank lines with extra DOM line breaks. Check the saved source itself.
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem('coding-rts.settings.v1')).slots[0].code),
    mineCode,
  )
  await click('编写 AI 脚本')
  await choose('脚本来源', '强力 AI')
  // Postpone the strong opening's first mine so the first two factory runs finish by 10s.
  await script.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('plan.mineTimes = [80] // edited opening')
  await choose('脚本来源', '简单 AI')
  await choose('脚本来源', '强力 AI')
  await click('保存并使用')
  assert.equal(await field('P1 控制方式').innerText(), '自编 AI')
  assert.equal(await field('P2 控制方式').innerText(), '中等 AI')

  const manualCount = (await completed()).length
  await click('开始观战')
  await click('8×')
  await setSidebar(false)
  await page.waitForFunction(
    (offset) =>
      window.played
        .filter((sound) => sound.completion)
        .slice(offset)
        .some((sound) => sound.completion === 'construction'),
    manualCount,
  )
  await setSidebar(true)
  const { overview } = await camera(page)
  await snap('watch')
  await page.waitForFunction(() =>
    window.simulation.entities.some(
      (e) => e.p !== 0 && ['move', 'attack'].includes(window.simulation.goals[e.id]?.type),
    ),
  )
  await title('暂停')
  assert.equal(
    await page.evaluate(
      () => window.simulation.entities.filter((e) => e.p === 0 && e.kind === 'mine').length,
    ),
    1,
  )
  const other = await page.evaluate(() =>
    window.simulation.entities.find(
      (e) => e.p !== 0 && ['move', 'attack'].includes(window.simulation.goals[e.id]?.type),
    ),
  )
  await page.mouse.click(...overview(other))
  await waitForLine(await page.evaluate((id) => window.simulation.goals[id].type, other.id))
  const watched = await page.evaluate(() => window.orders.length)
  await page.mouse.click(...overview({ x: 80, y: 80 }), { button: 'right' })
  assert.equal(await page.evaluate(() => window.orders.length), watched)
  await drag('left', overview({ x: 14, y: 15 }), overview({ x: 210, y: 152 }))
  assert.match(await page.locator('.selection').innerText(), /已选中/)
  await snap('watch-goals')
  const observed = (await completed()).slice(manualCount)
  assert.ok(observed.includes('construction') && observed.includes('ready'))
  const problems = await page.locator('.script-error').allInnerTexts()
  assert.deepEqual(problems, [])
  assert.ok(
    Number(await page.locator('button.score-row').first().locator('span').nth(2).innerText()) >= 5,
  )
  await click('返回对局设置')
  await click('返回设置')
}
