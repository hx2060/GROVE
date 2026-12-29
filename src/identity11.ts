import type {Village} from './village'
import type {Grade} from './civic'
import type {Trait} from './traits'
import {disposition} from './traits'
import {hashSeed} from './rng'

// The map generator never samples this stream. A second group of residents
// changes the bids and labour supply without changing the river or mountains.
export const priorities=['村民安排','先改造','先新建']
export const branches=['田园','工艺','商贸','宜居']
export const titles=['四时田庄','林间工坊','溪桥商埠','花园聚落']
type Workday={hours:number,hands:number,unfilled:number,steps:number,loads:number}
export function newIdentity(){
  return {people:0,days:0,crews:0,priority:0,week:[] as Workday[],voice:[0,0,0,0],scores:[.25,.25,.25,.25],history:[] as string[],lead:-1,
    effort:[0,0,0,0],reason:'林间空地，等待第一份约定。',labour:'',drivers:''}
}
export function setResidents(v:Village,people:number){
  if(v.life.day||v.built.length)throw Error('开村后不可替换居民。')
  const p=v.civic.identity.people=people>>>0
  const stream=p?hashSeed(v.seed+'/people/'+p):v.seed
  for(const w of v.residents)w.traits=disposition(stream,w.name)
}
const weights:Record<Trait,number[]>={
  绿手指:[4,0,0,0],巧手:[0,4,0,0],健步:[0,0,4,0],热心肠:[0,0,1,3],爱林人:[3,1,0,0],
  晨起人:[1,0,2,0],守夜人:[0,1,0,2],喜雨:[2,0,0,1],从容:[0,3,0,0],好客:[0,0,1,2]
}
const peak=(a:number[])=>a.indexOf(Math.max(...a))
const scale=(a:number[])=>a.map(n=>n/Math.max(.01,...a))
const norm=(a:number[])=>a.map(n=>n/Math.max(.01,a.reduce((x,y)=>x+y,0)))
const tools=['种植采收','加工营造','运输交易','照看村务']
const names=['田间劳作','作坊生产','货物往来','照料与守备']
export const influences=(v:Village):number[]=>v.civic?.active&&v.civic.identity?v.civic.identity.scores:[.25,.25,.25,.25]
export function townName(v:Village){
  const i=v.civic.identity
  return i.lead<0?'林间营地':titles[i.lead]
}
// Observe the previous shift before clearing it. Unworked suggestions have
// no vote. Recent goal rhythm affects the risk and scale of new projects.
export function remember(v:Village,grade:Grade){
  const c=v.civic,state=c.identity
  const list=[grade,...c.history.slice(0,27).map(e=>e.grade)]
  const shares=(g:Grade)=>list.filter(x=>x===g).length/list.length
  const keep=shares('保持'),steady=shares('达标'),great=shares('优秀')
  const recovery=shares('休息')+shares('失约')
  const continuity=Math.min(1,v.frontier.streak/10)
  const habits=[keep*1.92+steady*.19, great*1.9+steady*.19,steady*.57+continuity*.16, recovery*1.75+keep*.22]
  // The founding household can sponsor a local tradition. A steady diet
  // of one grade must not prescribe the same industry in every village.
  const founder=v.team.find(w=>w.name==='松果')??v.team[0]
  let tradition=''
  if(founder){
    const skills=branches.map((_,i)=>founder.traits.reduce((total,t)=>total+weights[t][i],0))
    // Modest jobs can maintain the founder's craft, garden or guest room.
    // Surplus turns into capital for growers and hosts as well as smiths.
    const maintain=peak([skills[0],skills[1],skills[2]*.45,skills[3]])
    const invest=peak([skills[0]*.7,Math.max(2,skills[1]),skills[2]*.45,skills[3]])
    const support=(from:number,to:number,share:number)=>{
      if(from===to||!share)return
      const push=share*1.06
      habits[from]-=push;habits[to]+=push
      if(share>.3)tradition=founder.name+'偏爱'+tools[to]+'，愿意带头。'
    }
    support(0,maintain,keep)
    support(1,invest,great)
  }
  const talent=[0,0,0,0],task=[0,0,0,0]
  const experts=branches.map(()=>({who:'',power:0}))
  for(const w of v.team){
    const p=w.practice
    const personal=[p?.田务??0,p?.工艺??0,p?.运送??0,p?.采集??0].map(x=>Math.min(.85,x/48))
    for(const t of w.traits)for(let i=0;i<4;i++)personal[i]+=weights[t][i]
    for(let i=0;i<4;i++){
      talent[i]+=personal[i]
      if(personal[i]>experts[i].power)experts[i]={who:w.name,power:personal[i]}
    }
  }
  for(const o of c.orders){
    if(/轮休|前往取货/.test(o.task))continue
    const k=/医|药|客舍|防|灭火|照看|泉水|提水/.test(o.task)?3:
      /装车|商|运回|送货|装船|换|送粉|送农|驿站/.test(o.task)?2:
      /采|果|种|菜|收获|钓|剪毛|蜜|田/.test(o.task)?0:1
    task[k]+=o.end-o.start
  }
  const actual=norm(task)
  state.effort=state.effort.map((n,i)=>n*.88+actual[i]*.12)
  const craft=scale(talent),recent=scale(state.effort)
  // The founding group leaves a memory. Working specialists and changed
  // habits can still redirect the next investment as earlier work fades.
  const decay=state.days===0?0:state.days<8?.90:.985
  state.voice=state.voice.map((n,i)=>n*decay+craft[i]*(1-decay))
  const mixed=habits.map((n,i)=>(.29+.21*Math.min(1,state.voice[i]*1.9))*n+.80*state.voice[i]**1.7+.16*recent[i]+.12)
  const share=norm(mixed.map(s=>s*s))
  state.scores=share.map(x=>Math.round(x*100000)/100000)
  state.days++
  const top=peak(share),who=experts[peak(craft)].who
  const primary=peak(habits)
  state.reason='近 '+list.length+' 次 · 保持 '+Math.round(keep*list.length)+'，达标 '+Math.round(steady*list.length)+'，优秀 '+Math.round(great*list.length)+'。'+
    ['愿意预留人手，分批照料农田。','村民愿意投入工时，准备更新加工设备。','居民愿意腾出工时维持货运。',(recovery>=.35?'近期需要恢复，倾向先补齐生活服务。':'有余力照看住民，适合增设公共服务。')][primary]+tradition
  state.labour=who+'等人擅长'+tools[peak(craft)]+'。'+(c.orders.length?'近期工时更多用在'+names[peak(recent)]+'。':'等待第一班劳作。')
  state.drivers=branches[top]
  if(v.life.day>=6&&(state.lead<0||share[top]>share[state.lead]+.04)){
    state.lead=top
    state.history.unshift('第 '+v.life.day+' 日 · '+titles[top]+'　'+state.labour)
    if(state.history.length>8)state.history.pop()
  }
}
// Count recorded journeys, never estimated units of food. Avoid charging
// pickup twice and leave interregional freight to the district ledger.
export function recordWork(v:Village,distance:(v:Village,a:number,b:number)=>number){
  const c=v.civic,b=c.labor,week=c.identity.week
  let loads=0,steps=0
  for(const o of c.orders){
    if(o.from===o.to||!/^运回|^(采摘苹果送仓|钓鱼上岸|烘焙面包送仓|收蜜送仓)$/.test(o.task))continue
    const d=distance(v,o.from,o.to)
    if(Number.isFinite(d)){loads++;steps+=Math.ceil(d/8)}
  }
  week.unshift({hands:b.total/8,hours:b.used,unfilled:b.waiting.length,loads,steps})
  if(week.length>7)week.pop()
}
export function workReport(v:Village){
  const week=v.civic.identity.week
  if(!week.length)return '等第一班结束后，查看用工和运粮路程。'
  const sum=(k:keyof Workday)=>week.reduce((a,d)=>a+d[k],0)
  const spare=Math.max(0,8-sum('hours')/sum('hands'))
  return '近 '+week.length+' 班，人均每班剩余 '+spare.toFixed(1)+' 小时，平均有 '+(sum('unfilled')/week.length).toFixed(1)+
    ' 项工作未排上。'+(sum('loads')?'本地食物入仓共 '+sum('loads')+' 趟，平均每趟 '+Math.round(sum('steps')/sum('loads'))+' 步。':'暂无食物入仓行程。')
}
export function validIdentity(v:Village){
  const q=v.civic.identity
  return !!q&&[0,1,2].includes(q.priority)&&Array.isArray(q.week)&&q.week.length===Math.min(q.days,7)&&
    q.week.every(d=>[d.hands,d.steps,d.loads,d.unfilled].every(x=>Number.isSafeInteger(x)&&x>=0)&&
      d.hands>0&&d.hands<=v.residents.length&&Number.isFinite(d.hours)&&d.hours>=0&&d.hours<=d.hands*8)&&
    Number.isInteger(q.crews)&&q.crews>=0&&q.crews<=Math.floor(v.civic.excellent/3)&&Number.isSafeInteger(q.people)&&q.people>=0&&q.people<=0xffffffff&&Number.isSafeInteger(q.days)&&q.days>=0&&q.days<=v.life.day&&
    Number.isInteger(q.lead)&&q.lead>=-1&&q.lead<=3&&[q.voice,q.effort,q.scores].every(a=>Array.isArray(a)&&a.length===4&&a.every(n=>Number.isFinite(n)&&n>=0&&n<=1.0001))&&
    Math.abs(1-q.scores.reduce((a,b)=>a+b,0))<.001&&Array.isArray(q.history)&&q.history.length<=8&&
    [q.reason,q.labour,q.drivers,...q.history].every(s=>typeof s==='string'&&s.length<=400)
}
