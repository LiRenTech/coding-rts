import type { Engine } from '../game/engine'
import { building, defs, type Kind } from '../game/catalog'
import { W, H, cell, idx, inside, distance, placement } from '../game/model'

export function runBuiltin(engine: Engine, p: number) {
  const st = engine.state,
    slot = engine.config.slots[p],
    style = slot.style
  const own = st.entities.filter((e) => e.p === p),
    home = own.find((e) => e.kind === 'hq')
  if (!home || style === 'custom') return
  const army = own.filter((e) => !building(e.kind)),
    fac = own.find((e) => e.kind === 'factory')
  const enemies = st.entities.filter((e) => engine.isEnemy(p, e.p))
  const hqs = enemies
    .filter((e) => e.kind === 'hq')
    .sort((a, b) => distance(a, home) - distance(b, home))
  const target = hqs[0]
  if (!target) return
  const gold = () => st.players[p].gold
  const build = (kind: Kind) => {
    if (gold() < defs[kind].cost) return
    // Prefer sites near home, then keep looking outward if the base is crowded.
    const heading = Math.atan2(target.y - home.y, target.x - home.x)
    const diagonal = Math.hypot(W, H)
    for (let radius = 4; radius <= diagonal; radius++)
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8 + heading
        const x = home.x + Math.cos(angle) * radius,
          y = home.y + Math.sin(angle) * radius
        if (!inside(x, y)) continue
        const pos = cell(idx(x, y))
        if (!placement(engine.map, st, p, kind, pos)) {
          engine.order(p, { type: 'build', kind, ...pos })
          return
        }
      }
  }
  const air = own.find((e) => e.kind === 'airfield')
  const threatenedByAir = enemies.some((e) => defs[e.kind].layer === 'air' && distance(e, home) < 16)
  const needAA = threatenedByAir && !air && !own.some((e) => e.kind === 'aa')
  const saveForAir = !air && st.tick >= (style === 'rush' ? 510 : 370) && army.length >= 4
  const expand =
    own.filter((e) => e.kind === 'mine').length < 2 &&
    st.tick > (style === 'rush' ? 340 : 180) &&
    army.length >= 3
  if (!fac && !air) build('factory')
  else if (needAA) build('aa')
  else if (!air && (style === 'air' || saveForAir) && gold() >= defs.airfield.cost) build('airfield')
  else if (expand) build('mine')
  else if (!saveForAir && !own.some((e) => e.kind === 'turret') && st.tick > 240 && gold() > 340)
    build('turret')
  if (air && !air.queue.length && !expand)
    engine.order(p, {
      type: 'train',
      id: air.id,
      kind: style === 'air' && st.tick % 30 === 0 ? 'bomber' : 'heli',
    })
  if (fac && !fac.queue.length && !needAA && !saveForAir && !expand) {
    const kind = style === 'heavy' || (style === 'balanced' && st.tick % 30 === 0) ? 'heavy' : 'tank'
    if (!air || gold() > 240) engine.order(p, { type: 'train', id: fac.id, kind })
  }
  const threat = enemies.find((e) => !building(e.kind) && distance(e, home) < 7)
  const wave = style === 'rush' ? 4 : style === 'heavy' ? 6 : 5
  const idle = army.filter((e) => !engine.hasDestination(e.id))
  if (threat) {
    const defenders = army.filter((e) => distance(e, home) < 12)
    engine.order(p, { type: 'advance', ids: defenders.map((e) => e.id), x: threat.x, y: threat.y })
  } else if (idle.length >= wave || st.tick > 250 || army.some((e) => distance(e, home) > 10)) {
    engine.order(p, { type: 'attack', ids: idle.map((e) => e.id), target: target.id })
  }
}
