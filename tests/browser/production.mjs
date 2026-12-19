import assert from 'node:assert/strict'
import { selectStartingBuilder } from './setup.mjs'
import { defs } from '../../src/game/catalog.ts'
import { QUEUE_LIMIT } from '../../src/game/rules.ts'

export async function production(batch) {
  const { coords, height } = await selectStartingBuilder(batch)
  const mineCost = defs.mine.cost
  const shipCost = defs.builderShip.cost * QUEUE_LIMIT
  await batch.locator('.items button').filter({ hasText: '陆军工厂' }).click()
  await batch.mouse.click(...coords(5, -4))
  await batch.waitForFunction(() => !document.querySelector('.placing'))
  // The worker acknowledges placement after React has already closed placement mode.
  await batch.getByTitle('定位第 1 座陆军工厂 · 施工中').waitFor()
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
  await batch.waitForFunction((cost) => window.simulation.players[0].gold >= cost, mineCost)
  await mine.click()
  await batch.getByTitle('暂停', { exact: true }).click()
  const oldBalance = Number(await batch.locator('.funds b').innerText())
  await batch.mouse.click(...coords(-4, -2))
  await batch
    .locator('.funds b')
    .filter({ hasText: String(oldBalance - mineCost) })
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
    (cost) =>
      window.simulation.entities.filter((u) => u.p === 0 && u.kind === 'builder').length === 2 &&
      window.simulation.players[0].gold >= cost,
    mineCost,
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
    (cost) =>
      window.simulation.entities.some((u) => u.p === 0 && u.kind === 'port' && !u.buildRemaining) &&
      window.simulation.players[0].gold >= cost,
    shipCost,
  )
  await batch.getByTitle('暂停', { exact: true }).click()
  await batch.mouse.click(...coords(14, -6))
  const shipyard = batch.locator('.items h3')
  await shipyard.filter({ hasText: `队列 0 / ${QUEUE_LIMIT}` }).waitFor()
  await batch.getByRole('button', { name: '最大', exact: true }).click()
  const constructionShip = batch.locator('.item').filter({ hasText: '建造船' })
  assert.match(await constructionShip.innerText(), new RegExp(`×${QUEUE_LIMIT}[^]*${shipCost}`))
  const shipBudget = Number(await batch.locator('.funds b').innerText())
  await constructionShip.click()
  await shipyard.filter({ hasText: `队列 ${QUEUE_LIMIT} / ${QUEUE_LIMIT}` }).waitFor()
  assert.equal(await batch.locator('.queue span').count(), QUEUE_LIMIT)
  assert.equal(Number(await batch.locator('.funds b').innerText()), shipBudget - shipCost)
  assert.equal(await batch.locator('.item:enabled').count(), 0)
  assert.match(await batch.locator('.batch-hint').innerText(), /队列已满/)
  await batch.mouse.click(...coords(4, 0))
  assert.equal(
    await batch.getByRole('button', { name: '单个', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
}
