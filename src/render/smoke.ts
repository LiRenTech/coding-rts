import { canvas } from './drawing'

// Pixel clusters with distinct lighting on the burning and cooling faces.
// Draw at native resolution once, then reuse across all the plumes.
export function stamp(rows: string[], palette: string[]) {
  const c = canvas(Math.max(...rows.map((row) => row.length)), rows.length)
  for (const [y, row] of rows.entries()) {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '.') continue
      c.fillStyle = palette[Number(row[x])]
      c.fillRect(x, y, 1, 1)
    }
  }
  return c.canvas
}

export const billow = [
  '........33333........',
  '......33444443.......',
  '.....3444433332......',
  '.....344333322233....',
  '...333333332223443...',
  '..34443222222233332..',
  '.344332221122223332..',
  '.3333222111222222221.',
  '.3322221122223311121.',
  '..222211222333321111.',
  '.11221112233322211111',
  '122211111222222211110',
  '122111111122221111100',
  '01111110011111111000.',
  '.00110000011100000...',
  '...00....00000.......',
]

export function dustCloud() {
  return stamp(billow, ['#584841', '#796459', '#a6896a', '#c2a481', '#f1d49a'])
}
