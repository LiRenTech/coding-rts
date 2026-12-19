import { Coins, Focus, Crosshair, Hand, Users, MousePointer2, Flag, Hammer } from 'lucide-react'
import { defs, production, building, isBuilder, type Kind } from '../game/catalog'
import { playerName, type Entity, canSeeIndicators } from '../game/model'
import { CAP } from '../game/rules'

import type { MatchProps } from './match/types'
import { BuildQueues } from './match/BuildQueues'
import { Scoreboard } from './match/Scoreboard'
import { RepairPanel } from './match/RepairPanel'
import { SelectionDetails } from './match/SelectionDetails'
import { OrderMenu } from './match/OrderMenu'

export function Match({
  hasWater,
  config,
  state,
  rows,
  units,
  select,
  send,
  focus,
  build,
  place,
  exit,
}: MatchProps) {
  const manual = !config.watch && state.players[0].alive
  const { army, combat, builders, income, pending } = rows[0]
  const preferredBuilder = builders.find((u) => !state.buildQueues[u.id]?.length) ?? builders[0]
  const remaining = Math.max(0, CAP - army.length - pending)
  const single = units.length === 1 ? units[0] : undefined
  const groups = new Map<Kind, Entity[]>()
  for (const unit of units) {
    const group = groups.get(unit.kind)
    if (group) group.push(unit)
    else groups.set(unit.kind, [unit])
  }
  const armySelection = units.filter((e) => e.p === 0 && !building(e.kind))
  const factory =
    groups.size === 1 && units.every((e) => e.p === 0) ? production[units[0].kind] : undefined
  const gold = state.players[0].gold
  function focusBase(p: number) {
    const base =
      rows[p].base ?? rows[p].builders[0] ?? state.entities.find((e) => e.id === rows[p].army[0])
    if (!base) return
    focus(base)
    select([base.id])
  }
  return (
    <>
      <div className="side-body">
        {manual ? (
          <>
            <div className="funds">
              <Coins size={20} />
              <b>{gold}</b>
              <small>+{income}/秒</small>
              <Users size={17} />
              {army.length} / {CAP}
            </div>
            <div className="quick">
              <button className="secondary" disabled={!combat.length} onClick={() => select(combat)}>
                <Crosshair />
                全选战斗单位
              </button>
              <button className="secondary" onClick={() => focusBase(0)}>
                <Focus />
                {rows[0].base ? '回到基地' : '定位部队'}
              </button>
            </div>
          </>
        ) : (
          <h2>{config.watch ? '战场观测' : '已被淘汰 · 观战中'}</h2>
        )}

        {config.watch && <Scoreboard config={config} state={state} rows={rows} focusBase={focusBase} />}
        {state.players.map((player, index) =>
          player.error ? (
            <div className="script-error" key={index}>
              {playerName(config.slots[index], index)} 脚本已停止 · {player.error}
            </div>
          ) : null,
        )}

        <SelectionDetails state={state} config={config} units={units} groups={groups} select={select} />
        {manual && armySelection.length > 0 && (
          <BuildQueues state={state} units={armySelection} config={config} focus={focus} send={send} />
        )}
        {single?.kind === 'repairTower' &&
        !single.buildRemaining &&
        canSeeIndicators(config, single.p) ? (
          <RepairPanel single={single} state={state} config={config} send={send} manual={manual} />
        ) : manual && (factory || armySelection.some((unit) => isBuilder(unit.kind))) ? (
          <OrderMenu
            key={single?.id ?? 'group'}
            factory={factory}
            units={units}
            config={config}
            send={send}
            place={place}
            build={build}
            hasWater={hasWater}
            remaining={remaining}
            gold={gold}
          />
        ) : manual && preferredBuilder && !units.length ? (
          <button
            className="secondary stop"
            onClick={() => {
              select([preferredBuilder.id])
              focus(preferredBuilder)
            }}
          >
            <Hammer />
            定位{defs[preferredBuilder.kind].name}
          </button>
        ) : manual && !builders.length ? (
          <p className="help-text">请在大本营或陆军工厂生产建造者，也可以在海军工厂生产建造船。</p>
        ) : null}
        {manual && armySelection.length > 0 && (
          <button
            className="secondary stop"
            title={
              armySelection.some((e) => state.buildQueues[e.id])
                ? '停止施工并清空所选单位的队列，保留工地进度'
                : undefined
            }
            onClick={() => send({ type: 'stop', ids: armySelection.map((e) => e.id) })}
          >
            <Hand />
            {armySelection.some((e) => state.goals[e.id]?.type === 'build')
              ? '停止施工'
              : armySelection.some((e) => state.buildQueues[e.id])
                ? '清空规划'
                : '停止移动'}
          </button>
        )}
        <p className="help-text">
          <MousePointer2 size={16} />
          {manual && single?.p === 0 && single.kind === 'repairTower' && !single.buildRemaining
            ? '右键指定工地或受损目标，触屏直接点按。可以指定敌方目标。右键空地恢复自动维修。'
            : manual
              ? '左键框选，右键点击移动或攻击。中键或右键拖动平移。'
              : '左键选择或框选建筑和部队，中键或右键拖动平移。滚轮缩放。'}
        </p>
      </div>
      <div className="side-footer">
        <button className="secondary exit" onClick={exit}>
          <Flag />
          返回对局设置
        </button>
      </div>
    </>
  )
}
