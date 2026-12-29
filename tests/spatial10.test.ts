import {expect,it} from 'vitest'
import {flourTrip,neighbors,pollen,pollinationBonus} from '../src/affinity10'
import {observeExpansion,expansionProposal} from '../src/expansion'
import {landing,nextStation,onHomeBank,postStart,region,settlements,valleyStart} from '../src/frontier'
import {proposed,firstTown} from '../src/growth'
import {nextParcel,remapLegacyParcels,validParcel} from '../src/land-planner'
import {walkLength,plannedLength} from '../src/paths10'
import {proposals} from '../src/planner'
import {streets} from '../src/streets'
import {grantValley,valleyOffers} from '../src/valley'
import {Village} from '../src/village'

function village(seed:number,level=0){
  const v=new Village(level,seed)
  v.civic.active=true
  return v
}
function fullTown(seed:number){
  const v=new Village(11,seed)
  for(let i=0;i<48;i++)grantValley(v)
  v.civic.active=true
  return v
}

it('changes the footprint, courtyards and uses across seeds while retaining the waterfront',()=>{
  const silhouettes=new Set(),assignments=new Set()
  for(let seed=1;seed<=128;seed++){
    const g=region(seed)
    const places=g.lots.map(l=>l.col+','+l.row)
    assignments.add(places.join('|'))
    silhouettes.add(places.sort().join('|'))
    expect(new Set(places)).toHaveLength(23)
    expect(g.groves.some(p=>places.includes(p.col+','+p.row))).toBe(false)
    expect(g.lots[3]).toMatchObject({col:2,row:0})
    expect(g.lots[7]).toMatchObject({col:1,row:0})
    expect(g.lots[6].col).toBe(2)
    expect(Math.abs(g.lots[6].row)).toBe(1)
    expect(g.lots[1].col).toBe(1)
    expect(g.lots.slice(8,11).every(p=>onHomeBank(g,p))).toBe(true)
  }
  expect(silhouettes.size).toBeGreaterThan(64)
  expect(assignments.size).toBe(128)
})

it('can reach every offered doorstep before building, never the far bank without a bridge',()=>{
  for(const seed of [1,4,61,78,122,1095]){
    const v=village(seed),g=region(seed)
    expect(proposals(v).map(p=>p.design).sort()).toEqual(['granary','lodge','wheat'])
    for(const [id,p] of g.lots.entries()){
      expect(Number.isFinite(walkLength(v,id,-1))).toBe(id===3||onHomeBank(g,p))
    }
    expect(valleyOffers(v).every(p=>onHomeBank(g,g.lots[valleyStart+p.plot]))).toBe(true)
    const far=g.gates.findIndex(p=>!onHomeBank(g,p))
    v.frontier.order=g.gates.flatMap((_,i)=>i===far?[]:[i,i,i,i])
    v.frontier.target=far
    expect(nextStation(v)).toBe(-1)
    expect(walkLength(v,postStart+far,-1)).toBe(Infinity)
    v.site=proposed(firstTown(4)[3])
    v.site.stage=3
    const list=settlements(v)
    expect(list.find(l=>l.id===3)).toMatchObject(landing(g))
    expect(streets(g,v,list).quay).toBeUndefined()
    const town=village(seed,4)
    town.frontier.order=v.frontier.order.slice()
    expect(nextStation(town)).toBe(far)
    expect(streets(g,town,settlements(town)).quay).toBeDefined()
    expect(Number.isFinite(walkLength(town,postStart+far,-1))).toBe(true)
    for(let id=0;id<postStart;id++)expect(Number.isFinite(walkLength(town,id,-1))).toBe(true)
  }
})

it('scores both directions of a supply pair by road distance and shares the actual pollination radius',()=>{
  const v=village(61,11)
  expect(pollinationBonus(v)).toBe(pollen(v,'clearing','ridge'))
  const lot={stage:4,variant:0,worker:'',reason:'',at:0,tier:0,turn:0,plot:0,kind:'clinic' as const}
  v.valley.lots.push(lot)
  const fit=neighbors(v)
  const fromClinic=fit('clinic',id=>id===0?140:Infinity)
  const fromLodge=fit('lodge',id=>id===valleyStart?140:Infinity)
  expect(fromClinic.score).toBeGreaterThan(0)
  expect(fromClinic.score).toBe(fromLodge.score)
  expect(fit('clinic',()=>620).score).toBe(0)
})

it('prefers staffing, reserves new homes only when full and does not mutate a deferred bid',()=>{
  const v=fullTown(61),labor=v.civic.labor
  v.civic.shortage=4
  labor.beds=Object.keys(v.life.people).length+1
  expect(observeExpansion(v)).toEqual([])
  labor.beds--
  const now=observeExpansion(v)
  expect(now).toEqual(['housing'])
  v.expansion.recent=[now,[]]
  expect(expansionProposal(v,now)).toBeUndefined()
  v.expansion.recent.push(now)
  const before=JSON.stringify(v.expansion)
  const offer=expansionProposal(v,now)!
  expect(offer).toMatchObject({kind:'lodge',signal:'housing',phase:1,hits:3})
  expect(expansionProposal(v,now)).toEqual(offer)
  expect(JSON.stringify(v.expansion)).toBe(before)
  const d=plannedLength(v,offer,-1)
  expect(Number.isFinite(d)).toBe(true)
  v.expansion.lots.push(offer)
  expect(walkLength(v,27,-1)).toBe(d)
})

it('adds a patrol post on a busy trade network only if there is none yet',()=>{
  const v=fullTown(61)
  for(const lot of v.valley.lots)if(lot.kind==='guard')lot.kind='lodge'
  v.districts[0].trips=v.team.length-1
  expect(observeExpansion(v)).not.toContain('depotWatch')
  v.districts[1].trips=1
  expect(observeExpansion(v)).toContain('depotWatch')
  v.valley.lots.find(l=>l.plot===0)!.kind='guard'
  expect(observeExpansion(v)).not.toContain('depotWatch')
})

it('moves milling closer only when an operating bakery has a long supply route',()=>{
  const v=fullTown(78)
  v.life.stock.grain=50
  v.life.stock.water=40
  expect(observeExpansion(v)).not.toContain('flourRoad')
  v.coop.batches=3
  const now=observeExpansion(v)
  expect(now).toContain('flourRoad')
  const before=flourTrip(v,(a,b)=>walkLength(v,a,b))!
  v.expansion.recent=[now,now]
  const offer=expansionProposal(v,now)!
  expect(offer.kind).toBe('mill')
  expect(plannedLength(v,offer,before.to)).toBeLessThanOrEqual(before.distance-80)
  v.expansion.lots.push({...offer,phase:4})
  expect(walkLength(v,27,before.to)).toBeLessThanOrEqual(before.distance-80)
})

it('measures reserves against residents and in-transit goods, never market count',()=>{
  const v=fullTown(61)
  v.life.stock.grain=50
  v.life.stock.water=40
  const now=observeExpansion(v)
  expect(now).toContain('foodReserve')
  v.expansion.recent=[now,now]
  v.expansion.lots.push({...expansionProposal(v,now)!,phase:4})
  expect(observeExpansion(v)).not.toContain('foodReserve')
  const market=nextParcel(v,'market')!
  v.expansion.lots.push({...market,kind:'market',hits:3,phase:4,signal:'market',reason:'测试',start:68,turn:71})
  expect(observeExpansion(v)).not.toContain('foodReserve')
  v.districts[0].cargo=2
  expect(observeExpansion(v)).toContain('foodReserve')
})

it('keeps valid addresses and remaps a legacy collision without changing the site history',()=>{
  const v=fullTown(78),first=nextParcel(v,'granary')!
  const trade={kind:'granary' as const,signal:'granary' as const,hits:3,reason:'旧村庄记录'}
  v.expansion.lots.push({...first,...trade,phase:4,start:57,turn:60})
  const g=region(78)
  v.expansion.lots.push({...g.lots[0],...trade,phase:2,start:65,turn:66})
  expect(validParcel(v,1)).toBe(false)
  remapLegacyParcels(v)
  expect(v.expansion.lots[0]).toMatchObject(first)
  expect(v.expansion.lots[1]).toMatchObject({...trade,phase:2,start:65,turn:66})
  expect(validParcel(v,1)).toBe(true)
  expect(Number.isFinite(walkLength(v,28,-1))).toBe(true)
})
