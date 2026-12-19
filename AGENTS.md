# Coding RTS 开发导航

先查任务对应的入口和测试，再沿调用关系补读。源码路径相对 `src/`，单测名省略 `tests/` 和 `.test.ts`。入口迁移时更新对应行。

| 任务 | 先看 | 验证 |
| --- | --- | --- |
| 价格、射程、克制、生产来源 | `game/catalog.ts` 的 `defs`、`canAttack`、`production` | production、projectiles |
| 初始资源、时间、人口、队列上限 | `game/rules.ts`，开局布置在 `game/scenario.ts` | engine、production、ai-help |
| 排产、扣费、出厂 | `game/production.ts` 的 `planProduction` 供引擎和 `ui/match/OrderMenu.tsx` 共用 | production |
| 选址、排队、维修 | `game/construction.ts` 的 `planBuild`、`planRow` → `game/buildQueue.ts`，维修在 `game/repair.ts` | construction、buildQueue、repair |
| 移动、编队、战斗 | `game/movement.ts`、`formation.ts`、`pathfinding.ts`，索敌在 `targeting.ts`，命中在 `projectiles.ts` | navigation、projectiles、victory |
| 地图 | `game/map.ts` → `landforms.ts`、`crossings.ts` | map、bridges、lava |
| 鼠标、框选、镜头 | `ui/Battlefield.tsx` → `useBattlefieldInput.ts`、`battlefieldOrders.ts`、`cameraControls.ts`，框选在 `render/selection.ts` | battlefieldOrders、selection、浏览器 manual / touch |
| 大厅、侧栏、样式 | `ui/Setup.tsx`、`ui/settings.ts`、`ui/Match.tsx` → `ui/match/`，`style.css` 按层叠顺序引入 `styles/` | playerStats、浏览器 lobby / production |
| 弹窗、脚本编辑 | 通用弹窗在 `ui/Modal.tsx`，`ui/Dialogs.tsx` 按需加载 `ui/Editor.tsx`，提示词窗口在 `ui/PromptDialog.tsx` | 浏览器 editor / result |
| 画面、素材 | `render/world.ts` 调度，`unitLayer.ts`、`unitStatus.ts`、`buildOverlay.ts` 分层，`art/` 画兵种，`ground.ts` 画地表，`combat.ts` 画特效 | motion、goals、对应图层测试 |
| 电脑策略、脚本 API | `ai/presets.ts` 是可编辑脚本，`ai/sandbox.ts` 组装输入，`ai/reference.ts` 供 `manual.tsx` 和 `ai/prompt.ts` 共用 | ai、ai-help、script-trial |

## 模拟边界

- 玩家经 `ui/useSimulation.ts` 发指令，`game/simulation.worker.ts` 调度模拟和 QuickJS 脚本。两者都走 `game/engine.ts` 的 `Engine.order`。`step` 推进模拟，`snapshot` 供 UI 和渲染读取。协议见 `game/model.ts`，任务、ID 和路径缓存归 `game/simulation.ts`。
- 大厅预览和实战共用 `createScenario`。手动 P1 能先规划后付款，脚本建造即时检查金币。每步先结算弹道，再执行单位行动和施工，新建筑下一步生效。
- 新增兵种时核对生产来源、攻击目标、`game/projectiles.ts` 的 `profiles`、近景素材和远景图标。

## 按需验证

- `tests/fixtures.ts` 提供 `game()`、`advanceTicks`。补单位用 `include` 或 `addWorker` 同步注册任务，直接向实体数组追加会漏掉任务。
- `tests/bots.ts` 的策略对局按 CPU 时间计时，避免系统调度干扰。游戏和脚本超时测试仍按实际经过时间计时，限额见 `ai/limits.ts`。
- 单文件用 `node --import tsx --test tests/repair.test.ts`。全量用 `npm run test:quiet`，需要每条用例的输出时用 `npm test`。`npm run build` 做类型检查和双入口构建。
- 浏览器用 `npm run test:browser -- repair buildQueue`，省略参数跑全部。可选 manual（含建造）、editor、lobby、result、touch、production、buildQueue、repair。命令自带构建，需要本机 Chrome 和空闲端口 4183。
