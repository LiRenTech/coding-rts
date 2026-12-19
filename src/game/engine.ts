import { advance, armed } from './projectiles'
import { createScenario } from './scenario'
import { defs, building, production } from './catalog'
import {
  canSeeIndicators,
  type Snapshot,
  type Config,
  type Entity,
  type Order,
  type RepairGoal,
} from './model'
import { TICKS_PER_SECOND } from './rules'
import { Simulation, point, type Task } from './simulation'
import { issueBuildOrder, buildOrder, resumeQueues, prunePlans, workOnSite } from './buildQueue'
import { issueRepairOrder, support, repairError } from './repair'
import { train, produce } from './production'
import { issueUnitOrder, move, separate } from './movement'
import { act } from './targeting'

export class Engine {
  protected readonly sim: Simulation
  constructor(
    readonly config: Config,
    scene = createScenario(config.seed, config.slots.length),
  ) {
    this.sim = new Simulation(config, scene)
  }
  get map() {
    return this.sim.map
  }
  get state() {
    return this.sim.state
  }
  snapshot(): Snapshot {
    const goals: Snapshot['goals'] = {}
    const buildQueues: Snapshot['buildQueues'] = {}
    for (const e of this.state.entities) {
      if (!canSeeIndicators(this.config, e.p)) continue
      const task = this.sim.tasks.get(e.id)!
      if (e.kind === 'repairTower') {
        const goal = this.repairGoal(e.id)
        if (goal) goals[e.id] = goal
        continue
      }
      if (task.pending?.length || task.site) {
        buildQueues[e.id] = buildOrder(task)
      }
      if (task.site) {
        goals[e.id] = { type: 'build', target: task.site.id }
        continue
      }
      // A directed order takes precedence over incidental encounters along the way.
      const target = task.target ?? (task.dest === undefined ? task.focus : undefined)
      if (target !== undefined) {
        if (this.sim.tasks.has(target)) goals[e.id] = { type: 'attack', target }
      } else if (task.dest !== undefined) {
        goals[e.id] = { type: 'move', dest: task.dest }
      }
    }
    return { ...this.state, goals, buildQueues, plans: [...this.sim.plans.values()] }
  }
  hasDestination(id: number) {
    return this.sim.tasks.get(id)?.dest !== undefined
  }
  buildTarget(id: number) {
    return this.sim.tasks.get(id)?.site?.id ?? null
  }
  repairGoal(id: number): RepairGoal | undefined {
    const repair = this.sim.tasks.get(id)?.repair
    if (!repair) return
    return { type: 'repair', target: repair.target.id, manual: repair.manual, active: repair.active }
  }
  isEnemy(p: number, q: number) {
    return this.sim.isEnemy(p, q)
  }
  order(p: number, cmd: Order) {
    const st = this.state,
      player = st.players[p]
    if (!player?.alive || st.winner !== null || !cmd || typeof cmd !== 'object') return

    const sim = this.sim
    switch (cmd.type) {
      case 'repair':
        return issueRepairOrder(sim, p, cmd)
      case 'cancelBuild':
      case 'build':
      case 'assist':
        return issueBuildOrder(sim, p, cmd)
      case 'train':
        return train(sim, p, cmd)
      case 'move':
      case 'advance':
      case 'attack':
      case 'stop':
        issueUnitOrder(sim, p, cmd)
        if (p === 0 && !this.config.watch) prunePlans(sim)
    }
  }
  step() {
    const sim = this.sim,
      st = sim.state
    if (st.winner !== null) return
    st.tick++
    sim.clearExpiredNotice()
    // Keep completed flight segments until even a batched 8× frame can draw them.
    st.fx = st.fx.filter((f) => st.tick - f.tick < 6)
    st.projectiles = st.projectiles.filter((projectile) => {
      const impact = advance(projectile, st, sim.config)
      if (!impact) return true
      st.fx.push({
        ...point(projectile),
        id: sim.nextEffectId(),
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
      if (e.queue.length) produce(sim, e)
      if (e.kind === 'repairTower') towers.push(e)
      else if (armed(e.kind)) act(sim, e)
      else if (!building(e.kind)) {
        const task = sim.tasks.get(e.id)!
        if (task.site) working.push({ worker: e, task })
        else move(sim, e, task)
      }
    }
    const sites = new Set<Entity>()
    for (const { worker, task } of working) {
      const site = workOnSite(sim, worker, task)
      if (site) sites.add(site)
    }
    for (const tower of towers) support(sim, tower, sites)
    for (const { task } of working) {
      if (task.site!.hp <= 0 || !task.site!.buildRemaining) {
        task.site = task.dest = task.next = undefined
      }
    }
    resumeQueues(sim)
    separate(sim)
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
      sim.tasks.delete(e.id)
      sim.effect('boom', e)
      return false
    })
    for (const tower of towers) {
      const task = sim.tasks.get(tower.id)
      const target = task?.repair?.target
      if (task && target && (!st.players[target.p].alive || repairError(tower, target)))
        task.repair = undefined
    }
    prunePlans(sim)
    const teams = new Set(st.players.flatMap((pl, p) => (pl.alive ? [sim.config.slots[p].team] : [])))
    if (teams.size <= 1) st.winner = [...teams][0] ?? -1
  }
}
