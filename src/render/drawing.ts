export const S = 16
export function canvas(w: number, h: number, options?: CanvasRenderingContext2DSettings) {
  const image = document.createElement('canvas')
  image.width = w
  image.height = h
  const c = image.getContext('2d', options)!
  c.imageSmoothingEnabled = false
  return c
}
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export function rect(c: Ctx, color: string, x: number, y: number, w: number, h: number) {
  c.fillStyle = color
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
}
// Integer scanlines keep the ridgelines and sprite silhouettes crisp at any zoom.
export function poly(c: Ctx, color: string, points: number[]) {
  const ys = points.filter((_, i) => i % 2)
  c.fillStyle = color
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    const row: number[] = []
    for (let i = 0; i < points.length; i += 2) {
      const j = (i + 2) % points.length,
        y1 = points[i + 1],
        y2 = points[j + 1]
      if ((y1 <= y && y < y2) || (y2 <= y && y < y1))
        row.push(Math.round(points[i] + ((y - y1) / (y2 - y1)) * (points[j] - points[i])))
    }
    row.sort((a, b) => a - b)
    for (let i = 0; i < row.length; i += 2) c.fillRect(row[i], y, row[i + 1] - row[i] + 1, 1)
  }
}
