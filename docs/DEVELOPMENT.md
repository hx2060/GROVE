# GROVE 开发指南

本指南面向 v1.3.0 公开版。想把目标记录接入自己的产品，请先看[外部应用对接](INTEGRATION.md)。需要复现旧版本时看[版本索引](VERSIONS.md)。

## 在本机验证

使用 Node.js 22 或 24、npm 和仓库中的锁文件。

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run preview
```

开发服务器以根目录的 `index.html` 为入口，由 [open/play.ts](../open/play.ts) 绑定沙盘交互。Vite 生成 `dist/`。测试使用 Vitest，TypeScript 按严格模式检查。仓库无需外部数据库、账号、第三方美术包或环境密钥。公开沙盘在刷新时丢弃演示进度。

单独检查对接流程可使用 `npm exec --offline -- vitest run tests/integration-example.test.ts`。运行这一命令前需已安装项目依赖。

## 运行边界

`Run` 包含三个协作对象。手册 `book` 负责日历和目标，奖励账本 `rewards` 记录实际领取日期，世界 `v` 保存村民、建筑、库存与本班工单。目标日、累计结算次数、累计守约次数需要分别统计。

```text
宿主或沙盘
  ├─ 真实日期    book.roll → book.plan → resolveDay
  └─ 演示日期    rehearse → resolveDay
                            ├─ 结算等级、季节、奖励
                            ├─ 比较提案、改造、沿线工程
                            ├─ 勘地、派工、生产、运输、供餐
                            └─ 确认领工、记账、保存历史
读取层
  ├─ settlements / supplies / proposals → 地图、库存、提案
  └─ actorAt / trafficAt → 回放已完成的班次
```

### 改哪一层

| 要修改的行为 | 从这里开始 | 需要一起验证 |
| --- | --- | --- |
| 日期、重复目标、等级与奖励 | [journal](../src/journal.ts)、[calendar](../src/calendar.ts)、[day10](../src/day10.ts) | 补记、同日重复、休息、失约 |
| 村风、特长和初始居民 | [identity11](../src/identity11.ts)、[traits](../src/traits.ts)、[crew12](../src/crew12.ts) | 同地图换人、同人换成绩、床位和实际工时 |
| 提案、施工与原址改造 | [council12](../src/council12.ts)、[build12](../src/build12.ts)、[industry11](../src/industry11.ts) | 需求消失、待建工程、材料不足、重复查看 |
| 空间与交通 | [land12](../src/land12.ts)、[streets](../src/streets.ts)、[paths10](../src/paths10.ts) | 门口可达、过桥条件、旧地址、街坊紧凑度 |
| 排班与产出 | [labor-shift](../src/labor-shift.ts)、[labor-production](../src/labor-production.ts)、[inventory](../src/inventory.ts) | 单人 480 分钟上限、原料与工时、库存守恒 |
| 季节、车队和订单 | [seasons11](../src/seasons11.ts)、[districts](../src/districts.ts)、[supply12](../src/supply12.ts)、[trade](../src/trade.ts) | 出发、在途、签收、库存满载和订单去重 |
| 区域潜力和商路成交 | [routes13](../src/routes13.ts) | 路线长度、跨河门槛、人力、签收后记账 |
| 建筑焕新和长期目标 | [legacy13](../src/legacy13.ts) | 只在新增守约记录后推进，同一班多次经过只记一次 |
| 存档、迁移与并发 | [vault](../src/vault.ts)、[vault-check](../src/vault-check.ts)、[vault-storage](../src/vault-storage.ts) | 旧版升级、损坏拒绝、读写往返、并发版本冲突 |
| 网页与回放 | [入口](../index.html)、[沙盘](../open/play.ts)、[样式](../open/style.css)、[replay10](../src/replay10.ts) | 缩放、切换目标、跟随工单、刷新复位 |

文件名中的 10、11、12、13 表示模块最初引入的开发阶段，不能据此判断模块是否过时。主流程从 `begin` 和 `resolveDay` 开始。历史回归用的 `begin12`、`beginLegacy`、旧式 `book.settle` 和逐帧模拟不要与当前日结混用。

## 加一项设施时的检查顺序

1. 写下设施解决的实际需求、替代方案和缺少人手时的行为。明确它何时不该再建。
2. 在 [facilities](../src/facilities.ts) 维护用途和名称，检查 [expansion](../src/expansion.ts) 的标识与映射。复用同类外形的建筑可能有不同业务用途。
3. 在议事层提出候选，让选址层检查地块与可达性。只有当班有人领工，才应扣施工机会并固定地址。查看提案不能增加投票。
4. 通过排班记录原料、起点、终点、时间和产出。先验证当班可用库存。已发车但未到货的货物仍在路上。
5. 涉及长期状态时补齐初始值、校验、旧档处理与文本说明。尽量保留旧地址。新字段不能靠放宽整个存档检查来兼容。
6. 为低资源、正常生产、材料断供和恢复各做一个小样例。用同一地图和同一目标序列比对改动前后。

## 提交前的回归

| 场景 | 可参考测试 |
| --- | --- |
| 目标结算重试、跨日、无副作用查询 | [integration-example](../tests/integration-example.test.ts) |
| 相同地图上的分化、候选、旧档续建 | [evolution12](../tests/evolution12.test.ts) |
| 职业、转岗和招募 | [crew12](../tests/crew12.test.ts) |
| 道路与地址可达 | [land12](../tests/land12.test.ts) |
| 替代生产、运输订单与容量 | [supply12](../tests/supply12.test.ts) |
| 商路和贸易替代 | [routes13](../tests/routes13.test.ts) |
| 纪念物、旧屋和庭院 | [legacy13](../tests/legacy13.test.ts) |
| 最新存档迁移与拒绝非法记录 | [vault13](../tests/vault13.test.ts) |
| 存档完整性与备份 | [vault](../tests/vault.test.ts) |

行为调整建议附地图编号、居民组、按时间排序的成绩、预期和实际结果。比较村庄差异时每次只改一个输入。统计扩建时要说明统计开工还是落成，是否包含村心、外区据点和原址改造。

发布候选应在独立目录验证类型、测试与构建。只提交软件源码、测试、锁文件和可再分发的文档。个人存档、测试浏览器目录、第三方美术、开发机路径和生成产物均不进入公开历史。
