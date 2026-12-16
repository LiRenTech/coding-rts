import { angularDelta, turn, rotatingTop } from './angles'
import { Paths, neighbors, pathsFor } from './pathfinding'
import { planBuild } from './construction'
import { advance, armed, launch, profiles, validTarget } from './projectiles'
import { createEntity, createScenario } from './scenario'
import { defs, building, production, type Kind } from './catalog'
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
  type Point,
  type State,
  type Snapshot,
  type Config,
  type Entity,
  type Order,
  type Terrain,
} from './model'

type Task = {
  site?: Entity
  dest?: number
  target?: number
  moving?: boolean
  next?: Point
  reload: number
  focus?: number
  sequence?: number
}
const point = (e: Point) => ({ x: e.x, y: e.y })
export class Engine {
  readonly map: Terrain
  readonly state: State
  private paths: Paths
  private serial: number
  private effectId = 0
  private tasks = new Map<number, Task>()
  private noticeUntil = 0
  constructor(readonly config: Config) {
    const { map, state } = createScenario(config.seed, config.slots.length)
    this.map = map
    this.state = state
    this.paths = pathsFor(map)
    this.serial = state.entities.length
    for (const e of state.entities) this.tasks.set(e.id, { reload: 0 })
  }
  private add(p: number, kind: Kind, pos: Point) {
    const e = createEntity(++this.serial, p, kind, pos)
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
    for (const e of this.state.entities) {
      if (!canSeeIndicators(this.config, e.p)) continue
      const task = this.tasks.get(e.id)!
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
    return { ...this.state, goals }
  }
  hasDestination(id: number) {
    return this.tasks.get(id)?.dest !== undefined
  }
  buildTarget(id: number) {
    return this.tasks.get(id)?.site?.id ?? null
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
  order(p: number, cmd: Order) {
    const st = this.state,
      player = st.players[p]
    if (!player?.alive || st.winner !== null || !cmd || typeof cmd !== 'object') return
    if (cmd.type === 'build' || cmd.type === 'assist') {
      const plan = planBuild(this, p, cmd)
      if (typeof plan === 'string') return this.warn(p, plan)
      let site = plan.existing
      if (!site) {
        if (cmd.type !== 'build') return
        player.gold -= defs[cmd.kind].cost
        const centre = idx(plan.pos.x, plan.pos.y)
        if (!st.clearedSites.some((s) => s.site === centre && (s.kind === 'hq' || cmd.kind !== 'hq')))
          st.clearedSites.push({ site: centre, kind: cmd.kind })
        site = this.add(p, cmd.kind, plan.pos)
        site.hp = 1
        site.buildRemaining = defs[cmd.kind].seconds * TICKS_PER_SECOND
        this.effect('buildStart', site)
      }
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
    const size = Math.ceil(Math.sqrt(units.length))
    units.forEach((e, k) => {
      const task = this.tasks.get(e.id)!
      if (cmd.type === 'stop') {
        this.tasks.set(e.id, { reload: task.reload, sequence: task.sequence })
        return
      }
      let pos: Point
      if (cmd.type === 'attack') {
        const target = this.byId(cmd.target)
        if (!target || !this.isEnemy(p, target.p) || !validTarget(e.kind, target)) return
        pos = target
      } else {
        if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y) || !inside(cmd.x, cmd.y)) return
        pos = {
          x: cmd.x + ((k % size) - (size - 1) / 2) * 1.35,
          y: cmd.y + (Math.floor(k / size) - (size - 1) / 2) * 1.35,
        }
      }
      const dest = this.paths.destination(defs[e.kind].layer, e, pos)
      const target = cmd.type === 'attack' ? cmd.target : undefined
      if (
        task.site ||
        dest !== task.dest ||
        target !== task.target ||
        task.moving !== (cmd.type === 'move')
      )
        this.tasks.set(e.id, {
          dest,
          target,
          moving: cmd.type === 'move',
          reload: task.reload,
          sequence: task.sequence,
        })
    })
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
    if (!t.next) t.next = this.paths.next(layer, e, t.dest)
    const goal = t.next,
      d = distance(goal, e),
      v = speed * (1 / TICKS_PER_SECOND)
    if (d > 0.01) {
      const bearing = Math.atan2(goal.y - e.y, goal.x - e.x)
      const rate = layer === 'air' ? 0.5 : layer === 'sea' ? 0.22 : e.kind === 'heavy' ? 0.27 : 0.36
      e.angle = turn(e.angle, bearing, rate)
      // An ordered target can be tracked while the chassis follows the path.
      const tracked = t.target ? this.byId(t.target) : undefined
      const look = tracked ? Math.atan2(tracked.y - e.y, tracked.x - e.x) : e.angle
      e.aim = rotatingTop(e.kind) ? turn(e.aim, look, 0.52) : e.angle
    }
    if (d <= v) {
      e.x = goal.x
      e.y = goal.y
      t.next = undefined
      if (idx(e.x, e.y) === t.dest) {
        t.dest = undefined
        t.moving = false
      }
    } else {
      const nextX = e.x + ((goal.x - e.x) * v) / d
      const nextY = e.y + ((goal.y - e.y) * v) / d
      if (!canEnter(layer, this.map.tiles[idx(nextX, nextY)])) {
        t.next = undefined
        return
      }
      e.x = nextX
      e.y = nextY
    }
  }
  private act(e: Entity) {
    const st = this.state,
      t = this.tasks.get(e.id)!,
      s = defs[e.kind]
    if (t.reload > 0) t.reload--
    const manual = !this.config.watch && e.p === 0
    const explicit = t.target ? st.entities.find((u) => u.id === t.target && u.hp > 0) : undefined
    if (t.target && !explicit) {
      t.target = undefined
      if (manual) {
        t.dest = undefined
        t.next = undefined
      }
    }
    if (explicit && !building(explicit.kind) && st.tick % 6 === 0) {
      t.dest = this.paths.destination(s.layer, e, explicit)
    }
    if (t.moving) {
      this.move(e, t)
      return
    }
    const inRange = (u: Entity) =>
      distance(e, u) <= s.range + (e.kind === 'hq' ? 0 : building(u.kind) ? 1.25 : 0.15)
    let target = explicit && inRange(explicit) ? explicit : undefined
    // A manual attack should pursue the clicked target even when another enemy is closer.
    if (!target && !(manual && explicit)) {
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
    if (!target) {
      t.focus = undefined
      this.move(e, t)
      return
    }
    t.focus = target.id
    const bearing = Math.atan2(target.y - e.y, target.x - e.x)
    e.aim = turn(e.aim, bearing, rotatingTop(e.kind) ? 0.52 : 0.43)
    if (!rotatingTop(e.kind)) e.angle = e.aim
    if (Math.abs(angularDelta(e.aim, bearing)) > 0.12 || !armed(e.kind)) return
    const round = t.reload ? s.cooldown - t.reload : 0
    if (round >= (profiles[e.kind].burst ?? 1)) return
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
    if (--site.buildRemaining === 0) {
      site.hp = defs[site.kind].hp
      this.effect('construction', site)
    }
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
          if (inside(x, y) && canEnter(layer, this.map.tiles[idx(x, y)])) {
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
    for (const e of [...st.entities]) {
      if (e.hp <= 0 || e.buildRemaining) continue
      if (st.tick % TICKS_PER_SECOND === 0) st.players[e.p].gold += defs[e.kind].income
      if (e.queue.length) this.produce(e)
      if (armed(e.kind)) this.act(e)
      else if (!building(e.kind)) {
        const task = this.tasks.get(e.id)!
        if (task.site) working.push({ worker: e, task })
        else this.move(e, task)
      }
    }
    for (const { worker, task } of working) this.workOnSite(worker, task)
    for (const { task } of working) {
      if (task.site!.hp <= 0 || !task.site!.buildRemaining) {
        task.site = task.dest = task.next = undefined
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
    const teams = new Set(st.players.flatMap((pl, p) => (pl.alive ? [this.config.slots[p].team] : [])))
    if (teams.size <= 1) st.winner = [...teams][0] ?? -1
  }
}
