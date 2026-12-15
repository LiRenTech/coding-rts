import { angularDelta, turn, rotatingTop } from './angles'
import { generate, Paths, neighbors } from './map'
import {
  H,
  W,
  idx,
  cell,
  inside,
  distance,
  clamp,
  defs,
  building,
  stat,
  canEnter,
  production,
  placement,
  CAP,
  type Point,
  type State,
  type Config,
  type Entity,
  type Kind,
  type Order,
  type Terrain,
} from './model'

type Task = {
  dest?: number
  target?: number
  moving?: boolean
  next?: Point
  reload: number
  focus?: number
}
const point = (e: Point) => ({ x: e.x, y: e.y })
export class Engine {
  readonly map: Terrain
  readonly state: State
  private paths: Paths
  private serial = 0
  private tasks = new Map<number, Task>()
  private noticeUntil = 0
  constructor(readonly config: Config) {
    this.map = generate(config.seed, config.slots.length)
    this.paths = new Paths(this.map)
    this.state = {
      tick: 0,
      entities: [],
      fx: [],
      winner: null,
      notice: '',
      players: config.slots.map(() => ({ gold: 480, kills: 0, alive: true })),
    }
    this.map.starts.forEach(({ x, y }, p) => {
      const sign = x < W / 2 ? 1 : -1,
        side = y < H / 2 ? 1 : -1
      this.add(p, 'hq', { x, y })
      this.add(p, 'factory', { x: x + 3.7 * sign, y: y + 0.25 * side })
      this.add(p, 'mine', { x: x - 3.45 * sign, y: y + 1 * side })
      for (const dx of [-1.5, 0.5, 2.5])
        this.add(p, 'tank', { x: x + dx * sign, y: y + (3.2 - Math.abs(dx) * 0.14) })
    })
  }
  private add(p: number, kind: Kind, pos: Point) {
    const e: Entity = {
      id: ++this.serial,
      p,
      kind,
      ...point(pos),
      hp: defs[kind][2],
      angle: pos.x < W / 2 ? 0 : Math.PI,
      aim: building(kind) ? -Math.PI / 2 : pos.x < W / 2 ? 0 : Math.PI,
      queue: [],
      work: 0,
    }
    this.tasks.set(e.id, { reload: 0 })
    this.state.entities.push(e)
    if (this.state.tick > 0) this.state.fx.push({ type: 'spawn', p, tick: this.state.tick, ...point(e) })
    return e
  }
  private foes(p: number, q: number) {
    return this.config.slots[p].team !== this.config.slots[q].team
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
    if (cmd.type === 'build') {
      if (!inside(cmd.x, cmd.y) || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return
      const pos = cell(idx(cmd.x, cmd.y))
      const err = placement(this.map, st, p, cmd.kind, pos)
      if (err) return this.warn(p, err)
      player.gold -= defs[cmd.kind][1]
      this.add(p, cmd.kind, pos)
      return
    }
    if (cmd.type === 'train') {
      const fac = this.byId(cmd.id)
      if (!fac || fac.p !== p || !production[fac.kind]?.includes(cmd.kind)) return
      if (player.gold < defs[cmd.kind][1]) return this.warn(p, '金币不足')
      if (fac.queue.length >= 5) return this.warn(p, '生产队列已满')
      if (
        st.entities.reduce((n, e) => n + (e.p === p ? (building(e.kind) ? e.queue.length : 1) : 0), 0) >=
        CAP
      )
        return this.warn(p, '已达到单位上限')
      player.gold -= defs[cmd.kind][1]
      fac.queue.push(cmd.kind)
      return
    }
    if (!['move', 'advance', 'attack', 'stop'].includes(cmd.type) || !Array.isArray(cmd.ids)) return
    const ids = new Set(cmd.ids.slice(0, CAP))
    const units = st.entities.filter((e) => e.p === p && !building(e.kind) && ids.has(e.id))
    const size = Math.ceil(Math.sqrt(units.length))
    units.forEach((e, k) => {
      const task = this.tasks.get(e.id)!
      if (cmd.type === 'stop') {
        this.tasks.set(e.id, { reload: task.reload })
        return
      }
      let pos: Point
      if (cmd.type === 'attack') {
        const target = this.byId(cmd.target)
        if (!target || !this.foes(p, target.p) || !this.validTarget(e, target)) return
        pos = target
      } else {
        if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y) || !inside(cmd.x, cmd.y)) return
        pos = {
          x: cmd.x + ((k % size) - (size - 1) / 2) * 1.35,
          y: cmd.y + (Math.floor(k / size) - (size - 1) / 2) * 1.35,
        }
      }
      const dest = this.paths.destination(defs[e.kind][8], e, pos)
      const target = cmd.type === 'attack' ? cmd.target : undefined
      if (dest !== task.dest || target !== task.target || task.moving !== (cmd.type === 'move'))
        this.tasks.set(e.id, { dest, target, moving: cmd.type === 'move', reload: task.reload })
    })
  }
  private validTarget(e: Entity, other: Entity) {
    const a = defs[e.kind][9],
      b = defs[other.kind][8]
    return a === 'all' || (a === 'surface' && b !== 'air') || a === b
  }
  private produce(e: Entity) {
    const kind = e.queue[0]
    if (!kind || ++e.work < defs[kind][7] * 10) return
    const layer = defs[kind][8],
      start = idx(e.x, e.y)
    const options = neighbors(start)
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
    this.add(e.p, kind, chosen)
    e.work = 0
    e.queue.shift()
  }
  private move(e: Entity, t: Task) {
    if (t.dest === undefined) return
    const { speed, layer } = stat(e.kind)
    if (!t.next) t.next = this.paths.next(layer, e, t.dest)
    const goal = t.next,
      d = distance(goal, e),
      v = speed * 0.1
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
      e.x += ((goal.x - e.x) * v) / d
      e.y += ((goal.y - e.y) * v) / d
    }
  }
  private act(e: Entity) {
    const st = this.state,
      t = this.tasks.get(e.id)!,
      s = stat(e.kind)
    if (t.reload > 0) t.reload--
    let explicit = t.target ? this.byId(t.target) : undefined
    if (t.target && !explicit) t.target = undefined
    if (explicit && !building(explicit.kind) && st.tick % 6 === 0) {
      t.dest = this.paths.destination(s.layer, e, explicit)
    }
    if (t.moving) {
      this.move(e, t)
      return
    }
    const inRange = (u: Entity) => distance(e, u) <= s.range + (building(u.kind) ? 1.25 : 0.15)
    let target = explicit && inRange(explicit) ? explicit : undefined
    if (!target) {
      let score = Infinity
      for (const u of st.entities) {
        if (
          u.hp <= 0 ||
          !this.foes(e.p, u.p) ||
          Math.abs(e.x - u.x) > s.range + 1.25 ||
          !this.validTarget(e, u) ||
          !inRange(u)
        )
          continue
        const priority = distance(e, u) + (defs[u.kind][5] === 0 ? 2 : 0) - (t.focus === u.id ? 0.5 : 0)
        if (priority < score) {
          score = priority
          target = u
        }
      }
    }
    if (!target) {
      this.move(e, t)
      return
    }
    t.focus = target.id
    const bearing = Math.atan2(target.y - e.y, target.x - e.x)
    e.aim = turn(e.aim, bearing, rotatingTop(e.kind) ? 0.52 : 0.43)
    if (!rotatingTop(e.kind)) e.angle = e.aim
    if (t.reload > 0 || Math.abs(angularDelta(e.aim, bearing)) > 0.12) return
    t.reload = s.cooldown
    target.hp -= s.damage
    if (target.hp <= 0) st.players[e.p].kills++
    st.fx.push({ type: 'shot', p: e.p, tick: st.tick, ...point(e), to: point(target) })
  }
  private separate() {
    // Local separation avoids stacking when a squad funnels over a bridge.
    const units = this.state.entities.filter((u) => !building(u.kind))
    for (let i = 0; i < units.length; i++) {
      const a = units[i],
        layer = defs[a.kind][8]
      for (let k = 0; k < i; k++) {
        const b = units[k]
        if (Math.abs(a.x - b.x) > 1.05 || Math.abs(a.y - b.y) > 1.05 || defs[b.kind][8] !== layer)
          continue
        const d = distance(a, b)
        if (d >= 1.05) continue
        const angle = d < 0.001 ? a.id : Math.atan2(a.y - b.y, a.x - b.x)
        const push = (u: Entity, dir: number) => {
          const step = (1.05 - d) * dir * 0.28
          const x = u.x + Math.cos(angle) * step,
            y = u.y + Math.sin(angle) * step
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
    // The worker batches up to four steps at 8×. Keep the first sound in each batch.
    st.fx = st.fx.filter((f) => st.tick - f.tick < (f.type === 'shot' ? 4 : 6))
    for (const e of [...st.entities]) {
      if (e.hp <= 0) continue
      if (st.tick % 10 === 0) st.players[e.p].gold += e.kind === 'mine' ? 10 : e.kind === 'hq' ? 9 : 0
      if (e.queue.length) this.produce(e)
      if (defs[e.kind][5] > 0) this.act(e)
    }
    this.separate()
    for (const e of st.entities) if (e.hp <= 0 && e.kind === 'hq') st.players[e.p].alive = false
    st.entities = st.entities.filter((e) => {
      if (e.hp > 0 && st.players[e.p].alive) return true
      this.tasks.delete(e.id)
      st.fx.push({ type: 'boom', p: e.p, tick: st.tick, ...point(e) })
      return false
    })
    const teams = new Set(st.players.flatMap((pl, p) => (pl.alive ? [this.config.slots[p].team] : [])))
    if (teams.size <= 1) st.winner = [...teams][0] ?? -1
  }
  bot(p: number) {
    const st = this.state,
      slot = this.config.slots[p],
      style = slot.style
    const own = st.entities.filter((e) => e.p === p),
      home = own.find((e) => e.kind === 'hq')
    if (!home || style === 'custom') return
    const army = own.filter((e) => !building(e.kind)),
      fac = own.find((e) => e.kind === 'factory')
    const enemies = st.entities.filter((e) => this.foes(p, e.p))
    const hqs = enemies
      .filter((e) => e.kind === 'hq')
      .sort((a, b) => distance(a, home) - distance(b, home))
    const target = hqs[0]
    if (!target) return
    const gold = () => st.players[p].gold
    const build = (kind: Kind) => {
      if (gold() < defs[kind][1]) return
      for (let radius = 4; radius < 10; radius++)
        for (let i = 0; i < 16; i++) {
          const angle = (i * Math.PI) / 8 + Math.atan2(target.y - home.y, target.x - home.x)
          const pos = cell(
            idx(
              clamp(home.x + Math.cos(angle) * radius, 0, W - 1),
              clamp(home.y + Math.sin(angle) * radius, 0, H - 1),
            ),
          )
          if (!placement(this.map, st, p, kind, pos)) {
            this.order(p, { type: 'build', kind, ...pos })
            return
          }
        }
    }
    const air = own.find((e) => e.kind === 'airfield')
    const threatenedByAir = enemies.some((e) => defs[e.kind][8] === 'air' && distance(e, home) < 16)
    const needAA = threatenedByAir && !air && !own.some((e) => e.kind === 'aa')
    const saveForAir = !air && st.tick >= (style === 'rush' ? 510 : 370) && army.length >= 4
    const expand =
      own.filter((e) => e.kind === 'mine').length < 2 &&
      st.tick > (style === 'rush' ? 340 : 180) &&
      army.length >= 3
    if (!fac && !air) build('factory')
    else if (needAA) build('aa')
    else if (!air && (style === 'air' || saveForAir) && gold() >= 480) build('airfield')
    else if (expand) build('mine')
    else if (!saveForAir && !own.some((e) => e.kind === 'turret') && st.tick > 240 && gold() > 340)
      build('turret')
    if (air && !air.queue.length && !expand)
      this.order(p, {
        type: 'train',
        id: air.id,
        kind: style === 'air' && st.tick % 30 === 0 ? 'bomber' : 'heli',
      })
    if (fac && !fac.queue.length && !needAA && !saveForAir && !expand) {
      const kind = style === 'heavy' || (style === 'balanced' && st.tick % 30 === 0) ? 'heavy' : 'tank'
      if (!air || gold() > 240) this.order(p, { type: 'train', id: fac.id, kind })
    }
    const threat = enemies.find((e) => !building(e.kind) && distance(e, home) < 7)
    const wave = style === 'rush' ? 4 : style === 'heavy' ? 6 : 5
    const idle = army.filter((e) => this.tasks.get(e.id)?.dest === undefined)
    if (threat) {
      const defenders = army.filter((e) => distance(e, home) < 12)
      this.order(p, { type: 'advance', ids: defenders.map((e) => e.id), ...point(threat) })
    } else if (idle.length >= wave || st.tick > 250 || army.some((e) => distance(e, home) > 10)) {
      this.order(p, { type: 'attack', ids: idle.map((e) => e.id), target: target.id })
    }
  }
}
