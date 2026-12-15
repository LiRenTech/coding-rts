import { colors } from '../game/model'

export function Soldier({ p }: { p: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="35"
      height="35"
      shapeRendering="crispEdges"
      className="soldier"
      style={{ color: colors[p] }}
      aria-hidden="true"
    >
      <path fill="currentColor" opacity=".13" d="M2 0h20v2h2v20h-2v2H2v-2H0V2h2z" />
      <path fill="#0b121c" d="M5 21v-3h3v-2H5V9h1V6h2V4h8v1h2v2h1v4h2v2h-2v4h-3v1h3v1h2v3H3v-1z" />
      <path fill="currentColor" d="M6 12V8h1V6h2V5h7v1h2v2h1v3h1v1zm-2 9v-2h4v-2h2v2h5v-2h2v2h2v2z" />
      <path fill="#0e1b2d" opacity=".43" d="M6 12V9h2V7h2V6h2v4h7v1H8v1zm2 6h2v2h5v-2h2v3H8z" />
      <path fill="#eef6ff" opacity=".7" d="M12 6h4v1h-4zm4 1h1v2h-1z" />
      <path fill="#84939d" d="M8 13h2v2h2v1h5v1h-2v1h-5v-2H8z" />
      <path fill="#cceafa" d="M13 13h5v1h-2v1h-3z" />
      <path fill="currentColor" d="M6 12h3v4H6z" />
    </svg>
  )
}
