import type {Village} from './village'
import type {Region} from './frontier'
import {plots} from './growth'
import {lotKind} from './facilities'
import {address,bank,cardinal,connect,fits,roadLength,town,wardFits,type Parcel} from './parcel-links'
import {influences} from './identity11'
import {hashSeed} from './rng'

type Option={p:Parcel,base:number,street?:Parcel,nearby:string[],water:number}
const surveys=new WeakMap<Region,Option[]>()
const riverside=(p:Parcel)=>p.col===1||p.col===2
const crossing=(p:Parcel)=>p.col===2&&p.row===0
const fields=['garden','carrot','wheat','pen','orchard','apiary','cistern']
const makers=['mill','bakery','forge','granary']
const merchants=['stall','market','wharf','bridge','guard']

// Score the physical edge once. Any number of trades may bid on a single
// corner. Only a worker's first visit makes it unavailable to the next shift.
function inspect(v:Village,g:Region){
  const [farm,craft,trade,home]=influences(v),fixed=v.civic.land.plots
  const occupied=town(g,v.expansion.lots)
  const kinds=new Map<string,string>()
  for(const l of v.built){
    const p=fixed[plots.indexOf(l.plot)]
    if(p)kinds.set(address(p),l.design)
  }
  for(const l of v.valley.lots){
    const p=fixed[plots.length+l.plot]
    if(p)kinds.set(address(p),l.kind)
  }
  for(const l of v.expansion.lots)kinds.set(address(l),lotKind(l))
  const rim=new Map<string,Parcel>()
  const offer=(col:number,row:number)=>{
    const key=col+','+row
    if(occupied.has(key)||rim.has(key)||!v.connected&&bank(col))return
    const p=g.parcel(col,row)
    if(!crossing(p)&&(fits(g,p)||wardFits(g,p)))rim.set(key,p)
  }
  for(const q of occupied.values())for(const [dx,dy] of cardinal)offer(q.col+dx,q.row+dy)
  // The stream can support both a public well and a quay. Protect only
  // the minimum frontage still needed; either can pick either end first.
  for(const col of [1,2])for(let row=-2;row<=2;row++)offer(col,row)
  const water=[...rim.values()].filter(p=>riverside(p)&&wardFits(g,p))
  const needWell=!fixed[1],needQuay=!fixed[6]
  function available(p:Parcel,id:number){
    if(!riverside(p))return id!==1&&id!==6
    if(id===1&&p.col!==1||id===6&&!p.row)return false
    const free=water.filter(w=>address(w)!==address(p))
    const well=needWell&&id!==1,quay=needQuay&&id!==6
    if(well&&!free.some(w=>w.col===1))return false
    if(quay&&!free.some(w=>w.row!==0))return false
    return !(well&&quay&&free.length<2)
  }
  const options:Option[]=[]
  for(const p of rim.values()){
    const nearby:string[]=[]
    let adjacent=0
    for(const [dx,dy] of cardinal){
      const key=(p.col+dx)+','+(p.row+dy)
      if(!occupied.has(key)||bank(p.col)!==bank(p.col+dx))continue
      adjacent++
      nearby.push(kinds.get(key)??'hub')
    }
    const depth=Math.hypot(p.col,p.row)
    const bankDistance=Math.abs(p.col-1.5)
    const green=g.groves.some(q=>Math.abs(p.col-q.col)+Math.abs(p.row-q.row)===1)
    const north=p.row*(v.seed%2?1:-1)
    const shape=farm*(north*9-bankDistance*9)+craft*(-p.col*11-north*3)+
      trade*(p.col*12-Math.abs(north)*10)+home*(-north*11+(green?22:0))
    const base=adjacent*32+shape-depth*20-Math.max(0,depth-3.2)*24-(p.col===1&&!p.row&&!v.connected?12:0)
    const path=adjacent?connect(g,p,occupied):undefined
    const end=path?.at(-1)
    const anchor=end&&[...occupied.values()].find(q=>q.x===end.x&&g.lane(q.row,q.x)===end.y)
    const street=anchor?{...p,via:address(anchor)}:undefined
    options.push({p,street,base:base-(path?roadLength(path)*.045:0),nearby,water:-g.shore(p.x,p.y)})
  }
  surveys.set(g,options.filter(o=>o.street&&available(o.p,-1)))
  return {options,available}
}

export function edgeSites(g:Region){
  return surveys.get(g)??[]
}
export function localScore(o:Option,kind:string){
  const field=fields.includes(kind),maker=makers.includes(kind),shop=merchants.includes(kind)
  let score=o.base
  if(field)score+=Math.max(0,160-o.water)*.13
  if(shop)score+=o.p.row===0?13:0
  for(const k of o.nearby){
    if(k===kind)score-=26
    else if(field&&fields.includes(k)||maker&&makers.includes(k)||shop&&merchants.includes(k))score+=9
    if((kind==='apiary'&&k==='orchard')||(kind==='orchard'&&k==='apiary'))score+=28
    if((kind==='pen'&&k==='carrot')||(kind==='mill'&&k==='wheat'))score+=24
  }
  return score
}

// This view contains real addresses plus competing proposals. The legacy
// valley identifiers remain resolvable for old saves but never reserve land.
export function freeGeography(v:Village,terrain:Region):Region{
  const fixed=v.civic.land.plots
  const deeds=fixed.filter((p):p is Parcel=>!!p)
  const lots=terrain.lots.map((p,i)=>fixed[i]??p)
  // Legacy identifiers without an inherited project must not be routable.
  const unavailable=new Set<number>()
  for(let i=plots.length;i<fixed.length;i++)if(!fixed[i])unavailable.add(i)
  if(!v.connected)unavailable.add(4)
  const g:Region={...terrain,terrain,deeds,lots,unavailable}
  const {options,available}=inspect(v,g)
  const profile=['lodge','wheat','garden','bridge','pen','mill','wharf','stall','orchard','apiary','forge']
  const history=[v.seed,v.civic.identity.people,v.frontier.grants,v.civic.points].join('/')
  for(const [id,kind] of profile.entries()){
    if(fixed[id]||id===3||id===4&&!v.connected)continue
    let winner:Parcel|undefined,best=-Infinity
    for(const o of options){
      const p=o.p
      if(!wardFits(terrain,p)||!available(p,id)||id===4&&!bank(p.col))continue
      if(!o.nearby.length&&id!==1&&id!==6)continue
      const score=localScore(o,kind)+hashSeed(history+'/'+id+'/'+address(p))%32
      if(score>best){best=score;winner=p}
    }
    if(winner)lots[id]=winner
    else unavailable.add(id)
  }
  return g
}