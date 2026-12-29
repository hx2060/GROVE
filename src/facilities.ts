export const valleyKinds=['granary','cistern','clinic','guard','garden','market','lodge','mill'] as const
export type ValleyKind=typeof valleyKinds[number]
export const valleyNames:Record<ValleyKind,string>={
  granary:'丰穗粮仓',cistern:'山泉水池',clinic:'山草药舍',guard:'瞭望哨塔',
  garden:'四季菜圃',market:'溪岸集市',lodge:'松间客舍',mill:'河谷磨坊'
}
export const guilds={
  packing:{name:'农货打包行',branch:0,effect:'商船来时打包两箱结余农货，换回一份木料。'},
  canteen:{name:'驿路食堂',branch:3,effect:'用三份储备餐包接待沿线旅人，接下来三趟载货车速提高 12%。'},
  toolshop:{name:'铁器商号',branch:1,effect:'派人消耗六次工具用量检修货车，接下来三趟返程车速提高 20%。'},
  nursery:{name:'越冬苗圃',branch:0,effect:'优先栽种，冬季每批菜多收 2 份，仍需灌溉和农人。'},
  repair:{name:'水力修造坊',branch:1,effect:'由匠人送铁锭来修造，单批工具多用 2 次，少花 25 分钟。'},
  caravan:{name:'行旅集市',branch:2,effect:'有过往商队且缺木时，派人用 2 份储备餐包换 2 木。'},
  guest:{name:'林间公寓',branch:3,effect:'增加 2 张床位，就近接待新住民，照料轮值少花 30 分钟。'}
}
export function guild(signal:string){
  return Object.hasOwn(guilds,signal)?guilds[signal as keyof typeof guilds]:undefined
}
export const crafts={orchard:'苹果园',apiary:'花田蜂场',bakery:'麦香面包坊',forge:'林间铁匠铺'} as const
export type Craft=keyof typeof crafts
export function lotKind(p:{kind:ValleyKind,signal:string}){
  return Object.hasOwn(crafts,p.signal)?p.signal as Craft:p.kind
}
export function lotName(p:{kind:ValleyKind,signal:string}){
  return guild(p.signal)?.name??crafts[p.signal as Craft]??valleyNames[p.kind]
}
export const valleyEffects:Record<ValleyKind,string>={
  granary:'首仓增加 24 份容量，续建每座增加 12 份，可就近交粮',cistern:'首池增加 24 份水仓，续建每座增加 12 份，提水需派人',
  clinic:'每班最多诊疗 3 人，恢复健康并缓和不满',guard:'村民轮班巡防，协助抵御劫掠',
  garden:'灌溉收获 4 份果蔬，冬季减 1 份，另派搬运可多收 1 份',market:'每班用 2 份余粮换水或工具，也可用 2 份水换粮',
  lodge:'增加 2 张床位，轮班照看可帮助吃饱喝足的村民恢复健康',mill:'匠人每班领 1 份谷物磨成 1 袋面粉，可送往面包坊'
}
