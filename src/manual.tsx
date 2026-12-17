import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { javascriptLanguage } from '@codemirror/lang-javascript'
import { classHighlighter, highlightCode } from '@lezer/highlight'
import { ArrowRight, BookOpen, CodeXml, Lightbulb } from 'lucide-react'
import '@fontsource/rajdhani/latin-700.css'
import './manual.css'
import {
  buildingKinds,
  buildRules,
  combatRules,
  commands,
  defFields,
  entityFields,
  factories,
  productionRules,
  runtimeRules,
  stateFields,
  victoryRules,
} from './ai/reference'
import { mineExample, sample } from './ai/sample'
import { defs, footprintLabel, production, targetLabel, type Kind } from './game/catalog'
import { HQ_PROTECTION_RADIUS } from './game/model'
import { portrait } from './render/art'
import { CopyButton } from './ui/CopyButton'

const pictures = new Map(Object.keys(defs).map((k) => [k, portrait(k as Kind, 0).toDataURL()]))
const enemyBase = portrait('hq', 1).toDataURL()
const chapters = [
  ['start', '快速上手'],
  ['state', '读取战场状态'],
  ['orders', '下达指令'],
  ['map', '地图与建造'],
  ['catalog', '建筑与兵种'],
  ['limits', '运行限制与排错'],
]

function Contents() {
  const [current, setCurrent] = useState('start')
  useEffect(() => {
    const sections = chapters.map(([id]) => document.getElementById(id)!).reverse()
    function update() {
      const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      const active = bottom ? sections[0] : sections.find((el) => el.getBoundingClientRect().top <= 145)
      setCurrent(active?.id ?? 'start')
    }
    update()
    window.addEventListener('scroll', update)
    return () => window.removeEventListener('scroll', update)
  }, [])
  return (
    <nav aria-label="手册目录">
      <strong>
        <BookOpen size={17} />
        手册目录
      </strong>
      {chapters.map(([id, title], i) => (
        <a key={id} href={'#' + id} aria-current={current === id ? 'location' : undefined}>
          <span>0{i + 1}</span> {title}
        </a>
      ))}
      <select aria-label="跳转到章节" value={current} onChange={(e) => (location.hash = e.target.value)}>
        {chapters.map(([id, title], i) => (
          <option key={id} value={id}>
            0{i + 1}　{title}
          </option>
        ))}
      </select>
    </nav>
  )
}

function CodeBlock({ name, code }: { name: string; code: string }) {
  const source = useRef<HTMLElement>(null)
  const parts: ReactNode[] = []
  highlightCode(
    code,
    javascriptLanguage.parser.parse(code),
    classHighlighter,
    (text, token) =>
      parts.push(
        token ? (
          <span key={parts.length} className={token}>
            {text}
          </span>
        ) : (
          text
        ),
      ),
    () => parts.push('\n'),
  )
  return (
    <div className="snippet">
      <div>
        <CodeXml size={17} />
        {name}
        <CopyButton className="copy" text={code} source={source} label="复制代码" />
      </div>
      <pre>
        <code ref={source}>{parts}</code>
      </pre>
    </div>
  )
}

function FieldList({ fields }: { fields: typeof stateFields }) {
  return (
    <dl>
      {fields.map(([name, type, meaning]) => (
        <div key={name}>
          <dt>
            <code>{name}</code>
            <small>{type}</small>
          </dt>
          <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
  )
}

function Opening() {
  return (
    <section id="start">
      <h1>AI 脚本 API 手册</h1>
      <p className="lead">
        每个游戏秒，游戏都会调用一次 <code>onTick(state)</code>。读取 <code>state</code>{' '}
        里的战况，决定下一步，再把指令放进数组返回。没有新指令就返回 <code>[]</code>。
      </p>
      <p>{victoryRules}</p>
      <h2>第一份脚本</h2>
      <p>
        选择「AI 观战」→「编写 AI
        脚本」，把脚本来源切换到「入门示例」。点击「保存并使用」，再开始观战。没有战损时，陆军工厂会把开局的
        3 辆小坦克补到 5 辆，然后一起出发。
      </p>
      <figure className="opening" aria-label="入门示例的生产时间线，假设没有战损">
        {[3, 4, 5].map((count, i) => (
          <div key={count}>
            {i > 0 && <ArrowRight className="flow-arrow" size={18} />}
            <small>第 {i * defs.tank.seconds} 秒</small>
            <div className="convoy" aria-hidden="true">
              {Array.from({ length: count }, (_, j) => (
                <img key={j} src={pictures.get('tank')} alt="" />
              ))}
            </div>
            <b>
              {count} 辆 · {['开始生产', '再造一辆', '集结推进'][i]}
            </b>
          </div>
        ))}
      </figure>
      <CodeBlock name="入门示例" code={sample} />
      <p>
        函数参数里的 <code>{'{ units, enemies, gold, defs }'}</code> 是一种简写，直接取出了{' '}
        <code>state</code> 中的同名字段。脚本用 <code>filter</code> 筛出小坦克，用 <code>find</code>{' '}
        依次寻找敌方大本营、工厂和小坦克能攻击的剩余单位，再用 <code>orders.push(...)</code>{' '}
        加入生产和推进指令。
      </p>
      <p className="tip">
        <Lightbulb size={19} />
        <span>
          把 <code>army.length &gt;= 5</code> 改成 <code>army.length &gt;= 3</code>
          ，开局就能出发。敌方大本营会自动狙击，试试哪种开局能让更多坦克抵达目标。
        </span>
      </p>
      <h3>让其他 AI 帮你写</h3>
      <p>
        在编辑器中点「获取 AI 提示词」，可以补充自己的战术。点「复制提示词」，粘贴到 DeepSeek 或豆包等 AI
        对话中发送。复制对方返回的完整代码，切回游戏，点「返回并全选代码」，粘贴后点「测试运行」。遇到错误时，点「复制报错」发回同一个对话，让
        AI 修正后再试。通过后点「保存并使用」。
      </p>
      <p>保存会替换所选玩家的自编脚本。想保留旧版本，请先另存一份。原版预设随时可以重新选择。</p>
    </section>
  )
}

function StateReference() {
  return (
    <section id="state">
      <h2>读取战场状态</h2>
      <p>
        <code>state</code>{' '}
        是这一秒的战场快照。下次调用会收到新快照，修改其中的金币、生命值或价格不会改变游戏。
      </p>
      <h3>传给 onTick 的 state</h3>
      <FieldList fields={stateFields} />
      <h3>每个实体 Entity</h3>
      <p>
        一座建筑或一支部队就是一个实体。例如 <code>state.units.find(u =&gt; u.kind === "hq")</code>{' '}
        能找到自己的大本营。用 <code>find</code> 查找前线目标时，记得处理没找到的情况。
      </p>
      <FieldList fields={entityFields} />
      <h3>类型属性 state.defs[kind]</h3>
      <p>
        同种实体共享一套基础属性。若 <code>u</code> 是一辆受损的坦克，
        <code>u.hp / state.defs[u.kind].hp</code> 就是它的剩余生命比例。
      </p>
      <FieldList fields={defFields} />
    </section>
  )
}

function Orders() {
  return (
    <section id="orders">
      <h2>下达指令</h2>
      <p>
        下面每个对象是一条指令。把需要的指令放进同一个数组，游戏会依次执行。示例中的编号只作演示，写脚本时要从当前快照读取{' '}
        <code>id</code>。
      </p>
      <p>
        移动、推进、指定目标和停止都使用 <code>ids</code>
        ，只能传自己的非建筑部队。即使只指挥一辆车，也要写成数组，例如 <code>ids: [tank.id]</code>。
      </p>
      {commands.map(({ title, help, examples }) => (
        <div key={title} className="command">
          <h3>
            <code>{examples[0].type}</code> {title}
          </h3>
          <p>{help}</p>
          {examples.map((order, i) => (
            <pre key={i}>
              <code>{JSON.stringify(order).replaceAll('":', '": ').replaceAll(',', ', ')}</code>
            </pre>
          ))}
        </div>
      ))}
      <p>{productionRules}</p>
    </section>
  )
}

function BuildExample() {
  const [distance, setDistance] = useState(24)
  const allowed = distance > HQ_PROTECTION_RADIUS
  const color = allowed ? '#b3d985' : '#ff9185'
  const siteX = 54.5 - distance
  const x = 20 + siteX * 6
  return (
    <figure className="build-example">
      <figcaption>试着改变金矿与敌方大本营的距离</figcaption>
      <div className="positions">
        {[24, HQ_PROTECTION_RADIUS, 8].map((d) => (
          <button key={d} aria-pressed={distance === d} onClick={() => setDistance(d)}>
            {d} 格
          </button>
        ))}
      </div>
      <svg
        viewBox="0 0 480 260"
        role="img"
        aria-label={`金矿距敌方大本营 ${distance} 格，${allowed ? '位于禁建区外' : '落在禁建区内或边界上'}`}
      >
        <defs>
          <pattern id="grid" x="20" y="15" width="6" height="6" patternUnits="userSpaceOnUse">
            <path d="M6 0H0V6" fill="none" stroke="#31453f" strokeWidth=".65" />
          </pattern>
        </defs>
        <rect x="20" y="15" width="444" height="234" fill="#172b27" />
        <rect x="20" y="15" width="444" height="234" fill="url(#grid)" />
        <path d="M20 249V15H464m-6 -4 6 4 -6 4M16 243l4 6 4 -6" stroke="#9fb8b2" fill="none" />
        <g fill="#c4d8d2" fontSize="14">
          <text x="30" y="36">
            (0, 0)
          </text>
          <text x="442" y="36">
            x
          </text>
          <text x="31" y="240">
            y
          </text>
        </g>
        <circle
          cx="347"
          cy="132"
          r={HQ_PROTECTION_RADIUS * 6}
          fill="#ef5b5333"
          stroke="#f88076"
          strokeDasharray="4 3"
        />
        <text x="347" y="79" textAnchor="middle" fill="#ffb3ab" fontSize="15">
          禁建区与大本营射程
        </text>
        <image href={enemyBase} x="320" y="105" width="54" height="54" />
        <image href={pictures.get('mine')} x={x - 22} y="110" width="44" height="44" />
        <g stroke={color} fill="none">
          <path d={`M${x} 153v18H347v-18`} strokeDasharray="4 2" />
        </g>
        <g fill={color} fontSize="16" textAnchor="middle">
          <text x={x - 26} y="102">
            金矿
          </text>
          <text x={(x + 347) / 2} y="191">
            {distance} 格
          </text>
        </g>
      </svg>
      <output style={{ color }}>
        state.canBuild(id, "mine", {siteX}, 19.5) → {String(allowed)}
      </output>
      <p>
        假设 id 指向工地附近的己方建造者，地形、占地和金币都满足要求。敌方大本营在 (54.5,
        19.5)，红圈内和圆周上都不能建造。 部队可以进入，但距大本营中心 {HQ_PROTECTION_RADIUS}{' '}
        格时就会进入射程。
      </p>
    </figure>
  )
}

function Catalog() {
  return (
    <section id="catalog">
      <h2>建筑与兵种</h2>
      <p>
        代码中的 <code>kind</code>{' '}
        要与下表大小写一致。单人施工时间和生产时间都以游戏秒计，不含赶路时间。工地只有 1
        点生命，表中的生命值是完工后的上限。
      </p>
      <h3>建筑</h3>
      <table>
        <thead>
          <tr>
            <th>名称 / kind</th>
            <th>金币</th>
            <th>生命</th>
            <th>占地</th>
            <th>单人工期</th>
            <th>用途</th>
          </tr>
        </thead>
        <tbody>
          {buildingKinds.map((kind) => {
            const d = defs[kind]
            return (
              <tr key={kind}>
                <th scope="row">
                  <Identity kind={kind} />
                </th>
                <td>{d.cost || '—'}</td>
                <td>{d.hp}</td>
                <td>{footprintLabel(kind)}</td>
                <td>{d.seconds ? d.seconds + ' 秒' : '不可建造'}</td>
                <td>
                  {d.income > 0 && `每秒 +${d.income} 金币`}
                  {production[kind] && (d.income ? ' · ' : '') + '生产 ' + production[kind].join('、')}
                  {kind === 'hq' && ' · 自动狙击'}
                  {kind === 'repairTower' &&
                    `半径 ${d.range} 格 · 每秒维修 ${defs.repairTower.repairPerSecond} 生命或协助施工`}
                  {d.damage > 0 && `${targetLabel(kind)} · 射程 ${d.range} 格`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {factories.map((factory) => (
        <div key={factory}>
          <h3>
            {defs[factory].name} <code>{factory}</code>
          </h3>
          <table>
            <thead>
              <tr>
                <th>名称 / kind</th>
                <th>金币</th>
                <th>生命</th>
                <th>耗时</th>
                <th>射程</th>
                <th>可攻击目标</th>
              </tr>
            </thead>
            <tbody>
              {production[factory]!.map((kind) => {
                const d = defs[kind]
                return (
                  <tr key={kind}>
                    <th scope="row">
                      <Identity kind={kind} />
                    </th>
                    <td>{d.cost}</td>
                    <td>{d.hp}</td>
                    <td>{d.seconds} 秒</td>
                    <td>{d.range || '—'}</td>
                    <td>{targetLabel(kind)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ))}
      <h3>兵种克制与选敌</h3>
      <p>
        下令前用 <code>state.defs[u.kind].targets.includes(enemy.kind)</code>{' '}
        检查目标，不能只看兵种所属的陆、海、空分类。
      </p>
      {combatRules.map((rule) => (
        <p key={rule}>{rule}</p>
      ))}
    </section>
  )
}

function Identity({ kind }: { kind: Kind }) {
  return (
    <div className="unit">
      <img src={pictures.get(kind)} alt="" />
      <span>
        {defs[kind].name}
        <code>{kind}</code>
      </span>
    </div>
  )
}

function Manual() {
  return (
    <>
      <header>
        <div>
          <a href="./" title="打开游戏首页">
            <img src="./mark.svg" alt="" />
            CODING <em>RTS</em>
          </a>
          <span>JavaScript · QuickJS</span>
        </div>
      </header>
      <div className="layout">
        <Contents />
        <main>
          <Opening />
          <StateReference />
          <Orders />
          <section id="map">
            <h2>地图与建造</h2>
            <p>{buildRules[0]} 例如 (14, 18) 会落在中心为 (14.5, 18.5) 的格子。</p>
            <BuildExample />
            <ul>
              {buildRules.slice(1).map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p>
              脚本没有地形数组。选址可以从建造单位附近开始，每秒只检查少量候选格。陆军走平地和桥，海军走水域和桥下，空军能跨水域和岩浆，所有部队都不能穿越高山。岩浆上不能建造，岸边的焦土属于平地。
            </p>
            <h3>在建造单位附近找一处空地</h3>
            <p>
              下面这份脚本把金矿补到两座。它只调度空闲的建造单位，优先加入正在建造的金矿。
              没有在建金矿时，它在一名空闲建造单位周围试选四个位置，找到后让所有能到达的空闲建造单位一起施工。要和入门示例合用，请把建造逻辑放进同一个{' '}
              <code>onTick</code>，并为生产预留金币。
            </p>
            <CodeBlock name="建造第二座金矿" code={mineExample} />
          </section>
          <Catalog />
          <section id="limits">
            <h2>运行限制与排错</h2>
            <ul>
              {runtimeRules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <h3>保存前先试跑</h3>
            <p>
              「测试运行」按当前地图和分队模拟开局前 10
              个游戏秒，只有所选玩家的草稿会执行。试跑不保存代码，也不会开始正式对局。通过只表示这段时间内没有抛出错误，提交的指令仍可能被游戏规则忽略。
            </p>
            <p>
              报错信息会标出初始化阶段或出错的游戏秒数。若有行号，点击「定位第几行」即可选中对应代码。点击「复制报错」可以把错误类型、消息和调用栈一起复制给
              AI。修改代码后可重新测试。
            </p>
            <h3>玩家列表里出现错误</h3>
            <p>
              异常或超时会让该玩家的脚本在本局停用。回到设置检查代码是否完整，是否定义了全局函数{' '}
              <code>onTick</code>，每条分支是否都返回数组。超时时先缩小选址范围，排查没有退出条件的循环。
            </p>
            <h3>没有报错，却没按计划行动</h3>
            <p>
              无效指令会被忽略。先看工厂能否生产对应兵种、队列和人口是否已满，再核对本轮前面的指令有没有花光金币。部队原地不动时，检查{' '}
              <code>ids</code>、目标类型和路线是否可达。
            </p>
            <h3>想让 AI 记住上一次决策</h3>
            <p>
              可以在函数外保存上次出发的时间或目标编号。每秒从新快照重新查找目标，因为旧对象不会自动更新，目标也可能已经消失。
            </p>
            <a href="#start">回到快速上手 ↑</a>
          </section>
        </main>
      </div>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Manual />)
