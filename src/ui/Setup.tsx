import { useState } from 'react'
import { Modal } from './Dialogs'
import {
  Check,
  X,
  Table2,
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
import {
  colors,
  MAX_PLAYERS,
  playerName,
  controllers,
  teams,
  type Config,
  type Slot,
  type Controller,
} from '../game/model'
import { defaults, newSlot } from './settings'
import { Select } from './Select'
import { Soldier } from './Soldier'

export function Setup({
  config,
  change,
  start,
  edit,
}: {
  config: Config
  change: (v: Config) => void
  start: () => void
  edit: (p: number, source: Controller) => void
}) {
  const { slots, watch } = config,
    n = slots.length
  const [panel, show] = useState<number | 'teams'>()
  const close = () => show(undefined)
  const teamCount = new Set(slots.map((s) => s.team)).size
  const valid = teamCount > 1
  const patch = (i: number, info: Partial<Slot>) =>
    change({ ...config, slots: slots.map((s, j) => (j === i ? { ...s, ...info } : s)) })
  function resize(delta: number) {
    if (delta > 0) {
      const next = newSlot(n)
      if (slots.some((s) => s.color === next.color))
        next.color = colors.findIndex((_, c) => slots.every((s) => s.color !== c))
      change({ ...config, slots: [...slots, next] })
      return
    }
    // Keep allies together if the last team column disappears.
    const remaining = slots.slice(0, -1)
    const freeTeam = remaining.findIndex((_, i) => remaining.every((s) => s.team !== i))
    change({ ...config, slots: remaining.map((s) => (s.team === n - 1 ? { ...s, team: freeTeam } : s)) })
  }
  return (
    <>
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
              <button title="增加玩家" disabled={n >= MAX_PLAYERS} onClick={() => resize(1)}>
                <Plus />
              </button>
            </div>
          </div>
          <div className="slot-grid labels">
            <span>颜色 / 名称</span>
            <span>控制方式</span>
            <button className="team-open" onClick={() => show('teams')}>
              <Table2 size={14} />
              分队
            </button>
          </div>
          {slots.map((s, i) => {
            const human = i === 0 && !watch
            return (
              <div key={i} className="slot-grid slot">
                <div className="identity">
                  <button
                    className="paint"
                    style={{ color: colors[s.color] }}
                    title={`P${i + 1} 颜色`}
                    onClick={() => show(i)}
                  >
                    <Soldier p={s.color} />
                  </button>
                  <input
                    aria-label={`P${i + 1} 名称`}
                    maxLength={12}
                    placeholder={`P${i + 1}`}
                    value={s.name}
                    style={{ color: colors[s.color] }}
                    onChange={(e) => patch(i, { name: e.target.value })}
                    onBlur={() => patch(i, { name: s.name.trim() })}
                  />
                </div>
                {human ? (
                  <span className="human">
                    <Gamepad2 size={16} />你
                  </span>
                ) : (
                  <Select
                    label={'P' + (i + 1) + ' 控制方式'}
                    items={Object.entries(controllers)}
                    value={s.controller}
                    change={(controller) =>
                      controller === 'custom'
                        ? edit(i, 'custom')
                        : patch(i, { controller: controller as Controller })
                    }
                  >
                    <button
                      className="script-link"
                      onClick={() => edit(i, s.controller)}
                      title={`编辑 P${i + 1} 的${controllers[s.controller]} 脚本`}
                    >
                      <CodeXml size={16} />
                    </button>
                  </Select>
                )}
                <button
                  className="team-choice"
                  aria-label={`P${i + 1} 队伍`}
                  onClick={() => show('teams')}
                >
                  {teams[s.team]} 队
                </button>
              </div>
            )
          })}
          <p className="team-help">点击头像选色，点击队伍分组</p>
        </section>
        <button
          className="scripts"
          onClick={() => {
            const p = watch ? 0 : 1
            edit(p, slots[p].controller)
          }}
        >
          <CodeXml size={18} />
          编写 AI 脚本
        </button>
      </div>
      {panel !== undefined && (
        <Modal close={close}>
          <div className="dialog-title">
            {panel === 'teams' ? (
              <>
                <Table2 />
                队伍配置
              </>
            ) : (
              <>
                <Soldier p={slots[panel].color} />
                {playerName(slots[panel], panel)} · 选择颜色
              </>
            )}
            <button className="icon" title="关闭" onClick={close}>
              <X size={18} />
            </button>
          </div>
          {panel === 'teams' ? (
            <>
              <div className="team-scroll">
                <table className="team-table">
                  <thead>
                    <tr>
                      <th>玩家</th>
                      {slots.map((_, j) => (
                        <th key={j}>{teams[j]} 队</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {slots.map((s, i) => (
                      <tr key={i}>
                        <th scope="row" style={{ color: colors[s.color] }} title={playerName(s, i)}>
                          {playerName(s, i)}
                          {i === 0 && !watch ? ' · 你' : ''}
                        </th>
                        {slots.map((_, j) => (
                          <td key={j}>
                            <button
                              aria-label={`P${i + 1} 加入 ${teams[j]} 队`}
                              aria-pressed={s.team === j}
                              onClick={() => patch(i, { team: j })}
                            >
                              {s.team === j && <Check size={18} />}
                            </button>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="team-status">
                <span role="status" className={valid ? '' : 'invalid'}>
                  {valid ? `已分为 ${teamCount} 队 · 点击格子换队` : '至少需要两支队伍'}
                </span>
                <button className="primary" onClick={close}>
                  完成
                </button>
              </div>
            </>
          ) : (
            <div className="palette">
              {colors.map((color, c) => (
                <button
                  key={c}
                  style={{ backgroundColor: color }}
                  aria-label={`预设颜色 ${c + 1}`}
                  aria-pressed={slots[panel].color === c}
                  onClick={() => {
                    patch(panel, { color: c })
                    close()
                  }}
                >
                  {slots[panel].color === c && <Check size={18} />}
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}
      <div className="side-footer">
        <div className={'objective ' + (!valid ? 'invalid' : '')}>
          {valid ? (
            <>
              <Trophy size={17} />
              消灭敌方所有大本营、工厂和单位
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
    </>
  )
}
