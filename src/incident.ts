import {contains,originalMask,type Plot} from './growth'
import {distance,node,xy,staging} from './navigation'
import type {Village,Worker,Job} from './village'
import type {Point} from './world'

export type Severity=1|2|3|4
export type ResponseTask='defend'|'fetch'|'douse'|'repair'|'patrol'|'standby'
export type Place={
  name:string,kind:'tree'|'house'|'crop'|'stall'|'pen',
  point:Point,access:Point,level:number,row?:number
}
// Service positions are on dry land and outside the protected footprints.
// The first dwelling, well, bridge and villagers are never fire targets.
// Theft is accounted separately in the household store for daily alarms.
export const places:Place[]=[
  {name:'西岸树林',kind:'tree',point:[32,122],access:[48,120],level:4},
  {name:'西仓',kind:'house',point:[88,126],access:[72,136],level:4},
  {name:'南坡林木',kind:'tree',point:[121,285],access:[104,280],level:4},
  {name:'羊圈',kind:'pen',point:[78,240],access:[96,240],level:5},
  {name:'鱼摊',kind:'stall',point:[132,220],access:[160,216],level:8},
  {name:'东岸林木',kind:'tree',point:[234,135],access:[248,136],level:4},
  {name:'麦田',kind:'crop',point:[264,216],access:[248,216],row:0,level:4},
  {name:'菜园',kind:'crop',point:[392,248],access:[376,248],row:6,level:4},
  {name:'农舍',kind:'house',point:[416,122],access:[432,136],level:4},
  {name:'磨坊旁的树',kind:'tree',point:[475,135],access:[456,136],level:4},
  {name:'东坡林木',kind:'tree',point:[584,136],access:[568,136],level:4},
  {name:'磨坊',kind:'house',point:[536,135],access:[536,152],level:6},
  {name:'南瓜田',kind:'crop',point:[520,264],access:[504,264],row:11,level:6}
]
export const west=(id:number)=>places[id].point[0]<184
const affected:Plot[]=['crossing','crossing','crossing','meadow','market','crossing','brook','terrace','terrace','crossing','crossing','hill','hill']
export const maxLoss=(level:number,layout=originalMask(level))=>Math.floor(affected.filter(id=>contains(layout,id)).length*.4)
export type Damage={id:number,age:number,heat:number}
export type Incident={
  level:number, layout?:number, severity:Severity, start:number, turn:number, damage:Damage[],
  daily?:true,
  route?:number,
  retreat:number|null, deploying:boolean, responding:boolean, buckets:string[],
  wasHit:number[], repaired:number
}

// Rotate the approach on subsequent alarms without rolling new targets on refresh.
// Order is west approach, then sites exposed to blown embers across the stream.
const fronts=[
  [0,1,2,3,4, 5,6,8,7,9,10,11,12],
  [2,3,4,1,0, 6,7,12,5,9,8,11,10],
  [1,0,4,3,2, 8,9,5,10,11,7,12,6],
  [4,2,3,1,0, 7,12,6,11,5,9,8,10],
  [0,1,4,2,3, 9,11,10,5,8,6,7,12],
  [3,4,2,0,1, 10,11,8,9,7,6,5,12]
]
export function raid(level:number,severity:Severity,now:number,sequence=0,layout=originalMask(level)):Incident{
  const hits=Math.min(maxLoss(level,layout),severity===4?3:severity>=2?2:1)
  const route=sequence%fronts.length
  const damage=fronts[route].filter(i=>west(i)&&contains(layout,affected[i])).slice(0,hits)
    .map((id,order)=>({id,age:0,heat:Math.max(1,Math.min(3,severity-order))}))
  return {level,layout,severity,route,start:now,turn:0,damage,retreat:null,deploying:true,responding:false,buckets:[],wasHit:damage.map(f=>f.id),repaired:0}
}
export function forecast(event:Incident){
  if(event.responding||!event.damage.some(f=>f.heat)||event.damage.length>=maxLoss(event.level,event.layout))return -1
  const available=fronts[event.route??0].filter(i=>contains(event.layout??originalMask(event.level),affected[i])&&!event.wasHit.includes(i))
  // Hold at the stream for two complete turns. An already large front may
  // have no room to expand before embers cross to the other bank.
  if(event.turn<2)return event.wasHit.length>=maxLoss(event.level,event.layout)-1?-1:available.find(west)??-1
  return available.find(i=>!west(i))??available[0]??-1
}
export function delay(event:Incident){
  if(event.responding||!event.damage.some(f=>f.heat))return false
  const next=forecast(event)
  event.turn++
  for(const f of event.damage){
    if(f.heat&&++f.age>=4)f.heat=0
  }
  if(next>=0){
    event.damage.push({id:next,age:0,heat:1})
    event.wasHit.push(next)
  }
  return true
}

export function validateIncident(e:Incident,level:number,now:number,layout=originalMask(level)){
  return contains(layout,'crossing')&&level===e.level&&(e.layout??originalMask(level))===layout&&[1,2,3,4].includes(e.severity)&&
    (e.daily===undefined||e.daily===true)&&
    (e.route===undefined||Number.isInteger(e.route)&&!!fronts[e.route])&&
    Number.isInteger(e.start)&&e.start<=now&&Number.isInteger(e.turn)&&e.turn>=0&&
    (e.retreat===null||(Number.isInteger(e.retreat)&&e.retreat>=e.start&&e.retreat<=now))&&
    typeof e.responding==='boolean'&&typeof e.deploying==='boolean'&&Array.isArray(e.buckets)&&
    Array.isArray(e.wasHit)&&e.wasHit.length>0&&e.wasHit.length<=maxLoss(level,layout)&&
    new Set(e.wasHit).size===e.wasHit.length&&e.wasHit.every(i=>Number.isInteger(i)&&places[i]&&contains(layout,affected[i]))&&
    Array.isArray(e.damage)&&new Set(e.damage.map(d=>d.id)).size===e.damage.length&&
    e.damage.every(d=>e.wasHit.includes(d.id)&&Number.isInteger(d.heat)&&d.heat>=0&&d.heat<=3&&
      Number.isInteger(d.age)&&d.age>=0&&d.age<=4)&&Number.isInteger(e.repaired)&&e.repaired>=0
}

export function interrupt(team:Worker[],finishStep=true){
  for(const w of team){
    // Stop on a reserved node, never halfway through a collision check.
    if(finishStep&&w.path.length)w.pos=w.path.shift()!
    if(!finishStep&&w.path.length){
      // Keep the reserved route to dry ground. Cancelling in mid-crossing
      // can strand people facing each other on the one-lane bridge.
      w.job={kind:'rest',id:w.pos,key:'return'+w.pos,target:w.path.at(-1)!,title:'离开救援点',
        duration:1,priority:0,left:w.left}
      w.elapsed=0
      continue
    }
    w.job=null;w.path=[];w.elapsed=0;w.stalled=0
  }
}
const sources:Point[]=[[144,184],[176,224],[360,152],[232,184]]

export function duties(e:Incident,w:Worker,v:Village):Job[]{
  const jobs:Job[]=[]
  function add(kind:ResponseTask,point:Point,title:string,duration:number,priority:number,id=0,left=false){
    const target=node(...point)
    jobs.push({kind,target,title,duration,id,left,priority:priority-distance(w.pos,target),key:kind+id})
  }
  const ready=e.buckets.includes(w.name)
  const burns=e.damage.filter(f=>f.heat)
  const guard=e.retreat===null
  const soldier=e.daily?v.watch.last?.soldier:''
  if(guard&&(soldier?w.name===soldier||v.clock-e.start>48:w.role==='搬运工'||v.clock-e.start>60)){
    const enlisted=w.name===soldier
    add('defend',[64,184],enlisted?'士兵守卫西仓':'驱赶入侵者',enlisted?6:12,enlisted?440:300,0,true)
  }
  if(e.responding){
    for(const f of e.damage){
      const p=places[f.id],left=p.point[0]<p.access[0]
      if(f.heat&&ready)add('douse',p.access,'扑救'+p.name,e.daily?9-Math.floor((v.watch.last?.defense??0)/2):9,150+f.heat*5,f.id,left)
      if(!f.heat&&!burns.length)add('repair',p.access,'修复'+p.name,16,150,f.id,left)
    }
  }
  if(!ready&&burns.length){
    sources.forEach((a,i)=>add('fetch',a,i===2?'井边取水':'溪边取水',5,85,i,i===3))
  }
  // Wait off the bridge, clear of water sources and active work sites.
  // A displaced resident can choose any reachable free staging point.
  if(!staging.some(a=>node(...a)===w.pos)){
    staging.forEach((a,i)=>add('patrol',a,ready?'提水集结':'避险集结',1,-5,i))
  }
  add('standby',xy(w.pos),ready?'持水待命':'等待支援',3,-100,w.pos)
  return jobs.sort((a,b)=>b.priority-a.priority)
}

export function respond(e:Incident,w:Worker,j:Job,v:Village){
  switch(j.kind){
    case 'defend':
      if(e.retreat===null){
        e.retreat=v.clock
        if(e.daily&&v.watch.last)v.watch.last.interceptedBy=w.name
      }
      break
    case 'fetch':if(!e.buckets.includes(w.name))e.buckets.push(w.name);break
    case 'douse':{
      e.buckets=e.buckets.filter(name=>name!==w.name)
      const f=e.damage.find(f=>f.id===j.id)
      if(f&&--f.heat<=0){
        e.damage=e.damage.filter(d=>d.id!==j.id)
        v.effects.push({at:v.clock,site:j.id,kind:'mist'})
      }
      break
    }
    case 'repair':{
      const row=places[j.id].row
      if(row!==undefined)v.rows[row]={stage:0,age:0,wet:false,waiting:150}
      e.damage=e.damage.filter(f=>f.id!==j.id)
      e.repaired++
      v.effects.push({at:v.clock,site:j.id,kind:'rebuild'})
      break
    }
  }
}

export function incidentText(e:Incident){
  const fires=e.damage.filter(d=>d.heat).length
  const next=forecast(e)
  const damage=e.damage.length-fires
  if(e.responding){
    if(fires)return '村民正在取水扑救，先控制火势，再修复受损地块。'
    if(damage)return '火势已受控。村民正在修复'+e.damage.map(f=>places[f.id].name).join('、')+'。'
    return e.retreat===null?'正在守住西岸，驱离入侵者。':'入侵者正在撤退，村民准备复工。'
  }
  if(!fires)return '火已燃尽。完成任务可派村民恢复 '+damage+' 处受损地块。'
  const prediction=next>=0?'下一轮可能波及'+places[next].name:
    e.damage.length>=maxLoss(e.level,e.layout)?'已到受损上限，不再引燃新地块':'下轮不会新增火点'
  return (e.turn<2?'溪流还可阻隔 '+(2-e.turn)+' 轮。':'')+prediction+'。'
}
