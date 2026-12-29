import {corridor} from './corridors'
import {geography} from './land11'
import {dist,extensionStart,isPost,postStart,settlements,type XY,type Hamlet} from './frontier'
import type {Parcel} from './land-planner'
import {streets,type Street} from './streets'
import type {Village} from './village'

// Segment intersections, including T junctions and overlapping stretches, are
// computed from the same polylines the two cameras use to paint their streets.
type Segment={a:XY,b:XY,vertical:boolean,nodes:Set<number>}
const key=(p:XY)=>p.x+8192*p.y
const point=(x:number)=>({x:x%8192,y:Math.floor(x/8192)})
function graph(roads:Street[]){
  const edges=new Map<number,Set<number>>(),lines:Segment[]=[]
  for(const r of roads)for(let i=1;i<r.points.length;i++){
    const a=r.points[i-1],b=r.points[i]
    if(key(a)===key(b))continue
    lines.push({a,b,vertical:a.x===b.x,nodes:new Set([key(a),key(b)])})
  }
  const contains=(s:Segment,p:XY)=>p.x>=Math.min(s.a.x,s.b.x)&&p.x<=Math.max(s.a.x,s.b.x)&&
    p.y>=Math.min(s.a.y,s.b.y)&&p.y<=Math.max(s.a.y,s.b.y)
  for(let i=0;i<lines.length;i++)for(let j=i+1;j<lines.length;j++){
    const s=lines[i],t=lines[j]
    if(s.vertical===t.vertical){
      for(const p of [s.a,s.b])if(contains(t,p))t.nodes.add(key(p))
      for(const p of [t.a,t.b])if(contains(s,p))s.nodes.add(key(p))
    }else{
      const p=s.vertical?{x:s.a.x,y:t.a.y}:{x:t.a.x,y:s.a.y}
      if(contains(s,p)&&contains(t,p)){s.nodes.add(key(p));t.nodes.add(key(p))}
    }
  }
  for(const s of lines){
    const ids=[...s.nodes].sort((a,b)=>a-b)
    ids.forEach((k,i)=>{
      if(!edges.has(k))edges.set(k,new Set())
      if(i)edges.get(k)!.add(ids[i-1])
      if(i+1<ids.length)edges.get(k)!.add(ids[i+1])
    })
  }
  // A single source's shortest paths serve all deliveries and site bids.
  const memo=new Map<number,Map<number,number>>()
  return (a:XY,b:XY)=>{
    const start=key(a),end=key(b)
    let via=memo.get(start)
    if(!via){
      via=new Map()
      const costs=new Map([[start,0]]),queue=new Set([start])
      while(queue.size){
        let cur=start,low=Infinity
        for(const n of queue){if(costs.get(n)!<low){cur=n;low=costs.get(n)!}}
        queue.delete(cur)
        for(const n of edges.get(cur)??[]){
          const cost=low+dist(point(cur),point(n))
          if(cost>=(costs.get(n)??Infinity))continue
          costs.set(n,cost);via.set(n,cur);queue.add(n)
        }
      }
      memo.set(start,via)
    }
    if(!via.has(end)&&end!==start)return []
    const result=[b]
    for(let p=end;p!==start;){p=via.get(p)!;result.unshift(point(p))}
    return result
  }
}
type Network={route:ReturnType<typeof graph>,doors:Map<number,XY>}
const cache=new WeakMap<Village,{view:ReturnType<typeof geography>,revision:string,nets:Map<string,Network>}>()
export function door(v:Village,id:number):XY|undefined{
  const g=geography(v)
  if(id===-1)return {x:g.hub.x,y:g.hub.y+16}
  if(isPost(id))return g.gates[id-postStart]
  if(g.unavailable?.has(id))return
  if(id===3&&!v.connected)return {x:g.hub.x+g.side*135,y:g.lane(0,g.hub.x)}
  const p=id<postStart?g.lots[id]:v.expansion.lots[id-extensionStart]
  return p?{x:p.x,y:p.y+17}:undefined
}
function network(v:Village,from:number,to:number,extra?:Parcel){
  const g=geography(v)
  const revision=[v.seed,v.layout,v.site?.plot,v.valley.lots.map(x=>x.plot),v.frontier.order,v.expansion.lots.map(l=>l.col+'/'+l.row)].join('|')
  let data=cache.get(v)
  if(data?.view!==g||data.revision!==revision){data={view:g,revision,nets:new Map()};cache.set(v,data)}
  const lots=settlements(v,g).filter(l=>!isPost(l.id)).map(l=>({...l,phase:4}))
  const missing=[...new Set([from,to])].filter(id=>!lots.some(l=>l.id===id)).sort((a,b)=>a-b)
  const name=missing.join(',')+(extra?'+'+extra.col+'/'+extra.row+'@'+(extra.via??''):'')
  const old=data.nets.get(name)
  if(old)return old
  const order=v.frontier.order.slice()
  for(const id of missing){
    if(isPost(id)){
      const i=id-postStart
      if(order.filter(x=>x===i).length<2)order.push(i,i)
      continue
    }
    const d=extra&&id===extensionStart+v.expansion.lots.length?{x:extra.x,y:extra.y+17}:door(v,id)
    if(d)lots.push({id,x:d.x,y:d.y-17,phase:4,kind:id===3?'bridge':'future',name:'',variant:0} as Hamlet)
  }
  const shadow=Object.create(v) as Village
  shadow.frontier={...v.frontier,order}
  if(extra)shadow.expansion={...v.expansion,lots:[...v.expansion.lots,extra as typeof v.expansion.lots[number]]}
  const {roads}=streets(g,shadow,lots)
  const doors=new Map<number,XY>()
  for(const l of lots)doors.set(l.id,{x:l.x,y:l.y+(l.id===-1?16:17)})
  for(let i=0;i<4;i++)doors.set(i+postStart,g.gates[i])
  const net={route:graph(roads),doors}
  data.nets.set(name,net)
  return net
}
export const lengthOf=(points:XY[])=>points.reduce((total,p,i)=>i?total+dist(p,points[i-1]):0,0)
export function walkPath(v:Village,from:number,to:number,extra?:Parcel){
  const g=geography(v)
  const net=network(v,from,to,extra)
  const a=net.doors.get(from),b=net.doors.get(to)
  if(!a||!b)return []
  if(!v.connected&&((a.x>g.river[a.y].x)!==(b.x>g.river[b.y].x)))return []
  const path=net.route(a,b)
  if(!path.length)return []
  function track(id:number){
    const r=corridor(g,id-postStart)
    return r.points.filter((_,i)=>i%8===0||i===r.points.length-1).map(p=>({x:p.x,y:p.y}))
  }
  if(from===to&&isPost(from))return [track(from)[0]]
  return [...(isPost(from)?track(from):[]),...path,...(isPost(to)?track(to).reverse():[])]
}
export function walkLength(v:Village,from:number,to:number){
  if(from===to)return 0
  const p=walkPath(v,from,to)
  return p.length?lengthOf(p):Infinity
}
export function plannedLength(v:Village,p:Parcel,to:number){
  const path=walkPath(v,extensionStart+v.expansion.lots.length,to,p)
  return path.length?lengthOf(path):Infinity
}
export function positionOn(path:XY[],amount:number){
  let left=Math.max(0,Math.min(1,amount))*lengthOf(path)
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],d=dist(a,b)
    if(d&&left<=d)return {x:a.x+(b.x-a.x)*left/d,y:a.y+(b.y-a.y)*left/d,flip:b.x<a.x}
    left-=d
  }
  return {...(path.at(-1)??{x:0,y:0}),flip:false}
}
