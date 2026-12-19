import type { Kind } from '../../game/catalog'
import { portrait } from '../../render/art'

const images = new Map<string, string>()
export function icon(kind: Kind, p = 0) {
  if (!images.has(kind + p)) images.set(kind + p, portrait(kind, p).toDataURL())
  return images.get(kind + p)
}
