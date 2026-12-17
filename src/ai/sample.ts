export const sample = `// 每个游戏秒执行一次。修改集结数量试试。
function onTick({ units, enemies, gold, defs }) {
  const orders = []
  const army = units.filter(u => u.kind === "tank")
  const base = enemies.find(u => u.kind === "hq") ||
    enemies.find(u => ["factory", "airfield", "port"].includes(u.kind)) ||
    enemies.find(u => !u.building && defs.tank.targets.includes(u.kind))

  for (const u of units) {
    if (u.kind === "factory" && !u.buildRemaining && u.queue.length === 0 && gold >= defs.tank.cost) {
      orders.push({ type: "train", id: u.id, kind: "tank" })
      gold -= defs.tank.cost
    }
  }

  if (base && (army.length >= 5 || base.kind !== "hq" || !units.some(u => u.kind === "hq"))) {
    orders.push({
      type: "advance",
      ids: army.map(u => u.id),
      x: base.x, y: base.y
    })
  }
  return orders
}`

// Standalone example for the construction chapter of the manual.
export const mineExample = `function onTick(state) {
  const mines = state.units.filter(u => u.kind === "mine")
  const idle = state.units.filter(u => (u.kind === "builder" || u.kind === "builderShip") &&
    u.buildTarget === null)
  if (!idle.length) return []

  const site = mines.find(u => u.buildRemaining > 0)
  if (site) return [{ type: "assist", ids: idle.map(u => u.id), target: site.id }]
  if (mines.length >= 2) return []
  const builder = idle[0]

  // 依次尝试右、下、左、上四个位置，找到一处就返回。
  for (const [dx, dy] of [[4, 0], [0, 4], [-4, 0], [0, -4]]) {
    const x = builder.x + dx
    const y = builder.y + dy
    if (state.canBuild(builder.id, "mine", x, y)) {
      return [{ type: "build", ids: idle.map(u => u.id), kind: "mine", x, y }]
    }
  }
  return []
}`
