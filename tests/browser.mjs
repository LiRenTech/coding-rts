// Run against the production output at the same subpath GitHub Pages uses.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { openGame } from './browser/setup.mjs'
import { manual } from './browser/manual.mjs'
import { editor } from './browser/editor.mjs'
import { lobby } from './browser/lobby.mjs'
import { result } from './browser/result.mjs'
import { touch } from './browser/touch.mjs'
import { production } from './browser/production.mjs'
import { buildQueue } from './browser/buildQueue.mjs'
import { repair } from './browser/repair.mjs'

const scenarios = { manual, editor, lobby, result, touch, production, buildQueue, repair }
const requested = process.argv.slice(2)
const names = requested.length ? requested : Object.keys(scenarios)
for (const name of names)
  if (!Object.hasOwn(scenarios, name))
    throw new Error(`Unknown scenario ${name}. Choose from ${Object.keys(scenarios).join(', ')}`)

const server = await preview({
  base: '/coding-rts/',
  preview: { port: 4183, host: '127.0.0.1', strictPort: true },
})

try {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })

  try {
    for (const name of names) {
      const run = scenarios[name]
      console.log('Testing', name)
      const isTouch = run === touch
      const legacy = [production, buildQueue, repair].includes(run)
      const page = await browser.newPage(
        isTouch
          ? { viewport: { width: 390, height: 844 }, hasTouch: true }
          : { viewport: { width: 1440, height: 900 } },
      )
      try {
        const errors = []
        page.on('pageerror', (e) => errors.push(String(e)))
        page.on('response', (r) => {
          if (!r.ok() && r.status() !== 304) errors.push(r.status() + ' ' + r.url())
        })
        page.on('console', (msg) => {
          if (msg.type() === 'error') console.log('console', msg.text())
        })

        if (!legacy && !isTouch) page.setDefaultTimeout(6500)
        await openGame(page, { legacy })
        if (legacy) {
          assert.equal(await page.getByRole('combobox', { name: 'P2 控制方式' }).innerText(), '中等 AI')
          assert.match(await page.getByRole('combobox', { name: 'P4 控制方式' }).innerText(), /自编 AI/)
        }
        await run(page)
        assert.deepEqual(errors, [])
      } finally {
        await page.context().close()
      }
    }
    console.log('Passed', names.length, 'browser scenarios')
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
