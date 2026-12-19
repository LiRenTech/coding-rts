import assert from 'node:assert/strict'

export async function openGame(page, { legacy = false } = {}) {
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

  if (legacy)
    await page.addInitScript(() => {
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
  await page.goto(process.env.GAME_URL ?? 'http://127.0.0.1:4183/coding-rts/')

  await page.locator('.stage canvas').first().waitFor()
}
export function controls(page) {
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
  const stage = page.locator('.stage')
  const segments = page.locator('.strength-segment')
  const join = (p, team) => page.getByRole('button', { name: `P${p} 加入 ${team} 队` }).click()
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
  const waitForFit = async () => {
    const { width, height } = await stage.boundingBox()
    const fit = Math.round((100 * Math.min(width / 224, height / 168)) / 16) + '%'
    await page.waitForFunction((z) => document.querySelector('.zoom b').textContent === z, fit)
  }
  async function changedArea(clip) {
    const frame = await page.screenshot({ clip })
    await page.waitForTimeout(340)
    const next = await page.screenshot({ clip })
    assert.ok(!frame.equals(next), 'animated region must change')
  }
  const completed = () =>
    page.evaluate(() => window.played.flatMap((s) => (s.completion ? [s.completion] : [])))

  return {
    click,
    title,
    field,
    choose,
    snap,
    stage,
    segments,
    join,
    drag,
    waitForLine,
    waitForFit,
    changedArea,
    completed,
  }
}

export async function sidebarControls(page) {
  const { stage, title } = controls(page)
  const lobby = await stage.boundingBox()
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

  return { lobby, sidebar, setSidebar }
}

export async function camera(page) {
  const stage = page.locator('.stage')
  const { x, y, width, height } = await stage.boundingBox()
  const pitch = Math.min(width / 224, height / 168)
  const overview = (point) => [
    x + width / 2 + (point.x - 112) * pitch,
    y + height / 2 + (point.y - 84) * pitch,
  ]
  const coords = (u, v) => [x + width / 2 + u * 24, y + height / 2 + v * 24]

  return { x, y, width, height, coords, pitch, overview }
}

export async function selectStartingBuilder(batch) {
  await batch.locator('button.seed').click()
  await batch.locator('.seed-bar input').fill('427681')
  await batch.getByTitle('应用种子').click()
  await batch.getByText('开始对局', { exact: true }).click()
  await batch.getByTitle('暂停', { exact: true }).click()
  await batch.waitForTimeout(950)

  const cameraInfo = await camera(batch)
  await batch.mouse.click(...cameraInfo.coords(0, -4))
  return cameraInfo
}
