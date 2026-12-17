import { buildingHalfSize, type Kind } from '../game/catalog'
import { W, H, buildingCenter, clamp, type Point } from '../game/model'
import type { Viewport } from './camera'

export { buildingHalfSize }

type Box = Point & { width: number; height: number }

// The camera projects integer tile boundaries, including while zooming and panning.
// Batch the visible lines rather than drawing a rectangle for every cell.
export function drawBuildGrid(c: CanvasRenderingContext2D, view: Viewport) {
  const { x, y, size, width, height } = view
  const left = Math.max(0, x),
    top = Math.max(0, y)
  const right = Math.min(width, x + W * size),
    bottom = Math.min(height, y + H * size)
  const firstCol = Math.max(0, Math.ceil(-x / size))
  const firstRow = Math.max(0, Math.ceil(-y / size))
  const lastCol = Math.min(W, Math.floor((width - x) / size))
  const lastRow = Math.min(H, Math.floor((height - y) / size))
  c.save()
  c.lineWidth = 1
  c.strokeStyle = '#092331'
  for (const major of [false, true]) {
    c.globalAlpha = (major ? 0.36 : 0.23) * clamp(size / 14, 0.24, 1)
    c.beginPath()
    for (let col = firstCol; col <= lastCol; col++) {
      if ((col % 5 === 0) !== major) continue
      const u = x + col * size
      c.moveTo(u, top)
      c.lineTo(u, bottom)
    }
    for (let row = firstRow; row <= lastRow; row++) {
      if ((row % 5 === 0) !== major) continue
      const v = y + row * size
      c.moveTo(left, v)
      c.lineTo(right, v)
    }
    c.stroke()
  }
  c.restore()
}

// The strategic icon has a minimum pixel size, but the footprint never grows.
export function buildingBox(view: Viewport, pos: Point, kind: Kind): Box {
  const center = buildingCenter(kind, pos)
  const half = buildingHalfSize(kind)
  const side = 2 * half * view.size
  return {
    ...view.screen({ x: center.x - half, y: center.y - half }),
    width: side,
    height: side,
  }
}

export function drawBuildingBox(c: CanvasRenderingContext2D, box: Box, valid?: boolean | 'planned') {
  const { x, y, width, height } = box
  const planned = valid === 'planned'
  const color = planned ? '#99ece8' : valid === undefined ? '#efffaf' : valid ? '#baff78' : '#ff6257'
  c.save()
  c.fillStyle = planned ? '#378d9b42' : color + (valid === undefined ? '17' : '37')
  c.fillRect(x, y, width, height)
  if (planned && width >= 16) c.setLineDash([4, 3])
  c.strokeStyle = '#101f28bc'
  c.lineWidth = 3.5
  c.strokeRect(x, y, width, height)
  c.strokeStyle = color
  c.lineWidth = 1.5
  c.strokeRect(x, y, width, height)
  // Short corner brackets help the outline stand out on busy terrain.
  const arm = Math.min(12, width / 5, height / 5)
  if (arm >= 4) {
    c.setLineDash([])
    c.lineWidth = 3
    c.beginPath()
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const u = dx === 1 ? x : x + width,
          v = dy === 1 ? y : y + height
        c.moveTo(u + dx * arm, v)
        c.lineTo(u, v)
        c.lineTo(u, v + dy * arm)
      }
    }
    c.stroke()
  }
  c.restore()
}

export function drawConstruction(c: CanvasRenderingContext2D, box: Box, progress: number) {
  const width = Math.round(clamp(box.width, 16, 100))
  const left = Math.round(box.x + (box.width - width) / 2)
  const top = Math.round(box.y) - 10
  const height = width < 26 ? 3 : 5
  c.save()
  c.fillStyle = '#101921'
  c.fillRect(left - 1, top - 1, width + 2, height + 2)
  c.fillStyle = '#674921'
  c.fillRect(left, top, width, height)
  c.fillStyle = '#ffc453'
  c.fillRect(left, top, width * progress, height)
  if (width >= 26) {
    c.fillStyle = '#ffecaa'
    c.fillRect(left, top, width * progress, 1)
    const base = Math.round(box.y + box.height) - 8
    c.fillStyle = '#192028'
    c.fillRect(left, base, width, 6)
    c.fillStyle = '#ffbb45'
    for (let offset = 2; offset < width - 6; offset += 9) {
      c.fillRect(left + offset + 2, base + 1, 4, 2)
      c.fillRect(left + offset, base + 3, 4, 2)
    }
  }
  c.restore()
}

export function drawBuildNumber(c: CanvasRenderingContext2D, box: Box, number: number, color: string) {
  if (box.width < 21) return
  c.save()
  c.font = 'bold 11px system-ui'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const label = String(number)
  const width = Math.max(15, Math.ceil(c.measureText(label).width) + 6)
  if (width <= box.width - 4) {
    const x = Math.round(box.x) + 2,
      y = Math.round(box.y) + 2
    c.fillStyle = '#10202df2'
    c.beginPath()
    c.roundRect(x, y, width, 15, 4)
    c.fill()
    c.fillStyle = color
    c.fillText(label, x + width / 2, y + 8)
  }
  c.restore()
}
