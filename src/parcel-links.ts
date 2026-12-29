import {dist,type XY,type Region} from './frontier'
import {corridor} from './corridors'

export type Parcel=XY & {col:number,row:number,via?:string}
type Addresses=Map<string,Parcel>
export const address=(p:Parcel)=>p.col+','+p.row
export const cardinal=[[0,1],[0,-1],[1,0],[-1,0]]
export const bank=(col:number)=>col>=2
export const front=(g:Region,l:Parcel)=>({x:l.x,y:g.lane(l.row,l.x)})
export const town=(g:Region,others:Parcel[]):Addresses=>{
  const plots=new Map<string,Parcel>()
  for(const p of [...(g.deeds??g.lots),{...g.hub,col:0,row:0},...others])plots.set(address(p),p)
  return plots
}

// Static, map-specific exclusions. Check only the nine surrounding cells when
// trying a candidate. Locations are independent of the camera / current cargo.
type Restrictions={near:(p:XY,d:number)=>boolean,buildable:Map<string,boolean>}
const maps=new WeakMap<Region,Restrictions>()
function constraints(g:Region){
  g=g.terrain??g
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
export function fits(g:Region,p:Parcel){
  const key=address(p),{near,buildable}=constraints(g)
  if(buildable.has(key))return buildable.get(key)!
  const {x,y}=p
  let ok=!g.groves.some(q=>q.col===p.col&&q.row===p.row)&&x>=74&&y>=88&&x<g.width-74&&y<g.height-88&&g.biome(x,y)===0&&!near(p,58)
  if(ok)for(let n=0;n<4&&ok;n++){
    const r=corridor(g,n)
    if(dist(p,r.start)<184||r.stop&&dist(p,r.stop)<154||dist(p,r.end)<83)ok=false
  }
  for(let j=-48;j<=56&&ok;j+=4)if(g.shore(x,y+j)>-54)ok=false
  buildable.set(key,ok)
  return ok
}

// Core addresses use a front lane and a shared court spine, so reject any
// spur that would have crossed a bend, a lake or a rail depot.
const wards=new WeakMap<Region,Map<string,boolean>>()
export function wardFits(g:Region,p:Parcel){
  g=g.terrain??g
  let checked=wards.get(g)
  if(!checked){checked=new Map();wards.set(g,checked)}
  const key=address(p)
  if(checked.has(key))return checked.get(key)!
  const {col,row,x,y}=p
  const limit=constraints(g)
  const lane=g.lane(row,x),middle=g.lane(0,x)
  const spine=g.column(Math.max(-2,Math.min(2,Math.floor(col/2)*2)))+54*g.side
  const nearBank=col===1||col===2
  let ok=fits(g,p)
  // The two narrow river terraces permit a smaller waterside setback, the
  // same footprint used by the v10 wharf and bridgehead.
  if(!ok&&nearBank&&Math.abs(row)<=2&&!g.groves.some(q=>q.col===col&&q.row===row)&&!limit.near(p,51)){
    ok=true
    for(let j=-44;j<=34&&ok;j+=4)if(g.shore(x,y+j)>-38)ok=false
  }
  const dry=(x:number,y:number)=>g.shore(x,y)<-10&&!limit.near({x,y},12)
  if(ok){
    for(let i=Math.min(lane,middle);i<Math.max(lane,middle)&&ok;i+=5)ok=dry(spine,i)
    for(let i=Math.min(spine,x);i<=Math.max(spine,x)&&ok;i+=5)ok=dry(i,lane)
    for(let j=y+17;j<=lane&&ok;j+=5)ok=dry(x,j)
    // Outer blocks reach along a side lane, never through a freight gate.
    if(!row&&(col< -2||col>3))ok=false
  }
  checked.set(key,ok)
  return ok
}

// Reconstruct the street from earlier neighbours only. The next addition
// cannot reroute a road, move an old building or require a second river crossing.
export function connect(g:Region,p:Parcel,occupied:Addresses):XY[]|undefined{
  const start=front(g,p),routes:XY[][]=[]
  for(const [dc,dr] of cardinal){
    const q=occupied.get((p.col+dc)+','+(p.row+dr))
    if(!q||bank(q.col)!==bank(p.col)||p.via!==undefined&&p.via!==address(q))continue
    const end=front(g,q)
    if(!dr)routes.push([start,end])
    else for(const side of [-1,1]){
      const x=g.column(p.col)+54*side
      routes.push([start,{x,y:start.y},{x,y:end.y},end])
    }
  }
  const limit=constraints(g)
  return routes.sort((a,b)=>roadLength(a)-roadLength(b)).find(points=>{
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
export const roadLength=(path:XY[])=>path.reduce((n,p,i)=>n+(i?dist(path[i-1],p):0),0)
export function extensionPaths(g:Region,lots:Parcel[]){
  const occupied=town(g,[])
  return lots.map(p=>{
    const road=connect(g,p,occupied)
    occupied.set(address(p),p)
    return road??[]
  })
}
