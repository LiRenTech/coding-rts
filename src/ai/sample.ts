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
