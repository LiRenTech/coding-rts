import { defs, building, isTower, trackedVehicle, type Kind } from '../game/catalog'
import { canvas } from './drawing'
import { mobilePen, type LayerArt } from './art/pen'
import { buildingArt } from './art/buildings'
import { landArt } from './art/land'
import { airArt } from './art/air'
import { seaArt } from './art/sea'
import { weaponsArt } from './art/weapons'

export { type LayerArt, TRACK_PITCH, chassisHalfSize } from './art/pen'

export { strategicIcon } from './art/icons'

export function spriteScale(kind: Kind) {
  if (isTower(kind) || kind === 'mine') return 1
  if (kind === 'builder') return 0.55
  if (kind === 'jet') return 0.72
  if (kind === 'destroyer') return 0.9
  return kind === 'hq' ? 1.23 : building(kind) ? 1.02 : kind === 'tank' ? 0.95 : 1.03
}
export function art(kind: Kind, p: number, part: LayerArt = 'whole', leftTrack = 0, rightTrack = 0) {
  const layer = defs[kind].layer
  if (layer === 'building') return buildingArt(kind, p, part)
  const pen = mobilePen(p, part)
  if (layer === 'air') airArt(kind, pen)
  else if (layer === 'land') landArt(kind, pen, leftTrack, rightTrack)
  else seaArt(kind, pen)
  // Tracked hulls and large ships share a rotating turret.
  if (trackedVehicle(kind) || kind === 'ship' || kind === 'cruiser') weaponsArt(kind, pen)
  return pen.c.canvas
}
// Only the small worker needs a closer crop in the menu.
export function portrait(kind: Kind, p: number) {
  const image = art(kind, p)
  if (kind === 'builder') {
    const c = canvas(22, 22)
    c.drawImage(image, -7, -7)
    return c.canvas
  }
  return image
}
