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
  const choose = (name, value) => page.getByLabel(name, { exact: true }).selectOption(value)
  const snap = async (name) => {
    if (process.env.SCREENSHOTS) await page.screenshot({ path: '/tmp/coding-' + name + '.png' })
  }
  await page.addInitScript(() => {
    window.samplesPlayed = 0
    window.samplesDecoded = 0
    window.played = []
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
  const fit = Math.round((100 * Math.min(width / 192, height / 144)) / 16) + '%'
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
  const coords = (u, v) => [x + width / 2 + u * 24, y + height / 2 + v * 24]
  await page.waitForFunction(() => window.samplesDecoded === 9 && window.samplesPlayed > 0)
  await title('关闭音效')
  const mutedCount = await page.evaluate(() => window.samplesPlayed)
  await page.mouse.move(...coords(-4, 1.8))
  await page.mouse.down()
  await page.mouse.move(...coords(4, 4.5))
  await page.mouse.up()
  await page.waitForSelector('.selection')
  assert.match(await page.locator('.selection').innerText(), /3/)
  await page.mouse.click(...coords(6, 6), { button: 'right' })
  assert.equal(await page.evaluate(() => window.samplesPlayed), mutedCount)
  await title('开启音效')
  await page.mouse.click(...coords(3.7, 0.25))
  await page.locator('.item').filter({ hasText: '小坦克' }).click()
  await page.waitForSelector('.queue')
  await page.mouse.click(...coords(0, 0))
  await page.locator('.items').getByText('机枪炮塔').click()
  await page.mouse.click(...coords(0, -5))
  await page.waitForFunction(() => !document.querySelector('.placing'))
  await title('单步推进')
  await snap('manual')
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
  await changedArea({ x: 590, y: 270, width: 200, height: 160 })
  await click('返回对局设置')
  await click('返回设置')
  await click('AI 观战')
  await title('增加玩家')
  await title('减少玩家')
  await choose('P3 阵营', '0')
  await choose('P4 阵营', '1')
  await choose('P2 阵营', '0')
  await choose('P4 阵营', '0')
  assert.equal(await page.getByText('开始观战').isDisabled(), true)
  await choose('P2 阵营', '1')
  await choose('P4 阵营', '1')
  await click('编写 AI 脚本')
  await page.waitForSelector('.cm-content')
  await snap('editor')
  await click('保存并使用')
  await click('开始观战')
  await click('8×')
  await page.waitForFunction(() => document.querySelector('.clock').innerText >= '00:08')
  await snap('watch')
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
    window.played.filter((s) => s.duration > 0.6 && s.duration < 2),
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
  assert.deepEqual(errors, [])
  console.log(
    'Browser checks passed: seeded map, manual controls, construction, production, alliances, QuickJS AI, observation, phone layout.',
  )
} finally {
  await browser.close()
  await server.close()
}
