// Run against the production output at the same subpath GitHub Pages uses.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { preview } from 'vite'
const server = await preview({
  base: '/coding-rts/',
  preview: { port: 4183, host: '127.0.0.1', strictPort: true },
})
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(r.status() + ' ' + r.url())
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('console', msg.text())
  })
  page.setDefaultTimeout(6500)
  const click = (label) => page.getByText(label, { exact: true }).first().click()
  const title = (label) => page.getByTitle(label, { exact: true }).click()
  const field = (name) => page.getByRole('combobox', { name, exact: true })
  const choose = async (name, option) => {
    await field(name).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  const snap = async (name) => {
    if (process.env.SCREENSHOTS) await page.screenshot({ path: '/tmp/coding-' + name + '.png' })
  }
  await page.addInitScript(() => {
    window.samplesPlayed = 0
    window.samplesDecoded = 0
    window.played = []
    // Sample lengths after the mixer's release tail, independent of playback rate.
    const completions = new Map([
      [870, 'construction'],
      [1000, 'ready'],
    ])
    const createPan = AudioContext.prototype.createStereoPanner
    AudioContext.prototype.createStereoPanner = function () {
      window.lastPanner = createPan.call(this)
      return window.lastPanner
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.duration) {
        window.samplesPlayed++
        window.played.push({
          start: args[0],
          duration: this.buffer.duration,
          completion: completions.get(Math.round(this.buffer.duration * 1000)),
          rate: this.playbackRate.value,
          pan: window.lastPanner?.pan.value,
        })
      }
      return start.apply(this, args)
    }
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = async function (...args) {
      const buffer = await decode.apply(this, args)
      window.samplesDecoded++
      return buffer
    }
  })
  await page.goto(process.env.GAME_URL ?? 'http://127.0.0.1:4183/coding-rts/')
  await page.waitForSelector('.stage canvas')
  await page.waitForTimeout(400)
  await snap('lobby')
  const { x, y, width, height } = await page.locator('.stage').boundingBox()
  const toggle = page.locator('.sidebar-toggle')
  const sidebar = page.locator('#sidebar')
  const setSidebar = async (open, keyboard = false) => {
    assert.equal(await toggle.getAttribute('aria-expanded'), String(!open))
    if (keyboard) await toggle.press('Space')
    else await title(open ? '展开侧栏' : '折叠侧栏')
    await page.waitForFunction(
      (expected) => {
        const stage = document.querySelector('.stage')
        return (
          Math.abs(stage.getBoundingClientRect().width - expected) < 0.1 &&
          [...stage.querySelectorAll('canvas')].every((c) => c.width === Math.round(expected))
        )
      },
      open ? width : page.viewportSize().width,
    )
    await sidebar.waitFor({ state: open ? 'visible' : 'hidden' })
    assert.equal(await toggle.getAttribute('aria-expanded'), String(open))
  }
  assert.ok(await sidebar.isVisible())
  await setSidebar(false)
  await snap('collapsed')
  await setSidebar(true)
  const fit = Math.round((100 * Math.min(width / 224, height / 168)) / 16) + '%'
  const waitForFit = () =>
    page.waitForFunction((z) => document.querySelector('.zoom b').textContent === z, fit)
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.wheel(0, 1200)
  await page.waitForFunction(() => document.querySelector('[title="缩小"]').disabled)
  await page.mouse.move(x + width * 0.2, y + height * 0.25)
  await page.mouse.down()
  await page.mouse.move(x + width * 0.7, y + height * 0.75, { steps: 8 })
  await page.mouse.up()
  await page.waitForFunction(() => {
    const canvas = document.querySelectorAll('.stage canvas')[1]
    const ctx = canvas.getContext('2d')
    const alpha = (offset) =>
      ctx.getImageData(canvas.width / 2 + offset, canvas.height / 2 + 65, 1, 1).data[3]
    return alpha(-4) === 255 && alpha(2) > 0 && alpha(2) < 255 && alpha(48) === 0
  })
  await snap('outer')
  await page.keyboard.press('Home')
  await waitForFit()
  async function changedArea(clip) {
    const frame = await page.screenshot({ clip })
    await page.waitForTimeout(340)
    const next = await page.screenshot({ clip })
    assert.ok(!frame.equals(next), 'animated region must change')
  }
  await click('随机生成')
  await page.locator('button.seed').click()
  await page.locator('.seed-bar input').fill('427681')
  await title('应用种子')
  await click('开始对局')
  await page.waitForTimeout(950)
  await changedArea({ x: 459, y: 84, width: 112, height: 83 })
  await title('暂停')
  await page.waitForTimeout(300)
  await title('操作指南')
  await click('知道了')
  assert.ok(await page.getByTitle('继续', { exact: true }).isVisible())
  await page.keyboard.press('q')
  assert.match(await page.locator('.selection').innerText(), /3/)
  await page.keyboard.press('Escape')
  await page.locator('.selection').waitFor({ state: 'detached' })
  const coords = (u, v) => [x + width / 2 + u * 24, y + height / 2 + v * 24]
  await page.waitForFunction(() => window.samplesDecoded === 11 && window.samplesPlayed > 0)
  await title('关闭音效')
  const mutedCount = await page.evaluate(() => window.samplesPlayed)
  await page.mouse.move(...coords(-4, 1.8))
  await page.mouse.down()
  await page.mouse.move(...coords(4, 4.5))
  await page.mouse.up()
  await page.waitForSelector('.selection')
  await setSidebar(false, true)
  assert.equal(await page.locator('.zoom b').innerText(), '150%')
  await setSidebar(true, true)
  assert.ok(await page.getByTitle('继续').isVisible(), 'keyboard toggle leaves the game paused')
  assert.match(await page.locator('.selection').innerText(), /3/)
  await page.mouse.click(...coords(6, 6), { button: 'right' })
  assert.equal(await page.evaluate(() => window.samplesPlayed), mutedCount)
  await title('开启音效')
  const completed = () =>
    page.evaluate(() => window.played.flatMap((s) => (s.completion ? [s.completion] : [])))
  await page.mouse.click(...coords(3.7, 0.25))
  await page.locator('.item').filter({ hasText: '小坦克' }).click()
  await page.waitForSelector('.queue')
  await page.mouse.click(...coords(0, 0))
  await page.locator('.items').getByText('机枪炮塔').click()
  await page.mouse.click(...coords(0, 0))
  await page.getByText('距离其他建筑太近', { exact: true }).waitFor()
  assert.deepEqual(await completed(), [], 'initial assets, queueing and rejected orders stay silent')
  // On this seed the tile 18 columns east is open ground, beyond the old HQ radius.
  await page.mouse.click(...coords(18, -5))
  await page.waitForFunction(() => !document.querySelector('.placing'))
  await page.waitForFunction(() => window.played.some((s) => s.completion === 'construction'))
  await title('单步推进')
  await snap('manual')
  assert.deepEqual(await completed(), ['construction'])
  await page.mouse.move(...coords(2, 1))
  await page.mouse.wheel(0, -280)
  await page.waitForFunction(() => parseInt(document.querySelector('.zoom b').textContent) > 200)
  await title('全图视角 (Home)')
  await waitForFit()
  assert.ok(await page.getByTitle('缩小').isEnabled())
  await page.getByText('回到基地').click()
  await page.waitForFunction(() => document.querySelector('.zoom b').textContent === '200%')
  await title('继续')
  await click('8×')
  await page.waitForFunction(() => document.querySelector('.clock').innerText >= '00:04')
  await snap('move')
  await page.locator('.items').getByText('空军工厂').click()
  await title('暂停')
  const balance = await page.locator('.funds b').innerText()
  await page.mouse.click(x + width / 2 + 32 * 5, y + height / 2 - 32 * 5)
  await page.waitForFunction((old) => document.querySelector('.funds b').innerText !== old, balance)
  await page.mouse.click(x + width / 2 + 32 * 5, y + height / 2 - 32 * 5)
  await page.waitForSelector('.items button:has-text("直升机")')
  await title('继续')
  await page.locator('.items button:has-text("直升机")').click()
  await page.waitForFunction(() => document.querySelector('.funds').innerText.includes('5 / 65'))
  await click('1×')
  await snap('rotor')
  assert.deepEqual(await completed(), ['construction', 'ready', 'construction', 'ready'])
  await changedArea({ x: 590, y: 270, width: 200, height: 160 })
  await click('返回对局设置')
  await click('返回设置')
  await click('AI 观战')
  await title('增加玩家')
  await title('减少玩家')
  const team = field('P1 阵营')
  assert.equal(await page.locator('select').count(), 0)
  await team.click()
  assert.equal(await page.getByRole('option', { selected: true }).innerText(), 'A 队')
  await team.press('ArrowDown')
  await team.press('Escape')
  assert.equal(await team.innerText(), 'A 队')
  assert.equal(await team.getAttribute('aria-expanded'), 'false')
  await team.press('Space')
  await team.press('ArrowDown')
  await team.press('Enter')
  assert.equal(await team.innerText(), 'B 队')
  await team.press('a')
  assert.equal(await team.innerText(), 'A 队')
  await team.click()
  await page.getByText('参战玩家').click()
  assert.equal(await page.getByRole('listbox').count(), 0)
  await choose('P3 阵营', 'A 队')
  await choose('P4 阵营', 'B 队')
  await choose('P2 阵营', 'A 队')
  await choose('P4 阵营', 'A 队')
  assert.equal(await page.getByText('开始观战').isDisabled(), true)
  await choose('P2 阵营', 'B 队')
  await choose('P4 阵营', 'B 队')
  await choose('P1 控制方式', '空军 AI')
  assert.equal(await field('P1 控制方式').innerText(), '空军 AI')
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
  await snap('editor')
  await click('保存并使用')
  const manualCount = (await completed()).length
  await click('开始观战')
  await click('8×')
  await setSidebar(false)
  await page.waitForFunction(() => document.querySelector('.clock').innerText >= '00:08')
  await setSidebar(true)
  await snap('watch')
  const observed = (await completed()).slice(manualCount)
  assert.ok(observed.includes('construction') && observed.includes('ready'))
  const problems = await page.locator('.script-error').allInnerTexts()
  assert.deepEqual(problems, [])
  assert.ok(
    Number(await page.locator('button.score-row').first().locator('span').nth(2).innerText()) >= 5,
  )
  await click('返回对局设置')
  await click('返回设置')
  await click('重置')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await snap('mobile')
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1024, height: 600 })
  for (let n = 4; n < 8; n++) await title('增加玩家')
  const last = field('P8 阵营')
  await last.click()
  const menu = page.getByRole('listbox')
  await menu.waitFor()
  assert.equal(await menu.getAttribute('data-side'), 'above')
  const bounds = await menu.boundingBox()
  assert.ok(bounds.y >= 0 && bounds.x + bounds.width <= 1024)
  await last.press('Home')
  await last.press('Enter')
  assert.equal(await last.innerText(), 'A 队')
  // A removed slot keeps its script, while its team and strategy revert to defaults.
  await choose('P8 控制方式', '自编 AI')
  const code = page.locator('.cm-content')
  await code.click()
  await page.keyboard.press('ControlOrMeta+a')
  const saved = 'function onTick() { return [] } // P8'
  await page.keyboard.insertText(saved)
  await click('保存并使用')
  await title('减少玩家')
  await page.reload()
  await page.waitForSelector('.stage canvas')
  assert.equal(await page.locator('.slot').count(), 7)
  await title('增加玩家')
  assert.equal(await last.innerText(), 'H 队')
  assert.equal(await field('P8 控制方式').innerText(), '空军 AI')
  await choose('P8 控制方式', '自编 AI')
  await code.waitFor()
  assert.equal(await code.innerText(), saved)
  await page.getByRole('dialog').getByTitle('关闭').click()
  await click('重置')
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.waitForTimeout(350)
  await snap('small')
  await click('AI 观战')
  await title('减少玩家')
  await title('减少玩家')
  await click('开始观战')
  await click('8×')
  await page.waitForSelector('.result', { timeout: 45000 })
  await snap('victory')
  assert.match(await page.locator('.result h2').innerText(), /队获胜/)
  const battle = await page.evaluate(() =>
    window.played.filter((s) => !s.completion && s.duration > 0.6 && s.duration < 2),
  )
  assert.ok(battle.length > 2 && battle.some((s) => Math.abs(s.pan) > 0.05))
  assert.ok(new Set(battle.map((s) => s.rate)).size > 1)
  const hits = battle.filter((s) => s.duration < 1),
    bursts = battle.filter((s) => s.duration > 1)
  assert.ok(
    hits.some((h) =>
      bursts.some(
        (b) => h.start < b.start + b.duration / b.rate && b.start < h.start + h.duration / h.rate,
      ),
    ),
    'overlapping battle voices',
  )
  await click('再来一局')
  await page.waitForFunction(() => document.querySelector('.clock').innerText === '00:00')
  assert.equal(await page.locator('.result').count(), 0)
  const touch = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  touch.on('pageerror', (e) => errors.push(String(e)))
  await touch.goto(page.url())
  await touch.waitForSelector('.stage canvas')
  const mapHeight = async () => (await touch.locator('.stage').boundingBox()).height
  const originalHeight = await mapHeight()
  await touch.getByTitle('折叠侧栏').tap()
  assert.ok(await touch.locator('#sidebar').isHidden())
  assert.ok((await mapHeight()) > originalHeight)
  await touch.getByTitle('展开侧栏').tap()
  assert.equal(await mapHeight(), originalHeight)
  const touchField = touch.getByRole('combobox', { name: 'P4 阵营' })
  await touchField.tap()
  const option = touch.getByRole('option', { name: 'B 队' })
  assert.ok((await option.boundingBox()).height >= 40)
  await option.tap()
  assert.equal(await touchField.innerText(), 'B 队')
  assert.equal(await touch.getByRole('listbox').count(), 0)
  await touch.close()
  assert.deepEqual(errors, [])
  console.log(
    'Browser checks passed: seeded map, manual controls, construction, production, alliances, QuickJS AI, observation, phone layout, sidebar, dropdowns, saved scripts and touch.',
  )
} finally {
  await browser.close()
  await server.close()
}
