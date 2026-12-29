import {newCivic} from './civic'
import {newFrontier,validFrontier} from './frontier'
import {newExpansion,validExpansion} from './expansion'
import {newDistricts,validDistricts,stepDistricts} from './districts'
import {newLife,validLife,arrived,condition,departures,provision} from './livelihood'
import {newValley,validValley} from './valley'
import {newWatch,validWatch,stepWatch} from './watch'
import {night,type Climate} from './calendar'
import {advanceShipping,lineBlocked,cargoTypes,freightJob,newShipping,validShipping,type Freight} from './trade'
import {delay,duties,interrupt,raid,respond,validateIncident,type Incident,type ResponseTask,type Severity} from './incident'
import {bit,maskOf,firstTown,fieldPlots,designs,plots,phases,eligible,proposed,east,type Design,type Plot,type Site,type Deed} from './growth'
import {type Point} from './world'
import {proposals} from './planner'
import {construction,twoStops,siteMotion,type Construction} from './worksite'
import {newRenewal,validRenewal,startRenewal,finishRenewalStep,observeNeed,tableBreaks,seats,type Upgrade} from './renewal'
import {newTrends,updateTrends,receiveFodder,fieldCrop,validTrends} from './economy'
import {newCooperation,validCooperation,needs,remember,type WorkNeed} from './cooperation'
import {openings,finishWorkshop,newPantry,type WorkshopJob} from './jobs'
import {chooseApplicant,disposition,adjust,learn,traitNotes,type Trait,type Practice} from './traits'
export {rowStops,groves,pools} from './jobs'
import {timber} from './sites'
import {node,xy,distance,plan,open,staging,type Traveller} from './navigation'
import type {HumanAction,HumanHairStyle} from './village-types'

export const tick=.25
export const stall={x:132,y:220,blocks:new Set<number>()}
for(let x=112;x<=152;x+=8)for(let y=192;y<=224;y+=8)stall.blocks.add(node(x,y))

export type Kind=Construction|WorkshopJob|ResponseTask|'cut'|'pack'|'board'|'mill'|'hay'|'feed'|'shear'|'water'|'sow'|'harvest'|'fill'|'store'|'load'|'deliver'|'fish'|'land'|'prune'|'stack'|'rest'
export type Job={
  kind:Kind, id:number, key:string, target:number, left:boolean, title:string,
  duration:number, priority:number, assist?:boolean, bonus?:string, reason?:string
}
export type Role='园丁'|'匠人'|'牧人'|'农人'|'搬运工'|'渔夫'|'护林员'
export type Worker=Traveller & {
  traits:Trait[],helped:number,fed:number,restedAt?:number,order?:number,batch?:number,westbound?:boolean,
  name:string,role:Role,hair:HumanHairStyle,job:Job|null,water:number,
  cargo:string,freight?:Freight,left:boolean,elapsed:number,finished:number,stalled:number,practice?:Practice
}
function worker(name:string,role:Role,hair:HumanHairStyle,x:number,y:number):Worker{
  return {name,role,hair,traits:[],helped:0,fed:0,pos:node(x,y),path:[],job:null,water:2,cargo:'',left:false,elapsed:0,finished:0,stalled:0}
}
export function position(w:Worker,mix:number):Point{
  const [x,y]=xy(w.pos),[u,v]=xy(w.path[0]??w.pos)
  return [x+(u-x)*mix,y+(v-y)*mix]
}
export function action(w:Worker,mix:number,village?:Village):HumanAction{
  if(village&&lineBlocked(village,w))return 'idle'
  const urgent=w.job?.kind
  const responding=urgent==='defend'||urgent==='fetch'||urgent==='douse'||urgent==='repair'||urgent==='standby'||urgent==='patrol'
  if(urgent==='board'&&!w.path.length)return 'doing'
  if((w.cargo||w.freight)&&!responding&&(w.path.length||urgent!=='forge'&&urgent!=='bake'&&urgent!=='mill'))return 'carry'
  if(w.path.length)return w.path[0]===w.pos?'idle':responding?'run':'walk'
  if(w.job?.key==='construction'&&village?.site&&!['supply','unload'].includes(w.job.kind))return siteMotion(village.site)
  const sec=(w.elapsed+mix)*tick
  switch(w.job?.kind){
    case 'defend':return 'attack'
    case 'standby':case 'patrol':return 'idle'
    case 'douse':return 'water'
    case 'repair':case 'build':case 'forge':case 'finish':case 'stake':return 'hammer'
    case 'cut':case 'foundation':return 'dig'
    case 'clear':return village?.site&&['pier','crossing','market'].includes(village.site.plot)?'dig':'axe'
    case 'water':return 'water'
    case 'sow':return 'dig'
    case 'prune':return 'axe'
    case 'fish':return sec<1.35?'cast':sec<3.5?'waiting':sec<4.7?'reeling':'caught'
    case 'rest':case undefined:return 'idle'
    default:return 'doing'
  }
}
export function task(w:Worker,village?:Village){
  if(village&&lineBlocked(village,w))return '收竿让船'
  const j=w.job
  if(!j)return '查看附近的工作'
  return (w.path.length?w.path[0]===w.pos?'让行 · ':'前往 · ':'')+(j.assist?'帮忙 · ':'')+j.title
}
const posts:(Plot|null)[]=['brook','terrace','crossing','pier',null,'meadow',...east]
export class Village{
  schema=2
  civic=newCivic()
  built:Deed[]=[]
  site:Site|null=null
  // Revisions keep the paid boundary step. Re-marking is a physical errand,
  // with no claim on another day, timber, tools or work experience.
  reflag=false
  permitsUsed=0
  renewal=newRenewal()
  life=newLife()
  watch=newWatch()
  frontier=newFrontier()
  districts=newDistricts()
  expansion=newExpansion()
  valley:ReturnType<typeof newValley>
  work:'idle'|'requested'|'working'='idle'
  get level(){return this.built.length}
  get layout(){return maskOf(this.built)}
  has(id:Plot){return this.built.some(d=>d.plot===id)}
  owns(id:Design){return this.built.some(d=>d.design===id)}
  get connected(){return this.has('crossing')}
  get trading(){
    if(this.civic?.free?.active)return this.connected&&this.has('pier')&&
      (this.has('market')||this.valley.lots.some(l=>l.kind==='market'&&l.stage===4)||this.expansion.lots.some(l=>l.kind==='market'&&l.signal!=='packing'&&l.phase===4))
    return this.has('market')&&this.has('meadow')
  }
  get capacity(){return this.owns('granary')?40:24}
  get crops(){return ['小麦',fieldCrop(this),'南瓜']}
  residentAt(p:Plot){return this.residents[posts.indexOf(p)]}
  get lastBuilt(){return this.built.at(-1)}
  get market(){
    if(this.has('market'))return 'open'
    if(this.site?.plot!=='market')return 'idle'
    if(this.work==='requested'||this.site.stage===1&&this.team.some(w=>stall.blocks.has(w.pos)))return 'requested'
    return 'reserved'
  }
  get woodStore(){return this.has('hill')?node(488,144):this.has('camp')?node(320,144):node(296,144)}
  get completeTown(){return this.level===plots.length}
  get roads(){
    // The unfinished bridge can carry its crew only after decking is laid.
    return this.layout|(this.site?.plot==='crossing'&&this.site.stage===4?bit('crossing'):0)
  }
  suggestions(){return proposals(this)}
  requestRenewal(id?:Upgrade){return startRenewal(this,id)}
  get editable(){return !this.incident&&this.work==='idle'&&this.site?.stage===1}
  revise(plot:Plot,design:Design){
    const d=this.editable&&this.suggestions().find(p=>p.plot===plot&&p.design===design)
    if(!d||this.site?.plot===plot&&this.site.design===design)return false
    this.site={...proposed(d),stage:1}
    this.reflag=true
    this.record('改划用地 · '+designs[design].name)
    return true
  }
  requestBuild(){
    if(this.incident||this.work!=='idle'||this.completeTown)return false
    if(!this.site){
      const candidate=this.suggestions()[0]
      if(!candidate)return false
      this.site=proposed(candidate)
    }
    this.permitsUsed++
    this.work=this.site.plot==='market'?'requested':'working'
    return true
  }
  private record(line:string){
    this.events.unshift(line)
    this.events.length=Math.min(8,this.events.length)
  }
  private completeStep(w:Worker){
    const s=this.site!
    s.lastWorker=w.name
    // Recover cleared timber once. Preparing the field or well at the
    // second stop does not create another stand of trees.
    if(s.stage===1&&!s.part&&!['pier','market','crossing'].includes(s.plot))this.wood++
    if(twoStops(s)&&!s.part){s.part=1;return}
    s.stage++;s.part=0;s.delivered=false
    this.work='idle'
    this.openedAt=this.clock
    if(s.stage===phases.length){
      this.built.push({plot:s.plot,design:s.design,reason:s.reason})
      this.site=null
      if(east.includes(s.plot))this.placeSpecialists()
      const post=this.residentAt(s.plot)
      if(post){
        const open=this.residents.filter((_,i)=>posts[i]!==null&&!this.has(posts[i]!))
        chooseApplicant(post,[post,...open],this.seed)
        this.record(post.name+' · 入村担任'+post.role)
      }
    }
  }
  team:Worker[]=[]
  climate?:Climate
  private leisure(w:Worker):Job|undefined{
    const a=this.climate
    if(!a||w.cargo||w.freight||this.work!=='idle')return
    const index=this.residents.indexOf(w)
    const shift=(Math.floor(this.clock/120)+index)%6
    // Rotate watch duty and breaks. A carrier can still finish loading before bed.
    const dark=night(a)
    const supper=a.hour>=17&&a.hour<20
    const lunch=a.hour>=12&&a.hour<14
    const wet=a.weather!=='晴'
    const shelter=dark||wet
    if(!shelter&&this.clock-(w.restedAt??-300)<(w.traits.includes('好客')?80:145))return
    if(dark?shift===0||w.traits.includes('守夜人')&&shift===1:
      wet?shift>=3||a.weather==='雨'&&w.traits.includes('喜雨')&&shift!==1:
      lunch||supper?shift>=(w.traits.includes('好客')?5:4):shift!==0||this.clock%120>=38||a.hour<10&&w.traits.includes('晨起人'))return
    const home:Point[]=[[328,136],[424,144],[128,152],[72,136],[304,136],[64,152],[792,160],[736,160],[816,168]]
    const meet:Point[]=[[384,184],[408,200],[120,160],[120,184],[this.has('brook')?368:288,this.has('brook')?184:160],[104,160],[800,192],[832,200],[808,176]]
    const [x,y]=(shelter?home:meet)[index]
    const title=dark?(this.has('camp')?'屋旁歇息':'林间宿营'):wet?(a.weather==='雪'?'避雪取暖':'就近避雨'):
      lunch?(a.season==='夏'?'午间纳凉':'午间用餐'):supper?(this.team.length>1?'晚饭闲谈':'晚饭休息'):a.season==='冬'?'晒太阳':a.hour<9?'清晨散步':'村边小憩'
    const target=node(x,y)
    return {kind:'rest',key:'life'+index,title,target,id:index,left:index===1||index===3||index===2||index===0,
      duration:Math.min(120-this.clock%120,dark?120:wet?52:32),priority:0}
  }
  residents=[
    worker('小满','农人','longhair',376,216),
    worker('阿禾','农人','curlyhair',504,248),
    worker('石头','搬运工','spikeyhair',264,144),
    worker('阿川','渔夫','bowlhair',176,208),
    worker('松果','护林员','mophair',456,136),
    worker('阿岚','牧人','shorthair',96,192),
    worker('谷雨','园丁','bowlhair',800,192),
    worker('南枝','园丁','longhair',832,200),
    worker('青梧','匠人','spikeyhair',848,176)
  ]
  // One furrow is tended from either end. Only watered rows mature.
  rows=Array.from({length:12},(_,i)=>({
    stage:[5,5,4,5,2,4,5,4,5,4,3,5][i],
    wet:false,age:0,waiting:i===4||i===10?150:0
  }))
  fishReady=[0,0,0]
  branchReady=timber.map(()=>0)
  stock=['小麦']
  delivered=0
  caught=0
  wood=0
  harvested=0
  localUse=0
  hay=0
  pantry=newPantry()
  trends=newTrends()
  coop=newCooperation()
  readyAt=[0,0,0]
  marketFish=0
  ship=newShipping()
  openedAt=-100
  flour=0
  wool=0
  fedUntil=0
  alarms=0
  effects:{at:number,site:number,kind:'mist'|'rebuild'}[]=[]
  incident:Incident|null=null
  lastRescue:{at:number,saved:number,repaired:number}|null=null
  requestRaid(severity:Severity){
    if(!this.connected||this.work!=='idle'||this.incident||![1,2,3,4].includes(severity))return false
    this.incident=raid(this.level,severity,this.clock,this.alarms++,this.layout)
    this.lastRescue=null
    return true
  }
  delayRisk(){return this.incident?delay(this.incident):false}
  requestAid(){
    if(!this.incident||this.incident.responding)return false
    this.incident.responding=true
    return true
  }
  private placeSpecialists(){
    east.forEach((id,i)=>{
      const d=this.built.find(b=>b.plot===id)
      if(d)this.residents[i+6].role=['orchard','apiary'].includes(d.design)?'园丁':'匠人'
    })
  }
  private invite(){
    this.residents.forEach((w,i)=>{
      const id=posts[i]
      if(id&&!this.has(id)||this.team.includes(w)||condition(this,w).away)return
      const spots=i<6?[w.pos,node(304,136),node(448,144),node(384,200),node(536,152)]:
        [w.pos,node(800,168),node(848,176),node(920,136),node(984,144)]
      const free=spots.find(n=>open(n)&&this.team.every(a=>[a.pos,...a.path].every(p=>distance(p,n)>=2)))
      if(free!==undefined){w.pos=free;this.team.push(w);arrived(this,w)}
    })
  }
  clock=0
  mix=0
  events:string[]=[]
  constructor(level=0,public seed=20261226){
    this.valley=newValley(seed)
    this.built=firstTown(level)
    this.permitsUsed=level*phases.length
    for(const w of this.residents)w.traits=disposition(seed,w.name)
    if(!this.has('brook'))this.stock=[]
    if(!this.has('pier'))for(const r of this.rows){r.stage=0;r.waiting=0}
    this.placeSpecialists()
    this.invite()
    this.assign()
  }
  static fromCheckpoint(level:number,pending:boolean,seed:number){
    const sim=new Village(level,seed)
    const n=level+Number(pending)
    sim.permitsUsed=n*(n+1)/2
    if(pending){
      sim.site={...proposed(firstTown(level+1)[level]),stage:4}
      sim.work=level===7?'requested':'working'
    }
    return sim
  }
  snapshot(){
    const {residents,team,...world}=this
    return {world:{...world,level:this.level},residents,order:team.map(w=>residents.indexOf(w))}
  }
  // Schema 1 used an 80-node camera stride and a single pending building.
  // Remap the entire reserved trip, including its endpoint, without resetting
  // trips, stock or the position of any of the six original residents.
  static restore(data:ReturnType<Village['snapshot']>){
    const {level,...state}=data.world
    const legacy=state.schema===undefined
    if(!Number.isInteger(level)||level<0||level>(legacy?8:plots.length))throw Error('Invalid village level')
    const sim=new Village(level,legacy?20261226:state.seed)
    if(!Array.isArray(data.residents)||data.residents.length!==(legacy?6:sim.residents.length)||
       !Array.isArray(data.order)||!data.order.length||new Set(data.order).size!==data.order.length||
       !data.order.every(i=>Number.isInteger(i)&&i>=0&&i<data.residents.length))throw Error('Invalid village roster')
    if(legacy){
      const oldNode=(n:number)=>node((n%80)*8,Math.floor(n/80)*8)
      const oldWork=String(state.work)
      if(!['idle','requested','reserved','framing'].includes(oldWork))throw Error('Invalid legacy work')
      for(const [i,w] of data.residents.entries()){
        Object.assign(w,{traits:sim.residents[i].traits,helped:0,fed:0})
        w.pos=oldNode(w.pos)
        w.path=w.path.map(oldNode)
        if(w.job)w.job.target=oldNode(w.job.target)
        if(w.role==='搬运工'&&w.cargo)w.westbound=true
      }
      state.permitsUsed=level*(level+1)/2
      if(oldWork!=='idle'&&level<8){
        const guard=data.residents[4]
        if(guard.job&&['supply','unload','build'].includes(guard.job.kind)){
          if(guard.job.kind==='unload')guard.cargo=''
          guard.job={...guard.job,key:'legacy',kind:'rest',duration:1,title:'交接工地'}
          guard.elapsed=0
        }
        state.site={...proposed(firstTown(level+1)[level]),stage:4}
        state.work=level===7?'requested':'working'
        state.permitsUsed+=level+1
      }
    }else if(state.schema!==2||!Number.isSafeInteger(state.seed)||!Array.isArray(state.built)||
      state.built.length!==level||!state.built.every((d,i)=>d&&typeof d.reason==='string'&&eligible(state.built.slice(0,i),d.plot,d.design)))
      throw Error('Invalid village layout')
    Object.assign(sim,state)
    if(sim.frontier&&!Object.hasOwn(sim.frontier,'streak')){
      Object.assign(sim.frontier,{streak:0,best:0,lastSuccess:-1})
    }
    if(typeof sim.reflag!=='boolean'||sim.reflag&&sim.site?.stage!==1)throw Error('Invalid survey')
    if(!validTrends(sim.trends))throw Error('Invalid trends')
    sim.placeSpecialists()
    const s=sim.site
    if(s&&(!eligible(sim.built,s.plot,s.design)||typeof s.reason!=='string'||typeof s.lastWorker!=='string'||
      !Number.isInteger(s.stage)||s.stage<0||s.stage>=phases.length||typeof s.delivered!=='boolean'||
      (s.part!==0&&!(s.part===1&&twoStops(s)))||s.delivered&&s.stage!==2&&s.stage!==3||
      s.part>0&&(s.stage===2||s.stage===3)&&!s.delivered||
      sim.work==='idle'&&(s.stage===0||s.delivered||s.part)))throw Error('Invalid construction site')
    if(!['idle','requested','working'].includes(sim.work)||sim.work!=='idle'&&!s&&!sim.renewal?.site||
      sim.work==='requested'&&s?.plot!=='market'||
      !Array.isArray(sim.rows)||sim.rows.length!==12||!Array.isArray(sim.stock)||
      !Number.isSafeInteger(sim.clock)||sim.clock<0||!Number.isFinite(sim.mix)||sim.mix<0||sim.mix>=1||
      (sim.incident!=null&&(sim.work!=='idle'||!validateIncident(sim.incident,level,sim.clock,sim.layout)))||
      new Set(data.residents.map(w=>w.name)).size!==data.residents.length||
      !data.residents.every((w,i)=>sim.residents.some(person=>w.name===person.name&&w.hair===person.hair)&&
        (i!==4||w.name==='松果')&&w.role===sim.residents[i].role&&open(w.pos)&&Array.isArray(w.path)&&w.path.every(open)&&
        (!w.job||open(w.job.target)&&Number.isSafeInteger(w.job.duration)&&w.job.duration>0&&
        (w.path.at(-1)??w.pos)===w.job.target)&&Array.isArray(w.traits)&&w.traits.length>=2&&w.traits.length<=3&&
        new Set(w.traits).size===w.traits.length&&w.traits.every(t=>Object.hasOwn(traitNotes,t))&&
        (w.order===undefined||Number.isInteger(w.order)&&sim.has(east[w.order]))))throw Error('Invalid village snapshot')
    sim.residents.splice(0,data.residents.length,...data.residents)
    sim.team=data.order.map(i=>sim.residents[i])
    if(state.life===undefined){
      sim.life=newLife()
      for(const w of sim.team)arrived(sim,w)
    }
    if(!validValley(sim)||!validFrontier(sim)||!validExpansion(sim)||!validLife(sim,sim.residents)||!validWatch(sim)||!validDistricts(sim))throw Error('Invalid village household')
    if(!data.order.includes(4)||data.order.some(i=>i!==4&&!sim.has(posts[i]!))||
       !validShipping(sim)||!validCooperation(sim)||!validRenewal(sim)||!Array.isArray(sim.effects)||!Array.isArray(sim.readyAt)||sim.readyAt.length!==3||
       ![sim.alarms,sim.wood,sim.hay,sim.permitsUsed,...sim.readyAt,...Object.keys(newPantry()).map(k=>sim.pantry[k as keyof typeof sim.pantry])]
        .every(n=>Number.isSafeInteger(n)&&n>=0))
      throw Error('Invalid village ledger')
    return sim
  }

  options(w:Worker,board?:readonly WorkNeed[]){
    if(this.incident)return duties(this.incident,w,this)
    if(this.trading){
      const order=freightJob(this,w)
      if(order)return [order]
    }
    // Once the flock has eaten, finish collecting the wool before handing
    // over the watch. A night shift must not repeatedly feed without shearing.
    const pause=this.reflag||w.role==='牧人'&&this.fedUntil>0?undefined:this.leisure(w)
    if(pause)return tableBreaks(this,w,pause)
    const site=construction(this,w)
    const jobs=openings(this,w,board)
    if(site)jobs.unshift(site)
    return jobs
  }
  private assign(){
    departures(this)
    if(this.team.length<this.residents.length)this.invite()
    if(this.work==='requested'&&this.team.every(w=>![w.pos,...w.path].some(n=>stall.blocks.has(n))))this.work='working'
    const taken=new Set(this.team.map(w=>w.job?.key))
    const free=this.team.filter(w=>!w.job)
    // Everybody bids against the same snapshot. A job and its materials can
    // only be reserved once, after the proposed route is known to be free.
    const board=free.length&&!this.incident?needs(this):[]
    const candidates=free.map(w=>({w,options:this.options(w,board)}))
    // Compare bids before reserving a route. A distant crew member is not
    // automatically assigned just because their name came first.
    candidates.sort((a,b)=>(b.options[0]?.priority??-200)-(a.options[0]?.priority??-200))
    const roads=this.roads
    for(const {w,options} of candidates){
      // Two people can be waiting for each other's endpoints, especially
      // when transporting goods resumes after an alarm. Free the work stop
      // instead of retrying the same impossible trip indefinitely.
      if(!this.incident&&((w.stalled>=4&&options.length)||(this.market==='requested'&&stall.blocks.has(w.pos)))&&!staging.some(a=>w.pos===node(...a))){
        const stops=staging.map(a=>node(...a)).sort((a,b)=>distance(a,w.pos)-distance(b,w.pos))
        for(const target of stops){
          options.push({kind:'rest',key:'clear'+target,title:'让出通道',duration:2,id:target,target,left:w.left,priority:-100})
        }
      }
      for(const j of options){
        if(taken.has(j.key))continue
        const clearingStall=this.market==='requested'&&stall.blocks.has(w.pos)
        const path=plan(w,j.target,this.team,this.market==='idle'||clearingStall?undefined:stall.blocks,roads)
        if(!path)continue
        taken.add(j.key)
        if(j.key!=='reflag')adjust(this,w,j)
        w.job=j;w.path=path;w.elapsed=0;w.stalled=0
        break
      }
      if(!w.job)w.stalled++
    }
    for(const w of this.team){
      if(w.path.length){
        const dx=xy(w.path[0])[0]-xy(w.pos)[0]
        if(dx)w.left=dx<0
      }else if(w.job)w.left=w.job.left
    }
  }

  private complete(w:Worker,j:Job){
    if(this.incident){
      respond(this.incident,w,j,this)
      w.job=null;w.elapsed=0
      return
    }
    if(j.key==='reflag'){
      // A later revision may have superseded the old destination while walking.
      if(this.reflag&&this.site&&plots[j.id]===this.site.plot){
        this.reflag=false
        this.record(w.name+' · 重新标好'+designs[this.site.design].name+'的用地')
      }
      w.job=null;w.elapsed=0
      return
    }
    const r=this.rows[j.id]
    const {well,net,table}=this.renewal.built
    if(j.key==='construction'&&this.renewal.site&&j.kind!=='supply')finishRenewalStep(this,w)
    else switch(j.kind){
      case 'pack':w.freight=cargoTypes[j.id];break
      case 'board':
        this.ship.hold.push(w.freight!)
        delete w.freight
        break
      case 'cut':w.cargo='草料';observeNeed(this,'hay',w);break
      case 'hay':if(this.hay){this.hay--;w.cargo='草料'}break
      case 'feed':w.cargo='';this.fedUntil=this.clock+38;break
      case 'shear':this.wool++;this.fedUntil=0;break
      case 'mill':w.cargo='面粉';this.flour++;this.pantry.flour=Math.min(24,this.pantry.flour+1);break
      case 'sow':r.stage=1;r.waiting=0;break
      case 'water':w.water--;r.wet=true;r.age=0;r.waiting=0;break
      case 'fill':
        provision(this,'fill')
        w.water=well?3:2
        if(well)well.uses++
        else observeNeed(this,'well',w)
        break
      case 'harvest':
        if(j.id>=4&&j.id<8&&!this.trends.nextCrop)this.trends.harvests++
        w.cargo=this.crops[Math.floor(j.id/4)];r.stage=0;r.waiting=0;this.harvested++;break
      case 'store':
        // Keep room for hand deliveries while no carrier lives here.
        if(this.stock.length>=this.capacity){this.localUse++;this.stock.pop()}
        provision(this,'store')
        this.stock.push(w.cargo);w.cargo='';break
      case 'load':
        if(this.stock.length){w.cargo=this.stock.shift()!;w.westbound=true}
        break
      case 'deliver':
        receiveFodder(this,w.cargo)
        w.cargo='';delete w.westbound;this.delivered++;break
      case 'fish':
        this.fishReady[j.id]=this.clock+(net?60:90)
        if(net)net.uses++
        else observeNeed(this,'net',w)
        w.cargo='鲜鱼';break
      case 'land':provision(this,'land');this.caught++;this.marketFish+=j.id;w.cargo='';break
      case 'supply':
        if(this.wood>0){this.wood--;w.cargo='建材'}
        break
      case 'unload':this.site!.delivered=true;w.cargo='';break
      case 'stake':case 'clear':case 'foundation':case 'build':case 'finish':
        this.completeStep(w);break
      case 'pick':case 'honey':case 'bake':case 'forge':case 'collect':case 'dropFlour':case 'pantry':
        if(!finishWorkshop(this,w,j)){w.job=null;w.elapsed=0;return}
        break
      case 'rest':
        if(j.key.startsWith('life'))w.restedAt=this.clock
        if(j.key.startsWith('life')&&this.pantry.rations&&w.fed===0){
          const seated=table&&j.key==='lifeSeat'+w.pos&&seats.includes(w.pos)
          this.pantry.rations--;this.pantry.meals++;w.fed=seated?8:5
          if(table&&seated)table.uses++
          else if(!table)observeNeed(this,'table',w)
        }
        break
      case 'prune':this.branchReady[j.id]=this.clock+110;w.cargo='木料';break
      case 'stack':this.wood++;w.cargo='';break
    }
    if(j.kind!=='rest'){
      w.finished++
      learn(w,j.kind)
      if(j.assist){
        w.helped++
        if(j.kind!=='bake'&&j.kind!=='collect'&&j.kind!=='dropFlour')remember(this,w.name+'帮忙'+j.title)
      }
      this.record(w.name+' · '+(j.assist?'帮忙':'')+j.title)
    }
    w.job=null;w.elapsed=0
  }

  advanceCrops(){
    for(const [i,r] of this.rows.entries()){
      if(!this.has(fieldPlots[Math.floor(i/4)]))continue
      if(!r.wet&&this.climate?.weather==='雨'&&r.stage>0&&r.stage<5&&
        !this.team.some(w=>w.job?.key==='row'+i)){
        r.wet=true;r.age=0;r.waiting=0
      }
      if(!r.wet){r.waiting++;continue}
      if(++r.age>=((this.climate?.season==='冬'?32:22)-(i>=4&&i<8&&this.crops[1]==='甘蓝'?5:0))){
        r.age=0
        if(++r.stage>=5)r.wet=false
      }
    }
  }

  step(){
    this.clock++
    stepDistricts(this)
    stepWatch(this)
    if(this.effects.length)this.effects=this.effects.filter(f=>this.clock-f.at<7)
    const e=this.incident
    if(e){
      // Preserve work cooldowns and in-flight goods while the alarm is active.
      if(this.fedUntil)this.fedUntil++
      for(const timers of [this.fishReady,this.branchReady,this.readyAt])for(let i=0;i<timers.length;i++)timers[i]++
      if(e.deploying){
        interrupt(this.team)
        e.deploying=false
        this.assign()
        return
      }
    }else{
      updateTrends(this)
      this.advanceCrops()
      if(this.trading)advanceShipping(this)
    }
    for(const w of this.team){
      if(!e&&w.job?.key.startsWith('life')&&
        (this.work!=='idle'||this.clock%120===0&&this.leisure(w)?.title!==w.job.title)){
        // Finish walking the reserved path to avoid breaking another worker's route.
        if(!w.path.length){w.job=null;w.elapsed=0}
      }
      if(w.path.length)w.pos=w.path.shift()!
      else if(lineBlocked(this,w)){
        // Free the pier for the loading queue. Keep active fishing time
        // unchanged while the boat is only passing the southern spot.
        if(this.ship.phase==='moored'){w.job=null;w.elapsed=0}
      }
      else if(w.job&&++w.elapsed>=w.job.duration)this.complete(w,w.job)
    }
    if(e?.responding&&!e.damage.length&&e.retreat!==null&&this.clock>=e.retreat+10){
      this.lastRescue={at:this.clock,saved:e.wasHit.length-e.repaired,repaired:e.repaired}
      this.incident=null
      interrupt(this.team,false)
    }
    this.assign()
  }
  advance(seconds:number){
    this.mix+=seconds/tick
    while(this.mix>=1){this.mix--;this.step()}
  }
}
