import { paintGround, S } from './ground'
import { W, H, type Terrain } from '../game/model'
self.onmessage = ({ data }: MessageEvent<Terrain>) => {
  const surface = new OffscreenCanvas(W * S, H * S)
  const ctx = surface.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  paintGround(data, ctx, S, 'skip')
  const bitmap = surface.transferToImageBitmap()
  self.postMessage(bitmap, { transfer: [bitmap] })
}
