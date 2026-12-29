# GROVE · Living Village Simulator

**GROVE — Goals and Routines for Organic Village Evolution**

*Grow a village. Grow yourself.*

**栖木 · 溪桥农庄**　由目标与习惯驱动的村庄自然演化。

A living pixel-art village simulation where your real-world goals and daily habits shape an evolving world.

This GPL edition includes the simulation core and a playable browser sandbox. It runs without the separately licensed pixel-art pack. Try a daily goal, then follow the changes in building sites, food reserves, and village life.

| GROVE | 含义 |
| --- | --- |
| **G** · Goals | 现实目标 |
| **R** · Routines | 日常习惯 |
| **O** · Organic | 自然生长 |
| **V** · Village | 村庄 |
| **E** · Evolution | 持续演化 |

## 从一片林地开始

这是 v1.1.0（开发编号 v11）的独立地图沙盘和模拟核心。你可以在浏览器里从空地推进主任务，观察村民怎样分工、为什么改种、在什么地方建造，以及食物、饮水和守备怎样影响村庄。无需图片包、账号或外部 API。刷新页面会重新开始，沙盘不保存真实任务。

## 本机运行

建议使用 Node.js 22 和 npm。在本仓库根目录依次运行以下命令。

```sh
npm ci
npm run dev
```

打开终端给出的本机地址。可以在地址后加 `?seed=61&days=40&people=1`，重现村庄成长到第 40 个达标日的状态。选择地块可指定远谷下一项工程。「连续完成 7 天」会逐天模拟，不会跳过村民工作。

- `npm run typecheck` 检查类型。
- `npm test` 检查规则、路径、库存、建设、存档、离村和守备。
- `npm run build` 生成静态站点到 dist。构建后使用 `npm run preview` 预览。

## 模拟规则

地图由村庄编号生成。开局只有林间营地，森林、沙漠、雪原、矿山的方向和水系各不相同。初期 23 个工程编号保留，首次真实施工确定地址。改变 people 可在同一地形更换居民特质。每 21 个演示日换季，村庄根据近期成绩与实际用工选择旧址改造和新街。选择地貌可以提高某一据点的优先级，水粮紧缺时村民会先保供。保持、达标和优秀分别给 1、2 和 3 枚松果。每 6 枚可申请一次外地施工，4 阶段后启用。此版使用代码绘制的简图，包含相同的模拟与开拓规则。

三档都给老村建设机会。每两次保持、每次达标或优秀可申请一次河谷施工。缺人或材料时会顺延。旧村有 11 个地块和 14 个用途，远谷有 12 个地块和 8 类设施。地形、邻居、近期储备和种子共同影响选择。村民缺水缺粮时会不满，长期匮乏可能暂时离村，连续两次结算后仍有足够余粮和饮水就有机会回村。实际守备取决于近期记录和哨塔，失约可能造成短暂火情或库存损失。

据点生产鲜果、水、鱼或矿石。村仓有空间且车队抵达后才入库，矿石和木料先炼铁，再由匠人制成工具。四地按近期签收和产业需求在达标日发展果仓、水渠、冰窖和机修坊等配套。初始 23 处落成后，最近五次结算至少三次出现同一需求且仍未解决，村民可在达标时沿街开新地，分四道工序从立桩走到启用。连续 3、7、14、28 天达标分别留下额外的村庄纪念物。沙盘以简图和文字呈现进展。

`src/expansion.ts` 和 `src/land-planner.ts` 管理扩建，`src/streets.ts` 生成街巷，`src/frontier.ts` 安排河谷和地貌，`src/districts.ts` 调度货运，`src/corridors.ts` 确定路线及驿站位置。`src/journal.ts` 管理日程，`src/day10.ts` 结算日程，`src/labor-shift.ts` 排班，`src/vault.ts` 校验和迁移存档，`src/valley.ts` 管理远谷，`src/labor-crew.ts` 管理民生，`src/watch.ts` 处理守备，`open/play.ts` 是沙盘界面。已有的自定义许可证图像、图像清单、画面截图、桌面组件及个人存档均不在此仓库。

## 版本沿革

| 版本 | 变化 |
| --- | --- |
| [v3](https://github.com/hx2060/GROVE/tree/snapshot-v3) | 让每日目标推动村庄建设，居民参与生产和运输 |
| [v4 实验分支](https://github.com/hx2060/GROVE/tree/archive/v4-experiment) | 独立探索地图生成和自主规划 |
| [v5](https://github.com/hx2060/GROVE/tree/snapshot-v5) | 让村民接力工作，按供需轮种和选址 |
| [v5.1](https://github.com/hx2060/GROVE/tree/snapshot-v5.1) | 村民根据劳动经历提出改建建议 |
| [v6](https://github.com/hx2060/GROVE/tree/v0.6.0) | 扩建远谷，加入民生仓、健康、离村与守备 |
| [v7](https://github.com/hx2060/GROVE/pull/1) | 从一小片空地开始探索随机地貌 |
| v8 | 在森林河谷集中发展，让车队把四地产业串起来 |
| v9 | 桥头市集、合院与按需拓街，四地根据真实物流形成产业聚落 |
| v11 | 首次施工落址、分级改造、四季供需与村庄专业化 |
| v10 | 街道与工单共用真实路线，按有限工时和分档目标推动产业、施工与人口变化 |

早期版本的原始 Git 记录未保留。v3、v4、v5、v5.1 由留存的源码整理而成，提交时间为本次归档时间。各快照的 README 记录了移除第三方美术依赖所做的适配。

## 许可

本仓库内的项目代码采用 [GNU GPL 第 3 版](./LICENSE)，SPDX 标识为 `GPL-3.0-only`。软件按现状提供，不附带担保。复制、修改或再发布时请保留许可并遵守其源代码提供要求。第三方依赖由包管理器按锁文件解析，保留各自的许可。
