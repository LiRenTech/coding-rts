import assert from 'node:assert/strict'
import { controls } from './setup.mjs'
import { defs } from '../../src/game/catalog.ts'
import { CAP } from '../../src/game/rules.ts'

// Continue the paused manual match after checking selection and panning.
export async function construction(page, { x, y, width, height, coords, overview, pitch }) {
  const { title, click, waitForLine, waitForFit, snap, completed, changedArea, drag } = controls(page)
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
  await page.waitForFunction((cost) => window.simulation.players[0].gold >= cost, defs.airfield.cost)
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
  await page.waitForFunction(
    (cap) => document.querySelector('.funds').innerText.includes('6 / ' + cap),
    CAP,
  )
  await click('1×')
  await snap('rotor')
  assert.deepEqual(await completed(), ['ready', 'construction', 'construction', 'ready'])
  await changedArea({ x: 590, y: 270, width: 200, height: 160 })
  await click('返回对局设置')
  await click('返回设置')
}
