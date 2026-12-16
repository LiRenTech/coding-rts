export function rng(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export function noise(seed: number) {
  const r = rng(seed),
    grid = Float32Array.from({ length: 65536 }, () => r() * 2 - 1)
  const value = (x: number, y: number) => grid[(y & 255) * 256 + (x & 255)]
  const mix = (a: number, b: number, t: number) => a + (b - a) * t * t * (3 - 2 * t)
  return (x: number, y: number) => {
    const i = Math.floor(x),
      j = Math.floor(y)
    return mix(
      mix(value(i, j), value(i + 1, j), x - i),
      mix(value(i, j + 1), value(i + 1, j + 1), x - i),
      y - j,
    )
  }
}

// Mix before starting an independent stream so that adjacent seeds and
// different layers don't share the linear generator's first-sample bias.
export function stream(seed: number, salt: number) {
  let s = Math.imul(seed, 0x9e3779b1) + salt
  s = Math.imul(s ^ (s >>> 16), 0x85ebca6b)
  s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35)
  return rng(s ^ (s >>> 16))
}
