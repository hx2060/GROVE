import {designs,land,phases,plots,type Design,type Site} from './growth'
import {distance,node} from './navigation'
import {fit} from './traits'
import {upgrades} from './renewal'
import type {Village,Worker,Job,Role} from './village'

export type Construction='stake'|'clear'|'supply'|'unload'|'foundation'|'build'|'finish'
const kindByStep:Construction[]=['stake','clear','foundation','build','finish']

// First column is shared surveying. A second operation in a phase is a real
// trip to the annex, not a second daily permit or a second material charge.
type Operation=string|readonly [string,string]
const sequence:Record<Design,readonly [string,Operation,Operation,Operation,Operation]>={
  lodge:['圈出木场和门廊','收起营火，清理林地','垫高屋脚','立屋架和晾木架','钉好木门，接通木场'],
  granary:['划定货栈和卸货口','收起营火，清出空地','铺防潮底板','架起粮仓和货架','装好仓门，开放货栈'],
  wheat:['标出麦田与井位',['清除麦田杂树','铲平井口'],['开出四条麦垄','砌井圈'],['铺设田边水槽','架起井梁'],['整平麦垄','装上汲水桶']],
  garden:['标出农舍与菜畦',['清出农舍地面','拔除菜地杂草'],['垫出屋脚','开出甘蓝畦'],['架屋梁和苗床','铺好引水槽'],['安好门窗','整好甘蓝定植窝']],
  carrot:['标出农舍与萝卜田',['清出农舍地面','翻松萝卜田'],['铺好门阶','堆起萝卜高垄'],['搭屋梁和晾缨架','开排水沟'],['安好门窗','整好萝卜播种沟']],
  bridge:['标记两岸桥头','清理河床，插水标','打桩，架起横梁','从东岸铺设桥板',['钉好护栏','过桥安好西仓']],
  pen:['圈出羊圈和草槽','清出牧草地','打下栏柱','围起栅栏和水槽','装好圈门，接入羊群'],
  mill:['标定风车与瓜田',['清出风口','清理瓜田'],['砌磨盘底座','开出南瓜畦'],['安放轮轴和叶架','铺设引水槽'],['挂上风帆','挖好南瓜种植穴']],
  wharf:['圈出临水钓位','清理浅滩，立水标','打下水桩','架设钓台木板','系紧缆绳，开放钓位'],
  stall:['留出桥南通道','清理摊位','搭起鱼案底座','立起棚架和鱼案','张起篷布，开放鱼摊'],
  orchard:['量好果树间距','清除灌木，留好表土','挖好树穴','支起护苗木桩','栽下果树，接通果径'],
  apiary:['圈出蜂箱和花圃','整平蜂箱下的空地','垫高箱脚','钉好蜂箱，围出花圃','安放巢框，迎来蜂群'],
  bakery:['标出炉位和送粉口','移走树根，整平炉址','砌好圆形炉座','搭屋架，砌拱炉和烟道','安装炉门和接粉架'],
  forge:['标出炉膛与砧位','清出炉边空地','砌耐火砖台','立棚架，安砧座和风箱','装好铁砧，接通木场']
}
export function stageDetail(design:Design,index:number){
  const op=sequence[design][index]
  return !op?'':typeof op==='string'?op:op.join('、')
}
function operation(s:Site){
  const op=sequence[s.design][s.stage]
  return typeof op==='string'?op:op[s.part]
}
export function twoStops(s:Site){
  return !!land[s.plot].annex&&Array.isArray(sequence[s.design][s.stage])
}
function atField(s:Site){
  return s.plot==='brook'?s.part===0:s.part===1&&(s.plot==='terrace'||s.plot==='hill')
}
export function siteMotion(s:Site):'hammer'|'dig'|'axe'|'doing'{
  if(s.stage===1)return s.part||['pier','market','crossing'].includes(s.plot)?'dig':'axe'
  if(s.stage===2)return ['pier','crossing','market','meadow','camp'].includes(s.plot)?'hammer':'dig'
  if(s.stage===3&&atField(s)&&s.design==='carrot')return 'dig'
  if(s.stage===4){
    if(s.design==='orchard'||atField(s))return 'dig'
    if(['apiary','wharf','stall'].includes(s.design)||s.plot==='brook'&&s.part)return 'doing'
  }
  return 'hammer'
}
export function activeArea(s:Site){
  const area=land[s.plot]
  return s.part&&twoStops(s)?area.annex!:area
}
export function atWork(v:Village){
  return v.team.find(w=>w.job?.key==='construction'||w.cargo==='建材')
}

function bid(w:Worker,trade:Role,kind:Construction,target:number,title:string,duration:number,left:boolean):Job{
  const assist=w.role!==trade&&w.role!=='护林员'
  const experience=w.role===trade?25:w.role==='护林员'?12:0
  const priority=300+experience+fit(w,kind,assist)-distance(w.pos,target)*(w.traits.includes('健步')?.35:.72)
  return {kind,target,title,duration,priority,key:'construction',id:0,left,assist}
}

export function construction(v:Village,w:Worker):Job|undefined{
  const s=v.site
  if(s&&v.reflag&&s.stage===1&&!w.freight&&!w.cargo){
    const target=node(...land[s.plot].stand)
    return {kind:'stake',target,title:'重插界桩',duration:8,priority:280-distance(w.pos,target),
      id:plots.indexOf(s.plot),key:'reflag',left:land[s.plot].site[0]<land[s.plot].stand[0],
      reason:'改选后的用地要重新插旗，不另用松果'}
  }
  if(v.work!=='working'||w.freight||w.cargo&&w.cargo!=='建材')return
  const carrying=v.team.find(p=>p.cargo==='建材')
  if(carrying&&carrying!==w)return
  const repair=v.renewal.site
  if(repair){
    const {id,stage}=repair
    const {stand,site,name,steps}=upgrades[id]
    if(stage===1&&!carrying){
      if(v.wood<1)return
      return bid(w,'搬运工','supply',v.woodStore,'为'+name+'领料',5,false)
    }
    const job=bid(w,stage===1?'搬运工':'匠人',stage===0?'stake':stage===1?'unload':'finish',
      node(...stand),steps[stage],[10,6,18][stage],site[0]<stand[0])
    job.reason=repair.proposer+'提议 · '+name
    if(!stage&&repair.proposer===w.name)job.priority+=35
    return job
  }
  if(!s)return
  const site=activeArea(s)
  let kind=kindByStep[s.stage],target=node(...site.stand)
  let title=operation(s)
  let duration=[10,18,15,19,16][s.stage]
  if((s.stage===2||s.stage===3)&&!s.delivered){
    if(carrying){
      kind='unload';title='运料到'+designs[s.design].name;duration=5
    }else if(v.wood>0){
      kind='supply';title='领取施工木料';duration=5;target=v.woodStore
    }else return
  }
  const trade=kind==='supply'||kind==='unload'?'搬运工':kind==='clear'?'护林员':atField(s)?'农人':
    s.design==='orchard'||s.design==='apiary'?'园丁':'匠人'
  return bid(w,trade,kind,target,title,duration,site.site[0]<site.stand[0])
}

// Derive progress entirely from preserved state. Never start a timer on
// entering the council, earn credit for walking, or advance while waiting.
export function siteProgress(v:Village){
  const s=v.site
  if(!s)return null
  const w=atWork(v),j=w?.job?.key==='construction'?w.job:undefined
  const effort=w&&j&&!w.path.length?Math.min(1,(w.elapsed+v.mix)/j.duration):0
  const hauling=s.stage===2||s.stage===3
  const stops=twoStops(s)?2:1
  const base=hauling?.4:0
  let ratio=base+(1-base)*(s.part+effort)/stops
  if(hauling&&!s.delivered)ratio=((w?.cargo==='建材'?1:0)+effort)*.2
  const label=stageDetail(s.design,s.stage)
  let detail='村民正在交接手头的活'
  if(v.incident)detail='先处理火情，工地进度保留'
  else if(v.reflag)detail='正在改划用地 · 重新插旗不另用松果'
  else if(v.work==='idle')detail='下次达标 · '+label
  else if(v.work==='requested')detail='等行人让出摊位'
  else if(w&&j){
    const action=w.path.length?(j.kind==='unload'?j.title:j.kind==='supply'?'去木场领料':'赶往工地 · '+j.title):
      j.kind==='unload'?'工地卸料':j.title
    detail=w.name+' · '+action+(stops===2&&j.kind===kindByStep[s.stage]?' '+(s.part+1)+'/2':'')
  }else if(hauling&&!s.delivered)detail=w?.cargo==='建材'?w.name+' · 携料等候通行':
    v.wood<1?'木场缺料，等待采材':'等人到木场领料'
  else if(s.part)detail='第一处已好，接着'+operation(s)
  else if(s.delivered)detail='木料已到，等待'+operation(s)
  return {done:s.stage,total:phases.length,label,detail,ratio}
}
export function workSummary(v:Village){
  return siteProgress(v)?.detail??''
}
