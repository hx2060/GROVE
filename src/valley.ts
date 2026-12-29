import {plots} from './growth'
import {geography,popularity} from './land11'
import {demand as portions} from './seasons11'
import {dist,onHomeBank,valleyStart} from './frontier'
import {neighbors} from './affinity10'
import {walkLength} from './paths10'
import {supplies} from './inventory'
import type {Village} from './village'
import {hashSeed,SeededRng} from './rng'

import {valleyNames,valleyKinds,type ValleyKind} from './facilities'
export {valleyKinds,valleyNames,valleyEffects,type ValleyKind} from './facilities'

const sites=[
  ['松风坡','guard lodge clinic granary'],['青麦台','granary mill garden lodge'],['浅水湾','cistern market mill garden'],
  ['白鹭滩','market cistern garden clinic'],['桦林岗','guard clinic granary lodge'],['望月岭','lodge guard clinic garden'],
  ['南坡地','garden granary lodge market'],['石榴坪','clinic garden market granary'],['上游埠','cistern mill market guard'],
  ['水车湾','mill cistern granary market'],['榛子林','lodge clinic garden market'],['远山口','guard granary garden lodge']
]
export const valleyPlots=sites.map(([name,kinds],i)=>({
  name,x:[84,204,324,468,588,708][i%6],y:[119,137,110,126,119,132,275,255,284,261,273,252][i],allowed:kinds.split(' ') as ValleyKind[]
}))
// The old terrain-specific menu remains available only to the old decoder.
// Live choice is driven by access and demand at a newly surveyed address.
export function valleyOptions(v:Village,plot:number):readonly ValleyKind[]{
  if(!Number.isInteger(plot)||!valleyPlots[plot])return []
  return v.civic?.land?.enabled?valleyKinds:valleyPlots[plot].allowed
}
// A suggestion lasts until the next autonomous site selection. An explicit
// reservation, finishing an open building, and a missed day leave it alone.
export const wishes=[
  {label:'自主',kinds:[]},
  {label:'农耕',kinds:['garden','cistern','granary']},
  {label:'工贸',kinds:['mill','market']},
  {label:'安居',kinds:['lodge','clinic','guard']}
] as const
export function suggest(v:Village,index:number){
  if(!Number.isInteger(index)||!wishes[index])return false
  v.valley.wish=index
  return true
}
export const valleyStages=['选址立桩','清地备料','搭起梁架','落成启用']
export type ValleyPick={plot:number,kind:ValleyKind}
export type ValleyLot=ValleyPick & {
  stage:number,variant:number,worker:string,reason:string,at:number,tier:number,turn:number
}
export function newValley(seed=0){
  return {seed:seed>>>0,wish:0,lots:[] as ValleyLot[],days:0,festivals:0,choice:null as ValleyPick|null,
    latest:-1,history:[] as string[],timeline:[] as number[]}
}
export const hasValley=(v:Village,kind:ValleyKind)=>v.valley.lots.some(l=>l.stage===4&&l.kind===kind)
export const valleyBuilt=(v:Village)=>v.valley.lots.filter(l=>l.stage===4).length
const same=(a:ValleyPick,b:ValleyPick)=>a.kind===b.kind&&a.plot===b.plot
export function valleyOffers(v:Village){
  const {seed,days,lots}=v.valley
  const random=new SeededRng(hashSeed(seed+'/valley/'+days))
  const n=Math.max(1,v.team.length)
  const geo=geography(v)
  const live=v.civic?.active,fit=live?neighbors(v):undefined
  const reachable=(plot:number)=>!live||v.connected||onHomeBank(geo,geo.lots[plot+valleyStart])
  const occupied=[geo.hub,...v.built.map(d=>geo.lots[plots.indexOf(d.plot)]),...lots.map(l=>geo.lots[l.plot+11])]
  const frontage=(plot:number)=>{
    const p=geo.lots[plot+11]
    return Math.min(...occupied.map(k=>dist(k,p)))
  }
  const closest=Math.min(...valleyPlots.map((_,i)=>!reachable(i)||lots.some(l=>l.plot===i)?Infinity:frontage(i)))
  const {grain,fruit,fish,water}=v.life.stock
  const need=portions(v,n)
  const food=grain+fruit+fish,lowWater=water<need.water*2
  const hurt=Object.values(v.life.people).some(p=>p.health<80||p.discontent>25)
  const demand:Record<ValleyKind,[number,string]>={
    granary:food>=24?[27,'丰收在即，仓里快放不下了']:[5,'留些余粮应对淡季'],
    cistern:lowWater?[29,'清水储备不足两天']:[4,'在溪边留一池活水'],
    clinic:hurt?[33,'有人需要照料']:[4,'村子渐大，需要就近问诊'],
    guard:v.alarms?[28,'遭遇过入侵，要提早预警']:[6,'从高处望守进村的小路'],
    garden:food<need.food*2?[28,'口粮不足两天，需要稳定收成']:[7,'添一块四季供应的菜地'],
    market:lowWater!== (food<need.food*2)?[25,'水粮余缺不同，可以互换']:[7,'开个两岸交换货物的去处'],
    lodge:hurt?[21,'给劳累的村民留一处休养地']:[5,'给新邻居留一处歇脚地'],
    mill:v.has('hill')?[16,'磨坊有了余粮，分给远谷加工']:[6,'把新谷磨成口粮']
  }
  if(live){
    const {foodCap}=supplies(v)
    const {labor,shortage}=v.civic
    const pendingBeds=lots.filter(l=>l.stage<4&&l.kind==='lodge').length*2
    const full=labor.beds+pendingBeds<=Object.keys(v.life.people).length
    demand.lodge=full&&shortage>=2?[64,'连续缺工，现有床位已满，先为新住户留房']:
      full?[21,'床位已满，为下一户村民留房']:demand.lodge
    demand.granary=food>=foodCap*.8?[31,'粮仓将满，给下趟货车留空间']:[4,'储存丰收时的余粮']
    demand.mill=grain>=2*n?[23,'原麦充足，就近加工口粮']:[3,'等麦田收成后再磨粉']
    if(v.watch.last?.stolen)demand.guard=[36,'货物遭窃，仓库和桥头需要巡防']
  }
  const proposals:(ValleyPick & {score:number,reason:string,stage:number})[]=[]
  const active=lots.filter(l=>l.stage<4)
  const due=active.find(l=>days-l.turn>=3)
  for(const lot of active){
    if((due&&lot!==due)||!reachable(lot.plot))continue
    proposals.push({plot:lot.plot,kind:lot.kind,stage:lot.stage,reason:lot.reason,
      score:31+lot.stage*6+(days-lot.turn)*14+random.int(0,12)})
  }
  if(active.length<2&&!due)valleyPlots.forEach((_,plot)=>{
    if(lots.some(l=>l.plot===plot)||!reachable(plot))return
    const length=(id:number)=>walkLength(v,valleyStart+plot,id)
    const access=live?length(-1):0
    if(!Number.isFinite(access))return
    const near=frontage(plot)
    const isolated=near>Math.max(156,closest+32)
    for(const kind of valleyOptions(v,plot)){
      const count=lots.filter(l=>l.kind===kind).length
      const [weight,reason]=demand[kind]
      const synergy=!live&&lots.some(l=>dist(geo.lots[11+l.plot],geo.lots[11+plot])<=149&&
        (kind==='mill'&&l.kind==='granary'||kind==='garden'&&l.kind==='cistern'||kind==='clinic'&&l.kind==='lodge'))
      const affinity=new SeededRng(hashSeed(seed+'/'+plot+'/'+kind)).int(0,23)
      const point=geo.lots[plot+11]
      const terrain=geo.biome(point.x,point.y)
      const shore=-geo.shore(point.x,point.y)
      const approach=live?access:near
      const suitability=(kind==='garden'?(terrain===0?8:-16):
        kind==='cistern'||kind==='market'?(shore<105?13:-4):
        kind==='guard'&&terrain===3?15:kind==='lodge'&&terrain===2?9:0)
      const wish=wishes[v.valley.wish??0]
      const favoured=wish.kinds.some(k=>k===kind)
      const partner=fit?.(kind,length)
      const relation=partner?.score??(synergy?13:0)
      const note=partner?.note??(synergy?'，也能和邻近设施互相照应':'')
      const redundant=live&&v.civic.shortage&&count&&kind!=='lodge'?24:0
      const specialty=popularity(v,kind)
      const score=weight+suitability+(favoured?(v.civic?.land?.enabled?24:13):0)+Math.round(50*specialty)-Math.floor(approach/23)+affinity+random.int(0,13)+relation-redundant-Math.floor(dist(geo.hub,point)/24)-(isolated?100:near>135?9:0)-count*(v.civic?.land?.enabled?29:38)
      proposals.push({plot,kind,reason:reason+(specialty>.36?'，顺应村中专长':'')+(favoured?'，也符合村庄的'+wish.label+'意愿':'')+note+(live?'，村心步行 '+Math.ceil(access/8)+' 步':''),stage:0,score})
    }
  })
  return proposals.sort((a,b)=>b.score-a.score||a.plot-b.plot)
}
export function chooseValley(v:Village,pick:ValleyPick|null){
  if(pick&&!valleyOffers(v).some(p=>same(p,pick)))return false
  v.valley.choice=pick?{plot:pick.plot,kind:pick.kind}:null
  return true
}
// A day changes the landscape once. The local crew reuses the timber cleared
// on its own parcel, outside the village's timed freight/navigation simulation.
export function grantValley(v:Village){
  const state=v.valley,offers=valleyOffers(v)
  const picked=offers.find(o=>state.choice&&same(o,state.choice))??offers[0]
  const rand=new SeededRng(hashSeed(state.seed+'@'+state.days))
  const reserved=!!state.choice
  state.choice=null
  let lot:ValleyLot
  if(picked){
    const {plot,kind,reason}=picked
    const current=state.lots.find(l=>l.plot===plot)
    lot=current??{plot,kind,reason,variant:rand.int(0,3),stage:0,worker:'',at:0,tier:0,turn:0}
    if(!current){
      if(!reserved)state.wish=0
      state.lots.push(lot)
    }
    lot.stage++
    state.timeline.push(plot)
  }else{
    const tier=Math.min(...state.lots.map(l=>l.tier))
    lot=rand.pick(state.lots.filter(l=>l.tier===tier))
    lot.tier++;state.festivals++
  }
  lot.worker=rand.pick(v.team).name
  lot.turn=++state.days;lot.at=v.clock
  state.latest=lot.plot
  const step=lot.tier?'布置第 '+lot.tier+' 季花灯':valleyStages[lot.stage-1]
  state.history.unshift('第 '+state.days+' 次 · '+valleyPlots[lot.plot].name+' · '+valleyNames[lot.kind]+' · '+step)
  state.history.length=Math.min(12,state.history.length)
  return lot
}
export function validValley(v:Village){
  const s=v.valley,num=(n:number)=>Number.isSafeInteger(n)&&n>=0
  if(!s||!num(s.days)||!num(s.festivals)||s.seed!==(v.seed>>>0)||!Array.isArray(s.lots)||s.lots.length>12||
    !Array.isArray(s.history)||s.history.length!==Math.min(s.days,12)||!s.history.every(t=>typeof t==='string'&&t.length<140))return false
  if(s.wish!==undefined&&(!num(s.wish)||!wishes[s.wish]))return false
  if(!Array.isArray(s.timeline)||s.timeline.length!==Math.min(s.days,48)||
    s.timeline.some(plot=>!num(plot)||!valleyPlots[plot]))return false
  if(!s.lots.every(l=>s.timeline.filter(plot=>plot===l?.plot).length===l?.stage&&l&&num(l.plot)&&valleyPlots[l.plot]?.allowed.includes(l.kind)&&num(l.variant)&&l.variant<4&&
    num(l.at)&&l.at<=v.clock&&num(l.stage)&&l.stage>=1&&l.stage<=4&&num(l.turn)&&l.turn<=s.days&&l.turn>=l.stage&&
    num(l.tier)&&typeof l.reason==='string'&&l.reason.length<120&&typeof l.worker==='string'&&l.worker.length<24))return false
  if(s.lots.filter(l=>l.stage<4).length>2||new Set(s.lots.map(l=>l.plot)).size!==s.lots.length||
    s.days!==s.lots.reduce((a,l)=>a+l.stage+l.tier,0)||s.festivals!==Math.max(0,s.days-48)||
    s.festivals!==s.lots.reduce((a,l)=>a+l.tier,0)||(s.days===0?s.latest!==-1:!s.lots.some(l=>l.plot===s.latest&&l.turn===s.days)))return false
  return s.choice===null||!!s.choice&&valleyOffers(v).some(o=>same(o,s.choice!))
}

// Only the sequence of lot indices is retained. Use today's lighting, never
// rewind a worker, spend a permit or mutate the running village to show a past lot.
export function pastValley(v:Village,until:number){
  const sequence=v.valley.timeline.slice(0,until)
  const lots=v.valley.lots.flatMap(l=>{
    const stage=sequence.filter(plot=>plot===l.plot).length
    return stage?[{...l,stage,tier:0,at:-100,turn:sequence.lastIndexOf(l.plot)+1}]:[]
  })
  const valley={...newValley(v.seed),days:sequence.length,latest:sequence.at(-1)??-1,lots,timeline:sequence}
  return Object.assign(Object.create(v),{valley}) as Village
}
