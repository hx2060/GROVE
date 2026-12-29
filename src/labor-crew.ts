import type {Village,Worker,Role} from './village'
import type {HumanHairStyle} from './village-types'
import {east,plots,type Plot} from './growth'
import {extensionStart,postStart,valleyStart} from './frontier'
import {arrived,condition} from './livelihood'
import {supplies,withdraw} from './inventory'
import {chooseApplicant,disposition} from './traits'
import {observeNeed} from './renewal'
import {hashSeed,SeededRng} from './rng'
import type {Roster} from './labor-shift'

const jobs:(Plot|null)[]=['brook','terrace','crossing','pier',null,'meadow',...east]
const hair:HumanHairStyle[]=['bowlhair','curlyhair','longhair','mophair','shorthair','spikeyhair']
const surname='林陆周柳顾温秦叶陈许齐季沈云江王田赵'
const names=['若禾','青荷','南风','梧桐','小溪','照野','芷晴','长安','初阳','冬青','微雨','棠梨','远舟','如松','明月','小夏','清流','秋实']
function announce(v:Village,text:string){
  v.civic.events.push(text)
  v.life.events.unshift('第'+v.life.day+'日 · '+text)
  v.life.events.length=Math.min(12,v.life.events.length)
}
function vacancies(v:Village){
  const extra:number[]=[]
  v.valley.lots.forEach(l=>{if(l.stage===4&&l.kind==='lodge')extra.push(valleyStart+l.plot,valleyStart+l.plot)})
  v.expansion.lots.forEach((l,i)=>{if(l.phase===4&&l.kind==='lodge')extra.push(extensionStart+i,extensionStart+i)})
  v.districts.forEach((d,i)=>{if(d.hamlet>=2)extra.push(postStart+i)})
  v.civic.labor.beds=jobs.filter(p=>!p||v.has(p)).length+extra.length
  for(const w of v.residents.slice(jobs.length)){
    const i=extra.indexOf(v.civic.labor.homes[w.name])
    if(i>=0)extra.splice(i,1)
  }
  return extra
}
export function prepareCrew(v:Village){
  const labor=v.civic.labor
  for(const [i,p] of jobs.entries()){
    if(p&&!v.has(p))continue
    const w=v.residents[i]
    if(p&&east.includes(p)){
      const design=v.built.find(d=>d.plot===p)!.design
      w.role=design==='orchard'||design==='apiary'?'园丁':'匠人'
    }
    if(!v.life.people[w.name]){
      chooseApplicant(w,[w,...v.residents.slice(0,jobs.length).filter((r,k)=>jobs[k]&&!v.has(jobs[k]!)&&!v.life.people[r.name])],v.seed)
      arrived(v,w)
      announce(v,w.name+' 入村担任'+w.role)
    }
    labor.homes[w.name]=p?plots.indexOf(p):-1
  }
  for(const w of v.residents){
    const state=v.life.people[w.name]
    if(!state||state.away)continue
    if(!v.team.includes(w))v.team.push(w)
    // v9's pathfinder may already have assigned an opening errand in the constructor.
    // No v9 walking job may independently dispatch work in a v10 shift.
    w.path=[];w.job=null;w.elapsed=0
  }
  vacancies(v)
}

export function recruit(v:Village,crew:Roster){
  const c=v.civic,b=c.labor,today=v.life.day
  const {water,food}=supplies(v),n=Object.keys(v.life.people).length
  // A queue or sustained lack of reserve hours indicates real demand.
  const shortage=crew.delayed.length>0||b.used>.82*b.total
  c.shortage=shortage?c.shortage+1:0
  b.pressure=(water>=2*(n+1)&&food>=2*(n+1))?b.pressure+1:0
  const spare=vacancies(v)
  if(!spare.length||!v.completeTown||c.shortage<3||b.pressure<3||today-b.lastJoin<6||
     c.grade==='休息'||c.grade==='失约'||v.team.length<n)return
  const home=spare[0],post=home-postStart
  const careers:Role[]=['园丁','搬运工','渔夫','匠人']
  const want:Role[]=crew.delayed.length?crew.delayed:[...careers,'农人','护林员']
  const bids=want.map(role=>({role,score:want.filter(r=>r===role).length/(1+v.team.filter(w=>w.role===role).length)}))
  const role=careers[post]??bids.sort((a,b)=>b.score-a.score)[0].role
  const rand=new SeededRng(hashSeed(v.seed+'/invite/'+v.residents.length))
  let name=rand.pick([...surname])+rand.pick(names)
  while(v.residents.some(w=>w.name===name))name+=rand.pick([...surname])
  const w:Worker={name,role,hair:rand.pick(hair),traits:disposition(v.seed,name),helped:0,fed:0,pos:v.residents[4].pos,
    path:[],job:null,water:2,cargo:'',left:false,elapsed:0,finished:0,stalled:0}
  v.residents.push(w);arrived(v,w)
  // Arrival at the end of a shift. No retroactive work or double meal.
  v.team.push(w);b.homes[name]=home;b.hours[name]=0
  b.lastJoin=today;b.joined++;c.shortage=0
  announce(v,'水粮充足且持续缺工，'+role+name+'入住'+(careers[post]?'沿线聚落':'松间客舍')+'，下班次上岗')
}

function clamp(x:number){return Math.max(0,Math.min(x,100))}
function feedOne(v:Village){
  return withdraw(v,'fish',1)||withdraw(v,'fruit',1)||withdraw(v,'grain',1)
}

export function supper(v:Village){
  const b=v.civic.labor,day=v.life.day
  const users=v.team.slice(),n=users.length
  if(!n)return
  const line=users.slice(day%n).concat(users.slice(0,day%n))
  const food=new Set<Worker>(),water=new Set<Worker>()
  for(const w of [...line].sort((a,z)=>condition(v,z).hunger-condition(v,a).hunger))if(feedOne(v))food.add(w)
  for(const w of [...line].sort((a,z)=>condition(v,z).thirst-condition(v,a).thirst))if(withdraw(v,'water',1))water.add(w)
  b.food=food.size;b.water=water.size
  const grade=v.civic.grade
  const minus=grade==='失约'?14:grade==='优秀'?-12:grade==='达标'?-6:grade==='保持'?-3:0
  const atRisk:Worker[]=[]
  line.sort((a,z)=>condition(v,a).health-condition(v,z).health)
  for(const w of line){
    const p=condition(v,w),hungry=!food.has(w),thirsty=!water.has(w)
    const well=!thirsty&&!hungry,warning=p.warning
    const treated=b.clinic>b.healed&&p.health<100
    if(treated)b.healed++
    p.hunger=clamp(p.hunger+(hungry?32:-60));p.thirst=clamp(p.thirst+(thirsty?38:-65))
    p.health=clamp(p.health+(well?7+(b.host?4:0):-(hungry?8:0)-(thirsty?12:0))+(treated?12:0))
    const hungerCost=(hungry?15:0)+(thirsty?18:0)
    p.discontent=clamp(p.discontent+(well?-7:hungerCost-(w.traits.includes('从容')?4:0))+minus-(treated?5:0))
    p.warning=p.discontent>=65;p.pending=false
    if(p.warning&&!warning)announce(v,w.name+(well?' 希望村里能重新守约':' 对供给不满，请尽快补齐水粮'))
    if(warning&&p.discontent>=85&&w.name!=='松果'&&(v.team.filter(m=>m.role===w.role).length>1||
      v.residents.indexOf(w)>=jobs.length))atRisk.push(w)
    if(well)observeNeed(v,'table',w)
    if(well&&v.pantry.rations>0&&!w.fed){
      if(v.renewal.built.table)v.renewal.built.table.uses++
      v.pantry.rations--;v.pantry.meals++;w.fed=v.renewal.built.table?8:5
    }
  }
  const {water:drinks,food:rations}=supplies(v)
  for(const w of v.residents){
    const p=v.life.people[w.name]
    if(!p?.away)continue
    p.away++
    p.recovery=grade!=='失约'&&drinks>=n+1&&rations>=n+1?p.recovery+1:0
    if(p.recovery>=2){
      Object.assign(p,{away:0,recovery:0,hunger:0,thirst:0,health:75,warning:false,discontent:35})
      if(!v.team.includes(w))v.team.push(w)
      announce(v,w.name+'看到连续两日备足了食水，准备归队')
    }
  }
  if(atRisk.length&&n>1&&Object.values(v.life.people).filter(p=>p.away).length<2){
    const w=atRisk.sort((a,z)=>condition(v,z).discontent-condition(v,a).discontent)[0]
    condition(v,w).away=1
    v.team.splice(v.team.indexOf(w),1)
    delete b.posts[w.name]
    announce(v,w.name+' 在交班后暂时离开了村庄')
  }
}
