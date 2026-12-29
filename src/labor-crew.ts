import {validCrew,prepareFreeCrew,settleCrew} from './crew12'
import type {Village,Worker,Role} from './village'
import type {HumanHairStyle} from './village-types'
import {east,plots,type Plot} from './growth'
import {extensionStart,postStart,valleyStart} from './frontier'
import {arrived,condition} from './livelihood'
import {supplies,withdraw} from './inventory'
import {chooseApplicant,disposition,aptitudes} from './traits'
import {demand,seasonMeals} from './seasons11'
import {levelOf} from './industry11'
import {observeNeed} from './renewal'
import {hashSeed,SeededRng} from './rng'
import type {Roster} from './labor-shift'

const jobs:(Plot|null)[]=['brook','terrace','crossing','pier',null,'meadow',...east]
const hair:HumanHairStyle[]=['bowlhair','curlyhair','longhair','mophair','shorthair','spikeyhair']
const surname='林陆周柳顾温秦叶陈许齐季沈云江王田赵'
const names=['若禾','青荷','南风','梧桐','小溪','照野','芷晴','长安','初阳','冬青','微雨','棠梨','远舟','如松','明月','小夏','清流','秋实']
function peopleSeed(v:Village){
  const id=v.civic?.identity?.people
  return id?hashSeed(v.seed+'/people/'+id):v.seed
}
function announce(v:Village,text:string){
  v.civic.events.push(text)
  v.life.events.unshift('第'+v.life.day+'日 · '+text)
  v.life.events.length=Math.min(12,v.life.events.length)
}
function bedPlan(v:Village){
  const extra:number[]=[]
  const inn=(id:number)=>{
    const beds=(id===0?0:2)+levelOf(v,id,'inn')
    for(let i=0;i<beds;i++)extra.push(id)
  }
  if(v.owns('lodge'))inn(0)
  v.valley.lots.forEach(l=>{if(l.stage===4&&l.kind==='lodge')inn(valleyStart+l.plot)})
  v.expansion.lots.forEach((l,i)=>{if(l.phase===4&&l.kind==='lodge')inn(extensionStart+i)})
  v.districts.forEach((d,i)=>{if(d.hamlet>=2)extra.push(postStart+i)})
  return {extra,total:jobs.filter(p=>!p||v.has(p)).length+extra.length}
}

// Original job homes are reserved for their trade. Only the remaining
// beds can be filled by newcomers; temporary departures keep their claim.
// Newly finished projects can raise physical capacity before the next roll.
export function validHousing(v:Village){
  if(v.civic.free?.active)return validCrew(v)
  const {extra,total}=bedPlan(v),b=v.civic.labor,people=v.life.people
  if(v.residents.length!==jobs.length+b.joined||b.lastJoin>v.life.day||b.beds>total||
    b.beds<Object.keys(people).length||Object.keys(b.homes).some(name=>!Object.hasOwn(people,name)))return false
  return v.residents.every((w,i)=>{
    const arrived=Object.hasOwn(people,w.name)
    const id=b.homes[w.name]
    if(i<jobs.length){
      const post=jobs[i]
      if(!arrived)return !!post
      return post?v.has(post)&&id===plots.indexOf(post):id===-1
    }
    const index=extra.indexOf(id)
    if(!arrived||index<0)return false
    extra.splice(index,1)
    return true
  })
}
function vacancies(v:Village){
  const {extra,total}=bedPlan(v)
  v.civic.labor.beds=total
  for(const w of v.residents.slice(jobs.length)){
    const i=extra.indexOf(v.civic.labor.homes[w.name])
    if(i>=0)extra.splice(i,1)
  }
  return extra
}
export function prepareCrew(v:Village){
  if(v.civic.free?.active)return prepareFreeCrew(v,peopleSeed(v))
  const labor=v.civic.labor
  for(const [i,p] of jobs.entries()){
    if(p&&!v.has(p))continue
    const w=v.residents[i]
    if(p&&east.includes(p)){
      const design=v.built.find(d=>d.plot===p)!.design
      w.role=design==='orchard'||design==='apiary'?'园丁':'匠人'
    }
    if(!v.life.people[w.name]){
      chooseApplicant(w,[w,...v.residents.slice(0,jobs.length).filter((r,k)=>jobs[k]&&!v.has(jobs[k]!)&&!v.life.people[r.name])],peopleSeed(v))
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

function applicant(v:Village,seed:number):Worker{
  const rand=new SeededRng(hashSeed(seed+'/invite/'+v.residents.length))
  let name=rand.pick([...surname])+rand.pick(names)
  while(v.residents.some(w=>w.name===name))name+=rand.pick([...surname])
  return {name,role:'农人',hair:rand.pick(hair),traits:disposition(seed,name),helped:0,fed:0,pos:v.residents[4].pos,
    path:[],job:null,water:2,cargo:'',left:false,elapsed:0,finished:0,stalled:0}
}

export function recruit(v:Village,crew:Roster){
  if(v.civic.free?.active){
    const seed=peopleSeed(v)
    return settleCrew(v,crew,seed,()=>applicant(v,seed))
  }
  const c=v.civic,b=c.labor,today=v.life.day
  const {water,food}=supplies(v),n=Object.keys(v.life.people).length
  // A queue or sustained lack of reserve hours indicates real demand.
  const shortage=crew.delayed.length>0||b.used>.82*b.total
  c.shortage=shortage?c.shortage+1:0
  const next=demand(v,n+1)
  b.pressure=(water>=2*next.water&&food>=2*next.food)?b.pressure+1:0
  const spare=vacancies(v)
  // A staffed crossing and a genuine free bed suffice. Waiting for the
  // eleventh original trade made every village recruit at the same age.
  if(!spare.length||!v.connected||n<4||c.shortage<3||b.pressure<3||today-b.lastJoin<6||
     c.grade==='休息'||c.grade==='失约'||v.team.length<n)return
  const careers:Role[]=['园丁','搬运工','渔夫','匠人']
  const want:Role[]=crew.delayed.length?[...crew.delayed]:[...careers,'农人','护林员']
  if(next.food>n+1)want.push('农人','渔夫')
  if(next.water>n+1)want.push('搬运工','农人')
  const people=peopleSeed(v)
  const rand=new SeededRng(hashSeed(people+'/invite/'+v.residents.length))
  let name=rand.pick([...surname])+rand.pick(names)
  while(v.residents.some(w=>w.name===name))name+=rand.pick([...surname])
  const traits=disposition(people,name)
  const score=(role:Role)=>{
    const talent=aptitudes[role].filter(t=>traits.includes(t)).length
    const openings=want.filter(r=>r===role).length
    return (openings+.4*talent)/(1+v.team.filter(w=>w.role===role).length)
  }
  const favoured=[...want].sort((a,b)=>score(b)-score(a))[0]
  const home=spare.find(id=>careers[id-postStart]===favoured)??spare[0],post=home-postStart
  const role=careers[post]??favoured
  const w:Worker={name,role,hair:rand.pick(hair),traits,helped:0,fed:0,pos:v.residents[4].pos,
    path:[],job:null,water:2,cargo:'',left:false,elapsed:0,finished:0,stalled:0}
  v.residents.push(w);arrived(v,w)
  // Arrival at the end of a shift. No retroactive work or double meal.
  v.team.push(w);b.homes[name]=home;b.hours[name]=0
  b.lastJoin=today;b.joined++;c.shortage=0
  const place=careers[post]?'沿线聚落':levelOf(v,home,'inn')?'旅人客舍':'松间客舍'
  announce(v,'水粮充足且持续缺工，'+role+name+'入住'+place+'，下班次上岗')
}

function clamp(x:number){return Math.max(0,Math.min(x,100))}
function feedOne(v:Village){
  // Once regular shipments start, cook from plentiful stores first.
  // Set aside a small basket for tomorrow's work only if food remains;
  // ordinary meals always take priority over merchandise.
  if(v.civic.routes?.enabled){
    const stock=v.life.stock
    if(stock.fish>Number(v.districts[2].trips>0))return withdraw(v,'fish',1)
    if(stock.fruit>(v.districts[0].trips?2:0))return withdraw(v,'fruit',1)
    if(stock.grain)return withdraw(v,'grain',1)
  }
  return withdraw(v,'fish',1)||withdraw(v,'fruit',1)||withdraw(v,'grain',1)
}

export function supper(v:Village){
  const b=v.civic.labor,day=v.life.day
  const users=v.team.slice(),n=users.length
  if(!n)return
  const line=users.slice(day%n).concat(users.slice(0,day%n))
  const need=demand(v,n),food=new Set<Worker>(),water=new Set<Worker>()
  const shortMeal=new Set<Worker>(),shortDrink=new Set<Worker>()
  let bread=0
  const meal=()=>{
    if(feedOne(v))return true
    if(!v.pantry.rations)return false
    v.pantry.rations--;v.pantry.meals++;bread++
    return true
  }
  for(const w of [...line].sort((a,z)=>condition(v,z).hunger-condition(v,a).hunger))if(meal())food.add(w)
  for(const w of [...line].sort((a,z)=>condition(v,z).thirst-condition(v,a).thirst))if(withdraw(v,'water',1))water.add(w)
  // Everyone gets their base share before an extra summer drink or winter
  // hot meal. Care first for the people most affected by the current shift.
  const burden=(w:Worker)=>(b.hours[w.name]??0)+(100-condition(v,w).health)/10
  const exposed=[...line].sort((a,z)=>burden(z)-burden(a))
  for(const w of exposed.slice(0,need.food-n))if(!meal())shortMeal.add(w)
  for(const w of exposed.slice(0,need.water-n))if(!withdraw(v,'water',1))shortDrink.add(w)
  b.food=food.size;b.water=water.size
  seasonMeals(v,n,food.size+need.food-n-shortMeal.size,water.size+need.water-n-shortDrink.size,bread)
  const grade=v.civic.grade
  const minus=grade==='失约'?14:grade==='优秀'?-12:grade==='达标'?-6:grade==='保持'?-3:0
  const atRisk:Worker[]=[]
  line.sort((a,z)=>condition(v,a).health-condition(v,z).health)
  for(const w of line){
    const p=condition(v,w),hungry=!food.has(w),thirsty=!water.has(w)
    const extraFood=shortMeal.has(w),extraWater=shortDrink.has(w)
    const base=!thirsty&&!hungry,well=base&&!extraFood&&!extraWater,warning=p.warning
    const treated=b.clinic>b.healed&&p.health<100
    if(treated)b.healed++
    p.hunger=clamp(p.hunger+(hungry?32:extraFood?8:-60));p.thirst=clamp(p.thirst+(thirsty?38:extraWater?11:-65))
    const harm=(hungry?8:extraFood?2:0)+(thirsty?12:extraWater?3:0)
    p.health=clamp(p.health+(well?7+(b.host?4:0):-harm)+(treated?12:0))
    const hungerCost=(hungry?15:extraFood?5:0)+(thirsty?18:extraWater?6:0)
    // Excellent goals can soothe, but cannot cancel a food or water shortage.
    const relief=well?minus:Math.max(-2,minus)
    p.discontent=clamp(p.discontent+(well?-7:hungerCost-(w.traits.includes('从容')?3:0))+relief-(treated?5:0))
    p.warning=p.discontent>=65;p.pending=false
    if(p.warning&&!warning)announce(v,w.name+(well?' 希望村里能重新守约':' 对供给不满，请尽快补齐水粮'))
    if(warning&&p.discontent>=85&&w.name!=='松果'&&(v.civic.free?.active||v.team.filter(m=>m.role===w.role).length>1||
      v.residents.indexOf(w)>=jobs.length))atRisk.push(w)
    if(well)observeNeed(v,'table',w)
    if(well&&v.pantry.rations>0&&!w.fed){
      if(v.renewal.built.table)v.renewal.built.table.uses++
      v.pantry.rations--;v.pantry.meals++;w.fed=v.renewal.built.table?8:5
    }
  }
  const {water:drinks,food:rations}=supplies(v)
  // Don't count the same spare portion twice if two residents are away.
  const returning=demand(v,Object.keys(v.life.people).length)
  for(const w of v.residents){
    const p=v.life.people[w.name]
    if(!p?.away)continue
    p.away++
    p.recovery=grade!=='失约'&&b.food===n&&b.water===n&&drinks>=returning.water&&rations>=returning.food?p.recovery+1:0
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
