import {
  Check,
  ChevronDown,
  CodeXml,
  Eye,
  Gamepad2,
  Minus,
  Plus,
  Play,
  RotateCcw,
  Trophy,
  Users,
} from 'lucide-react'
import { colors, styles, teams, type Config, type Slot, type Style } from '../game/model'
import { sample } from '../ai/sample'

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
export function Select({
  label,
  value,
  items,
  change,
}: {
  label: string
  value: string | number
  items: [string, string][]
  change: (s: string) => void
}) {
  return (
    <label className="select">
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {items.map(([key, name]) => (
          <option value={key} key={key}>
            {name}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
export const newSlot = (p: number): Slot => ({
  team: p,
  style: (['balanced', 'heavy', 'rush', 'air'] as Style[])[p % 4],
  code: sample,
})
export const defaults = (): Config => ({ watch: false, seed: 427681, slots: [0, 1, 2, 3].map(newSlot) })
export function Setup({
  config,
  change,
  start,
  edit,
}: {
  config: Config
  change: (v: Config) => void
  start: () => void
  edit: (p: number) => void
}) {
  const { slots, watch } = config,
    n = slots.length
  const valid = new Set(slots.map((s) => s.team)).size > 1
  const patch = (i: number, info: Partial<Slot>) =>
    change({ ...config, slots: slots.map((s, j) => (j === i ? { ...s, ...info } : s)) })
  function resize(delta: number) {
    const updated =
      delta > 0
        ? [...slots, newSlot(n)]
        : slots.slice(0, -1).map((s, i) => (s.team >= n - 1 ? { ...s, team: i } : s))
    change({ ...config, slots: updated })
  }
  return (
    <aside className="sidebar setup">
      <div className="side-body">
        <div className="side-title">
          <h2>对局设置</h2>
          <button
            className="subtle"
            title="重置对局设置，保留脚本"
            onClick={() => {
              const d = defaults()
              change({ ...d, slots: d.slots.map((s, i) => ({ ...s, code: slots[i]?.code ?? s.code })) })
            }}
          >
            <RotateCcw size={15} />
            重置
          </button>
        </div>
        <div className="mode">
          <button className={!watch ? 'active' : ''} onClick={() => change({ ...config, watch: false })}>
            <Gamepad2 size={20} />
            手动参战
          </button>
          <button className={watch ? 'active' : ''} onClick={() => change({ ...config, watch: true })}>
            <Eye size={20} />
            AI 观战
          </button>
        </div>
        <section className="roster">
          <div className="roster-bar">
            <Users size={18} />
            <h3>参战玩家</h3>
            <div className="stepper">
              <button title="减少玩家" disabled={n <= 2} onClick={() => resize(-1)}>
                <Minus />
              </button>
              <b>{n}</b>
              <button title="增加玩家" disabled={n >= 8} onClick={() => resize(1)}>
                <Plus />
              </button>
            </div>
          </div>
          <div className="slot-grid labels">
            <span>玩家</span>
            <span>控制方式</span>
            <span>阵营</span>
          </div>
          {slots.map((s, i) => {
            const human = i === 0 && !watch
            return (
              <div key={i} className="slot-grid slot">
                <div className="identity">
                  <Soldier p={i} />
                  <strong style={{ color: colors[i] }}>P{i + 1}</strong>
                </div>
                {human ? (
                  <span className="human">
                    <Gamepad2 size={16} />你
                  </span>
                ) : (
                  <div className="controller">
                    {s.style === 'custom' ? (
                      <button className="script-link" onClick={() => edit(i)} title="编辑脚本">
                        <CodeXml size={16} />
                        自编
                      </button>
                    ) : null}
                    <Select
                      label={'P' + (i + 1) + ' 控制方式'}
                      items={Object.entries(styles)}
                      value={s.style}
                      change={(style) =>
                        style === 'custom' ? edit(i) : patch(i, { style: style as Style })
                      }
                    />
                  </div>
                )}
                <Select
                  label={'P' + (i + 1) + ' 阵营'}
                  items={slots.map((_, j) => [String(j), teams[j] + ' 队'])}
                  value={s.team}
                  change={(v) => patch(i, { team: Number(v) })}
                />
              </div>
            )
          })}
          <p className="team-help">相同阵营的玩家将并肩作战</p>
        </section>
        <button className="scripts" onClick={() => edit(watch ? 0 : 1)}>
          <CodeXml size={18} />
          编写 AI 脚本
        </button>
      </div>
      <div className="side-footer">
        <div className={'objective ' + (!valid ? 'invalid' : '')}>
          {valid ? (
            <>
              <Trophy size={17} />
              摧毁所有敌方大本营即可获胜
            </>
          ) : (
            <>请至少设置两个不同的阵营</>
          )}
        </div>
        <button className="primary start" onClick={start} disabled={!valid}>
          {valid ? <Play size={19} fill="currentColor" /> : <Check />}
          {watch ? '开始观战' : '开始对局'}
        </button>
      </div>
    </aside>
  )
}
