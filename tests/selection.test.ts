import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SelectionDrag, defaultSelection } from '../src/render/selection'

test('the same partial overlap selects on a rightward sweep but not a leftward sweep', () => {
  const drag = new SelectionDrag({ x: 20, y: 20 }, defaultSelection, [], () => {})
  drag.end = { x: 40, y: 40 }
  assert.equal(drag.mode, 'intersect')
  for (const square of [true, false]) {
    assert.ok(drag.hits({ x: 45, y: 30 }, 5, square))
    assert.ok(!drag.hits({ x: 46, y: 30 }, 5, square))
    assert.equal(drag.hits({ x: 44, y: 44 }, 5, square), square)
  }
  drag.end = { x: 0, y: 0 }
  assert.equal(drag.mode, 'contain')
  for (const square of [true, false]) {
    assert.ok(drag.hits({ x: 5, y: 15 }, 5, square))
    assert.ok(!drag.hits({ x: 4.9, y: 15 }, 5, square))
    assert.ok(!drag.hits({ x: 5, y: 15.1 }, 5, square))
  }
  drag.end = { x: 40, y: 20 }
  assert.ok(drag.hits({ x: 30, y: 22 }, 3, false))
})

test('both directions can use either rule, with dashes tied to the rule', () => {
  for (const right of ['contain', 'intersect'] as const)
    for (const left of ['contain', 'intersect'] as const) {
      const rules = { ...defaultSelection, right, left }
      const drag = new SelectionDrag({ x: 50, y: 10 }, rules, [], () => {})
      for (const x of [80, 20]) {
        drag.end = { x, y: 40 }
        const mode = x > 50 ? right : left
        assert.equal(drag.hits({ x, y: 30 }, 4, true), mode === 'intersect')
        let dashed = false
        const ctx = {
          save() {},
          restore() {},
          fillRect() {},
          strokeRect() {},
          setLineDash(values: number[]) {
            dashed = values.length > 0
          },
        }
        drag.draw(ctx as unknown as CanvasRenderingContext2D)
        assert.equal(dashed, mode === 'contain')
      }
    }
})

test('live Shift selection derives from the original group and rolls back on cancellation', () => {
  const changes: number[][] = []
  const drag = new SelectionDrag({ x: 10, y: 10 }, defaultSelection, [3], (ids) => changes.push(ids))
  drag.additive = true
  drag.update([1, 2, 3], [2, 3])
  drag.update([1, 2, 3], [2, 3])
  drag.update([1], [])
  drag.additive = false
  drag.update([1], [])
  drag.cancel()
  assert.deepEqual(changes, [[3, 1, 2], [3, 1], [1], [3]])
})

test('unit priority filters only the current box and restores buildings when units leave', () => {
  const changes: number[][] = []
  const rules = { ...defaultSelection, preferUnits: true }
  const drag = new SelectionDrag({ x: 10, y: 10 }, rules, [9], (ids) => changes.push(ids))
  drag.update([1, 2], [])
  drag.update([1, 3, 2, 4], [3, 4])
  drag.update([3, 4], [3, 4])
  drag.update([1, 2], [])
  drag.update([], [])
  drag.additive = true
  drag.update([1, 3], [3])
  drag.cancel()
  assert.deepEqual(changes, [[1, 2], [3, 4], [1, 2], [], [9, 3], [9]])
})
