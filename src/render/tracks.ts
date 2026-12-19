import { angularDelta } from '../game/angles'
import type { Entity } from '../game/model'
import { chassisHalfSize, spriteScale, TRACK_PITCH } from './art'
import { S } from './drawing'

const phase = (distance: number) => ((Math.round(distance) % TRACK_PITCH) + TRACK_PITCH) % TRACK_PITCH

// Integrate on simulation snapshots, even off-screen. Only sampling the
// interpolated distance changes the visible links, never the render rate.
export class TankTracks {
  private leftStart = 0
  private rightStart = 0
  private leftStep = 0
  private rightStep = 0
  left = 0
  right = 0

  advance(from: Entity, to: Entity) {
    this.leftStart += this.leftStep
    this.rightStart += this.rightStep
    const turn = angularDelta(from.angle, to.angle)
    const heading = from.angle + turn / 2
    const forward = (to.x - from.x) * Math.cos(heading) + (to.y - from.y) * Math.sin(heading)
    const travel = (forward * S) / spriteScale(to.kind)
    // The outside belt travels farther by the arc at its centreline.
    const bend = turn * (chassisHalfSize(to.kind) - 2)
    this.leftStep = travel + bend
    this.rightStep = travel - bend
  }

  sample(blend: number) {
    const left = phase(this.leftStart + this.leftStep * blend)
    const right = phase(this.rightStart + this.rightStep * blend)
    if (this.left === left && this.right === right) return false
    this.left = left
    this.right = right
    return true
  }
}
