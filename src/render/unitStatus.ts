import type { Viewport } from './camera'
import { buildingBox, drawBuildNumber, drawConstruction } from './buildGrid'
import { buildingHalfSize, defs } from '../game/catalog'
import { colors, playerName, clamp, teams, type Point, type Entity } from '../game/model'
import { TICKS_PER_SECOND } from '../game/rules'
import type { Frame } from './frame'

type Status = {
  screen: Point
  pos: Point
  detail: number
  far: boolean
  selectedUnit: boolean
  progress: number
  sequence: ReadonlyMap<number, number>
  hp: number
  box?: ReturnType<typeof buildingBox>
}
export function drawUnitStatus(
  c: CanvasRenderingContext2D,
  view: Viewport,
  frame: Frame,
  e: Entity,
  status: Status,
) {
  const {
    screen: { x, y },
    pos,
    detail,
    far,
    selectedUnit,
    progress,
    sequence,
    hp,
    box,
  } = status
  const s = view.size
  const { live, config } = frame
  const color = colors[config.slots[e.p].color]
  if (e.kind === 'hq' && (live || s < 4.5)) {
    const by = box
      ? box.y - 21
      : y - ((1 - detail) * Math.max(20, s * 2.7 + 11) + detail * (s * 2.3 + 10))
    c.font = 'bold 12px system-ui,sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = '#101a24ec'
    c.strokeStyle = color
    c.lineWidth = 1.4
    c.beginPath()
    const label = playerName(config.slots[e.p], e.p)
    const width = Math.max(28, Math.min(96, c.measureText(label).width + 10))
    c.roundRect(x - width / 2, by - 8, width, 17, 4)
    c.fill()
    c.stroke()
    c.fillStyle = 'white'
    c.fillText(label, x, by + 1, width - 8)
  } else if (e.kind === 'hq') {
    const mine = e.p === 0 && !config.watch
    const text =
      playerName(config.slots[e.p], e.p) +
      (mine ? '  ·  你' : '  ·  ' + teams[config.slots[e.p].team] + ' 队')
    c.font = 'bold 13px system-ui, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const tw = Math.ceil(c.measureText(text).width / 2) + 11
    const by = y - 2.5 * s - 21
    c.fillStyle = '#101a24ed'
    c.strokeStyle = color
    c.lineWidth = 1.8
    c.beginPath()
    c.roundRect(Math.round(x - tw), Math.round(by - 12), tw * 2, 25, 5)
    c.fill()
    c.stroke()
    c.fillStyle = color
    c.beginPath()
    c.moveTo(x - 5, by + 13)
    c.lineTo(x + 5, by + 13)
    c.lineTo(x, by + 18)
    c.fill()
    c.fillStyle = '#fff'
    c.fillText(text, x, by + 1)
  }
  if (e.buildRemaining) {
    const siteBox = box ?? buildingBox(view, pos, e.kind)
    drawConstruction(c, siteBox, progress)
    const number = sequence.get(e.id)
    if (number && sequence.size > 1)
      drawBuildNumber(c, siteBox, number, number === 1 ? '#ffcf70' : '#9ff6ed')
    return
  }
  if (live && (!far || selectedUnit) && (hp < defs[e.kind].hp || selectedUnit || e.queue.length)) {
    const half = buildingHalfSize(e.kind)
    const span = half ? Math.min(2.7, 1.8 * half) : e.kind === 'builder' ? 0.8 : 1.45
    const w = clamp(s * span, 18, 90)
    const y1 = half ? y - s * half - (e.queue.length ? 11 : 8) : y - s * (e.kind === 'builder' ? 0.7 : 1)
    c.fillStyle = '#0e1922'
    c.fillRect(x - w / 2 - 1, y1 - 1, w + 2, 5)
    c.fillStyle = hp < defs[e.kind].hp * 0.3 ? '#ff714a' : color
    c.fillRect(x - w / 2, y1, (w * hp) / defs[e.kind].hp, 3)
    if (e.queue.length) {
      c.fillStyle = '#ffed89'
      c.fillRect(x - w / 2, y1 + 4, (w * e.work) / (defs[e.queue[0]].seconds * TICKS_PER_SECOND), 2)
    }
  }
}
