import { isTower, trackedVehicle, type Kind } from './catalog'
import { clamp } from './model'

export const rotatingTop = (kind: Kind) =>
  kind === 'hq' ||
  trackedVehicle(kind) ||
  kind === 'ship' ||
  kind === 'destroyer' ||
  kind === 'cruiser' ||
  isTower(kind)
export const angularDelta = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from))
export function turn(from: number, to: number, limit: number) {
  return from + clamp(angularDelta(from, to), -limit, limit)
}
export const interpolateAngle = (from: number, to: number, t: number) =>
  from + angularDelta(from, to) * t
