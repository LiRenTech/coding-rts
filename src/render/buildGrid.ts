import type { Kind } from '../game/catalog'
import { W, H, clamp, type Point } from '../game/model'
import type { Viewport } from './camera'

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

// Every placeable building uses the same three-cell footprint, independent
// of the minimum on-screen size of a strategic icon.
export const BUILDING_HALF_SIZE = 1.5

// Round outward for the off-centre starting mine and factory.
export function buildingBox(view: Viewport, pos: Point, kind?: Kind): Box {
  const hq = kind === 'hq'
  // At extreme zoom-out, also enclose the minimum-size strategic icon.
  const half = Math.max(hq ? 2.5 : BUILDING_HALF_SIZE, (hq ? 9 : 4) / view.size)
  const left = Math.floor(pos.x - half),
    top = Math.floor(pos.y - half)
  return {
    ...view.screen({ x: left, y: top }),
    width: (Math.ceil(pos.x + half) - left) * view.size,
    height: (Math.ceil(pos.y + half) - top) * view.size,
  }
}

export function drawBuildingBox(c: CanvasRenderingContext2D, box: Box, valid?: boolean) {
  const { x, y, width, height } = box
  const color = valid === undefined ? '#efffaf' : valid ? '#baff78' : '#ff6257'
  c.save()
  c.fillStyle = color + (valid === undefined ? '17' : '37')
  c.fillRect(x, y, width, height)
  c.strokeStyle = '#101f28bc'
  c.lineWidth = 3.5
  c.strokeRect(x, y, width, height)
  c.strokeStyle = color
  c.lineWidth = 1.5
  c.strokeRect(x, y, width, height)
  // Short corner brackets help the outline stand out on busy terrain.
  const arm = Math.min(12, width / 5, height / 5)
  if (arm >= 4) {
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
