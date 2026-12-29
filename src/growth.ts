import type {Point} from './world'

// A plot is physical land. A design is what can go on that land. Neither
// construction order nor the number of completed buildings is a capability.
export const plots = ['camp','brook','terrace','crossing','meadow','hill','pier','market','clearing','ridge','lake'] as const
export type Plot=typeof plots[number]
export const east:Plot[]=['clearing','ridge','lake']
export const bit=(id:Plot)=>1<<plots.indexOf(id)
export const contains=(mask:number,id:Plot)=>!!(mask&bit(id))
export const originalMask=(n:number)=>(1<<n)-1
export const allLand=originalMask(plots.length)
export const homePlots:Plot[]=['crossing','camp','terrace','hill']
export const fieldPlots:Plot[]=['brook','terrace','hill']

export interface PlotInfo{
  name:string
  site:Point
  stand:Point
  // Some deeds also open a field or a second bank.
  annex?:{site:Point,stand:Point}
  radius:number
}
export const land:Record<Plot,PlotInfo>={
  camp:{name:'营火坡',site:[304,119],stand:[296,128],radius:39},
  brook:{name:'临溪沃土',site:[304,245],stand:[360,240],radius:47,annex:{site:[363,139],stand:[360,152]}},
  terrace:{name:'向阳台地',site:[416,122],stand:[432,136],radius:27,annex:{site:[432,245],stand:[376,240]}},
  crossing:{name:'溪口浅滩',site:[184,168],stand:[232,168],radius:39,annex:{site:[88,126],stand:[88,136]}},
  meadow:{name:'西岸草甸',site:[46,257],stand:[96,240],radius:32},
  hill:{name:'东坡风口',site:[536,135],stand:[520,144],radius:28,annex:{site:[544,245],stand:[504,240]}},
  pier:{name:'溪湾深水',site:[184,208],stand:[160,200],radius:18},
  market:{name:'桥南路口',site:[132,220],stand:[104,216],radius:21},
  clearing:{name:'书屋南坪',site:[772,263],stand:[776,272],radius:40},
  ridge:{name:'鹿径北坡',site:[941,112],stand:[944,128],radius:39},
  lake:{name:'月牙池东岸',site:[1049,258],stand:[1048,272],radius:33}
}

export const designs={
  lodge:{name:'林间木屋',result:'松果安了家，屋旁晾木，修枝和归堆更快。'},
  granary:{name:'红顶粮庄',result:'屋下的货栈可以存 40 箱农货，过桥后再送往西仓。'},
  wheat:{name:'水井与麦田',result:'农人到井边汲水种麦，收成入库，麦秆可送到牧场。'},
  garden:{name:'菜园农舍',result:'新住户带来鸡群，先种快熟甘蓝。牧场缺草时，农人会换种胡萝卜。'},
  carrot:{name:'萝卜农舍',result:'紫顶农舍先种胡萝卜，每箱能留三份草料。草料充足时改种甘蓝。'},
  bridge:{name:'木桥与西仓',result:'搬运工把东岸的农货和草料运过桥，西岸可以动工了。'},
  pen:{name:'河畔羊圈',result:'牧人取用西仓的草料，喂羊、剪毛，缺料时去割草。'},
  mill:{name:'风车磨坊',result:'农人把小麦送来磨粉，留一份给面包坊。南瓜地也开垦了。'},
  wharf:{name:'溪湾钓台',result:'渔夫在三处水湾轮换垂钓，渔获先送到西仓。'},
  stall:{name:'河畔鱼摊',result:'渔夫把鲜鱼送到集市，备齐农货、羊毛和鱼就能装船。'},
  orchard:{name:'苹果园',result:'园丁采摘苹果送到书屋。附近有蜂场时，果树更快挂果。'},
  apiary:{name:'花田蜂场',result:'蜜蜂为果园授粉，园丁收蜜，蜂蜜可以给面包添香。'},
  bakery:{name:'麦香面包坊',result:'村民接力送粉烤面包，苹果和蜂蜜能各添一份面包。'},
  forge:{name:'林间铁匠铺',result:'匠人取木生火，修好工具送到书屋，村民用它加快劳作。'}
} as const
export type Design=keyof typeof designs
export const allowed:Record<Plot,Design[]>={
  camp:['lodge','granary'],brook:['wheat'],terrace:['garden','carrot'],hill:['mill'],
  crossing:['bridge'],meadow:['pen'],pier:['wharf'],market:['stall'],
  clearing:['orchard','apiary','bakery','forge'],ridge:['orchard','apiary','forge'],lake:['apiary','bakery','orchard']
}
export const needs:Record<Plot,Plot[]>={
  camp:[],brook:[],terrace:['brook'],hill:['brook'],crossing:['camp','brook'],
  meadow:['crossing'],pier:['crossing'],market:['pier'],
  clearing:['camp','hill'],ridge:['camp','hill'],lake:['camp','hill']
}
export type Deed={plot:Plot,design:Design,reason:string}
export const firstTown=(n:number):Deed[]=>plots.slice(0,n).map((plot,i)=>({
  plot, design:i<8?allowed[plot][0]:(['orchard','apiary','bakery'] as const)[i-8],reason:'原村庄的建设记录'
}))
export const maskOf=(built:Deed[])=>built.reduce((bits,d)=>bits|bit(d.plot),0)
export function eligible(built:Deed[],plot:Plot,design:Design){
  if(!plots.includes(plot)||!allowed[plot].includes(design))return false
  if(built.some(b=>b.plot===plot||b.design===design))return false
  return needs[plot].every(p=>built.some(b=>b.plot===p))
}
export const phases=['标界','清地','打地基','立框架','落成'] as const
export const stageNotes=[
  '保留原来的草木，插旗圈出用地。这时还可以改选方案。',
  '村民到场清走草木，整理地面，能用的木料收回木场。',
  '从木场取一捆木料，运到地块，夯实地基。',
  '再运一捆木料，搭支架、铺木板。',
  '完成最后的安装，接通小路，开放新的工作。'
]
export type Site=Deed & {
  stage:number // Number of completed phases, never a timer.
  part:number // Physical operations completed on the current phase.
  delivered:boolean
  lastWorker:string
}
export function proposed(d:Deed):Site{
  return {plot:d.plot,design:d.design,reason:d.reason,stage:0,part:0,delivered:false,lastWorker:''}
}
export const checkpointKey='forest-widget-v51-growth-1'
export type Checkpoint={level:number,pending:boolean}
export function readCheckpoint(raw:string|null):Checkpoint{
  try{
    const value=JSON.parse(raw??'null')
    const max=value?.snapshot?.world?.schema===2?plots.length:8
    if(Number.isInteger(value?.level)&&value.level>=0&&value.level<=max&&typeof value.pending==='boolean')
      return {level:value.level,pending:value.level<max&&value.pending}
  }catch{ /* Ignore unreadable demo data. */ }
  return {level:0,pending:false}
}
