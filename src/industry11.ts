import type {Village} from './village'
import type {Trait} from './traits'
import type {Work} from './labor'
import {plots,designs} from './growth'
import {valleyNames} from './facilities'
import {extensionStart,valleyStart} from './frontier'
import {stage} from './frontier'
import {influences} from './identity11'
import {lotKind,lotName} from './facilities'
import {isShipment,storageNeed,validShipments} from './supply12'
import {hashSeed} from './rng'
import {supplies,benefit} from './inventory'

// A deed stays addressable by its existing ID. The workshop occupying it can
// change trade without tearing down a bridge, an occupied home or a granary.
const plans={
  glass:{branch:0,name:'暖棚菜园',on:['wheat','carrot','garden'],effect:'收获每级多 1 份，入冬再多 1 份'},
  cellar:{branch:0,name:'通风粮窖',on:['granary','bridge'],effect:'每级增加 12 份粮仓容量'},
  fruit:{branch:0,name:'果脯坊',on:['orchard','apiary','garden','granary','mill'],effect:'一份水果经晾晒换 2 份点心，二级多 1 份'},
  hearth:{branch:1,name:'联炉工坊',on:['mill','forge','granary'],effect:'每级多制 2 次可用工具，冶炼少用 15 分钟'},
  oven:{branch:1,name:'街角烤坊',on:['mill','bakery','wheat'],effect:'可接收面粉烘焙，每级多烤 1 份面包'},
  kiln:{branch:1,name:'制材场',on:['lodge','pen','orchard','granary'],effect:'每班修枝采木时，每级多备 1 份木料'},
  pier:{branch:2,name:'联运货栈',on:['wharf','bridge','stall'],effect:'每级节省 10 分钟装船工时'},
  exchange:{branch:2,name:'行商集散所',on:['stall','market','granary','mill','garden'],effect:'派人以 2 份余粮换木，二级可换 2 木'},
  spring:{branch:3,name:'滤水蓄池',on:['cistern','wheat'],effect:'每级多存 12 份水，每趟多取 1 份'},
  herb:{branch:3,name:'采药小院',on:['clinic','garden','orchard','apiary'],effect:'可派人治疗，每级另加 2 个照护名额'},
  inn:{branch:3,name:'旅人客舍',on:['lodge'],effect:'每级新增 1 张床，照看少用 25 分钟'},
  beacon:{branch:3,name:'联防灯楼',on:['guard'],effect:'每级少用 30 分钟巡防工时'}
} as const
export type Specialty=keyof typeof plans
type Change={name:string,level:number,effect:string,branch:number}
type Project={name:string,stage:number,branch:number,reason:string}
type Spec={id:number,key:Specialty,level:number,reason:string}
type Active=Spec & {stage:number,worker:string}
type Done=Spec & {worker:string,day:number}
type Place={id:number,kind:string,name:string}
const types=Object.keys(plans) as Specialty[]
const actions=['勘察旧址','运木改建','试运行']
const labels=['田园','工艺','商贸','宜居']
const talents:Trait[][]=[['绿手指','爱林人','喜雨'],['巧手','从容'],['健步','晨起人'],['好客','热心肠','守夜人']]
const fixed:Specialty[]=['spring','cellar','inn']
// Storage and fields are local. Other upgrades serve the whole network.
// A second cellar is only worth considering if the first is already deep.
const local:Specialty[]=['glass','spring','cellar','inn','beacon']
export function newIndustry(){
  return {site:null as Active|null,done:{} as Record<number,Done>,last:0,lastWork:0,finished:0,wood:0,uses:[0,0,0,0],served:[0,0,0,0]}
}
function places(v:Village){
  const out:Place[]=v.built.map(l=>({id:plots.indexOf(l.plot),kind:l.design,name:designs[l.design].name}))
  for(const l of v.valley.lots)if(l.stage===4)out.push({id:valleyStart+l.plot,kind:l.kind,name:valleyNames[l.kind]})
  v.expansion.lots.forEach((l,i)=>{if(l.phase===4&&!isShipment(l.signal))out.push({id:extensionStart+i,kind:lotKind(l),name:lotName(l)})})
  return out
}
export function refitAt(v:Village,id:number):Change|undefined{
  const item=v.civic?.industry?.done[id]
  if(item)return {level:item.level,...plans[item.key]}
}
export function siteActivity(v:Village,id:number):Project|undefined{
  const p=v.civic?.industry?.site
  if(p&&p.id===id)return {...plans[p.key],stage:p.stage,reason:p.reason}
}
export function expandingStorage(v:Village,kind:'granary'|'cistern'){
  return v.civic?.industry?.site?.key===(kind==='granary'?'cellar':'spring')
}
export function workshop(v:Village,k:Specialty){
  return Object.values(v.civic?.industry?.done??{}).filter(w=>w.key===k&&w.day<v.life.day).sort((a,b)=>b.level-a.level)[0]
}
export function levelOf(v:Village,id:number,k:Specialty){
  const w=v.civic?.industry?.done[id]
  return w?.key===k?w.level-Number(w.day===v.life.day):0
}
export function useWorkshop(v:Village,id:number,k:Specialty){
  if(levelOf(v,id,k))benefit(v,plans[k].branch)
}
export function refitReport(v:Village):string[]{
  const h=v.civic.industry,site=h.site,loc=places(v)
  const name=(id:number)=>loc.find(l=>l.id===id)?.name??'工地'
  const lines=[h.finished+' 次改造，已用 '+h.wood+' 木。'+labels.map((s,i)=>s+'受益 '+h.uses[i]+' 班').join(' · ')]
  if(site)lines.push(name(site.id)+' → '+plans[site.key].name+' '+site.stage+'/3 · '+site.reason+'。下班待办 · '+actions[site.stage])
  for(const w of Object.values(h.done).sort((a,b)=>b.day-a.day)){
    const plan=plans[w.key]
    lines.push('第 '+w.day+' 日，'+name(w.id)+' → '+plan.name+' '+w.level+' 级 · '+w.worker+'。'+w.reason+'。'+plan.effect)
  }
  if(!h.finished&&!site)lines.push('至少三名居民安家后，村民会根据产业、季节与供需提议改造。每项需三班，改建阶段消耗木料。')
  return lines
}
const compatible=(kind:string,k:Specialty)=>(plans[k].on as readonly string[]).includes(kind)

function proposals(v:Village):Spec|undefined{
  const c=v.civic,h=c.industry,f=v.frontier,n=v.team.length
  if(n<3||f.grants-h.last<Math.max(3,7-Math.floor(f.streak/7)))return
  const weights=influences(v),s=supplies(v),b=c.labor
  const needs=c.free?.active?storageNeed(v):undefined
  const grain=needs?needs.foodRefit:s.foodCap<8*n+v.districts[0].cargo+v.districts[2].cargo
  const water=needs?needs.waterRefit:s.waterCap<8*n+v.districts[1].cargo
  const hurt=v.team.some(w=>v.life.people[w.name].health<90)
  const winter=v.climate?.season==='冬',mine=c.ore>=2||v.districts[3].produced>0
  const hold=Object.values(h.done)
  const busy=new Set(b.worked)
  const reason:Record<Specialty,[number,string]>={
    glass:[winter||s.food<3*n?42:10,winter?'寒季减产，搭棚保温':s.food<3*n?'粮食储备不足三餐':'种植户想多收一茬'],
    cellar:[grain?68:0,needs?'口粮及在途农货还差 '+needs.foodGap+' 个仓位，优先深挖旧粮窖':'需要给口粮和运抵的货物腾出库位'],
    fruit:[v.life.stock.fruit||v.districts[0].produced?27:0,'把鲜果晾成易携带的点心'],
    hearth:[mine?(c.ore>8?44:28):0,'矿车已在送矿，匠人要就近锻造'],
    oven:[v.flour>1?25:0,'已有磨粉工序，增设烤炉做口粮'],
    kiln:[v.wood<3?23:8,'集中加工修枝所得的木料'],
    pier:[v.ship.voyages>0?37:v.trading?20:0,'码头需要更快装运本地货物'],
    exchange:[s.food>3*n?26:0,'粮食有余，商旅愿用木料交换'],
    spring:[water?65:0,needs?'储水和来货还差 '+needs.waterGap+' 份空间，优先扩容现有水源':'饮水储备和来货需要更大水池'],
    herb:[hurt?50:8,hurt?'村民需要治疗':'照看年长体弱的村民'],
    inn:[b.beds<=n&&c.shortage>=2?55:12,'留出客房安置新住户'],
    beacon:[c.fatigue||b.waiting.includes('哨塔巡防')?36:12,'缩短巡防时间，让护林员兼顾其他岗位']
  }
  if(c.routes?.enabled){
    // The raw material must already reach the village before a refit wins.
    if(reason.fruit[0]&&v.districts[0].delivered>=4)reason.fruit=[48,'林场已有鲜果到货，晾制果脯供村民和客商']
    if(reason.oven[0]&&v.districts[1].delivered>=8)reason.oven=[47,'为绿洲来客多备几份行粮']
    if(reason.exchange[0]&&v.districts[2].delivered>=4)reason.exchange=[47,'雪原鱼干需要熏木，用余粮换木料']
    if(reason.kiln[0]&&stage(v,3)===4&&mine)reason.kiln=[39,'冶炼炉需要稳定木料，集中制材']
  }
  let best:Spec|undefined,score=0
  const strongest=Math.max(...weights)
  for(const place of places(v)){
    const old=h.done[place.id]
    if(old&&v.life.day-old.day<12)continue
    // The family at this address may champion a craft even when the rest of
    // the village is leaning elsewhere. It cannot waive a missing input.
    const residents=v.team.filter(w=>b.homes[w.name]===place.id)
    for(const key of types){
      const plan=plans[key],branch=plan.branch
      if(!compatible(place.kind,key))continue
      const matching=hold.filter(w=>w.key===key&&w.id!==place.id)
      if(matching.length&&old?.key!==key){
        if(!local.includes(key)||matching.some(w=>w.level<2))continue
        if(key==='inn'&&b.beds>n||key==='glass'&&s.food>=3*n||key==='beacon'&&!c.fatigue)continue
      }
      const swap=old&&old.key!==key
      // Infrastructure that may be occupied is never downsized. Replacing
      // a specialist shop requires sustained change, not one missed day.
      if(swap&&(fixed.includes(old.key)||v.life.day-old.day<30||
        weights[branch]-weights[plans[old.key].branch]<.24))continue
      const level=(old?.key===key?old.level:0)+1
      if(level>2)continue
      const [need,why]=reason[key]
      if(!need)continue
      const influence=weights[branch]
      const sponsor=residents.find(w=>w.traits.some(t=>talents[branch].includes(t)))
      const trait=sponsor?.traits.find(t=>talents[branch].includes(t))
      if(need<40&&influence<(sponsor ? .22 : .62)*strongest)continue
      const staff=busy.has(place.id)?8:0
      const tie=hashSeed([v.seed,place.id,key,v.life.day].join('/'))%9
      const value=need+influence*63+staff+tie+(sponsor?14:0)-(level===2?4:0)
      if(value<=score)continue
      score=value
      const trend=sponsor?'，住在这里的'+sponsor.name+'能发挥「'+trait+'」长处':
        influence===strongest?'，也符合村里偏爱的'+labels[branch]+'方向':''
      best={id:place.id,key,level,reason:why+trend}
    }
  }
  return best
}

export function offerRefit(v:Village):(Work & {finish:(name:string)=>void})|undefined{
  const c=v.civic,h=c.industry
  if(!c.active||!h||h.lastWork===v.life.day||c.grade==='失约'||c.grade==='休息')return
  const p=h.site??proposals(v)
  if(!p)return
  const stage=h.site?.stage??0,day=v.life.day,name=plans[p.key].name
  const wood=stage===1?p.level+1:0
  const task=name+' · '+actions[stage]
  return {to:p.id,wood,task,finish(worker:string){
    if(day!==v.life.day||h.lastWork===day||h.site&&h.site.stage!==stage||!h.site&&stage!==0||h.last===v.frontier.grants)return
    if(!c.orders.some(o=>o.name===worker&&o.to===p.id&&o.task===task))return
    h.lastWork=day;h.wood+=wood
    if(stage<2){
      h.site={...p,stage:stage+1,worker}
      if(!stage)c.events.push('村民提议 '+name+' · '+p.reason)
    }else{
      h.done[p.id]={id:p.id,key:p.key,reason:p.reason,level:p.level,worker,day}
      h.site=null;h.finished++;h.last=v.frontier.grants
      c.events.push(name+' '+p.level+' 级落成，下班次生效。'+plans[p.key].effect)
    }
  }}
}
export function validIndustry(v:Village):boolean{
  if(v.civic.free?.active&&!validShipments(v))return false
  const h=v.civic.industry
  const count=(n:number)=>Number.isSafeInteger(n)&&n>=0
  if(!h||!count(h.lastWork)||h.lastWork>v.life.day||!count(h.last)||h.last>v.frontier.grants||!count(h.finished)||!count(h.wood)||
     !Array.isArray(h.uses)||h.uses.length!==4||!h.uses.every(count)||
     !Array.isArray(h.served)||h.served.length!==4||!h.served.every((d,i)=>count(d)&&d<=v.life.day&&h.uses[i]<=d)||
     !h.done||Array.isArray(h.done)||typeof h.done!=='object')return false
  const loc=places(v)
  const valid=(p:Spec & {worker:string})=>p&&types.includes(p.key)&&
    loc.some(l=>l.id===p.id&&compatible(l.kind,p.key))&&[1,2].includes(p.level)&&
    typeof p.reason==='string'&&p.reason.length<=180&&v.residents.some(w=>w.name===p.worker)
  const done=Object.values(h.done)
  if(!Object.entries(h.done).every(([id,p])=>valid(p)&&String(p.id)===id&&count(p.day)&&p.day<=v.life.day)||
    done.some(p=>!local.includes(p.key)&&done.some(w=>w.key===p.key&&w.id!==p.id))||
    done.reduce((n,p)=>n+p.level,0)>h.finished||!!done.length!==!!h.finished||
    !!h.finished!==!!h.last||done.some(w=>w.day>h.lastWork))return false
  const a=h.site
  if(a!==null){
    if(!valid(a)||![1,2].includes(a.stage)||!local.includes(a.key)&&done.some(p=>p.key===a.key&&p.id!==a.id))return false
    const old=h.done[a.id]
    if(old&&a.key!==old.key&&fixed.includes(old.key))return false
    if(a.level!==(old?.key===a.key?old.level+1:1))return false
  }
  const last=Math.max(0,...done.map(w=>w.day))
  if(a?h.lastWork<=last:h.lastWork!==last)return false
  const spent=h.wood-(a?.stage===2?a.level+1:0)
  const raised=done.filter(w=>w.level===2).length
  return spent>=2*h.finished+raised&&spent<=3*h.finished&&3*h.finished+(a?.stage??0)<=v.frontier.grants
}
