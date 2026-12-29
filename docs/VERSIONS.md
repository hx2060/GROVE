# 版本索引与迁移

从日结和存档重构开始，GROVE 使用 **v1.x.y**。大规模底层重构递增首位，持续功能开发递增中间位，小范围修正递增末位。旧开发编号保留在文件名、归档和兼容逻辑中。

## 已整理的公开代码

| 软件版本或归档 | 开发编号 | 变化 |
| --- | --- | --- |
| [snapshot-v3](https://github.com/hx2060/GROVE/tree/snapshot-v3) | v3 | 每日约定驱动村民劳动与建设 |
| [archive/v4-experiment](https://github.com/hx2060/GROVE/tree/archive/v4-experiment) | v4 | 地图与自主建设实验，保留为独立分支 |
| [snapshot-v5](https://github.com/hx2060/GROVE/tree/snapshot-v5) | v5 | 村民分工、供需和职业协作 |
| [snapshot-v5.1](https://github.com/hx2060/GROVE/tree/snapshot-v5.1) | v5.1 | 从劳动经历产生改建建议 |
| [v0.6.0](https://github.com/hx2060/GROVE/tree/v0.6.0) | v6 | 健康、供给、守备和独立简图版 |
| [v0.7.0](https://github.com/hx2060/GROVE/tree/v0.7.0) | v7 | 二维荒野、地貌和据点 |
| [v0.8.0](https://github.com/hx2060/GROVE/tree/v0.8.0) | v8 | 连续世界、紧凑河谷与运输路线 |
| [v0.9.0](https://github.com/hx2060/GROVE/tree/v0.9.0) | v9 | 规整街道、按需扩建和沿线聚落 |
| [v1.0.0](https://github.com/hx2060/GROVE/tree/v1.0.0) | v10 | 日结、工单、目标等级、人口和存档重构 |
| [v1.1.0](https://github.com/hx2060/GROVE/tree/v1.1.0) | v11 | 四季供需、产业专业化与原址改造 |
| [v1.2.0](https://github.com/hx2060/GROVE/tree/v1.2.0) | v12 | 从第一天自主选址，按缺工招人转岗，按容量和真实订单扩建 |
| [v1.3.0](https://github.com/hx2060/GROVE/tree/v1.3.0) | v13 | 按地貌、特长和供需选择商路，增加屋舍、庭院和长期守约纪念物 |

早期 v3 至 v5.1 由留存源码恢复，原始 Git 元数据未保留。v4 的实验路线单独存档。后续版本沿用已有公开历史，按每个版本的独立源码快照保存。归档提交时间表示公开整理时间。版本标签定位公开版，完整桌面程序和像素图集不在这些标签里。

## 在独立目录比较版本

已有完整仓库和相关标签时，可以用 Git 工作树保留当前开发目录。例如比较同一地形下的两次版本更新。

```sh
git worktree add --detach ../grove-1.1 v1.1.0
git worktree add --detach ../grove-1.2 v1.2.0
```

分别在两个目录中执行 `npm ci` 和 `npm run dev`，打开各自终端显示的地址。两个地址都加上 `?seed=61&days=30&people=0`，再比较开工顺序、用工和库存。不同版本的规则可能产生不同结果。

## 存档跟随格式号

| 软件版本 | version | mapVersion |
| --- | ---: | ---: |
| v1.0.0 | 10 | 1 |
| v1.1.0 | 11 | 2 |
| v1.2.0 | 12 | 3 |
| v1.3.0 | 13 | 3 |

公开沙盘默认不持久化。集成方在调用 [unpack](../src/vault.ts) 时，可读取本版存档、受支持的 v10、v11 和 v12 存档，以及具备完整结构的 v9 导出副本。更早格式没有迁移承诺。

1. 单独保留旧档原文，用新版本读取副本。不要手工替换数字或擅自填补字段。
2. 检查目标日期、村民、工地、库存和在途货物。部分旧版未通桥的对岸工地会调整到可达街沿，已有工序保留。
3. 确认后调用 `pack` 输出当前格式，写入新的存储位置并试读。原件保留到验证结束。
4. 需要回退时使用原版程序和原档。新版写出的快照不保证能被旧版读取。

[开发指南](DEVELOPMENT.md) · [对接与存储](INTEGRATION.md) · [返回首页](../README.md)
