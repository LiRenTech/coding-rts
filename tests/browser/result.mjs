import assert from 'node:assert/strict'
import { controls } from './setup.mjs'

export async function result(page) {
  const { click, title, choose, snap, segments } = controls(page)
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
}
