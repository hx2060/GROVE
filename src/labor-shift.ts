import type {Duty} from './crew12'
import type {Village,Worker,Role,Kind} from './village'
import {stage,postStart} from './frontier'
import {walkLength} from './paths10'
import {learn,fit,usesTool} from './traits'
import {hashSeed} from './rng'
import {demand} from './seasons11'

type Job={
  to:number,task:string,cargo?:string,kind:Kind,role:Role,minutes:number,
  from?:number,worker?:string,exclusive?:boolean,notBefore?:number,strict?:boolean,remote?:number
}
const day=480

// A minute belongs to just one person and one job. Travel to pick up a
// resource is charged even when the worker has already completed another job.
export class Roster {
  private last=new Map<Worker,number>()
  private time=new Map<Worker,number>()
  private routes=new Map<string,number>()
  private tools:number
  private closed=new Set<Worker>()
  private nightPosts:Record<string,number>
  private opening:Village['life']['incoming']
  delayed:Role[]=[]
  duties:Duty[]=[]
  constructor(readonly v:Village){
    const b=v.civic.labor
    this.opening={...v.life.incoming}
    this.nightPosts=b.posts
    this.tools=v.pantry.tools
    b.posts={};b.hours={};b.total=8*v.team.length;b.used=0
    b.clinic=b.host=b.patrol=b.healed=0
    b.waiting=[];b.worked=[]
    for(const person of v.team){
      b.hours[person.name]=0
      const post=this.nightPosts[person.name]
      this.last.set(person,post===undefined?b.homes[person.name]??-1:postStart+post)
    }
  }
  // Same-day produce may feed the supper table, but has no reusable
  // timestamp before then. Only trade from remaining opening balances.
  onHand(k:keyof typeof this.opening){
    return Math.max(0,this.opening[k]-this.v.life.outgoing[k])
  }
  distance(a:number,b:number){
    if(a===b)return 0
    const key=a+'/'+b
    if(!this.routes.has(key))this.routes.set(key,walkLength(this.v,a,b))
    return this.routes.get(key)!
  }
  nearest(from:number,targets:number[]){
    return targets.slice().sort((a,b)=>this.distance(from,a)-this.distance(from,b))[0]??-1
  }
  private bid(w:Worker,j:Job){
    const v=this.v,previous=this.time.get(w)??0
    if(this.closed.has(w)||j.worker&&j.worker!==w.name||j.exclusive&&previous)return
    const helper=w.role!==j.role
    if(helper&&j.strict)return
    const last=this.last.get(w)!,source=j.from??last
    const first=this.distance(last,source),second=this.distance(source,j.to)
    if(!Number.isFinite(first+second))return
    const speed=(w.traits.includes('健步')?1.2:1)*(j.remote!==undefined?16:9)
    const pickup=Math.ceil(first/speed),trip=Math.ceil(second/speed)
    const start=Math.max(previous,(j.notBefore??0)-pickup)
    const health=v.life.people[w.name]
    const wellness=health.health<40?.65:health.health<70||health.thirst>=65||health.hunger>=65?.82:1
    const grade=v.civic.grade==='优秀'?1.16:v.civic.grade==='保持'?.96:1
    const alert=v.civic.fatigue>0?.92:1
    const skill=fit(w,j.kind,helper)
    const tool=usesTool(j.kind)&&this.tools>0
    const timeOfDay=(w.traits.includes('晨起人')&&start<140||
      w.traits.includes('守夜人')&&start>=360||w.traits.includes('喜雨')&&v.climate?.weather==='雨')?.1:0
    const rate=wellness*grade*alert*(1+skill*.009+timeOfDay+(helper?0:.23)+(tool?.22:0)+(w.fed?.15:0))
    const finish=start+pickup+trip+Math.ceil(j.minutes/rate)
    if(finish>day)return
    const tie=hashSeed(v.seed+'/'+v.life.day+'/'+w.name+'/'+j.task)%9
    const score=finish+Number(helper)*64-skill+tie
    return {w,start,pickup,finish:j.exclusive?day:finish,last,source,helper,tool,score}
  }
  book(j:Job){
    const v=this.v,b=v.civic.labor
    const offers=v.team.flatMap(w=>this.bid(w,j)??[]).sort((a,b)=>a.score-b.score)
    if(!offers.length){
      if(!b.waiting.includes(j.task))b.waiting.push(j.task)
      this.delayed.push(j.role)
      return
    }
    const {w,start,pickup,finish,last,source,tool,helper}=offers[0]
    const name=w.name
    if(pickup)v.civic.orders.push({name,task:'前往取货',from:last,to:source,cargo:'',start:start/day,end:(start+pickup)/day})
    v.civic.orders.push({name,task:j.task,from:source,to:j.to,cargo:j.cargo??'',start:(start+pickup)/day,end:finish/day})
    this.last.set(w,j.to);this.time.set(w,finish)
    if(v.civic.free?.active){
      const minutes=finish-start-pickup
      const record=this.duties.find(d=>d.name===name&&d.role===j.role)
      if(record)record.minutes+=minutes
      else this.duties.push({name,role:j.role,minutes})
    }
    if(j.exclusive)this.closed.add(w)
    if(tool){this.tools--;v.pantry.tools--}
    if(w.fed>0)w.fed--
    learn(w,j.kind)
    w.finished++
    if(helper)w.helped++
    b.hours[name]=(b.hours[name]??0)+(finish-start)/60
    b.used+=(finish-start)/60
    if(!b.worked.includes(j.to))b.worked.push(j.to)
    return {name,finish}
  }
  // A person on an outbound rotation is unavailable for the rest of the
  // shift. Keep one local team even if every district requires service.
  stations(){
    const v=this.v,b=v.civic.labor
    const staffed=[false,false,false,false]
    const posts:{task:string,role:Role,kind:Kind,cargo:string}[]=[
      {task:'林场采摘装车',role:'园丁',kind:'pick',cargo:'鲜果'},
      {task:'绿洲汲水装车',role:'搬运工',kind:'fill',cargo:'饮水'},
      {task:'雪原冰钓装车',role:'渔夫',kind:'fish',cargo:'鲜鱼'},
      {task:'矿区采掘装车',role:'匠人',kind:'prune',cargo:'矿石'}
    ]
    const eligible=[0,1,2,3].filter(i=>stage(v,i)===4&&(i!==3||v.life.day%3===0))
    const {food,water}=demand(v)
    const stock=v.life.stock
    // Prioritise immediate shortages, then rotate fairly. Lifetime trips
    // previously penalised the routes that had provided the most supplies.
    const priority=(i:number)=>{
      const short=i===1?stock.water<water*2:i===3?v.pantry.tools<5&&v.civic.ore<4:
        stock.grain+stock.fruit+stock.fish<food*2
      return v.districts[i].pile+(short?-8:0)+(i+v.life.day)%4/4
    }
    const mouths=v.team.length
    const tight=stock.water<water||stock.grain+stock.fruit+stock.fish<food
    const reserve=v.civic.free?.active?Math.min(mouths,Math.max(2,Math.ceil(mouths*(tight?.75:.5)))):Math.ceil(mouths*.5)
    for(const i of eligible.sort((a,b)=>priority(a)-priority(b))){
      const d=v.districts[i],batch=[2,4,2,6][i]
      if(d.pile+batch>batch*(3+(i===0?d.hamlet:0)))continue
      // No full-day mining assignment to supply an idle forge indefinitely.
      // Include consignments already on the rails or at the loading dock.
      if(i===3&&v.civic.ore+d.pile+d.cargo+v.civic.ingots*2>=30)continue
      const j=posts[i]
      if(this.closed.size>=mouths-reserve){
        this.delayed.push(j.role);b.waiting.push(j.task);continue
      }
      const assignment=this.book({...j,to:postStart+i,minutes:124,exclusive:true,remote:i})
      if(!assignment)continue
      b.posts[assignment.name]=i
      staffed[i]=true
    }
    return staffed
  }
  end(){
    const v=this.v,b=v.civic.labor
    for(const w of v.team){
      b.hours[w.name]=Math.min(8,Math.round(b.hours[w.name]*100)/100)
      if(this.time.has(w))continue
      const from=this.last.get(w)!
      v.civic.orders.push({name:w.name,task:'轮休待命',from,to:from,cargo:'',start:0,end:1})
    }
    b.used=Math.round(Object.values(b.hours).reduce((n,h)=>n+h,0)*100)/100
  }
}
