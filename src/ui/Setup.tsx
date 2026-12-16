import { Check, CodeXml, Eye, Gamepad2, Minus, Plus, Play, RotateCcw, Trophy, Users } from 'lucide-react'
import { colors, controllers, teams, type Config, type Slot, type Controller } from '../game/model'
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
                  <Select
                    label={'P' + (i + 1) + ' 控制方式'}
                    items={Object.entries(controllers)}
                    value={s.controller}
                    change={(controller) =>
                      controller === 'custom'
                        ? edit(i)
                        : patch(i, { controller: controller as Controller })
                    }
                  >
                    {s.controller === 'custom' && (
                      <button className="script-link" onClick={() => edit(i)} title="编辑脚本">
                        <CodeXml size={16} />
                        自编
                      </button>
                    )}
                  </Select>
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
    </>
  )
}
