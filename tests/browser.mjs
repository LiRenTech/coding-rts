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
    window.orders = []
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.type === 'start') {
        window.simulation = null
        this.addEventListener('message', ({ data }) => {
          window.simulation = data
        })
      }
      if (message?.type === 'order') window.orders.push(message.order)
      return send.call(this, message, ...args)
    }
    // Sample lengths after the mixer's release tail, independent of playback rate.
    const completions = new Map([
      [1160, 'construction'],
      [1000, 'ready'],
    ])
    // Inspect the real gain on the final output, independently of spatial attenuation.
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (node, ...args) {
      if (this instanceof GainNode && node === this.context.destination) window.masterGain = this.gain
      return connect.call(this, node, ...args)
    }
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
          buildStart: Math.round(this.buffer.duration * 1000) === 870,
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
  const volume = page.getByRole('slider', { name: '游戏音量' })
  const checkVolume = async (percent) => {
    assert.equal(await volume.inputValue(), String(percent))
    await page.waitForFunction(
      (expected) => Math.abs(window.masterGain?.value - expected / 100) < 0.001,
      percent,
    )
  }
  assert.equal(await volume.inputValue(), '100')
  await volume.fill('35')
  await title('关闭音效')
  const selectionRule = (direction, name) =>
    page.getByRole('group', { name: direction }).getByRole('button', { name })
  const preferUnits = page.getByRole('switch', { name: '优先选中单位' })
  await title('设置')
  assert.equal(await preferUnits.isChecked(), false)
  await preferUnits.check()
  await selectionRule('从左到右', '完全覆盖').click()
  await selectionRule('从右到左', '碰撞框选').click()
  await page.getByRole('dialog', { name: '设置' }).getByText('完成').click()
  await page.reload()
  await title('设置')
  assert.ok(await preferUnits.isChecked())
  assert.equal(await selectionRule('从左到右', '完全覆盖').getAttribute('aria-pressed'), 'true')
  assert.equal(await selectionRule('从右到左', '碰撞框选').getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  await title('开启音效')
  await checkVolume(35)
  await page.waitForSelector('.stage canvas')
  await page.waitForTimeout(400)
  await snap('lobby')
  const stage = page.locator('.stage')
  const lobby = await stage.boundingBox()
  const segments = page.locator('.strength-segment')
  assert.equal(await segments.count(), 0)
  const drag = async (button, from, to, steps = 5) => {
    await page.mouse.move(...from)
    await page.mouse.down({ button })
    await page.mouse.move(...to, { steps })
    await page.mouse.up({ button })
  }
  // Inspect the actual overlay, including redraws while the simulation is paused.
  const waitForLine = (kind) =>
    page.waitForFunction((kind) => {
      const canvas = document.querySelectorAll('.stage canvas')[1]
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let move = 0,
        attack = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 180) continue
        if (Math.abs(data[i] - 205) < 10 && data[i + 1] > 235 && Math.abs(data[i + 2] - 114) < 10) move++
        if (data[i] > 235 && Math.abs(data[i + 1] - 121) < 10 && Math.abs(data[i + 2] - 102) < 10)
          attack++
      }
      return kind === 'move'
        ? move > 16 && attack === 0
        : kind === 'attack'
          ? attack > 16 && move === 0
          : move + attack === 0
    }, kind)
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
      open ? lobby.width : page.viewportSize().width,
    )
    await sidebar.waitFor({ state: open ? 'visible' : 'hidden' })
    assert.equal(await toggle.getAttribute('aria-expanded'), String(open))
  }
  assert.ok(await sidebar.isVisible())
  await setSidebar(false)
  await snap('collapsed')
  await setSidebar(true)
  const waitForFit = async () => {
    const { width, height } = await stage.boundingBox()
    const fit = Math.round((100 * Math.min(width / 224, height / 168)) / 16) + '%'
    await page.waitForFunction((z) => document.querySelector('.zoom b').textContent === z, fit)
  }
  await page.mouse.move(lobby.x + lobby.width / 2, lobby.y + lobby.height / 2)
  await page.mouse.wheel(0, 1200)
  await page.waitForFunction(() => document.querySelector('[title="缩小"]').disabled)
  await page.mouse.move(lobby.x + lobby.width * 0.2, lobby.y + lobby.height * 0.25)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(lobby.x + lobby.width * 0.7, lobby.y + lobby.height * 0.75, { steps: 8 })
  await page.mouse.up({ button: 'middle' })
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
  await click('分队')
  await page.getByRole('button', { name: 'P3 加入 A 队' }).click()
  await click('完成')
  await click('开始对局')
  await segments.first().waitFor()
  assert.equal(await page.locator('.scoreboard').count(), 0)
  assert.deepEqual(await segments.allTextContents(), ['P1', 'P2', 'P3', 'P4'])
  assert.ok(await segments.evaluateAll((bars) => bars.every((bar) => bar.style.flexGrow === '25')))
  await page.locator('.strength-track').evaluate((track) => {
    track.addEventListener('transitionrun', (event) => {
      if (event.propertyName === 'flex-grow') window.strengthAnimated = true
    })
  })
  const { x, y, width, height } = await stage.boundingBox()
  const pitch = Math.min(width / 224, height / 168)
  const overview = (point) => [
    x + width / 2 + (point.x - 112) * pitch,
    y + height / 2 + (point.y - 84) * pitch,
  ]
  await page.waitForTimeout(950)
  await changedArea({ x: 459, y: y + 18, width: 112, height: 83 })
  await title('暂停')
  await page.waitForTimeout(300)
  await title('操作指南')
  await click('知道了')
  assert.ok(await page.getByTitle('继续', { exact: true }).isVisible())
  assert.equal(await page.locator('.items').count(), 0)
  await page.keyboard.press('q')
  assert.match(await page.locator('.selection').innerText(), /3/)
  await page.keyboard.press('Escape')
  await page.locator('.selection').waitFor({ state: 'detached' })
  const coords = (u, v) => [x + width / 2 + u * 24, y + height / 2 + v * 24]
  await page.waitForFunction(() => window.samplesDecoded === 12 && window.samplesPlayed > 0)
  await volume.press('ArrowRight')
  await checkVolume(36)
  await volume.fill('0')
  await checkVolume(0)
  await title('开启音效')
  await checkVolume(36)
  await title('关闭音效')
  await checkVolume(0)
  const mutedCount = await page.evaluate(() => window.samplesPlayed)
  const groups = page.locator('.selection button')
  // A single, perfectly horizontal sweep crosses all three bodies but none of their centers.
  await drag('left', coords(3.6, 3.28), coords(-3, 3.28), 1)
  assert.match(await groups.innerText(), /小坦克.*×3/s)
  await page.mouse.move(...coords(6, -2))
  await page.mouse.down()
  await page.mouse.move(...coords(-6, 1.5))
  await groups.filter({ hasText: '大本营' }).waitFor()
  await page.mouse.move(...coords(-6, 4.5))
  await groups.filter({ hasText: '小坦克' }).waitFor()
  assert.equal(await groups.count(), 1)
  await page.mouse.move(...coords(-6, 1.5))
  await groups.filter({ hasText: '大本营' }).waitFor()
  await page.mouse.up()
  await drag('left', coords(-6, -5), coords(6, 4.5), 1)
  assert.equal(await groups.count(), 2)
  assert.match(await groups.filter({ hasText: '建造者' }).innerText(), /×1/)
  assert.match(await groups.filter({ hasText: '小坦克' }).innerText(), /×3/)
  await title('设置')
  await click('恢复默认')
  assert.equal(await preferUnits.isChecked(), false)
  assert.equal(await selectionRule('从左到右', '碰撞框选').getAttribute('aria-pressed'), 'true')
  assert.equal(await selectionRule('从右到左', '完全覆盖').getAttribute('aria-pressed'), 'true')
  await snap('selection-settings')
  await page.getByRole('dialog', { name: '设置' }).getByText('完成').click()
  assert.ok(await page.getByTitle('继续', { exact: true }).isVisible())
  // The same narrow strip touches three tanks but contains no complete bodies.
  await page.mouse.move(...coords(4, 4.6))
  await page.mouse.down()
  await page.mouse.move(...coords(-3, 3.2))
  await page.locator('.selection, .detail').waitFor({ state: 'detached' })
  await snap('selection-contain')
  await page.mouse.move(...coords(-3, 2.1))
  await groups.filter({ hasText: '×3' }).waitFor()
  await page.mouse.up()
  await page.mouse.move(...coords(-3, 3.2))
  await page.mouse.down()
  await page.mouse.move(...coords(-0.5, 4.6))
  await page.locator('.detail h3').filter({ hasText: '小坦克' }).waitFor()
  await page.mouse.move(...coords(4, 4.6))
  await groups.filter({ hasText: '×3' }).waitFor()
  await snap('selection-intersect')
  await page.mouse.up()
  await page.keyboard.down('Shift')
  await drag('left', coords(0.18, -4.7), coords(0.18, -3.5), 1)
  await page.keyboard.up('Shift')
  assert.equal(await groups.count(), 2)
  assert.match(await groups.filter({ hasText: '建造者' }).innerText(), /×1/)
  await drag('left', coords(-3, 3.95), coords(3.6, 4.1), 1)
  assert.equal(await page.locator('.selection, .detail').count(), 0)
  // A fast release can be the first event the game sees after pointerdown.
  await page.mouse.move(...coords(-3, 3.22))
  await stage.evaluate((el) =>
    el.addEventListener('pointermove', (e) => e.stopPropagation(), { once: true }),
  )
  await page.mouse.down()
  await page.mouse.move(...coords(3.6, 3.36))
  await page.mouse.up()
  assert.match(await groups.innerText(), /小坦克.*×3/s)
  await drag('left', coords(-5, -2), coords(5, 4.5))
  assert.equal(await groups.count(), 4)
  await groups.filter({ hasText: '小坦克' }).click()
  assert.equal(await groups.count(), 1)
  assert.match(await groups.innerText(), /×3/)
  await page.mouse.move(...coords(-4, 2.65))
  await page.mouse.down()
  await page.mouse.move(...coords(4, 4.5))
  await page.mouse.up()
  await page.waitForSelector('.selection')
  await setSidebar(false, true)
  assert.equal(await page.locator('.zoom b').innerText(), '150%')
  await setSidebar(true, true)
  assert.ok(await page.getByTitle('继续').isVisible(), 'keyboard toggle leaves the game paused')
  assert.match(await page.locator('.selection').innerText(), /3/)
  await page.mouse.click(...coords(9, 6), { button: 'right' })
  await waitForLine('move')
  await snap('move-goals')
  const moved = await page.evaluate(() => window.orders.at(-1))
  assert.equal(moved.type, 'move')
  assert.equal(moved.ids.length, 3)
  const beforePan = await page.evaluate(() => window.orders.length)
  await drag('right', coords(0, 0), coords(4, 2))
  assert.equal(await page.evaluate(() => window.orders.length), beforePan)
  await page.mouse.click(...coords(4, 2))
  assert.match(await page.locator('.detail h3').innerText(), /大本营/)
  assert.match(await page.locator('.detail small').innerText(), /范围半径 16 格/)
  assert.match(await page.locator('.detail small').innerText(), /\+9 金\/秒/)
  assert.equal(await page.locator('.funds small').innerText(), '+15/秒')
  await waitForLine('none')
  await drag('middle', coords(4, 2), coords(0, 0))
  assert.equal(await page.evaluate(() => window.orders.length), beforePan)
  await page.mouse.click(...coords(-1.5, 3))
  assert.match(await page.locator('.detail h3').innerText(), /小坦克/)
  await waitForLine('move')
  await page.mouse.move(...coords(4, 3))
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(...coords(8, 6))
  await page.mouse.move(...coords(4, 3))
  await page.mouse.up({ button: 'right' })
  assert.equal(await page.evaluate(() => window.orders.length), beforePan)
  assert.equal(await page.evaluate(() => window.samplesPlayed), mutedCount)
  await title('开启音效')
  await checkVolume(36)
  const completed = () =>
    page.evaluate(() => window.played.flatMap((s) => (s.completion ? [s.completion] : [])))
  const home = await page.evaluate(() =>
    window.simulation.entities.find((unit) => unit.kind === 'hq' && unit.p === 0),
  )
  const checkFrame = (cx, cy, side) =>
    page.waitForFunction(
      ([x, y, half]) => {
        const hud = document.querySelectorAll('.stage canvas')[1]
        const c = hud.getContext('2d')
        const alpha = (dx, dy) =>
          c.getImageData(hud.width / 2 + (x + dx) * 24, hud.height / 2 + (y + dy) * 24, 1, 1).data[3]
        return [-half, half].every((dx) => [-half, half].every((dy) => alpha(dx, dy) > 200))
      },
      [cx, cy, side / 2],
    )
  await page.mouse.click(...coords(-4, 1))
  assert.match(await page.locator('.detail h3').innerText(), /金矿/)
  await checkFrame(-4, 1, 3)
  await page.mouse.click(...coords(4, 0))
  await checkFrame(4, 0, 3)
  assert.ok(await page.locator('.item').filter({ hasText: '建造者' }).isEnabled())
  await page.locator('.item').filter({ hasText: '小坦克' }).click()
  await page.waitForSelector('.queue')
  await page.mouse.click(...coords(0, 0))
  const checkGrid = (visible) =>
    page.waitForFunction((show) => {
      const hud = document.querySelectorAll('.stage canvas')[1]
      const ctx = hud.getContext('2d')
      const alpha = (u, v) =>
        ctx.getImageData(hud.width / 2 + u * 24, hud.height / 2 + v * 24, 1, 1).data[3]
      return (
        alpha(-8, -6) === 0 && [alpha(-8.5, -6), alpha(-8, -6.5)].every((a) => (show ? a > 10 : a === 0))
      )
    }, visible)
  await checkFrame(0, 0, 5)
  await checkGrid(false)
  assert.ok(await page.locator('.item').filter({ hasText: '建造者' }).isEnabled())
  assert.equal(await page.locator('.item').filter({ hasText: '机枪炮塔' }).count(), 0)
  await page.mouse.click(...coords(0, -4))
  assert.match(await page.locator('.detail h3').innerText(), /建造者/)
  assert.match(await page.locator('.items h3').innerText(), /半径 6 格/)
  assert.equal(await page.locator('.items button').count(), 8)
  assert.equal(await page.locator('.items button').filter({ hasText: '大本营' }).count(), 0)
  await page.locator('.items').getByText('机枪炮塔').click()
  await checkGrid(true)
  await page.mouse.move(...coords(-5, -5))
  await snap('build-grid')
  await page.mouse.click(...coords(8, 4), { button: 'right' })
  await checkGrid(false)
  await page.locator('.items').getByText('机枪炮塔').click()
  await drag('right', coords(2, 1), coords(5, 2))
  await drag('middle', coords(5, 2), coords(2, 1))
  assert.ok(await page.locator('.placing').isVisible())
  await page.mouse.click(...coords(0, 0))
  await page.getByText('距离其他建筑太近', { exact: true }).waitFor()
  assert.deepEqual(await completed(), [], 'initial assets, queueing and rejected orders stay silent')
  assert.equal(await page.evaluate(() => window.played.filter((s) => s.buildStart).length), 0)
  await page.mouse.move(...coords(18, 5))
  await page
    .locator('.toast')
    .filter({ hasText: /圈外自动前往/ })
    .waitFor()
  assert.ok(await page.locator('.placing').isVisible())
  assert.equal(await page.evaluate(() => window.orders.filter((o) => o.type === 'build').length), 0)
  await page.mouse.click(...coords(-5, -5))
  assert.ok(
    await page.evaluate(
      () =>
        window.orders.at(-1).id ===
        window.simulation.entities.find((u) => u.kind === 'builder' && u.p === 0).id,
    ),
  )
  await page.waitForFunction(() => !document.querySelector('.placing'))
  await page.waitForFunction(() => window.played.filter((s) => s.buildStart).length === 1)
  await checkGrid(false)
  await page.waitForFunction(() =>
    window.simulation.entities.some((unit) => unit.p === 0 && unit.kind === 'turret' && unit.hp === 1),
  )
  // Look between the worker and site, clear of the progress and health bars.
  const checkWorkLink = (expected) =>
    page.waitForFunction((visible) => {
      const hud = document.querySelectorAll('.stage canvas')[1]
      const pixels = hud
        .getContext('2d')
        .getImageData(hud.width / 2 - 72, hud.height / 2 - 136, 44, 58).data
      let gold = 0
      for (let i = 0; i < pixels.length; i += 4)
        if (
          pixels[i] > 215 &&
          pixels[i + 1] > 150 &&
          pixels[i + 1] < 220 &&
          pixels[i + 2] < 125 &&
          pixels[i + 3] > 165
        )
          gold++
      return visible ? gold > 10 : gold === 0
    }, expected)
  await page.keyboard.press('Escape')
  await page.locator('.detail').waitFor({ state: 'detached' })
  await checkWorkLink(true)
  await page.mouse.click(...coords(-5, -5))
  const progress = page.getByRole('progressbar', { name: '建造进度' })
  assert.equal(await progress.getAttribute('aria-valuenow'), '0')
  assert.match(await page.locator('.detail small').innerText(), /建造中.*剩余 4 秒.*生命值 1$/)
  await title('单步推进')
  await page.waitForFunction(() => Number(document.querySelector('[role=progressbar]').ariaValueNow) > 0)
  assert.deepEqual(await completed(), [])
  assert.equal(await page.evaluate(() => window.played.filter((s) => s.buildStart).length), 1)
  await title('继续')
  await page.waitForFunction(
    () => Number(document.querySelector('[role=progressbar]').ariaValueNow) >= 40,
  )
  await snap('manual')
  await page.waitForFunction(() => window.played.some((s) => s.completion === 'construction'))
  await title('暂停')
  await progress.waitFor({ state: 'detached' })
  await checkWorkLink(false)
  await page.waitForFunction(() => window.strengthAnimated)
  assert.deepEqual(await completed(), ['ready', 'construction'])
  const tower = await page.evaluate(() =>
    window.simulation.entities.find((e) => e.p === 0 && e.kind === 'turret'),
  )
  // Check the lower edge on the HUD at two different zoom levels.
  const checkRange = ([cx, cy], size, visible, radius = 7.5) =>
    page.waitForFunction(
      ([u, v, show]) => {
        const hud = document.querySelectorAll('.stage canvas')[1]
        const alpha = hud.getContext('2d').getImageData(Math.floor(u), Math.floor(v), 1, 1).data[3]
        return show ? alpha > 180 : alpha === 0
      },
      [cx - x, cy - y + radius * size, visible],
    )
  await page.locator('.detail small').filter({ hasText: '范围半径 7.5 格' }).waitFor()
  assert.ok(Number.isInteger(tower.x) && Number.isInteger(tower.y))
  await checkFrame(tower.x - home.x, tower.y - home.y, 2)
  await checkRange(coords(tower.x - home.x, tower.y - home.y), 24, true)
  await snap('tower-range')
  await page.mouse.move(...coords(2, 1))
  await page.mouse.wheel(0, -280)
  await page.waitForFunction(() => parseInt(document.querySelector('.zoom b').textContent) > 200)
  await title('全图视角 (Home)')
  await waitForFit()
  assert.ok(await page.getByTitle('缩小').isEnabled())
  await page.waitForTimeout(350)
  await checkRange(overview(tower), pitch, true)
  await page.keyboard.press('Escape')
  await checkRange(overview(tower), pitch, false)
  await page.mouse.click(...overview(home))
  await checkRange(overview(home), pitch, true, 16)
  await page.keyboard.press('Escape')
  await checkRange(overview(home), pitch, false, 16)
  const [enemyBase, enemyUnit] = await page.evaluate(() =>
    ['hq', 'tank'].map((kind) => window.simulation.entities.find((e) => e.p === 1 && e.kind === kind)),
  )
  // Only the two enemy bases should be shaded. Check both sides of the circular edge.
  const checkZones = (visible) =>
    page.waitForFunction((show) => {
      const hud = document.querySelectorAll('.stage canvas')[1]
      const ctx = hud.getContext('2d')
      const size = Math.min(hud.width / 224, hud.height / 168)
      return window.simulation.entities
        .filter((e) => e.kind === 'hq')
        .every((base) => {
          const red = (dx, dy) => {
            const u = hud.width / 2 + (base.x + dx - 112) * size
            const v = hud.height / 2 + (base.y + dy - 84) * size
            const [r, g, , a] = ctx.getImageData(u, v, 1, 1).data
            return r > 180 && g < 100 && a > 40
          }
          return red(10, 10) === (show && (base.p === 1 || base.p === 3)) && !red(13, 13)
        })
    }, visible)
  await page.mouse.click(...overview({ x: home.x, y: home.y - 4 }))
  await page.locator('.items').getByText('机枪炮塔').click()
  const protectedSite = overview({ x: enemyBase.x - 7, y: enemyBase.y - 5 })
  await page.mouse.move(...protectedSite)
  await checkZones(true)
  const blocked = page.getByText('敌方大本营保护区内禁止建造', { exact: true })
  await blocked.waitFor()
  await snap('protection-zones')
  const gold = await page.locator('.funds b').innerText()
  await page.mouse.click(...protectedSite)
  assert.equal(await page.locator('.funds b').innerText(), gold)
  assert.ok(await page.locator('.placing').isVisible())
  const openSite = overview({ x: home.x + 8, y: home.y + 4 })
  await page.mouse.move(...openSite)
  await page
    .locator('.toast')
    .filter({ hasText: /圈外自动前往/ })
    .waitFor()
  await page.mouse.click(...openSite, { button: 'right' })
  await page.locator('.toast').waitFor({ state: 'detached' })
  await checkZones(false)
  await page.keyboard.press('q')
  for (const target of [enemyUnit, enemyBase]) {
    await page.mouse.click(...overview(target), { button: 'right' })
    await page.waitForFunction((id) => window.orders.at(-1).target === id, target.id)
    await page.waitForFunction(
      (id) => window.orders.at(-1).ids.every((unit) => window.simulation.goals[unit]?.target === id),
      target.id,
    )
    await waitForLine('attack')
  }
  await snap('attack-goals')
  await page.mouse.click(...overview({ x: 70, y: 54 }), { button: 'right' })
  await waitForLine('move')
  await page.mouse.click(...overview(enemyUnit))
  await waitForLine('none')
  const count = await page.evaluate(() => window.orders.length)
  await page.mouse.click(...overview({ x: 75, y: 50 }), { button: 'right' })
  assert.equal(await page.evaluate(() => window.orders.length), count)
  await page.getByText('回到基地').click()
  await page.waitForFunction(() => document.querySelector('.zoom b').textContent === '200%')
  await title('继续')
  await click('8×')
  await page.waitForFunction(() => document.querySelector('.clock').innerText >= '00:04')
  await snap('move')
  await page.mouse.click(x + width / 2, y + height / 2 - 32 * 4)
  // Blueprint buttons are available even when the site cannot yet be funded.
  await page.waitForFunction(() => window.simulation.players[0].gold >= 480)
  await page.locator('.items').getByText('空军工厂').click()
  await title('暂停')
  const balance = await page.locator('.funds b').innerText()
  await page.mouse.click(x + width / 2 + 32 * 5, y + height / 2 - 32 * 5)
  await page.waitForFunction((old) => document.querySelector('.funds b').innerText !== old, balance)
  await page.mouse.click(x + width / 2 + 32 * 5, y + height / 2 - 32 * 5)
  await page.waitForSelector('.items button:has-text("直升机")')
  assert.ok(await page.locator('.items button:has-text("直升机")').isDisabled())
  assert.equal(await progress.getAttribute('aria-valuenow'), '0')
  await title('继续')
  await progress.waitFor({ state: 'detached' })
  await page.locator('.items button:has-text("直升机")').click()
  await page.waitForFunction(() => document.querySelector('.funds').innerText.includes('6 / 65'))
  await click('1×')
  await snap('rotor')
  assert.deepEqual(await completed(), ['ready', 'construction', 'construction', 'ready'])
  await changedArea({ x: 590, y: 270, width: 200, height: 160 })
  await click('返回对局设置')
  await click('返回设置')
  await click('AI 观战')
  await title('增加玩家')
  await title('减少玩家')
  await click('分队')
  const join = (p, team) => page.getByRole('button', { name: `P${p} 加入 ${team} 队` }).click()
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
  await click('重置')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await snap('mobile')
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1024, height: 600 })
  for (let n = 4; n < 12; n++) await title('增加玩家')
  assert.ok(await page.getByTitle('增加玩家').isDisabled())
  await page.getByLabel('P1 名称', { exact: true }).fill('晨星')
  await title('P1 颜色')
  assert.equal(await page.locator('.palette button').count(), 108)
  await page.locator('.palette button').last().click()
  const paint = await page
    .locator('.identity input')
    .first()
    .evaluate((el) => el.style.color)
  await page.getByLabel('P12 名称').fill('北风')
  await click('分队')
  await join(12, 'A')
  await join(8, 'A')
  await click('完成')
  await page.reload()
  assert.equal(await page.locator('.slot').count(), 12)
  assert.equal(await page.getByLabel('P12 队伍').innerText(), 'A 队')
  await click('AI 观战')
  await click('开始观战')
  await page.locator('button.score-row').last().waitFor()
  assert.equal(await page.locator('button.score-row').count(), 12)
  assert.equal(await segments.count(), 12)
  assert.equal(await segments.first().innerText(), '晨星')
  assert.equal(await segments.first().evaluate((el) => el.style.backgroundColor), paint)
  assert.equal(await page.locator('button.score-row b').first().innerText(), '晨星')
  assert.equal(await page.locator('button.score-row b').last().innerText(), '北风')
  assert.equal(
    await page
      .locator('button.score-row b')
      .first()
      .evaluate((el) => el.style.color),
    paint,
  )
  await click('返回对局设置')
  await click('返回设置')
  for (let n = 12; n > 8; n--) await title('减少玩家')
  const last = page.getByLabel('P8 队伍')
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
  assert.equal(await field('P8 控制方式').innerText(), '中等 AI')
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
  await choose('P2 控制方式', '简单 AI')
  await click('开始观战')
  await click('8×')
  await page.waitForSelector('.result, .script-error', { timeout: 75000 })
  assert.deepEqual(await page.locator('.script-error').allInnerTexts(), [])
  assert.ok((await page.evaluate(() => window.simulation.tick)) <= 6000)
  await page.waitForFunction(() => {
    const track = document.querySelector('.strength-track')
    if (track.getAnimations({ subtree: true }).length) return false
    return [...track.children].every((bar, index) =>
      window.simulation.players[index].alive
        ? bar.offsetWidth === track.offsetWidth
        : bar.offsetWidth === 0,
    )
  })
  assert.equal(await page.locator('.strength-segment:visible').count(), 1)
  await snap('victory')
  assert.match(await page.locator('.result h2').innerText(), /队获胜/)
  const battle = await page.evaluate(() =>
    window.played.filter((s) => !s.completion && !s.buildStart && s.duration > 0.6 && s.duration < 2),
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
  assert.ok(await segments.evaluateAll((bars) => bars.every((bar) => bar.style.flexGrow === '50')))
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
  const touchField = touch.getByLabel('P4 队伍')
  await touchField.tap()
  const option = touch.getByRole('button', { name: 'P4 加入 B 队' })
  assert.ok((await option.boundingBox()).height >= 40)
  await option.tap()
  await touch.getByText('完成', { exact: true }).tap()
  assert.equal(await touchField.innerText(), 'B 队')
  await touch.locator('button.seed').tap()
  await touch.locator('.seed-bar input').fill('20')
  await touch.getByTitle('应用种子').tap()
  await touch.getByText('开始对局', { exact: true }).tap()
  await touch.getByText('定位建造者', { exact: true }).tap()
  const port = touch.locator('.items button').filter({ hasText: '海军工厂' })
  await port.waitFor()
  assert.ok(await touch.locator('.strength-track').isVisible())
  assert.ok(await touch.evaluate(() => document.querySelector('header').scrollWidth <= innerWidth))
  assert.ok(await port.isDisabled())
  assert.match(await port.innerText(), /无水域/)
  await touch.getByTitle('暂停', { exact: true }).tap()
  await touch.setViewportSize({ width: 320, height: 760 })
  const mobileVolume = touch.getByRole('slider', { name: '游戏音量' })
  const bar = await mobileVolume.boundingBox()
  assert.ok(bar.x + bar.width <= 320)
  await mobileVolume.tap({ position: { x: bar.width / 2, y: bar.height / 2 } })
  assert.ok(Math.abs(Number(await mobileVolume.inputValue()) - 50) < 5)
  await touch.close()

  const batch = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  batch.on('pageerror', (e) => errors.push(String(e)))
  await batch.addInitScript(() => {
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.type === 'start')
        this.addEventListener('message', ({ data }) => {
          window.simulation = data
        })
      return send.call(this, message, ...args)
    }
    localStorage.setItem(
      'coding-rts.settings.v1',
      JSON.stringify({
        seed: 427681,
        watch: false,
        slots: ['balanced', 'rush', 'heavy', 'custom'].map((style, team) => ({
          team,
          style,
          code: 'function onTick() { return [] }',
        })),
      }),
    )
  })
  await batch.goto(page.url())
  assert.equal(await batch.getByRole('combobox', { name: 'P2 控制方式' }).innerText(), '中等 AI')
  assert.match(await batch.getByRole('combobox', { name: 'P4 控制方式' }).innerText(), /自编 AI/)
  await batch.locator('.stage canvas').first().waitFor()
  async function selectStartingBuilder() {
    await batch.locator('button.seed').click()
    await batch.locator('.seed-bar input').fill('427681')
    await batch.getByTitle('应用种子').click()
    await batch.getByText('开始对局', { exact: true }).click()
    await batch.getByTitle('暂停', { exact: true }).click()
    await batch.waitForTimeout(950)
    await batch.mouse.click(...coords(0, -4))
  }
  await selectStartingBuilder()
  await batch.locator('.items button').filter({ hasText: '陆军工厂' }).click()
  await batch.mouse.click(...coords(5, -4))
  await batch.waitForFunction(() => !document.querySelector('.placing'))
  await batch.mouse.move(...coords(-5, -5))
  await batch.mouse.down()
  await batch.mouse.move(...coords(20, 7))
  await batch.mouse.up()
  await batch.locator('.selection button').filter({ hasText: '陆军工厂' }).click()
  const tanks = batch.locator('.items button').filter({ hasText: '小坦克' })
  assert.match(await tanks.innerText(), /×1[\s\S]*90/)
  assert.match(await batch.locator('.batch-hint').innerText(), /1 座工厂建造中/)
  await batch.getByText('8×', { exact: true }).click()
  await batch.getByTitle('继续', { exact: true }).click()
  await batch.locator('.items h3').filter({ hasText: '总队列 0 / 30' }).waitFor()
  await batch.getByTitle('暂停', { exact: true }).click()
  // Pan the second factory beyond the top edge, then bring it back into view.
  const offset = Math.round(height / 2) - 48
  const [cx, cy] = coords(4, 0)
  const panFactories = async (dy) => {
    await batch.mouse.move(cx, cy - dy / 2)
    await batch.mouse.down({ button: 'middle' })
    await batch.mouse.move(cx, cy + dy / 2)
    await batch.mouse.up({ button: 'middle' })
  }
  await panFactories(-offset)
  await batch.mouse.dblclick(cx, cy - offset)
  assert.match(await batch.locator('.detail h3').innerText(), /陆军工厂/)
  await panFactories(offset)
  await batch.mouse.dblclick(...coords(5, -4))
  assert.match(await batch.locator('.selection').innerText(), /陆军工厂[\s\S]*×2/)
  assert.match(await tanks.innerText(), /×2[\s\S]*180/)
  await tanks.click()
  await batch.locator('.items h3').filter({ hasText: '总队列 2 / 30' }).waitFor()
  assert.deepEqual(
    await batch.evaluate(() =>
      window.simulation.entities.filter((u) => u.p === 0 && u.kind === 'factory').map((u) => u.queue),
    ),
    [['tank'], ['tank']],
  )
  await batch.keyboard.press('Escape')
  await batch.getByTitle('继续', { exact: true }).click()
  await batch.mouse.click(...coords(0, -4))
  const mine = batch.locator('.items button').filter({ hasText: '金矿' })
  await batch.waitForFunction(() => window.simulation.players[0].gold >= 320)
  await mine.click()
  await batch.getByTitle('暂停', { exact: true }).click()
  const oldBalance = Number(await batch.locator('.funds b').innerText())
  await batch.mouse.click(...coords(-4, -2))
  await batch
    .locator('.funds b')
    .filter({ hasText: String(oldBalance - 320) })
    .waitFor()
  await batch.mouse.click(...coords(-4, -2))
  await batch.getByRole('progressbar', { name: '建造进度' }).waitFor()
  assert.equal(await batch.locator('.funds small').innerText(), '+15/秒')
  await batch.getByTitle('继续', { exact: true }).click()
  await batch.locator('.funds small').filter({ hasText: '+21/秒' }).waitFor()
  assert.match(await batch.locator('.detail small').innerText(), /400 \/ 400.*\+6 金\/秒/)
  // The new mine sits flush above the starting one. The only motion on
  // the upper mine's solid vent is the lower chimney's plume passing over it.
  await batch.waitForFunction(() => !window.simulation.fx.some((f) => f.type === 'construction'))
  await batch.getByTitle('暂停', { exact: true }).click()
  const [mineX, mineY] = coords(-4, -2)
  const vent = () => batch.screenshot({ clip: { x: mineX + 20, y: mineY + 18, width: 10, height: 8 } })
  const beforeStep = await vent()
  assert.ok(beforeStep.equals(await vent()), 'paused smoke must remain stationary')
  const oldTick = await batch.evaluate(() => window.simulation.tick)
  await batch.getByTitle('单步推进', { exact: true }).click()
  await batch.waitForFunction((tick) => window.simulation.tick > tick, oldTick)
  assert.ok(!beforeStep.equals(await vent()), 'smoke must pass in front of the later building')
  await batch.getByTitle('继续', { exact: true }).click()
  // A distant order reserves a site, stop pauses it, and both workers can resume it.
  await batch.mouse.click(...coords(0, 0))
  await batch.locator('.items button').filter({ hasText: '建造者' }).click()
  await batch.waitForFunction(
    () =>
      window.simulation.entities.filter((u) => u.p === 0 && u.kind === 'builder').length === 2 &&
      window.simulation.players[0].gold >= 320,
  )
  await batch.getByTitle('暂停', { exact: true }).click()
  const workers = await batch.evaluate(() =>
    window.simulation.entities.filter((u) => u.p === 0 && u.kind === 'builder'),
  )
  const site = coords(-12, -4)
  await batch.mouse.dblclick(...coords(0, -4))
  assert.match(await batch.locator('.selection').innerText(), /建造者[\s\S]*×2/)
  await mine.click()
  await batch.mouse.click(...site)
  await batch.waitForFunction((workers) => {
    const { goals } = window.simulation
    const [a, b] = workers.map((w) => goals[w.id])
    return a?.type === 'build' && b?.type === 'build' && a.target === b.target
  }, workers)
  await batch.getByText('停止施工', { exact: true }).click()
  await batch.mouse.click(...site)
  await batch.locator('.detail small').filter({ hasText: '施工暂停' }).waitFor()
  const paid = await batch.locator('.funds b').innerText()
  const origin = await batch.evaluate(() => window.simulation.entities[0])
  for (const worker of workers) {
    await batch.mouse.click(...coords(worker.x - origin.x, worker.y - origin.y))
    await batch.mouse.click(...site, { button: 'right' })
    await batch.locator('.detail small').filter({ hasText: '正在前往金矿' }).waitFor()
  }
  await batch.mouse.click(...site)
  await batch.locator('.detail small').filter({ hasText: '赶往工地 0%' }).waitFor()
  assert.equal(await batch.locator('.funds b').innerText(), paid)
  await batch.getByTitle('继续', { exact: true }).click()
  await batch.locator('.detail small').filter({ hasText: '2 倍速' }).waitFor()
  if (process.env.SCREENSHOTS) await batch.screenshot({ path: '/tmp/coding-cooperation.png' })
  await batch.locator('.funds small').filter({ hasText: '+27/秒' }).waitFor()
  // With a funded shipyard a single click on a unit can fill the entire queue.
  const worker = await batch.evaluate(() =>
    window.simulation.entities.find((u) => u.p === 0 && u.kind === 'builder'),
  )
  await batch.mouse.click(...coords(worker.x - origin.x, worker.y - origin.y))
  await batch.locator('.item').filter({ hasText: '海军工厂' }).click()
  await batch.mouse.click(...coords(14, -6))
  await batch.waitForFunction(
    () =>
      window.simulation.entities.some((u) => u.p === 0 && u.kind === 'port' && !u.buildRemaining) &&
      window.simulation.players[0].gold >= 2100,
  )
  await batch.getByTitle('暂停', { exact: true }).click()
  await batch.mouse.click(...coords(14, -6))
  const shipyard = batch.locator('.items h3')
  await shipyard.filter({ hasText: '队列 0 / 15' }).waitFor()
  await batch.getByRole('button', { name: '最大', exact: true }).click()
  const constructionShip = batch.locator('.item').filter({ hasText: '建造船' })
  assert.match(await constructionShip.innerText(), /×15[\s\S]*2100/)
  const shipBudget = Number(await batch.locator('.funds b').innerText())
  await constructionShip.click()
  await shipyard.filter({ hasText: '队列 15 / 15' }).waitFor()
  assert.equal(await batch.locator('.queue span').count(), 15)
  assert.equal(Number(await batch.locator('.funds b').innerText()), shipBudget - 2100)
  assert.equal(await batch.locator('.item:enabled').count(), 0)
  assert.match(await batch.locator('.batch-hint').innerText(), /队列已满/)
  await batch.mouse.click(...coords(4, 0))
  assert.equal(
    await batch.getByRole('button', { name: '单个', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  // Verify real pointer capture, preview, release and re-selection on a fresh map.
  await batch.reload()
  await batch.locator('.stage canvas').first().waitFor()
  await selectStartingBuilder()
  const row = async (y, count) => {
    await batch.locator('.items').getByText('机枪炮塔').click()
    await batch.mouse.move(...coords(-5.5, y))
    await batch.mouse.down()
    await batch.mouse.move(...coords(-5.5 + (count - 1) * 2, y))
    await batch
      .locator('.toast')
      .filter({ hasText: count + ' 座' })
      .waitFor()
    assert.equal(await batch.evaluate(() => window.simulation.plans.length), count === 5 ? 0 : 4)
    await batch.mouse.up()
    await batch.locator('.placing').waitFor({ state: 'detached' })
  }
  const orders = () => batch.evaluate(() => Object.values(window.simulation.buildQueues)[0])
  await row(-6.5, 5)
  await batch.locator('.build-queues h3').filter({ hasText: '建造队列 · 5' }).waitFor()
  const initial = await orders()
  await batch.getByTitle('单步推进', { exact: true }).click()
  await batch.keyboard.press('Escape')
  await batch.mouse.click(...coords(0, -4))
  await row(-9.5, 3)
  await batch.locator('.build-queues h3').filter({ hasText: '建造队列 · 8' }).waitFor()
  assert.deepEqual((await orders()).slice(3), initial)
  assert.equal(await batch.evaluate(() => window.simulation.plans.length), 6)
  if (process.env.SCREENSHOTS) await batch.screenshot({ path: '/tmp/coding-building-queue.png' })
  await batch.getByTitle('移除第 2 座机枪炮塔').click()
  await batch.keyboard.press('Escape')
  await batch.mouse.click(...coords(-1.5, -9.5))
  await batch.locator('.build-queues h3').filter({ hasText: '建造队列 · 7' }).waitFor()
  await batch.locator('.items').getByText('金矿').click()
  await batch.mouse.click(...coords(6, -6))
  await batch.getByText(/等待开工/).waitFor()
  await batch.getByTitle('移除第 1 座金矿').click()
  await batch.getByText('停止施工', { exact: true }).click()
  await batch.waitForFunction(() => window.simulation.plans.length === 0)
  assert.equal(await orders(), undefined)
  await batch.reload()
  await batch.locator('.stage canvas').first().waitFor()
  await selectStartingBuilder()
  await batch.locator('.items').getByText('维修塔楼').click()
  await batch.mouse.click(...coords(5, -4))
  await batch.getByText('8×', { exact: true }).click()
  await batch.getByTitle('继续', { exact: true }).click()
  await batch.waitForFunction(() =>
    window.simulation.entities.some((unit) => unit.kind === 'repairTower' && !unit.buildRemaining),
  )
  await batch.getByTitle('暂停', { exact: true }).click()
  await batch.locator('.items').getByText('机枪炮塔').click()
  await batch.mouse.click(...coords(-2.5, -5.5))
  await batch.getByTitle('定位第 1 座机枪炮塔 · 施工中').waitFor()
  await batch.mouse.click(...coords(5, -4))
  await batch.locator('.items h3').filter({ hasText: '自动维修' }).waitFor()
  await batch.mouse.click(...coords(-2.5, -5.5), { button: 'right' })
  await batch.locator('.items h3').filter({ hasText: '指定目标' }).waitFor()
  await batch.getByTitle('单步推进', { exact: true }).click()
  await batch.locator('.batch-hint').filter({ hasText: '协助施工' }).waitFor()
  if (process.env.SCREENSHOTS) await batch.screenshot({ path: '/tmp/coding-repair-tower.png' })
  await batch.getByRole('button', { name: '恢复自动维修' }).click()
  await batch.locator('.items h3').filter({ hasText: '自动维修' }).waitFor()
  await batch.getByTitle('单步推进', { exact: true }).click()
  await batch.mouse.click(...coords(-2.5, -5.5))
  await batch.locator('.detail small').filter({ hasText: '2 倍速' }).waitFor()
  await batch.close()
  assert.deepEqual(errors, [])
  console.log(
    'Browser checks passed: seeded map, live directional selection and saved settings, mouse gestures, goal lines, building grid and selection frames, enemy HQ protection, remote and cooperative construction, drag-to-build queues, production, alliances, API manual, prompt copy/paste, script trial and error copy, QuickJS AI, observation, phone layout, sidebar, dropdowns, saved scripts and touch.',
  )
} finally {
  await browser.close()
  await server.close()
}
