import { turn } from './angles'
import { planBuild, planRow } from './construction'
import { defs, buildingHalfSize, type Kind } from './catalog'
import { idx, distance, type Point, type Entity, type Order } from './model'
import { BUILD_RANGE, TICKS_PER_SECOND } from './rules'
import type { Simulation, Task } from './simulation'
import { move } from './movement'

type BuildCommand = Extract<Order, { type: 'build' | 'assist' | 'cancelBuild' }>

function startSite(sim: Simulation, p: number, kind: Kind, pos: Point, id?: number) {
  const st = sim.state
  st.players[p].gold -= defs[kind].cost
  const centre = idx(pos.x, pos.y)
  if (
    !st.clearedSites.some((s) => s.site === centre && buildingHalfSize(s.kind) >= buildingHalfSize(kind))
  )
    st.clearedSites.push({ site: centre, kind })
  const site = sim.add(p, kind, pos, id)
  site.hp = 1
  site.buildRemaining = defs[kind].seconds * TICKS_PER_SECOND
  sim.effect('buildStart', site)
  return site
}

export function buildOrder(task: Task) {
  const queue = task.pending?.slice() ?? []
  if (task.site) queue.unshift(task.site.id)
  return queue
}

function queueBuild(sim: Simulation, cmd: Extract<Order, { type: 'build' | 'assist' }>) {
  const batch = new Map<Entity, number[]>()
  let skipped = 0,
    reason = ''
  if (cmd.type === 'assist') {
    const plan = planBuild(sim, 0, cmd)
    if (typeof plan === 'string') return sim.warn(0, plan)
    for (const { worker } of plan.assignments) batch.set(worker, [cmd.target])
  } else {
    const row = planRow(sim, cmd, [...sim.plans.values()])
    for (const item of row) {
      if ('error' in item) {
        skipped++
        reason = item.error
        continue
      }
      let id = item.plan.existing?.id ?? item.reserved?.id
      if (id === undefined) {
        id = sim.nextId()
        sim.plans.set(id, { id, kind: cmd.kind, ...item.pos })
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
    const old = sim.tasks.get(worker.id)
    const pending = [...new Set([...first, ...(old ? buildOrder(old) : [])])]
    const task: Task = { reload: 0, pending }
    sim.tasks.set(worker.id, task)
    resumeBuild(sim, worker, task)
  }
  if (skipped) sim.warn(0, batch.size ? '已跳过 ' + skipped + ' 处不可用位置' : reason)
  else if (batch.size) sim.state.notice = ''
}

function resumeBuild(sim: Simulation, worker: Entity, task: Task) {
  while (!task.site && task.pending?.length) {
    const id = task.pending[0]
    const next = sim.plans.get(id)
    if (next && sim.state.players[0].gold < defs[next.kind].cost) return
    const plan = planBuild(
      sim,
      0,
      next
        ? { type: 'build', id: worker.id, kind: next.kind, x: next.x, y: next.y }
        : { type: 'assist', ids: [worker.id], target: id },
    )
    task.pending.shift()
    if (typeof plan === 'string') {
      if (next) sim.warn(0, '跳过' + defs[next.kind].name + ' · ' + plan)
      continue
    }
    // The first worker promotes a blueprint. All helpers then find that
    // same physical site by ID, without paying or clearing ground again.
    task.site = plan.existing ?? startSite(sim, 0, next!.kind, plan.pos, id)
    sim.plans.delete(id)
    task.dest = plan.assignments[0].dest
  }
}

export function prunePlans(sim: Simulation) {
  if (!sim.plans.size) return
  const claimed = new Set<number>()
  for (const task of sim.tasks.values()) for (const id of task.pending ?? []) claimed.add(id)
  for (const id of sim.plans.keys()) if (!claimed.has(id)) sim.plans.delete(id)
}

export function issueBuildOrder(sim: Simulation, p: number, cmd: BuildCommand) {
  const manual = p === 0 && !sim.config.watch
  if (cmd.type === 'cancelBuild') {
    if (!manual || !Array.isArray(cmd.ids)) return
    for (const id of new Set(cmd.ids)) {
      const worker = sim.byId(id),
        task = sim.tasks.get(id)
      if (worker?.p !== p || !task?.pending?.includes(cmd.target)) continue
      task.pending = task.pending.filter((target) => target !== cmd.target)
      resumeBuild(sim, worker, task)
    }
    prunePlans(sim)
    return
  }
  if (manual) return queueBuild(sim, cmd)
  const plan = planBuild(sim, p, cmd)
  if (typeof plan === 'string') return sim.warn(p, plan)
  const site =
    plan.existing ?? (cmd.type === 'build' ? startSite(sim, p, cmd.kind, plan.pos) : undefined)
  if (!site) return
  for (const { worker, dest } of plan.assignments) {
    if (sim.tasks.get(worker.id)?.site !== site) sim.tasks.set(worker.id, { site, dest, reload: 0 })
  }
}

export function workOnSite(sim: Simulation, worker: Entity, task: Task) {
  const site = task.site!
  if (site.hp <= 0 || !site.buildRemaining) return
  if (distance(worker, site) > BUILD_RANGE) {
    task.dest ??= sim.paths.withinRange(defs[worker.kind].layer, worker, site, BUILD_RANGE) ?? undefined
    move(sim, worker, task)
    if (distance(worker, site) > BUILD_RANGE) return
  }
  task.dest = task.next = undefined
  worker.angle = worker.aim = turn(worker.angle, Math.atan2(site.y - worker.y, site.x - worker.x), 0.36)
  buildStep(sim, site)
  return site
}

export function buildStep(sim: Simulation, site: Entity) {
  if (--site.buildRemaining === 0) {
    site.hp = defs[site.kind].hp
    sim.effect('construction', site)
  }
}

export function resumeQueues(sim: Simulation) {
  const st = sim.state
  // Only resume after all crews worked, so a helper cannot spend two
  // construction ticks in a single step. Skip sites finished by another crew.
  if (!sim.config.watch) {
    for (const worker of st.entities) {
      if (worker.p !== 0 || worker.hp <= 0) continue
      const task = sim.tasks.get(worker.id)
      if (!task?.pending?.length) continue
      for (let i = task.pending.length - 1; i >= 0; i--) {
        const id = task.pending[i]
        if (sim.plans.has(id)) continue
        const site = sim.byId(id)
        if (!site?.buildRemaining || site.hp <= 0) task.pending.splice(i, 1)
      }
      resumeBuild(sim, worker, task)
    }
  }
}
