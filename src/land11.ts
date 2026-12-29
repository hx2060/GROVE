import type {Village} from './village'
import {region,onHomeBank,type Region} from './frontier'
import {plots} from './growth'
import {address,wardFits,type Parcel} from './parcel-links'
import {influences} from './identity11'
import {hashSeed} from './rng'
import {freeGeography} from './land12'

/** IDs are stable job references, never a row/column reservation. Only a
 * successful first visit fixes a parcel. Extensions already own addresses. */
const count=23
export function newLand(){return {enabled:false,plots:Array<Parcel|null>(count).fill(null)}}

function occupiedIds(v:Village){
  return new Set([
    ...v.built.map(d=>plots.indexOf(d.plot)),
    ...(v.site?[plots.indexOf(v.site.plot)]:[]),
    ...v.valley.lots.map(l=>plots.length+l.plot)
  ])
}
export function inheritLand(v:Village,legacy=false){
  const g=region(v.seed)
  const saved=v.civic.land={...newLand(),enabled:true}
  const move:number[]=[]
  for(const id of occupiedIds(v)){
    const p=g.lots[id]
    if(legacy&&!v.connected&&id>=plots.length&&p.col>=2)move.push(id)
    else saved.plots[id]={...p}
  }
  // v9 chose valley jobs without testing the river. Keep each job and its
  // progress, moving only stranded sites onto the nearest usable street.
  if(!legacy||v.connected)return
  const taken=[{...g.hub,col:0,row:0},...saved.plots.filter((p):p is Parcel=>!!p),...v.expansion.lots]
  const used=new Set(taken.map(address))
  for(const id of move){
    let best:Parcel|undefined,score=-Infinity
    for(const from of taken)for(const p of neighbourhood(g,from)){
      if(p.col>0||used.has(address(p)))continue
      const edges=taken.filter(t=>Math.abs(t.col-p.col)+Math.abs(t.row-p.row)===1).length
      const value=edges*1.4-Math.hypot(p.col,p.row)
      if(edges&&value>score){score=value;best=p}
    }
    if(!best)throw Error('旧河谷工地暂时无法接入营地一侧的街道。')
    saved.plots[id]={...best}
    taken.push(best);used.add(address(best))
  }
  if(move.length)v.civic.events.push('将 '+move.length+' 处过河工地移回营地一侧，保留原有用途与工序。')
  if(v.frontier.order.some(i=>!onHomeBank(g,g.gates[i])))
    v.civic.events.push('保留对岸站点，主桥通行后恢复往来。')
}
export function validateLand(v:Village){
  const saved=v.civic.land
  if(!saved||saved.enabled!==true||!Array.isArray(saved.plots)||saved.plots.length!==count)return false
  const g=region(v.seed),used=new Set(['0,0']),expected=occupiedIds(v)
  for(const [id,p] of saved.plots.entries()){
    if(!expected.has(id)){if(p!==null)return false;continue}
    if(!p||![p.col,p.row,p.x,p.y].every(Number.isSafeInteger)||Math.abs(p.col)>40||Math.abs(p.row)>40)return false
    const ref=g.parcel(p.col,p.row),key=address(p)
    if(p.x!==ref.x||p.y!==ref.y||used.has(key))return false
    if((id===3)!==(key==='2,0')||id===1&&p.col!==1)return false
    if(v.civic?.free?.active){
      if(id!==3&&!v.connected&&p.col>=2)return false
      if(id===6&&(!p.row||p.col!==1&&p.col!==2))return false
      if(v.expansion.lots.some(l=>address(l)===key))return false
    }else if(id===6&&(p.col!==2||Math.abs(p.row)!==1)||id===7&&p.col!==1&&p.col!==2)return false
    // The old edition allowed a few narrowly spaced dock / cargo sites.
    if(address(g.lots[id])!==key&&!wardFits(g,p))return false
    used.add(key)
  }
  return expected.size+1===used.size
}

// Several uses can share one craft. Weights combine; a mixed economy does
// not lock into one branch. No address, approval or resource is granted here.
export function popularity(v:Village,kind:string){
  if(!v.civic?.land?.enabled)return 0
  const [farm,craft,trade,home]=influences(v)
  switch(kind){
    case 'wheat':case 'carrot':case 'garden':case 'orchard':case 'apiary':case 'pen':return farm
    case 'mill':case 'bakery':case 'forge':return craft
    case 'market':case 'wharf':case 'stall':case 'bridge':return trade
    case 'granary':return .48*trade+.32*farm+.2*craft
    case 'cistern':return .57*farm+.43*home
    case 'guard':return .65*home+.35*trade
    default:return home
  }
}

// Candidate land belongs to immutable terrain, never to an industry. Grow
// the search from the real village edge. The rings stop when there are
// enough viable bids; long-term growth continues from the next free edge.
const ranges=new WeakMap<Region,Map<string,Parcel[]>>()
function neighbourhood(g:Region,origin:Parcel){
  let cache=ranges.get(g)
  if(!cache){cache=new Map();ranges.set(g,cache)}
  const k=address(origin),known=cache.get(k)
  if(known)return known
  const cells:Parcel[]=[]
  for(let row=origin.row-1;row<=origin.row+1;row++)for(let col=origin.col-1;col<=origin.col+1;col++){
    const p=g.parcel(col,row)
    if((col!==origin.col||row!==origin.row)&&wardFits(g,p))cells.push(p)
  }
  cache.set(k,cells)
  return cells
}
export function orientation(v:Village,p:Parcel){
  const [farm,craft,trade,home]=influences(v)
  const north=(v.seed%2?1:-1)*p.row,river=1.5-Math.abs(1.5-p.col)
  // Farms pursue the river fringe, workshops share the inland service lane,
  // traders favour space beyond the quay, homes cluster around quiet courts.
  return farm*(north*1.5+river*.85)+craft*(-p.col*1.35-north*.44)+
    trade*(p.col*1.33-.4*Math.abs(north))+home*(-north*1.65-.55*Math.abs(p.col))
}

function propose(v:Village,g:Region):Region{
  const allocated=v.civic.land.plots
  const proposed=allocated.slice() as Parcel[]
  if(allocated.every(Boolean))return {...g,terrain:g,lots:proposed}
  const inhabited=[{...g.hub,col:0,row:0},...allocated.filter((p):p is Parcel=>!!p)]
  const used=new Set(inhabited.map(address))
  const free=new Map<string,Parcel>()
  const offer=(p:Parcel)=>{const k=address(p);if(!used.has(k)&&!free.has(k))free.set(k,p)}
  let rim=inhabited
  const visited=new Set(used)
  const missing=count-inhabited.length+1
  let inland=0
  while(rim.length&&(free.size<missing+12||inland<10)){
    const next:Parcel[]=[]
    for(const from of rim)for(const p of neighbourhood(g,from)){
      const k=address(p)
      if(visited.has(k))continue
      visited.add(k);offer(p);next.push(p);if(p.col<2)inland++
    }
    rim=next
  }
  // Protect mooring clearances, including on the earliest day when no
  // regular street reaches the other side yet.
  for(const col of [1,2])for(const row of [-1,0,1]){
    const p=g.parcel(col,row)
    if(wardFits(g,p))offer(p)
  }
  for(const id of [1,3,6,7])offer(g.lots[id])
  if(free.size<missing)for(const p of g.lots)offer(p)
  const activity=[...v.built.map(l=>l.design),...v.valley.lots.map(l=>l.kind)]
  const history=v.seed+'/'+v.frontier.grants+'/'+v.civic.points+'/'+activity.join('-')
  const occupied=inhabited.map((p,i)=>({...p,kind:i?'house':'hub'}))
  const typeAt=new Map<string,string>()
  for(const deed of v.built){
    const p=allocated[plots.indexOf(deed.plot)]
    if(p)typeAt.set(address(p),deed.design)
  }
  for(const l of v.valley.lots){
    const p=allocated[plots.length+l.plot]
    if(p)typeAt.set(address(p),l.kind)
  }
  for(const p of occupied)p.kind=typeAt.get(address(p))??p.kind
  const [farm,craft,trade,home]=influences(v)
  const potential=[...free.values()].map(p=>{
    const distances=occupied.map(q=>Math.hypot(p.col-q.col,p.row-q.row))
    const friends=distances.filter(d=>d===1).length
    const near=Math.min(...distances)
    const radial=Math.hypot(p.col,p.row)
    const axis=orientation(v,p)
    // River farms extend along the bank on narrow frontage. Traders profit
    // from an extra parallel lane alongside the quay. Workers favour the
    // interior near the toolshed. Quiet households seek nearby woodland.
    const green=g.groves.some(q=>Math.abs(p.col-q.col)+Math.abs(p.row-q.row)===1)
    const frontage=Math.abs(p.col-1.5)
    const landscape=farm*(14*Math.abs(p.row)-13*frontage)+trade*(11*frontage-15*Math.abs(p.row))+
      craft*(p.col<=0?12:0)+home*(green?22:0)
    const core=landscape+36*Math.tanh(axis*.65)-radial*17-Math.max(0,radial-3.3)*28+
      friends*8-Math.max(0,near-1)*42
    const access=Math.min(...g.gates.map(q=>Math.hypot(q.x-p.x,q.y-p.y)))
    const neighbor=(kinds:string[])=>occupied.reduce((best,q,i)=>kinds.includes(q.kind)?
      Math.max(best,Math.max(0,3.1-distances[i])*9):best,0)
    const supply=neighbor(['wheat','carrot','cistern','garden','mill','granary'])
    const shop=neighbor(['market','bakery','forge','mill','wharf','stall'])
    return {p,core,access,supply,shop,key:address(p)}
  })
  function assign(id:number,allowed:(p:Parcel)=>boolean,rate:(q:typeof potential[number])=>number){
    if(proposed[id])return
    let winner:Parcel|undefined,best=-Infinity
    for(const q of potential){
      if(used.has(q.key)||!allowed(q.p))continue
      const score=q.core+rate(q)+hashSeed(history+'/'+id+'/'+q.key)%24
      if(score>best){best=score;winner=q.p}
    }
    if(!winner)throw Error('没有通往第 '+(id+1)+' 处工程的可用土地')
    proposed[id]=winner;used.add(address(winner))
  }
  const all=()=>true,any=()=>0
  const homeBank=(p:Parcel)=>p.col<2
  assign(3,p=>p.col===2&&p.row===0,any)
  assign(6,p=>p.col===2&&Math.abs(p.row)===1,any)
  assign(1,p=>p.col===1&&Math.abs(p.row)<=1,q=>q.supply)
  assign(7,p=>(p.col===1||p.col===2)&&Math.abs(p.row)<=1,q=>q.shop)
  assign(0,homeBank,q=>-38*Math.hypot(q.p.col,q.p.row)+q.shop)
  const plotsLeft=[2,5,8,9,10,4]
  const farther=(p:Parcel)=>p.col>=2
  const interests=influences(v)
  // Alternate main and valley projects in the auction. Temporary bids never
  // remove neighbour access or affect the commit order after a rejected job.
  const fields=[...Array(12)].map((_,i)=>11+i)
  fields.sort((a,b)=>hashSeed(history+'/'+a)-hashSeed(history+'/'+b))
  const assignValley=(id:number)=>assign(id,all,q=>q.supply*interests[0]+q.shop*interests[1]-q.access*.04*interests[2])
  for(const id of plotsLeft){
    assignValley(fields.pop()!)
    const suitable=id===4?farther:id>=8&&v.connected?all:homeBank
    const test=potential.some(q=>!used.has(q.key)&&suitable(q.p))?suitable:all
    assign(id,test,q=>id===2||id===4?q.supply:id===5?q.supply+q.shop-.04*q.access:
      q.shop*interests[1]+q.supply*interests[0])
  }
  for(const id of fields)assignValley(id)
  return {...g,terrain:g,lots:proposed}
}

type Survey={stamp:string,view:Region}
const previews=new WeakMap<Village,Survey>()
const plans=new WeakMap<Village,{day:number,view:Region}>()
export function geography(v:Village):Region{
  if(!v.civic?.land?.enabled)return region(v.seed)
  const plan=plans.get(v)
  if(plan?.day===v.life.day)return plan.view
  const free=v.civic?.free?.active
  const stamp=[v.seed,v.civic.identity?.days,v.civic.points,v.layout,v.site?.plot,v.valley.lots.length,
    free?'v12/'+v.expansion.lots.map(p=>address(p)+'@'+(p.via??'')).join(';'):''].join('/')
  let sample=previews.get(v)
  if(sample?.stamp!==stamp){
    sample={stamp,view:free?freeGeography(v,region(v.seed)):propose(v,region(v.seed))}
    previews.set(v,sample)
  }
  return sample.view
}
// Capture one drawing for simultaneous bids. Just one job or both jobs may
// receive labour and supplies. A failed bid leaves no mark on the ground.
export function surveyLand(v:Village){
  if(v.civic.land.enabled)plans.set(v,{day:v.life.day,view:geography(v)})
}
export function endSurvey(v:Village){plans.delete(v)}
export function commitLand(v:Village,id:number){
  if(!v.civic.land.enabled||id<0||id>=count||v.civic.land.plots[id])return
  const view=geography(v)
  if(view.unavailable?.has(id))throw new Error('这处工程暂时缺少可达地块。')
  v.civic.land.plots[id]={...view.lots[id]}
  previews.delete(v)
}
