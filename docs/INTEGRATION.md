# 外部应用对接指南

适用于 [v1.3.0](../README.md) 的公开版源码。目标读者是要把 GROVE 接到待办、学习打卡、日历或个人桌面小组件的开发者。

## 先选接入方式

| 需求 | 可用入口 | 边界 |
| --- | --- | --- |
| 展示一段成长演示 | 打开沙盘并传入 `?seed=61&days=30&people=1` | 页面只模拟达标记录，刷新复位。参数不能导入用户存档 |
| 使用真实目标、保存进度 | 从当前标签的 `src/` 导入 TypeScript 函数 | 调用发生在宿主进程内，宿主负责用户、持久化、时区与授权 |
| 多设备或其他语言访问 | 由宿主封装服务，内部调用同一套函数 | 当前仓库未提供 HTTP 服务、Webhook、OAuth、云同步、已发布的 npm SDK 或跨窗口消息协议 |

下文的导入路径以文件位于仓库根目录为例。使用支持 TypeScript 与 ESM 的构建工具，固定到同一个发布标签。函数会修改传入的运行实例。需要回滚或并发提交时，先对已保存的文本执行 `unpack`，在副本上操作。

## 最小闭环

```ts
import { localDay } from './src/calendar'
import { begin, resolveDay, builtCount } from './src/day10'
import { pack, unpack } from './src/vault'
import { supplies } from './src/inventory'

const day = localDay(new Date(2026, 4, 10, 12)) // 本地 2026 年 5 月 10 日
const run = begin(61, day, 1)
if (!run.book.plan('阅读 20 分钟', true)) throw Error('无法设置目标')

// 宿主在用户明确记录结果时调用一次
if (!resolveDay(run, '达标', day)) throw Error('目标状态或日期不允许结算')
const saved = pack(run)
const restored = unpack(saved)
const { v } = restored
console.log(v.civic.history[0].points, v.frontier.grants) // 2 1
console.log(builtCount(v), supplies(v))

// 第二天打开应用时推进日期，保留重复目标
restored.book.roll(day + 1)
```

[可运行的集成测试](../tests/integration-example.test.ts)还覆盖跨日补记、重复提交、休息、查询无副作用及异常存档。运行 `npm exec --offline -- vitest run tests/integration-example.test.ts` 可验证示例。

## 从宿主输入到日结回执

一个用户的一个村庄，每个自然日只有一个主目标结果。若宿主有多个习惯，先在宿主层汇总出一个明确等级，或让用户选一个主目标。可用附加目标记录其他事项。

| 调用 | 输入与结果 |
| --- | --- |
| `begin(seed, day?, people?)` | 返回 `Run = { v, book, rewards }`。两种种子使用无符号 32 位整数，居民组默认 0。日期默认当前本地日。仅新村调用 |
| `localDay(date)` | 返回整数日序。取设备本地年月日，再换算为自 1970 年 1 月 1 日起的天数 |
| `book.roll(today)` | 日期向前且没有待补记主目标时返回 true。未立约的空白日期不会批量补罚 |
| `book.plan(title, repeat)` | 去掉首尾空白，保留前 60 个 UTF-16 码元，未结算时可修改。空标题或已结算返回 false。repeat 为 true 时沿用到下次开新日 |
| `book.add(name)`、`book.bloom(index)` | 最多四个附加事项。名称按相同方式清理，不可重名。索引从 0 开始。首次完成增加花朵，重复完成返回 false。宿主自行限制编辑时机 |
| `resolveDay(run, grade, today)` | 为当前目标日期结算一次。合法返回 true。缺少标题、等级错误、已结算、日期倒退或目标日期在未来会返回 false。成功后重新读取 `book.current` |
| `pack(run)`、`unpack(raw)` | 校验并输出 JSON 字符串、校验并恢复运行实例。失败抛异常。用这两个函数建立快照和副本 |
| `rehearse(run, count, grade?)` | 只用于从第 1 天起步的模拟村，默认达标，按演示气候连续推进。不要对真实目标村调用 |

`Grade` 来自 [civic.ts](../src/civic.ts)，只接受 `保持`、`达标`、`优秀`、`休息`、`失约`。前三档在手册里同记为 `完成`，等级和实际成长点见 `v.civic.history[0]`。主目标历史留最近 30 条，村庄结算记录留最近 90 条。需要完整年度流水时由宿主另存。

### 日期和重试

`today` 是实际操作日，`book.current.day` 是要结算的目标日。两者都不是 Unix 毫秒数。用户 5 月 10 日立约，13 日回来补记时，先调用 `roll`。旧约定会保留。确认补记的是 10 日后，以 13 日为 today 调用 `resolveDay`，回执属于 10 日，手册随后进入 13 日。11 日和 12 日不会自动生成记录。

服务端应按用户约定的时区提取年月日。不要直接截 UTC 时间字符串。跨时区场景要保留原始目标日，避免旅行或服务器所在时区改变已记录的日期。

推荐宿主事件包含以下字段。这个结构是宿主适配示例，无可直接投递的网络地址。

```json
{
  "eventId": "reading-2026-05-10-01",
  "villageId": "demo-village",
  "targetDate": "2026-05-10",
  "recordedDate": "2026-05-13",
  "grade": "达标"
}
```

1. 在宿主中根据当前用户查找有权访问的村庄及已处理事件。重复的事件 ID 直接返回之前的回执。
2. 读取快照和版本号。恢复副本，校对目标日与 `book.current.day`，遇到不同日期时停止，让用户先处理待补记项。不要把迟到事件套到今天。
3. 调用 `resolveDay`。false 表示未接受，不能发奖励或覆盖旧档。成功时取最新回执，保留 `day`、`grade`、`points`、`note`。
4. 对新快照、事件 ID 和回执做一次带版本检查的原子提交。成功后再刷新 UI。版本冲突时重新读取并检查该事件和目标日，避免盲目重试。

## 读模型与展示

| 读取入口 | 用途和单位 |
| --- | --- |
| `v.life.day`、`v.frontier.grants`、`v.frontier.streak` | 已结算班次、累计守约天数、当前连续天数。它们与日历日序不同 |
| `v.civic.history[0]` | 最新回执，含 day、grade、title、points、note。尚未结算时可能不存在 |
| `v.civic.orders` | 本班工单。name、task、cargo 用于显示，from、to 是地址。start、end 为 0 至 1 的班次比例，乘 480 得到分钟 |
| `supplies(v)` · [inventory](../src/inventory.ts) | food、foodCap、water、waterCap。食物按谷物、鱼、水果合计，餐包另见 `v.pantry.rations` |
| `builtCount(v)` · [day10](../src/day10.ts) | 主村落成数，不含村心、在建工程和外区据点 |
| `settlements(v)`、`isPost(id)` · [frontier](../src/frontier.ts) | 地址、名称、用途、世界坐标及展示阶段。村心 id 为 −1。phase 等于 4 表示启用。用地址关联工单，不用列表下标 |
| `proposals(v)` · [council12](../src/council12.ts) | 当下建议、原因与近五班出现次数，不提交施工。提案可能因材料和人手变化失效 |
| `crewReport(v)`、`shipmentReport(v)` | [招募与转岗](../src/crew12.ts)、[沿线订单](../src/supply12.ts)的界面文案。业务判断请读取结构化数据 |
| `actorAt(v, name, t)`、`trafficAt(v, i, t)` · [replay10](../src/replay10.ts) | 回放位置，t 为秒，48 秒循环。无需再次结算 |

## 接入区域贸易与长期成果

```ts
import { regionProfile, routeNames, routesFor, routeTitle } from './src/routes13'
import { legacyTotals, monumentName, nextMilestone, patina } from './src/legacy13'
import type { Run } from './src/civic'

export function dashboard({ v }: Run, id: number) {
  const profile = regionProfile(v)
  const plan = routesFor(v)
  return {
    terrain: profile.name,
    reason: profile.reason,
    business: routeTitle(v),
    deals: routeNames.map((name, i) => ({ name, count: v.civic.routes.deals[i] })),
    nextStation: plan.next,
    waitingForBridge: plan.across,
    landmark: monumentName(v),
    upcoming: nextMilestone(v),
    village: legacyTotals(v),
    address: patina(v, id)
  }
}
```

- [routes13](../src/routes13.ts) 的路线编号 0 至 4 依次代表林果、绿洲、雪原、矿山、水路。四个外区据点的编号只有 0 至 3。不要把水路编号传给据点查询。地形潜力、居民意愿和累计成交是三个不同指标。
- `routesFor(v).requested` 是优先考察的外区候选，`next` 是当前道路条件允许的候选。−1 表示暂无候选。需要过河时可能已有考察对象但暂时无法施工。读取候选不会下单。
- `v.civic.routes.deals[i]` 记录成交数。它与往返次数、原料数量不同。用 `routeReport(v)` 可显示当前文字说明，不要从文案里解析交易。
- [legacy13](../src/legacy13.ts) 的 `patina(v,id)` 返回屋顶等级 roof 和院落等级 yard（均为 0 至 3），以及 style 和 variant。参数使用主村已完工地址。未收录的地址返回零值。先通过 `settlements` 识别有效地址。
- `legacyTotals(v)` 提供已焕新屋舍数 roofs、院落数 yards、两类累计等级 changes 与记录地址数 total。两项变化可同时发生在一个地址。
- 纪念物以累计守约次数为准。`nextMilestone(v)` 返回 target、remaining 和 name。迁入时保留旧目标积累，从迁入后的工单开始统计本地使用次数。旧档已经送达的货车不会再次产生新订单。

## 存档和故障处理

通用宿主可直接保存 `pack` 产生的完整文本。浏览器单村原型也可选择 [vault.ts](../src/vault.ts) 导出的 IndexedDB 接口。

```ts
import { readSlot, writeSlot, pack, unpack } from './src/vault'

const head = await readSlot()
if (head.raw !== null) {
  const copy = unpack(head.raw)
  // 处理用户已确认的变更后，将新档写回同一来源的单槽
  const revision = await writeSlot(head.rev, pack(copy))
  console.log(revision)
}
```

- 空槽返回 `{rev: 0, raw: null, backup: null}`。首次写入需先新建村庄。成功写入后返回新版本号，上一份通过校验的快照转为备份。不同域名、端口或浏览器的 IndexedDB 相互隔离。
- 该接口在同一来源共用一个槽，不能实现多账号隔离。两个窗口并发写入时，旧 rev 会被拒绝。捕获异常并重新读取，不要用强制覆盖来处理版本冲突。
- 软件 v1.3.0 的存档头为 `format=GROVE`、`version=13`、`mapVersion=3`。读取旧版副本后先预览，再以 `pack` 重新编码。旧档支持范围见[版本与迁移](VERSIONS.md)。长度上限为 6 × 1024 × 1024 个 JavaScript 字符串码元。
- 错误文本用于展示，宿主不要依赖中文字符串判断错误类型。解析或校验失败时保留原件，不要退回空村覆盖原档。
- 存档含目标标题与历史记录。日志、分析事件和公开问题单应使用合成样例。展示来自用户的内容时按纯文本渲染。
