import {door,lengthOf,positionOn,walkPath} from './paths10'
import {type XY,region} from './frontier'
import type {Village} from './village'
import type {Order} from './civic'
import {districtView} from './districts'

export const shiftSeconds=48
export const playhead=(t:number)=>t/shiftSeconds%1
const paths=new WeakMap<Order,XY[]>()
function pathFor(v:Village,order:Order){
  let path=paths.get(order)
  if(!path){
    path=walkPath(v,order.from,order.to)
    paths.set(order,path)
  }
  return path
}
export function actorAt(v:Village,name:string,t:number){
  const at=playhead(t),jobs=v.civic.orders.filter(o=>o.name===name)
  const current=jobs.find(o=>o.start<=at&&at<o.end)
  const last=jobs.filter(o=>o.end<=at).at(-1)
  const job=current??last??jobs[0]
  const g=region(v.seed)
  if(!job){
    const idle=door(v,v.civic.labor.homes[name]??-1)??g.hub
    return {...idle,flip:false,moving:false,task:'轮休',cargo:''}
  }
  const path=pathFor(v,job)
  const u=current?(at-current.start)/Math.max(.0001,current.end-current.start):last?1:0
  const length=lengthOf(path)
  const fraction=length?Math.min(.86,.38+length/1250):0
  const moving=!!current&&u<fraction
  const p=path.length?positionOn(path,fraction?u/fraction:1):{...(door(v,job.to)??g.hub),flip:false}
  return {...p,moving,task:current?.task??(last?'工歇':'候工'),cargo:current?.cargo??''}
}
export function trafficAt(v:Village,i:number,t:number){
  const d=districtView(v,i)
  if(!v.civic.active)return d
  const u=playhead(t),legs=v.civic.trips.filter(r=>r.line===i)
  const active=legs.find(r=>r.begin<=u&&u<r.end)
  if(active){
    return {...d,progress:active.a+(active.b-active.a)*(u-active.begin)/(active.end-active.begin),
      moving:true,cargo:active.cargo,returning:active.a>active.b}
  }
  const last=legs.filter(r=>r.end<=u).at(-1)
  return {...d,progress:last?.b??legs[0]?.a??d.progress,moving:false,returning:false,
    cargo:last?0:legs[0]?.cargo??d.cargo}
}
