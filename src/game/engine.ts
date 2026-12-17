import { angularDelta, turn, rotatingTop } from './angles'
import { Paths, neighbors, pathsFor, type Route } from './pathfinding'
import { firingPositions, formation } from './formation'
import { planBuild, planRow } from './construction'
import { autoRepairTarget, repairError } from './repair'
import { advance, armed, launch, profiles, validTarget } from './projectiles'
import { createEntity, createScenario } from './scenario'
import { BOMB_SEARCH_RANGE, defs, building, buildingHalfSize, production, type Kind } from './catalog'
import {
  H,
  W,
  idx,
  cell,
  inside,
  distance,
  canEnter,
  areEnemies,
  canSeeIndicators,
  BUILD_RANGE,
  CAP,
  TICKS_PER_SECOND,
  QUEUE_LIMIT,
  trainableCount,
  type Blueprint,
  type Point,
  type State,
  type Snapshot,
  type Config,
  type Entity,
  type Order,
  type RepairGoal,
  type Terrain,
} from './model'

type SquadOrder = Point & { routes: Map<number, Route> }
type Task = {
  site?: Entity
  repair?: { target: Entity; manual: boolean; active: boolean }
  pending?: number[]
  dest?: number
  via?: number
  squad?: SquadOrder
  target?: number
  moving?: boolean
  next?: Point
  station?: { target: number; pos?: Point }
  reload: number
  focus?: number
  sequence?: number
}
const point = (e: Point) => ({ x: e.x, y: e.y })
function stepToward(from: Point, goal: Point, d: number, budget: number) {
  return d <= budget
    ? goal
    : {
        x: from.x + ((goal.x - from.x) * budget) / d,
        y: from.y + ((goal.y - from.y) * budget) / d,
      }
}

export class Engine {
  readonly map: Terrain
  readonly state: State
  private paths: Paths
  private serial: number
  private effectId = 0
  private tasks = new Map<number, Task>()
  private plans = new Map<number, Blueprint>()
  private noticeUntil = 0
  constructor(readonly config: Config) {
    const { map, state } = createScenario(config.seed, config.slots.length)
    this.map = map
    this.state = state
    this.paths = pathsFor(map)
    this.serial = state.entities.length
    for (const e of state.entities) this.tasks.set(e.id, { reload: 0 })
  }
  private add(p: number, kind: Kind, pos: Point, id = ++this.serial) {
    const e = createEntity(id, p, kind, pos)
    this.tasks.set(e.id, { reload: 0 })
    this.state.entities.push(e)
    return e
  }
  private effect(type: 'buildStart' | 'construction' | 'boom' | 'ready', e: Entity) {
    this.state.fx.push({
      id: ++this.effectId,
      ...(type === 'boom' ? { type, kind: e.kind, aim: e.aim, eliminated: e.hp > 0 } : { type }),
      source: e.id,
      p: e.p,
      tick: this.state.tick,
      ...point(e),
    })
  }
  snapshot(): Snapshot {
    const goals: Snapshot['goals'] = {}
    const buildQueues: Snapshot['buildQueues'] = {}
    for (const e of this.state.entities) {
      if (!canSeeIndicators(this.config, e.p)) continue
      const task = this.tasks.get(e.id)!
      if (e.kind === 'repairTower') {
        const goal = this.repairGoal(e.id)
        if (goal) goals[e.id] = goal
        continue
      }
      if (task.pending?.length || task.site) {
        buildQueues[e.id] = this.buildOrder(task)
      }
      if (task.site) {
        goals[e.id] = { type: 'build', target: task.site.id }
        continue
      }
      // A directed order takes precedence over incidental encounters along the way.
      const target = task.target ?? (task.dest === undefined ? task.focus : undefined)
      if (target !== undefined) {
        if (this.tasks.has(target)) goals[e.id] = { type: 'attack', target }
      } else if (task.dest !== undefined) {
        goals[e.id] = { type: 'move', dest: task.dest }
      }
    }
    return { ...this.state, goals, buildQueues, plans: [...this.plans.values()] }
  }
  hasDestination(id: number) {
    return this.tasks.get(id)?.dest !== undefined
  }
  buildTarget(id: number) {
    return this.tasks.get(id)?.site?.id ?? null
  }
  repairGoal(id: number): RepairGoal | undefined {
    const repair = this.tasks.get(id)?.repair
    if (!repair) return
    return { type: 'repair', target: repair.target.id, manual: repair.manual, active: repair.active }
  }
  isEnemy(p: number, q: number) {
    return areEnemies(this.config, p, q)
  }
  private byId(id: number) {
    return this.state.entities.find((e) => e.id === id)
  }
  private warn(p: number, message: string) {
    if (p === 0 && !this.config.watch) {
      this.state.notice = message
      this.noticeUntil = this.state.tick + 23
    }
  }
  private startSite(p: number, kind: Kind, pos: Point, id?: number) {
    const st = this.state
    st.players[p].gold -= defs[kind].cost
    const centre = idx(pos.x, pos.y)
    if (
      !st.clearedSites.some(
        (s) => s.site === centre && buildingHalfSize(s.kind) >= buildingHalfSize(kind),
      )
    )
      st.clearedSites.push({ site: centre, kind })
    const site = this.add(p, kind, pos, id)
    site.hp = 1
    site.buildRemaining = defs[kind].seconds * TICKS_PER_SECOND
    this.effect('buildStart', site)
    return site
  }
  private buildOrder(task: Task) {
    const queue = task.pending?.slice() ?? []
    if (task.site) queue.unshift(task.site.id)
    return queue
  }
  private queueBuild(cmd: Extract<Order, { type: 'build' | 'assist' }>) {
    const batch = new Map<Entity, number[]>()
    let skipped = 0,
      reason = ''
    if (cmd.type === 'assist') {
      const plan = planBuild(this, 0, cmd)
      if (typeof plan === 'string') return this.warn(0, plan)
      for (const { worker } of plan.assignments) batch.set(worker, [cmd.target])
    } else {
      const row = planRow(this, cmd, [...this.plans.values()])
      for (const item of row) {
        if ('error' in item) {
          skipped++
          reason = item.error
          continue
        }
        let id = item.plan.existing?.id ?? item.reserved?.id
        if (id === undefined) {
          id = ++this.serial
          this.plans.set(id, { id, kind: cmd.kind, ...item.pos })
        }
        for (const { worker } of item.plan.assignments) {
          if (!batch.has(worker)) batch.set(worker, [])
          batch.get(worker)!.push(id)
        }
      }
    }
    // Insert the whole gesture once. Reusing a queued site promotes it,
    // and a paid site keeps its ID, hit points and partial progress.
    for (const [worker, first] of batch) {
      const old = this.tasks.get(worker.id)
      const pending = [...new Set([...first, ...(old ? this.buildOrder(old) : [])])]
      const task: Task = { reload: 0, pending }
      this.tasks.set(worker.id, task)
      this.resumeBuild(worker, task)
    }
    if (skipped) this.warn(0, batch.size ? '已跳过 ' + skipped + ' 处不可用位置' : reason)
    else if (batch.size) this.state.notice = ''
  }
  private resumeBuild(worker: Entity, task: Task) {
    while (!task.site && task.pending?.length) {
      const id = task.pending[0]
      const next = this.plans.get(id)
      if (next && this.state.players[0].gold < defs[next.kind].cost) return
      const plan = planBuild(
        this,
        0,
        next
          ? { type: 'build', id: worker.id, kind: next.kind, x: next.x, y: next.y }
          : { type: 'assist', ids: [worker.id], target: id },
      )
      task.pending.shift()
      if (typeof plan === 'string') {
        if (next) this.warn(0, '跳过' + defs[next.kind].name + ' · ' + plan)
        continue
      }
      // The first worker promotes a blueprint. All helpers then find that
      // same physical site by ID, without paying or clearing ground again.
      task.site = plan.existing ?? this.startSite(0, next!.kind, plan.pos, id)
      this.plans.delete(id)
      task.dest = plan.assignments[0].dest
    }
  }
  private prunePlans() {
    if (!this.plans.size) return
    const claimed = new Set<number>()
    for (const task of this.tasks.values()) for (const id of task.pending ?? []) claimed.add(id)
    for (const id of this.plans.keys()) if (!claimed.has(id)) this.plans.delete(id)
  }
  order(p: number, cmd: Order) {
    const st = this.state,
      player = st.players[p]
    if (!player?.alive || st.winner !== null || !cmd || typeof cmd !== 'object') return
    const manual = p === 0 && !this.config.watch
    if (cmd.type === 'repair') {
      const ids = new Set('id' in cmd ? [cmd.id] : Array.isArray(cmd.ids) ? cmd.ids : [])
      const target = cmd.target === null ? undefined : this.byId(cmd.target)
      if (cmd.target !== null && !target) return this.warn(p, '维修目标不存在')
      for (const tower of st.entities) {
        if (tower.p !== p || tower.kind !== 'repairTower' || tower.hp <= 0 || !ids.has(tower.id))
          continue
        if (tower.buildRemaining) {
          this.warn(p, '维修塔楼尚未完工')
          continue
        }
        const task = this.tasks.get(tower.id)!
        if (!target) {
          task.repair = undefined
          continue
        }
        const error = repairError(tower, target)
        if (error) this.warn(p, error)
        else
          task.repair = {
            target,
            manual: true,
            active: task.repair?.target === target && task.repair.active,
          }
      }
      return
    }
    if (cmd.type === 'cancelBuild') {
      if (!manual || !Array.isArray(cmd.ids)) return
      for (const id of new Set(cmd.ids)) {
        const worker = this.byId(id),
          task = this.tasks.get(id)
        if (worker?.p !== p || !task?.pending?.includes(cmd.target)) continue
        task.pending = task.pending.filter((target) => target !== cmd.target)
        this.resumeBuild(worker, task)
      }
      this.prunePlans()
      return
    }
    if (cmd.type === 'build' || cmd.type === 'assist') {
      if (manual) return this.queueBuild(cmd)
      const plan = planBuild(this, p, cmd)
      if (typeof plan === 'string') return this.warn(p, plan)
      const site =
        plan.existing ?? (cmd.type === 'build' ? this.startSite(p, cmd.kind, plan.pos) : undefined)
      if (!site) return
      for (const { worker, dest } of plan.assignments) {
        if (this.tasks.get(worker.id)?.site !== site)
          this.tasks.set(worker.id, { site, dest, reload: 0 })
      }
      return
    }
    if (cmd.type === 'train') {
      const requested = 'id' in cmd && cmd.count !== undefined ? cmd.count : 1
      if (!Number.isSafeInteger(requested) || requested <= 0) return
      const ids = new Set('id' in cmd ? [cmd.id] : Array.isArray(cmd.ids) ? cmd.ids : [])
      const factories = st.entities
        .filter(
          (e) =>
            e.p === p && ids.has(e.id) && !e.buildRemaining && production[e.kind]?.includes(cmd.kind),
        )
        .sort((a, b) => a.queue.length - b.queue.length)
      if (!factories.length) return
      const cost = defs[cmd.kind].cost
      let used = st.entities.reduce(
        (n, e) => n + (e.p === p ? (building(e.kind) ? e.queue.length : 1) : 0),
        0,
      )
      for (const fac of factories) {
        if (fac.queue.length >= QUEUE_LIMIT) {
          if (fac === factories[0]) this.warn(p, '生产队列已满')
          break
        }
        const slots = Math.min(requested, QUEUE_LIMIT - fac.queue.length)
        const count = trainableCount(cmd.kind, slots, player.gold, CAP - used)
        if (!count) return this.warn(p, player.gold < cost ? '金币不足' : '已达到单位上限')
        player.gold -= cost * count
        for (let i = 0; i < count; i++) fac.queue.push(cmd.kind)
        used += count
      }
      return
    }
    if (!['move', 'advance', 'attack', 'stop'].includes(cmd.type) || !Array.isArray(cmd.ids)) return
    const ids = new Set(cmd.ids.slice(0, CAP))
    const units = st.entities.filter((e) => e.p === p && !building(e.kind) && ids.has(e.id))
    if (!units.length) return
    const enemy = cmd.type === 'attack' ? this.byId(cmd.target) : undefined
    if (cmd.type === 'attack' && (!enemy || !this.isEnemy(p, enemy.p))) return
    let squad: SquadOrder | undefined
    if (cmd.type === 'move' || cmd.type === 'advance') {
      if (!inside(cmd.x, cmd.y) || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return
      // Bots may repeat an order every second. Keep the original slots even
      // after arrival, when the heading to the group's centre is unstable.
      const previous = this.tasks.get(units[0].id)?.squad
      squad =
        previous &&
        previous.x === cmd.x &&
        previous.y === cmd.y &&
        previous.routes.size === units.length &&
        units.every((u) => this.tasks.get(u.id)?.squad === previous)
          ? previous
          : { ...point(cmd), routes: formation(this.paths, units, cmd) }
    }
    const flight: Entity[] = []
    units.forEach((e) => {
      const task = this.tasks.get(e.id)!
      if (cmd.type === 'stop') {
        this.tasks.set(e.id, { reload: task.reload, sequence: task.sequence })
        return
      }
      if (enemy && !validTarget(e.kind, enemy)) return
      const route = enemy ? this.paths.route(defs[e.kind].layer, e, enemy) : squad?.routes.get(e.id)
      if (!route) return
      if (squad && task.squad === squad && task.dest === undefined && idx(e.x, e.y) === route.dest)
        return
      const target = enemy?.id
      if (
        task.site ||
        task.pending?.length ||
        route.dest !== task.dest ||
        target !== task.target ||
        task.moving !== (cmd.type === 'move')
      ) {
        this.tasks.set(e.id, {
          ...route,
          squad,
          target,
          moving: cmd.type === 'move',
          reload: task.reload,
          sequence: task.sequence,
        })
        if (enemy && building(enemy.kind) && defs[e.kind].layer === 'air' && e.kind !== 'bombPlane')
          flight.push(e)
      } else task.squad = squad
    })
    if (manual) this.prunePlans()
    if (enemy && flight.length) this.assignStations(flight, enemy)
  }
  private produce(e: Entity) {
    const kind = e.queue[0]
    if (!kind || ++e.work < defs[kind].seconds * TICKS_PER_SECOND) return
    const layer = defs[kind].layer,
      start = idx(e.x, e.y)
    const options = neighbors(start)
      // A ship leaving a port cannot jump a strip of land into a separate pond.
      .filter((i) => layer !== 'sea' || canEnter(layer, this.map.tiles[i]))
      .flatMap((i) => neighbors(i))
      .filter((i) => canEnter(layer, this.map.tiles[i]))
    let chosen = cell(start),
      best = -Infinity
    for (const i of options) {
      const pos = cell(i)
      let weight = -distance(pos, { x: W / 2, y: H / 2 }) * 0.05
      for (const u of this.state.entities) {
        if (distance(u, pos) < (building(u.kind) ? 1.95 : 1.1)) weight -= 2
      }
      if (weight > best) {
        best = weight
        chosen = pos
      }
    }
    this.effect('ready', this.add(e.p, kind, chosen))
    e.work = 0
    e.queue.shift()
  }
  private move(e: Entity, t: Task) {
    if (t.dest === undefined) return
    const { speed, layer } = defs[e.kind]
    const start = point(e)
    let remaining = speed / TICKS_PER_SECOND
    // Leave a bend as soon as we enter its tile. Two units being pushed apart
    // can otherwise keep fighting over the exact same centre indefinitely.
    if (t.next && idx(e.x, e.y) === idx(t.next.x, t.next.y)) t.next = undefined
    // Carry unused distance through any waypoints reached during this tick.
    while (remaining > 1e-9) {
      const cached = t.next
      t.next ??= this.paths.next(layer, e, t.dest, t.via, t.station?.pos)
      const d = distance(e, t.next)
      const step = stepToward(e, t.next, d, remaining)
      // Separation may have pushed us off the previously checked segment.
      if (!this.paths.clear(layer, e, step)) {
        t.next = undefined
        if (!cached) break
        continue
      }
      e.x = step.x
      e.y = step.y
      if (d > remaining) break
      t.next = undefined
      if (idx(e.x, e.y) === t.dest) {
        t.dest = undefined
        t.moving = false
        break
      }
      if (!d) break
      remaining -= d
    }
    if (distance(start, e) < 1e-9) return
    const bearing = Math.atan2(e.y - start.y, e.x - start.x)
    const rate = layer === 'air' ? 0.5 : layer === 'sea' ? 0.22 : e.kind === 'heavy' ? 0.27 : 0.36
    e.angle = turn(e.angle, bearing, rate)
    // An ordered target can be tracked while the chassis follows the path.
    const tracked = t.target ? this.byId(t.target) : undefined
    const look = tracked ? Math.atan2(tracked.y - e.y, tracked.x - e.x) : e.angle
    e.aim = rotatingTop(e.kind) ? turn(e.aim, look, 0.52) : e.angle
  }
  private assignStations(flight: Entity[], target: Entity) {
    const occupied: Point[] = []
    for (const { station } of this.tasks.values()) {
      if (station?.target === target.id && station.pos) occupied.push(station.pos)
    }
    for (const [unit, pos] of firingPositions(this.map, flight, target, occupied)) {
      const task = this.tasks.get(unit.id)!
      task.station = { target: target.id, pos }
      task.next = undefined
    }
  }
  private positionAircraft(e: Entity, task: Task, objective?: Entity, engaged?: Entity) {
    if (!objective || !building(objective.kind)) {
      if (task.station) task.station = task.next = undefined
      return
    }
    // An advance order can encounter a building without an explicit attack order.
    if (task.station?.target !== objective.id) this.assignStations([e], objective)
    // Start shooting on entering range, then strafe into place while aiming.
    const pos = task.station?.pos
    if (engaged !== objective || !pos || !this.paths.clear('air', e, pos)) return
    const step = stepToward(e, pos, distance(e, pos), defs[e.kind].speed / TICKS_PER_SECOND)
    e.x = step.x
    e.y = step.y
    task.next = undefined
  }
  private nextBombTarget(plane: Entity) {
    let closest: Entity | undefined
    let range = BOMB_SEARCH_RANGE
    for (const enemy of this.state.entities) {
      if (enemy.hp <= 0 || !this.isEnemy(plane.p, enemy.p) || !validTarget(plane.kind, enemy)) continue
      const separation = distance(plane, enemy)
      if (separation <= range) {
        closest = enemy
        range = separation
      }
    }
    return closest
  }
  private act(e: Entity) {
    const st = this.state,
      t = this.tasks.get(e.id)!,
      s = defs[e.kind]
    if (t.reload > 0) t.reload--
    const manual = !this.config.watch && e.p === 0
    const bombing = e.kind === 'bombPlane'
    let explicit = t.target ? st.entities.find((u) => u.id === t.target && u.hp > 0) : undefined
    if (t.target && !explicit) {
      t.target = undefined
      t.station = t.next = undefined
      if (manual || bombing) t.dest = t.squad?.routes.get(e.id)?.dest
      if (manual && bombing) {
        explicit = this.nextBombTarget(e)
        if (explicit) {
          t.target = explicit.id
          t.dest = this.paths.destination('air', e, explicit)
          t.via = undefined
        }
      }
    }
    if (explicit && !building(explicit.kind) && st.tick % 6 === 0) {
      const dest = this.paths.destination(s.layer, e, explicit)
      if (dest !== t.dest) t.next = undefined
      t.dest = dest
    }
    if (t.moving) {
      this.move(e, t)
      return
    }
    const inRange = (u: Entity) =>
      distance(e, u) <= s.range + (e.kind === 'hq' || bombing ? 0 : building(u.kind) ? 1.25 : 0.15)
    let target = explicit && inRange(explicit) ? explicit : undefined
    // A manual attack should pursue the clicked target even when another enemy is closer.
    if (!target && !((manual || bombing) && explicit)) {
      let score = Infinity
      for (const u of st.entities) {
        if (
          u.hp <= 0 ||
          !this.isEnemy(e.p, u.p) ||
          Math.abs(e.x - u.x) > s.range + 1.25 ||
          !validTarget(e.kind, u) ||
          !inRange(u)
        )
          continue
        const priority =
          distance(e, u) + (defs[u.kind].damage === 0 ? 2 : 0) - (t.focus === u.id ? 0.5 : 0)
        if (priority < score) {
          score = priority
          target = u
        }
      }
    }
    if (!bombing && s.layer === 'air' && t.dest !== undefined)
      this.positionAircraft(e, t, explicit ?? target, target)
    if (!target) {
      t.focus = undefined
      this.move(e, t)
      return
    }
    t.focus = target.id
    const bearing = Math.atan2(target.y - e.y, target.x - e.x)
    if (bombing) {
      if (this.paths.clear('air', e, target)) {
        const step = stepToward(e, target, distance(e, target), s.speed / TICKS_PER_SECOND)
        e.x = step.x
        e.y = step.y
        t.next = undefined
      }
    } else {
      e.aim = turn(e.aim, bearing, rotatingTop(e.kind) ? 0.52 : 0.43)
      if (!rotatingTop(e.kind)) e.angle = e.aim
      if (Math.abs(angularDelta(e.aim, bearing)) > 0.12) return
    }
    if (!armed(e.kind)) return
    const round = t.reload ? s.cooldown - t.reload : 0
    if (round >= (profiles[e.kind].burst ?? 1)) return
    if (manual && bombing && !explicit) {
      if (t.dest === undefined) t.squad = undefined
      t.target = target.id
      t.dest = this.paths.destination('air', e, target)
      t.via = undefined
    }
    if (!t.reload) t.reload = s.cooldown
    const sequence = t.sequence ?? 0
    t.sequence = sequence + 1
    const bullet = launch(++this.effectId, st.tick, e, target, sequence, round)
    st.projectiles.push(bullet)
    st.fx.push({
      ...bullet.start,
      id: bullet.id,
      type: 'shot',
      p: e.p,
      source: e.id,
      kind: e.kind,
      angle: bearing,
      sequence,
      tick: st.tick,
    })
  }
  private workOnSite(worker: Entity, task: Task) {
    const site = task.site!
    if (site.hp <= 0 || !site.buildRemaining) return
    if (distance(worker, site) > BUILD_RANGE) {
      task.dest ??=
        this.paths.withinRange(defs[worker.kind].layer, worker, site, BUILD_RANGE) ?? undefined
      this.move(worker, task)
      if (distance(worker, site) > BUILD_RANGE) return
    }
    task.dest = task.next = undefined
    worker.angle = worker.aim = turn(
      worker.angle,
      Math.atan2(site.y - worker.y, site.x - worker.x),
      0.36,
    )
    this.buildStep(site)
    return site
  }
  private buildStep(site: Entity) {
    if (--site.buildRemaining === 0) {
      site.hp = defs[site.kind].hp
      this.effect('construction', site)
    }
  }
  private support(tower: Entity, working: Set<Entity>) {
    const task = this.tasks.get(tower.id)!
    const current = task.repair
    if (
      !current ||
      repairError(tower, current.target) ||
      (!current.manual && current.target.buildRemaining && !working.has(current.target))
    ) {
      const target = autoRepairTarget(tower, this.state.entities, this.config, working)
      task.repair = target && { target, manual: false, active: true }
    }
    if (!task.repair) return
    const { target } = task.repair
    task.repair.active = !target.buildRemaining || working.has(target)
    if (!task.repair.active) return
    if (target.buildRemaining) this.buildStep(target)
    else
      target.hp = Math.min(
        defs[target.kind].hp,
        target.hp + defs.repairTower.repairPerSecond / TICKS_PER_SECOND,
      )
  }
  private separate() {
    // Local separation avoids stacking when a squad funnels over a bridge.
    const units = this.state.entities.filter((u) => !building(u.kind))
    for (let i = 0; i < units.length; i++) {
      const a = units[i],
        layer = defs[a.kind].layer
      for (let k = 0; k < i; k++) {
        const b = units[k]
        if (Math.abs(a.x - b.x) > 1.05 || Math.abs(a.y - b.y) > 1.05 || defs[b.kind].layer !== layer)
          continue
        const d = distance(a, b)
        const spacing = 1.05 - (a.kind === 'builder' ? 0.26 : 0) - (b.kind === 'builder' ? 0.26 : 0)
        if (d >= spacing) continue
        const angle = d < 0.001 ? a.id : Math.atan2(a.y - b.y, a.x - b.x)
        const push = (u: Entity, dir: number) => {
          const step = (spacing - d) * dir * 0.28
          const x = u.x + Math.cos(angle) * step,
            y = u.y + Math.sin(angle) * step
          // A second worker joining at the edge must not push the first one out of range.
          const site = this.tasks.get(u.id)?.site
          if (site && distance(u, site) <= BUILD_RANGE && distance({ x, y }, site) > BUILD_RANGE) return
          if (this.paths.clear(layer, u, { x, y })) {
            u.x = x
            u.y = y
          }
        }
        push(a, 1)
        push(b, -1)
      }
    }
  }
  step() {
    const st = this.state
    if (st.winner !== null) return
    st.tick++
    if (st.tick > this.noticeUntil) st.notice = ''
    // Keep completed flight segments until even a batched 8× frame can draw them.
    st.fx = st.fx.filter((f) => st.tick - f.tick < 6)
    st.projectiles = st.projectiles.filter((projectile) => {
      const impact = advance(projectile, st, this.config)
      if (!impact) return true
      st.fx.push({
        ...point(projectile),
        id: ++this.effectId,
        type: 'impact',
        p: projectile.p,
        tick: st.tick,
        projectile,
        hits: impact.hits,
      })
      return false
    })
    // Finish construction after normal actions: a completed site activates next tick,
    // regardless of whether its workers were produced before or after it.
    const working: { worker: Entity; task: Task }[] = []
    const towers: Entity[] = []
    for (const e of [...st.entities]) {
      if (e.hp <= 0 || e.buildRemaining) continue
      if (st.tick % TICKS_PER_SECOND === 0) st.players[e.p].gold += defs[e.kind].income
      if (e.queue.length) this.produce(e)
      if (e.kind === 'repairTower') towers.push(e)
      else if (armed(e.kind)) this.act(e)
      else if (!building(e.kind)) {
        const task = this.tasks.get(e.id)!
        if (task.site) working.push({ worker: e, task })
        else this.move(e, task)
      }
    }
    const sites = new Set<Entity>()
    for (const { worker, task } of working) {
      const site = this.workOnSite(worker, task)
      if (site) sites.add(site)
    }
    for (const tower of towers) this.support(tower, sites)
    for (const { task } of working) {
      if (task.site!.hp <= 0 || !task.site!.buildRemaining) {
        task.site = task.dest = task.next = undefined
      }
    }
    // Only resume after all crews worked, so a helper cannot spend two
    // construction ticks in a single step. Skip sites finished by another crew.
    if (!this.config.watch) {
      for (const worker of st.entities) {
        if (worker.p !== 0 || worker.hp <= 0) continue
        const task = this.tasks.get(worker.id)
        if (!task?.pending?.length) continue
        for (let i = task.pending.length - 1; i >= 0; i--) {
          const id = task.pending[i]
          if (this.plans.has(id)) continue
          const site = this.byId(id)
          if (!site?.buildRemaining || site.hp <= 0) task.pending.splice(i, 1)
        }
        this.resumeBuild(worker, task)
      }
    }
    this.separate()
    // A production site keeps its owner in play even while it is being built.
    const surviving = new Set<number>()
    for (const e of st.entities) {
      if (e.hp > 0 && (!building(e.kind) || production[e.kind])) surviving.add(e.p)
    }
    st.players.forEach((player, p) => {
      if (!surviving.has(p)) player.alive = false
    })
    st.entities = st.entities.filter((e) => {
      if (e.hp > 0 && st.players[e.p].alive) return true
      this.tasks.delete(e.id)
      this.effect('boom', e)
      return false
    })
    for (const tower of towers) {
      const task = this.tasks.get(tower.id)
      const target = task?.repair?.target
      if (task && target && (!st.players[target.p].alive || repairError(tower, target)))
        task.repair = undefined
    }
    this.prunePlans()
    const teams = new Set(st.players.flatMap((pl, p) => (pl.alive ? [this.config.slots[p].team] : [])))
    if (teams.size <= 1) st.winner = [...teams][0] ?? -1
  }
}
