import {allLand,contains,east,land} from './growth'
import {fields,ground,pathDistance,houses,extent,H,bridge,type Point} from './world'
import {fences,rocks,plantings,well} from './sites'

// Each node is a foot position on a half-tile grid. The two halves of
// a diagonal must both be open, including when a worker blocks a corner.
// Safe waiting positions clear of both approaches to the bridge and work stops.
export const staging:Point[]=[[328,160],[424,144],[568,160],[384,184],[504,200],[304,136],[96,192],[120,160],[144,248],[80,192],[288,160],[72,176]]
export const STEP=8
const cols=extent/STEP, rows=H/STEP
export const node=(x:number,y:number)=>y/STEP*cols+x/STEP
export const xy=(id:number):Point=>[id%cols*STEP,Math.floor(id/cols)*STEP]
const cost=new Float32Array(rows*cols)
const edges:number[][]=[]
for(let i=0;i<cost.length;i++){
  const [x,y]=xy(i)
  const g=ground(x,y)
  if(x<16||x>extent-16||y<48||y>312)continue
  if(g==='water'||g==='bank'||g==='field')continue
  if(g==='deck' && y!==bridge.y)continue
  if(Math.abs(x-bridge.x)<=bridge.span/2 && Math.abs(y-bridge.y)<=14 && y!==bridge.y)continue
  if(fields.some(f=>x>=f.x-12&&x<=f.x+16*f.cols-4&&y>=f.y-10&&y<=f.y+16*f.rows-6))continue
  if(houses.some(h=>Math.abs(x-h.x)<(h.wide?48:32)&&y<=h.y+6&&y>=h.y-55))continue
  if(east.some(id=>{
    const [u,v]=land[id].site
    return Math.abs(x-u)<(id==='lake'?39:44)&&y>=v-52&&y<=v+5
  }))continue
  if(x>640&&[[694,148,14],[774,151,54],[843,142,14],[856,111,19],[883,153,20],[1025,103,30],[709,272,21],[847,291,23],[858,231,19],[1074,299,12]]
    .some(([u,v,r])=>Math.abs(x-u)<r&&y>=v-r&&y<v+7))continue
  if(plantings.some(t=>Math.abs(x-t.x)<13&&y>=t.y-23&&y<t.y+6))continue
  if(fences.some(([u,v,n])=>x>=u-6&&x<=u+n*32+6&&y>=v-12&&y<=v+5))continue
  if(x<=84&&y>=206&&y<=290)continue
  if([...rocks,well].some(([u,v])=>Math.abs(u-x)<20&&y>=v-16&&y<=v+6))continue
  if([[280,144],[104,144],[502,142]].some(([u,v])=>Math.abs(u-x)<13&&y>=v-13&&y<=v+5))continue
  cost[i]=g==='grass'?2.25:1
}
export function open(id:number){return !!cost[id]}
for(let i=0;i<cost.length;i++){
  edges[i]=[]
  if(!open(i))continue
  for(const dx of [-1,0,1])for(const dy of [-cols,0,cols]){
    if((dx||dy)&&open(i+dx)&&open(i+dy)&&open(i+dx+dy))edges[i].push(i+dx+dy)
  }
}
export function distance(a:number,b:number){
  return Math.hypot(a%cols-b%cols,Math.floor(a/cols)-Math.floor(b/cols))
}
// Future foundations stay clear, but undeveloped roads grant no walking bonus.
const costs=new Map<number,Float32Array>()
function prices(mask:number){
  if(mask===allLand)return cost
  if(!costs.has(mask)){
    if(costs.size>=24)costs.delete(costs.keys().next().value!)
    costs.set(mask,cost.map((v,i)=>{
      if(!v)return 0
      const [x,y]=xy(i)
      if(!contains(mask,'crossing')&&x<=bridge.x)return 0
      return pathDistance(x,y,mask)<=0?1:2.25
    }))
  }
  return costs.get(mask)!
}
export function route(from:number,to:number,avoid=new Set<number>(),mask=allLand):number[]|null{
  const weights=prices(mask)
  if(!weights[from]||!weights[to]||avoid.has(to))return null
  const g=new Float64Array(cost.length).fill(Infinity)
  const prev=new Int32Array(cost.length)
  const frontier=[{id:from,f:0}]
  g[from]=0
  while(frontier.length){
    const {id}=frontier.pop()!
    if(id===to){
      const result:number[]=[]
      for(let n=to;n!==from;n=prev[n])result.push(n)
      return result.reverse()
    }
    for(const next of edges[id]){
      if(!weights[next]||avoid.has(next))continue
      const dx=next%cols-id%cols,dy=next-id-dx
      if(dx&&dy&&(!weights[id+dx]||!weights[id+dy]||avoid.has(id+dx)||avoid.has(id+dy)))continue
      const d=g[id]+weights[next]*distance(id,next)
      if(d>=g[next])continue
      g[next]=d;prev[next]=id
      const f=d+distance(next,to)
      let l=0,r=frontier.length
      while(l<r){const m=(l+r)>>1;if(frontier[m].f>f)l=m+1;else r=m}
      frontier.splice(l,0,{id:next,f})
    }
  }
  return null
}

export type Traveller={pos:number,path:number[]}
const at=(w:Traveller,i:number)=>i===0?w.pos:w.path[i-1]??w.path.at(-1)??w.pos
// Check the nearest separation during a whole step, including head-on swaps.
function conflict(a:number,b:number,c:number,d:number){
  const x=a%cols-c%cols,y=Math.floor(a/cols)-Math.floor(c/cols)
  if(Math.abs(x)>3||Math.abs(y)>3)return false
  const u=b%cols-d%cols-x,v=Math.floor(b/cols)-Math.floor(d/cols)-y
  const t=Math.min(1,Math.max(0,-(x*u+y*v)/(u*u+v*v||1)))
  return (x+u*t)**2+(y+v*t)**2<1.9
}
export function plan(w:Traveller,target:number,team:Traveller[],sites:ReadonlySet<number>=new Set(),mask=allLand){
  const others=team.filter(k=>k!==w)
  const parked=new Set<number>()
  for(const k of others){
    const end=k.path.at(-1)??k.pos
    for(const off of [0,1,-1,cols,-cols])parked.add(end+off)
  }
  parked.delete(w.pos)
  const blocked=new Set<number>()
  for(let attempt=0;attempt<3;attempt++){
    const path=route(w.pos,target,new Set([...sites,...parked,...blocked]),mask)
    if(!path)return null
    for(let wait=0;wait<=6;wait++){
      const candidate={pos:w.pos,path:[...Array<number>(wait).fill(w.pos),...path]}
      let safe=true
      outer:for(const k of others){
        for(let i=0;i<Math.max(k.path.length,candidate.path.length);i++){
          if(conflict(at(candidate,i),at(candidate,i+1),at(k,i),at(k,i+1))){
            if(wait===6)blocked.add(at(k,i+1))
            safe=false;break outer
          }
        }
      }
      if(safe)return candidate.path
    }
  }
  return null
}
