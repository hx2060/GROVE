import {geography,orientation} from './land11'
import {dist,postStart,stage} from './frontier'
import {corridor} from './corridors'
import type {Village} from './village'
import type {ValleyKind,Craft} from './facilities'
import {edgeSites,localScore} from './land12'
import {hashSeed} from './rng'
import {plannedLength,walkLength} from './paths10'
import {neighbors,flourTrip} from './affinity10'

import {address,bank,cardinal,town,connect,fits,wardFits,roadLength,type Parcel} from './parcel-links'
export {front,extensionPaths,type Parcel} from './parcel-links'

export function nextParcel(v:Village,kind:ValleyKind|Craft):Parcel|undefined{
  const g=geography(v),lots=v.expansion.lots
  const occupied=town(g,lots),seen=new Set<string>()
  let best:Parcel|undefined,winner=-Infinity
  const last=lots.at(-1)
  const fit=v.civic?.active?neighbors(v):undefined
  const flour=fit&&kind==='mill'?flourTrip(v,(a,b)=>walkLength(v,a,b)):undefined
  const freight=fit&&(kind==='market'||kind==='granary')?
    g.gates.flatMap((_,i)=>stage(v,i)===4?[i]:[]):[]
  if(v.civic?.free?.active){
    const queue=edgeSites(g).map(site=>({
      p:site.street!,
      score:localScore(site,kind)+hashSeed(v.seed+'/'+v.civic.identity.people+'/'+kind+'/'+address(site.p))%26
    })).sort((a,b)=>b.score-a.score)
    // Use physical travel time for the finalists, including the walk from
    // the camp when the entire settlement is a single tent.
    for(const {p,score} of queue){
      const length=(id:number)=>plannedLength(v,p,id)
      const travel=length(-1)
      if(!Number.isFinite(travel))continue
      const bonus=fit?fit(kind,length).score:0
      const shorter=flour?Math.max(0,flour.distance-length(flour.to))*.25:0
      const access=freight.length?-Math.min(...freight.map(i=>length(postStart+i)-corridor(g,i).length))*.065:0
      const value=score+access+shorter+bonus*1.35-travel*.065
      if(value>winner){winner=value;best=p}
      if(!flour&&score+38<winner)break
    }
    return best
  }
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
    const length=(id:number)=>plannedLength(v,p,id)
    const travel=fit?length(-1):dist(g.center,p)
    if(!Number.isFinite(travel))continue
    const bonus=fit?fit(kind,length).score:0
    const shorter=flour?Math.max(0,flour.distance-length(flour.to))*.25:0
    // Subtract the remote leg. A station's cargo reaches the new store
    // from the gate, not from an imaginary straight path through fields.
    const access=kind==='cistern'?-Math.min(240,-g.shore(p.x,p.y))*.12:
      freight.length?-Math.min(...freight.map(i=>length(postStart+i)-corridor(g,i).length))*.09:
      kind==='market'||kind==='granary'?-Math.min(...g.gates.map(d=>dist(d,p)))*.09:0
    const character=v.civic?.land?.enabled?Math.tanh(orientation(v,p)*.36)*31-local*24:0
    const score=character+friends*44+close+access+shorter+bonus*2-local*9-travel*(fit ? .09 : .20)-roadLength(road)*.08+
      hashSeed(v.seed+'/'+kind+'/'+key)%11
    if(score>winner){winner=score;best=p}
  }
  return best
}
export function validParcel(v:Village,index:number){
  const g=geography(v),lots=v.expansion.lots,p=lots[index]
  if(!p||![p.col,p.row,p.x,p.y].every(Number.isSafeInteger))return false
  const expected=g.parcel(p.col,p.row)
  if(p.x!==expected.x||p.y!==expected.y)return false
  const occupied=town(g,lots.slice(0,index))
  if(v.civic?.free?.active){
    if(p.col===2&&p.row===0||!v.connected&&bank(p.col))return false
    if(p.via!==undefined&&(typeof p.via!=='string'||!occupied.has(p.via)))return false
    return !occupied.has(address(p))&&(fits(g,p)||wardFits(g,p))&&!!connect(g,p,occupied)
  }
  return !occupied.has(address(p))&&fits(g,p)&&!!connect(g,p,occupied)
}

// v9 knew different courtyards. Relocate only parcels whose address collides,
// encroaches on the protected woods or can no longer reach an earlier road.
// During migration only seed + expansion exist, not a restored Village yet.
export function remapLegacyParcels(v:Village){
  const lots:typeof v.expansion.lots=[]
  const draft={seed:v.seed,expansion:{lots}} as Village
  for(const [index,lot] of v.expansion.lots.entries()){
    lots.push(lot)
    if(validParcel(draft,index))continue
    lots.pop()
    const parcel=nextParcel(draft,lot.kind)
    if(!parcel)throw new Error('旧村庄的第 '+(index+1)+' 处拓街无法接入新街道')
    lots.push({...lot,...parcel})
  }
  v.expansion.lots=lots
}
