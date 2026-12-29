import {dist,region,type XY,type Region} from './frontier'
import {corridor} from './corridors'
import type {Village} from './village'
import type {ValleyKind} from './facilities'
import {hashSeed} from './rng'

export type Parcel=XY & {col:number,row:number}
type Addresses=Map<string,Parcel>
const address=(p:Parcel)=>p.col+','+p.row
const cardinal=[[0,1],[0,-1],[1,0],[-1,0]]
const bank=(col:number)=>col>=2
export const front=(g:Region,l:Parcel)=>({x:l.x,y:g.lane(l.row,l.x)})
const town=(g:Region,others:Parcel[]):Addresses=>{
  const plots=new Map<string,Parcel>()
  for(const p of [...g.lots,{...g.hub,col:0,row:0},...others])plots.set(address(p),p)
  return plots
}

// Static, map-specific exclusions. Check only the nine surrounding cells when
// trying a candidate. Locations are independent of the camera / current cargo.
type Restrictions={near:(p:XY,d:number)=>boolean,buildable:Map<string,boolean>}
const maps=new WeakMap<Region,Restrictions>()
function constraints(g:Region){
  let limit=maps.get(g)
  if(limit)return limit
  const bins=new Map<number,XY[]>()
  const index=(p:XY)=>(p.x>>7)+(p.y>>7)*64
  const put=(p:XY)=>{
    const k=index(p)
    if(!bins.has(k))bins.set(k,[])
    bins.get(k)!.push(p)
  }
  for(let i=0;i<4;i++){
    const r=corridor(g,i)
    for(let n=0;n<r.points.length;n+=6)put(r.points[n])
    put(r.end)
    if(r.stop){
      for(let t=0;t<=1;t+=.05)put({x:r.stop.x+(r.entrance.x-r.stop.x)*t,y:r.stop.y+(r.entrance.y-r.stop.y)*t})
    }
  }
  const near=(p:XY,d:number)=>{
    const k=index(p)
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const pts=bins.get(k+j*64+i)
      if(pts?.some(q=>Math.abs(q.x-p.x)<d&&Math.abs(q.y-p.y)<d))return true
    }
    return false
  }
  limit={near,buildable:new Map()}
  maps.set(g,limit)
  return limit
}
function fits(g:Region,p:Parcel){
  const key=address(p),{near,buildable}=constraints(g)
  if(buildable.has(key))return buildable.get(key)!
  const {x,y}=p
  let ok=x>=74&&y>=88&&x<g.width-74&&y<g.height-88&&g.biome(x,y)===0&&!near(p,58)
  if(ok)for(let n=0;n<4&&ok;n++){
    const r=corridor(g,n)
    if(dist(p,r.start)<184||r.stop&&dist(p,r.stop)<154||dist(p,r.end)<83)ok=false
  }
  for(let j=-48;j<=56&&ok;j+=4)if(g.shore(x,y+j)>-54)ok=false
  buildable.set(key,ok)
  return ok
}

// Reconstruct the street from earlier neighbours only. The next addition
// cannot reroute a road, move an old building or require a second river crossing.
function connect(g:Region,p:Parcel,occupied:Addresses):XY[]|undefined{
  const start=front(g,p),routes:XY[][]=[]
  for(const [dc,dr] of cardinal){
    const q=occupied.get((p.col+dc)+','+(p.row+dr))
    if(!q||bank(q.col)!==bank(p.col))continue
    const end=front(g,q)
    if(!dr)routes.push([start,end])
    else for(const side of [-1,1]){
      const x=g.column(p.col)+54*side
      routes.push([start,{x,y:start.y},{x,y:end.y},end])
    }
  }
  const limit=constraints(g)
  return routes.sort((a,b)=>a.length-b.length).find(points=>{
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],count=Math.ceil(dist(a,b)/5)
      for(let j=0;j<=count;j++){
        const x=a.x+(b.x-a.x)*j/count,y=a.y+(b.y-a.y)*j/count
        if(g.shore(x,y)>-12||limit.near({x,y},15))return false
      }
    }
    return true
  })
}
export function nextParcel(v:Village,kind:ValleyKind):Parcel|undefined{
  const g=region(v.seed),lots=v.expansion.lots
  const occupied=town(g,lots),seen=new Set<string>()
  let best:Parcel|undefined,winner=-Infinity
  const last=lots.at(-1)
  for(const old of occupied.values())for(const [dc,dr] of cardinal){
    const col=old.col+dc,row=old.row+dr,key=col+','+row
    if(occupied.has(key)||seen.has(key)||bank(col)!==bank(old.col))continue
    seen.add(key)
    const p=g.parcel(col,row)
    if(!fits(g,p))continue
    const road=connect(g,p,occupied)
    if(!road)continue
    const friends=cardinal.filter(([x,y])=>occupied.has((col+x)+','+(row+y))&&bank(col+x)===bank(col)).length
    const close=last&&dist(last,p)<156?32:0
    const local=lots.filter(l=>l.kind===kind&&dist(l,p)<165).length
    const access=kind==='cistern'?-Math.min(240,-g.shore(p.x,p.y))*.12:
      kind==='market'||kind==='granary'?-Math.min(...g.gates.map(d=>dist(d,p)))*.09:0
    const score=friends*44+close+access-local*9-dist(g.center,p)*.20-road.length*5+
      hashSeed(v.seed+'/'+kind+'/'+key)%11
    if(score>winner){winner=score;best=p}
  }
  return best
}
export function validParcel(v:Village,index:number){
  const g=region(v.seed),lots=v.expansion.lots,p=lots[index]
  if(!p||![p.col,p.row,p.x,p.y].every(Number.isSafeInteger))return false
  const expected=g.parcel(p.col,p.row)
  if(p.x!==expected.x||p.y!==expected.y)return false
  const occupied=town(g,lots.slice(0,index))
  return !occupied.has(address(p))&&fits(g,p)&&!!connect(g,p,occupied)
}
export function extensionPaths(g:Region,lots:Parcel[]){
  const occupied=town(g,[])
  return lots.map(p=>{
    const road=connect(g,p,occupied)
    occupied.set(address(p),p)
    return road??[]
  })
}
