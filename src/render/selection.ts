import { clamp, type Point } from '../game/model'

export type SelectionMode = 'intersect' | 'contain'
export type SelectionRules = { right: SelectionMode; left: SelectionMode; preferUnits: boolean }
export const defaultSelection: SelectionRules = {
  right: 'intersect',
  left: 'contain',
  preferUnits: false,
}

export class SelectionDrag {
  end: Point
  additive = false
  private current: number[]

  constructor(
    readonly start: Point,
    private rules: SelectionRules,
    private initial: number[],
    private select: (ids: number[]) => void,
  ) {
    this.end = start
    this.current = initial
  }

  get mode() {
    return this.end.x < this.start.x ? this.rules.left : this.rules.right
  }

  hits(center: Point, half: number, square: boolean) {
    const left = Math.min(this.start.x, this.end.x),
      right = Math.max(this.start.x, this.end.x)
    const top = Math.min(this.start.y, this.end.y),
      bottom = Math.max(this.start.y, this.end.y)
    const { x, y } = center
    if (this.mode === 'contain')
      return x - half >= left && x + half <= right && y - half >= top && y + half <= bottom
    const dx = x - clamp(x, left, right),
      dy = y - clamp(y, top, bottom)
    return square ? Math.max(Math.abs(dx), Math.abs(dy)) <= half : dx * dx + dy * dy <= half * half
  }

  update(hits: number[], unitHits: number[]) {
    const ids = this.rules.preferUnits && unitHits.length ? unitHits : hits
    // Shift adds to the pre-drag selection, never to the previous frame's hits.
    const next = this.additive ? [...new Set([...this.initial, ...ids])] : ids
    if (next.length === this.current.length && next.every((id, i) => id === this.current[i])) return
    this.current = next
    this.select(next)
  }

  cancel() {
    this.select(this.initial)
  }

  draw(c: CanvasRenderingContext2D) {
    const { x, y } = this.start,
      w = this.end.x - x,
      h = this.end.y - y
    c.save()
    c.fillStyle = '#b3f75e26'
    c.fillRect(x, y, w, h)
    if (this.mode === 'contain') c.setLineDash([7, 5])
    c.strokeStyle = '#13251fc9'
    c.lineWidth = 3
    c.strokeRect(x, y, w, h)
    c.strokeStyle = '#dbffac'
    c.lineWidth = 1.5
    c.strokeRect(x, y, w, h)
    c.restore()
  }
}
