export const valleyKinds=['granary','cistern','clinic','guard','garden','market','lodge','mill'] as const
export type ValleyKind=typeof valleyKinds[number]
export const valleyNames:Record<ValleyKind,string>={
  granary:'丰穗粮仓',cistern:'山泉水池',clinic:'山草药舍',guard:'瞭望哨塔',
  garden:'四季菜圃',market:'溪岸集市',lodge:'松间客舍',mill:'河谷磨坊'
}
export const valleyEffects:Record<ValleyKind,string>={
  granary:'首仓增加 24 份容量，续建每座增加 12 份，可就近交粮',cistern:'首池增加 24 份水仓，续建每座增加 12 份，提水需派人',
  clinic:'每班最多诊疗 3 人，恢复健康并缓和不满',guard:'村民轮班巡防，协助抵御劫掠',
  garden:'灌溉收获 4 份果蔬，冬季减 1 份，另派搬运可多收 1 份',market:'每班用 2 份余粮换水或工具，也可用 2 份水换粮',
  lodge:'增加 2 张床位，轮班照看可帮助吃饱喝足的村民恢复健康',mill:'匠人每班领 1 份谷物磨成 1 袋面粉，可送往面包坊'
}
