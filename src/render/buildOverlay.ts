import { planRow } from '../game/construction'
import type { Viewport } from './camera'
import { buildingBox, drawBuildingBox, drawBuildGrid, drawBuildNumber } from './buildGrid'
import { spriteScale } from './art'
import { defs, type Kind } from '../game/catalog'
import { colors, inside, isEnemyHQ, visibleTowerRange, type Point, type Config } from '../game/model'
import { BUILD_RANGE, HQ_PROTECTION_RADIUS } from '../game/rules'
import type { Frame, Ring } from './frame'
import type { UnitLayer } from './unitLayer'

export class BuildOverlay {
  constructor(
    private hud: CanvasRenderingContext2D,
    private view: Viewport,
    private units: UnitLayer,
  ) {}
  private drawBlueprint(
    config: Config,
    kind: Kind,
    pos: Point,
    valid: boolean | 'planned',
    number?: number,
  ) {
    const box = buildingBox(this.view, pos, kind)
    const { x, y, width, height } = box
    if (x + width < 0 || y + height < 0 || x > this.view.width || y > this.view.height) return
    const c = this.hud
    const planned = valid === 'planned'
    if (width >= 12) {
      c.save()
      if (planned) {
        c.fillStyle = '#102e42a8'
        c.fillRect(x, y, width, height)
      }
      const sprite = this.units.texture(kind, config.slots[0].color).source.resource
      const size = sprite.width * this.view.zoom * spriteScale(kind)
      c.imageSmoothingEnabled = false
      c.globalAlpha = planned ? 0.49 : valid ? 0.8 : 0.45
      c.drawImage(sprite, x + (width - size) / 2, y + (height - size) / 2, size, size)
      c.restore()
    }
    drawBuildingBox(c, box, valid)
    if (number) drawBuildNumber(c, box, number, planned ? '#9ff6ed' : '#caff95')
  }
  private drawRange(config: Config, pos: Point, kind: Kind, owner: number) {
    const { range } = defs[kind]
    if (range <= 0) return
    const c = this.hud
    const { x, y } = this.view.screen(pos)
    const radius = range * this.view.size
    // A circle can extend on screen from an off-screen building.
    if (
      x + radius < 0 ||
      y + radius < 0 ||
      x - radius > this.view.width ||
      y - radius > this.view.height
    )
      return
    c.save()
    c.beginPath()
    c.arc(x, y, radius, 0, 2 * Math.PI)
    c.strokeStyle = kind === 'repairTower' ? '#65f7b4' : colors[config.slots[owner].color]
    c.lineWidth = 2
    c.stroke()
    c.restore()
  }
  private drawTowerRanges(config: Config, selected: Set<number>) {
    for (const id of selected) {
      const tower = this.units.tokens.get(id)?.to
      if (!tower) continue
      const range = visibleTowerRange(config, tower)
      if (!range) continue
      this.drawRange(config, tower, tower.kind, tower.p)
    }
  }

  drawPlans(frame: Frame, selectedSet: Set<number>, ring: Ring) {
    const { build, config, state, builders, live } = frame,
      c = this.hud
    const sequence = new Map<number, number>()
    if (live) {
      if (build) {
        drawBuildGrid(c, this.view)
        for (const e of state.entities) {
          if (isEnemyHQ(config, 0, e)) ring(e, HQ_PROTECTION_RADIUS, '#ff5958', 1, '#ff183f50')
          if (e.kind === 'repairTower' && e.p === 0 && !e.buildRemaining)
            ring(e, defs.repairTower.range, '#65f7b480', 1, '#65f7b410')
        }
      }
      if (!config.watch) {
        for (const unit of builders)
          ring(unit, BUILD_RANGE, '#a5ed83', 1, build ? '#a5ed831c' : undefined)
        // Shared sites have one label. Prefer the order of the selected crew.
        const queues = Object.entries(state.buildQueues).sort(
          ([a], [b]) => Number(selectedSet.has(+b)) - Number(selectedSet.has(+a)),
        )
        for (const [, queue] of queues)
          queue?.forEach((id, i) => {
            if (!sequence.has(id)) sequence.set(id, i + 1)
          })
        for (const plan of state.plans)
          this.drawBlueprint(config, plan.kind, plan, 'planned', sequence.get(plan.id))
      }
      this.drawTowerRanges(config, selectedSet)
    }
    return sequence
  }
  preview(frame: Frame, mouse?: Point, buildStart?: Point) {
    const { build, config, builders, state } = frame
    if (!build || !mouse) return ''
    const pointer = this.view.position(mouse),
      start = buildStart ?? pointer
    if (!inside(start.x, start.y)) return ''
    const row = planRow(
      frame,
      {
        type: 'build',
        ids: builders.map((u) => u.id),
        kind: build,
        ...start,
        end: buildStart ? pointer : undefined,
      },
      state.plans,
    )
    const last = row.at(-1)
    if (last) this.drawRange(config, last.pos, build, 0)
    let error = ''
    let count = 0,
      cost = 0
    for (const item of row) {
      if ('error' in item) {
        error = item.error
        this.drawBlueprint(config, build, item.pos, false)
      } else {
        if (!item.plan.existing) cost += defs[build].cost
        count++
        this.drawBlueprint(config, build, item.pos, true, row.length > 1 ? count : undefined)
      }
    }
    if (count && row.length > 1) {
      const skip = row.length - count
      return `${count} 座 · ${cost} 金，逐座扣费${skip ? ' · 跳过 ' + skip + ' 处' : ''} · 松开确认`
    } else if (cost > state.players[0].gold) {
      return '点击规划 · 金币足够后自动开工 · 拖动成排'
    }

    return error
  }
}
