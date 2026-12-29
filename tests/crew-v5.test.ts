import {expect,it} from 'vitest'
import {samples} from '../src/calendar'
import {flourStore,needs,pollinationTicks,rackStop,validCooperation,workBoard} from '../src/cooperation'
import {east,land} from '../src/growth'
import {openings} from '../src/jobs'
import {node,open} from '../src/navigation'
import {adjust,fit,learn} from '../src/traits'
import {validShipping} from '../src/trade'
import {Village,type Job} from '../src/village'

const copy=(v:Village)=>Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
function runTo(v:Village,done:()=>boolean,ticks=1600){
  for(let n=0;n<ticks&&!done();n++)v.step()
  expect(done()).toBe(true)
}
function town(){
  const v=new Village(11,0)
  v.climate=samples[1]
  return v
}

it('uses the same posted demand for different bids and respects urgent work at home',()=>{
  const v=town()
  const farmer=v.team.find(w=>w.role==='农人')!
  const carrier=v.team.find(w=>w.role==='搬运工')!
  const guard=v.team.find(w=>w.role==='护林员')!
  v.wood=6;v.hay=4;v.stock=[];v.pantry.flour=1
  const r=v.rows[0]
  r.waiting=0
  const pickup=(w:typeof farmer)=>openings(v,w).find(j=>j.kind==='collect'&&j.target===flourStore)
  const listed=needs(v).find(n=>n.kind==='collect'&&n.target===flourStore)!
  expect(listed.title).toContain('领粉')
  for(const w of [guard,farmer,carrier])expect(pickup(w)?.key).toBe(listed.key)
  r.stage=5;r.waiting=88
  v.stock=['小麦'];v.wood=1
  for(const w of [guard,farmer,carrier])expect(pickup(w)).toBeUndefined()
  v.wood=6
  guard.traits=['爱林人','晨起人']
  const normal=pickup(guard)!
  guard.traits.push('热心肠')
  expect(pickup(guard)!.priority).toBeGreaterThan(normal.priority)
  expect(pickup(guard)!.reason).toContain('热心肠')
})

it('conserves every sack through the mill, hands, shelf and oven, including reloads',()=>{
  let v=town(),handovers=0,overlapped=false
  for(let n=0;n<2400;n++){
    const bags=v.team.filter(w=>w.cargo==='面粉袋')
    if(bags.length+Number(!!v.coop.rack)>1||!validCooperation(v)||!validShipping(v))
      throw Error('duplicate claim')
    if(v.flour!==v.pantry.flour+bags.length+v.coop.carried||v.coop.carried!==v.coop.batches+Number(!!v.coop.rack))
      throw Error('mill stock and in-flight sacks do not balance')
    if(n%67===0){
      const board=workBoard(v)
      expect(new Set(board.map(j=>j.key)).size).toBe(board.length)
      for(const n of board)if(n.owner)expect(v.team.find(w=>w.name===n.owner)!.job?.key).toBe(n.key)
      v=copy(v)
    }
    if(v.team.some(w=>w.cargo==='面包')&&v.team.some(w=>w.cargo==='面粉袋'||w.job?.kind==='collect'))overlapped=true
    const pre=v.coop.rack,carried=v.coop.carried,batches=v.coop.batches
    const baker=v.team.find(w=>w.job?.kind==='bake')
    v.step()
    if(v.coop.carried>carried)expect(v.team.find(w=>w.name===v.coop.rack)!.pos).toBe(rackStop('lake'))
    if(v.coop.batches>batches){
      expect(pre).not.toBe('')
      expect(baker?.pos).toBe(node(...land.lake.stand))
      if(pre!==baker!.name)handovers++
    }
  }
  expect(handovers).toBeGreaterThan(0)
  expect(v.coop.handovers).toBe(handovers)
  expect(v.coop.history.length).toBeLessThanOrEqual(6)
  expect(overlapped).toBe(true)
  expect(v.pantry.baked).toBeGreaterThan(0)
  expect(v.ship.voyages).toBeGreaterThan(0)
},10000)

it.each(['hands','oven'])('interrupts and resumes a transfer at the %s without losing the reserved sack',stage=>{
  let v=town()
  runTo(v,()=>stage==='hands'?v.team.some(w=>w.cargo==='面粉袋'&&w.path.length>8):
    v.team.some(w=>w.job?.kind==='bake'&&w.elapsed>0))
  const manifest=()=>[v.pantry.flour,v.flour,v.coop,v.team.map(w=>w.cargo)]
  const before=JSON.stringify(manifest())
  expect(v.requestRaid(4)).toBe(true)
  v.advance(10);v.delayRisk();v.requestAid()
  v=copy(v)
  runTo(v,()=>!v.incident)
  expect(JSON.stringify(manifest())).toBe(before)
  expect(validCooperation(v)).toBe(true)
  v=copy(v)
  runTo(v,()=>v.coop.batches===1)
  expect(v.coop.carried).toBe(1)
  expect(v.coop.rack).toBe('')
})

it('accepts a v3 baker already walking to the oven and never charges the mill twice',()=>{
  const v=town()
  runTo(v,()=>v.team.some(w=>w.job?.kind==='bake'&&w.elapsed>0))
  const data=JSON.parse(JSON.stringify(v.snapshot()))
  const baker=data.residents.find((w:{job:Job|null})=>w.job?.kind==='bake')
  baker.cargo='面粉袋';baker.order=east.indexOf('lake')
  delete data.world.coop;delete data.world.trends
  for(const w of data.residents)delete w.practice
  const legacy=Village.restore(data)
  runTo(legacy,()=>legacy.coop.batches===1)
  expect(legacy.coop.carried).toBe(1)
  expect(legacy.coop.handovers).toBe(0)
  expect(legacy.flour).toBe(legacy.pantry.flour+1)
})

it('rejects duplicated sacks or invalid experience on import',()=>{
  const v=town()
  runTo(v,()=>v.team.some(w=>w.cargo==='面粉袋'))
  v.coop.carried++;v.coop.rack=v.team[0].name
  expect(()=>copy(v)).toThrow()
  v.coop.carried--;v.coop.rack=''
  v.team[0].practice={工艺:-1}
  expect(()=>copy(v)).toThrow()
})

it('trains the task actually done and applies it to bids and work duration',()=>{
  const v=town()
  const w=v.team.find(w=>w.role==='园丁')!
  const make=():Job=>({kind:'bake',target:node(...land.lake.stand),id:2,key:'shop2',
    left:false,title:'烘焙',duration:18,priority:100})
  const first=make(),experienced=make(),before=fit(w,'bake')
  adjust(v,w,first)
  for(let i=0;i<100;i++)learn(w,'water')
  expect(fit(w,'bake')).toBe(before)
  for(let i=0;i<100;i++)learn(w,'bake')
  adjust(v,w,experienced)
  expect(fit(w,'bake')).toBeGreaterThan(before)
  expect(experienced.duration).toBeLessThan(first.duration)
  expect(copy(v).team.find(t=>t.name===w.name)!.practice).toEqual(w.practice)
})

it('applies the same location-specific pollination value as the planner and leaves shelf access free',()=>{
  expect(pollinationTicks('lake','ridge')).toBeLessThan(pollinationTicks('lake','clearing'))
  expect(pollinationTicks('clearing','ridge')).toBeLessThan(pollinationTicks('clearing'))
  for(const site of ['lake','clearing'] as const)expect(open(rackStop(site))).toBe(true)
  const v=town()
  runTo(v,()=>v.readyAt[0]!==0)
  expect(v.readyAt[0]-v.clock).toBe(pollinationTicks('clearing','ridge'))
})
