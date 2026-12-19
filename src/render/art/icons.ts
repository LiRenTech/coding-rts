import type { Kind } from '../../game/catalog'
import { colors } from '../../game/model'
import { canvas, rect, poly } from '../drawing'

// Compact symbols have an opaque outline for legibility on both water and grass.
export function strategicIcon(k: Kind, p: number) {
  const c = canvas(32, 32),
    ink = '#102333',
    team = colors[p]
  c.translate(16, 16)
  function shape(coords: number[], color = team) {
    c.beginPath()
    c.moveTo(coords[0], coords[1])
    for (let i = 2; i < coords.length; i += 2) c.lineTo(coords[i], coords[i + 1])
    c.closePath()
    c.lineJoin = 'round'
    c.strokeStyle = ink
    c.lineWidth = 5
    c.stroke()
    c.fillStyle = color
    c.fill()
  }
  switch (k) {
    case 'hq':
      shape([-13, -7, 0, -13, 13, -7, 13, 8, 0, 14, -13, 8])
      for (const y of [-5, 2]) poly(c, ink, [-8, y, 0, y - 4, 8, y, 8, y + 4, 0, y, -8, y + 4])
      break
    case 'mine':
      shape([-12, 0, 0, -12, 12, 0, 0, 12], '#e4b657')
      rect(c, '#fff6b5', -5, -5, 7, 5)
      break
    case 'repairTower':
      shape([-12, -12, 12, -12, 12, 12, -12, 12])
      rect(c, ink, -9, -4, 18, 8)
      rect(c, ink, -4, -9, 8, 18)
      rect(c, '#87ffca', -7, -2, 14, 4)
      rect(c, '#87ffca', -2, -7, 4, 14)
      break
    case 'factory':
    case 'airfield':
    case 'port':
      shape([-12, -11, 12, -11, 12, 11, -12, 11])
      if (k === 'factory') {
        for (const x of [-7, -1, 5]) rect(c, ink, x, -6, 3, 12)
      } else if (k === 'airfield') {
        rect(c, ink, -8, -7, 4, 14)
        rect(c, ink, 4, -7, 4, 14)
        rect(c, ink, -6, -2, 12, 4)
      } else poly(c, ink, [-9, 0, 0, 5, 9, 0, 7, 5, 0, 8, -7, 5])
      break
    case 'heli':
    case 'jet':
    case 'bomber':
      shape([0, -13, 13, 10, 0, 5, -13, 10])
      break
    case 'bombPlane':
      shape([0, -12, 13, 5, 13, 11, 0, 6, -13, 11, -13, 5])
      rect(c, ink, -2, -3, 4, 7)
      break
    case 'sub':
      shape([-13, 0, -7, -6, 8, -6, 13, 0, 8, 6, -7, 6], '#143848')
      rect(c, team, -6, -2, 12, 4)
      break
    case 'destroyer':
      shape([-13, -5, 13, -5, 7, 7, -7, 7])
      rect(c, ink, -2, -12, 4, 13)
      break
    case 'ship':
    case 'cruiser':
      shape([-13, -3, -5, -3, -5, -10, 5, -10, 5, -3, 13, -3, 7, 8, -7, 8])
      break
    case 'builder':
      shape([-10, 12, -10, 3, -4, -2, 4, -2, 10, 3, 10, 12])
      shape([-11, -3, -7, -11, 0, -13, 7, -11, 11, -3], '#e8bf62')
      break
    case 'builderShip':
      shape([-13, -6, 13, -6, 7, 10, -7, 10])
      rect(c, ink, -8, -9, 16, 8)
      rect(c, ink, -4, -3, 8, 12)
      rect(c, '#e8bf62', -6, -7, 12, 4)
      rect(c, '#e8bf62', -2, -3, 4, 10)
      break
    case 'aaTank':
      shape([-12, -8, 12, -8, 12, 9, -12, 9])
      for (const offset of [-7, 3]) rect(c, ink, offset, -12, 4, 16)
      break
    case 'artillery':
      shape([-12, -4, 12, -4, 12, 11, -12, 11])
      rect(c, ink, -3, -14, 6, 18)
      break
    case 'tank':
    case 'heavy':
      shape([-12, -8, 12, -8, 12, 8, -12, 8])
      if (k === 'heavy') rect(c, ink, -6, -3, 12, 6)
      break
    case 'turret':
      shape([-12, -4, -5, -12, 5, -12, 12, -4, 12, 6, 5, 12, -5, 12, -12, 6])
      for (const x of [-7, -2, 3]) rect(c, ink, x, -6, 4, 12)
      break
    case 'cannon':
      shape([-12, 1, -5, 1, -5, -13, 5, -13, 5, 1, 12, 1, 12, 11, -12, 11])
      rect(c, ink, -7, 4, 14, 4)
      break
    case 'aa':
      shape([-13, -3, -7, -13, 0, -3, 7, -13, 13, -3, 13, 11, -13, 11])
      rect(c, ink, -2, -4, 4, 11)
      rect(c, ink, -10, 3, 20, 4)
  }
  return c.canvas
}
