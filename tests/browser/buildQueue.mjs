import assert from 'node:assert/strict'
import { selectStartingBuilder } from './setup.mjs'

export async function buildQueue(batch) {
  const { coords } = await selectStartingBuilder(batch)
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
}
