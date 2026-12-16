export const sample = `// 每个游戏秒执行一次。修改集结数量试试。
function onTick({ me, units, enemies, gold, time }) {
  const orders = []
  const army = units.filter(u => !u.building)
  const base = enemies.find(u => u.kind === "hq")

  for (const u of units) {
    if (u.kind === "factory" && u.queue.length === 0 && gold >= 90) {
      orders.push({ type: "train", id: u.id, kind: "tank" })
    }
  }

  if (base && army.length >= 5) {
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
  if (mines.length >= 2) return []

  const home = state.units.find(u => u.kind === "hq")
  if (!home) return []

  // 依次尝试右、下、左、上四个位置，找到一处就返回。
  for (const [dx, dy] of [[6, 0], [0, 6], [-6, 0], [0, -6]]) {
    const x = home.x + dx
    const y = home.y + dy
    if (state.canBuild("mine", x, y)) {
      return [{ type: "build", kind: "mine", x, y }]
    }
  }
  return []
}`
