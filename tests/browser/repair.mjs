import assert from 'node:assert/strict'
import { selectStartingBuilder } from './setup.mjs'

export async function repair(batch) {
  const { coords } = await selectStartingBuilder(batch)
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
}
