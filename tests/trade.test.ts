import {expect,it} from 'vitest'
import {Village,position} from '../src/village'
import {berth,boatPosition,cargoTypes,shore,validShipping} from '../src/trade'
import {river} from '../src/world'
import {xy} from '../src/navigation'

const clone=(v:Village)=>Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
it('waits for the fish stall and all three local products',()=>{
  const sim=new Village(7)
  sim.advance(500)
  expect(sim.ship.phase).toBe('waiting')
  expect(sim.ship.voyages).toBe(0)
  expect(sim.requestBuild()).toBe(true)
  for(let i=0;i<1080&&sim.ship.phase==='waiting';i++){
    if(sim.work==='idle'&&!sim.has('market')){
      if(sim.editable&&sim.site?.plot!=='market')expect(sim.revise('market','stall')).toBe(true)
      sim.requestBuild()
    }
    expect(sim.ship.hold).toEqual([])
    sim.step()
  }
  expect(sim.level).toBe(8)
  expect(sim.ship.phase).toBe('approach')
  expect(cargoTypes.every(k=>shore(sim,k)>0)).toBe(true)
})
it('requires physical pickup and uses one berth for the three suppliers',()=>{
  const v=new Village(8)
  let minutes=0
  const actions=new Set<string>()
  for(let step=0;step<3600*4;step++){
    if(!validShipping(v))throw Error('invalid manifest')
    if(v.ship.phase==='leaving'&&v.ship.hold.length!==3)throw Error('incomplete load')
    if(v.ship.phase!=='waiting'){
      const [x,y]=boatPosition(v),{left,right}=river(y)
      if(x<left+13||x>right-13)throw Error('landed outside of the stream')
    }
    const crew=v.team.filter(w=>w.job?.kind==='board')
    if(crew.length>1)throw Error('double booked pier')
    for(const w of crew){
      if(!w.freight||w.job!.target!==berth)throw Error('empty parcel')
      if(!w.path.length){
        actions.add(w.role+' · '+w.freight)
        if(w.pos!==berth)throw Error('loaded from afar')
      }
    }
    const before=v.ship.voyages
    const loaded=v.ship.hold.length
    v.step()
    if(v.ship.hold.length>loaded&&crew.length!==1)throw Error('goods appeared in the boat')
    if(v.ship.voyages>before)minutes=step/240
    if(step/240-minutes>2.5)throw Error('boat did not return')
    const goods=[v.delivered,v.marketFish,v.wool]
    cargoTypes.forEach((kind,index)=>{
      const inTransit=v.team.filter(w=>w.freight===kind).length
      const count=shore(v,kind)+inTransit+Number(v.ship.hold.includes(kind))+v.ship.voyages
      if(count!==goods[index])throw Error('unbalanced cargo')
    })
    const feet=v.team.map(w=>position(w,.5))
    for(const [j,[x,y]] of feet.entries())for(let i=0;i<j;i++){
      if(Math.hypot(feet[i][0]-x,feet[i][1]-y)<10)throw Error('collision')
    }
  }
  expect([...actions]).toEqual(expect.arrayContaining(['牧人 · wool','渔夫 · fish','搬运工 · produce']))
  expect(v.ship.voyages).toBeGreaterThan(30)
  expect(xy(berth)).toEqual([184,208])
},15000)
it.each([60,71,92,119,136,160,190,215])('retains a single manifest during an interruption at step %i',start=>{
  let v=new Village(8)
  for(let i=0;i<start;i++)v.step()
  const manifest=()=>JSON.stringify([v.ship,v.team.map(w=>w.freight)])
  const before=manifest()
  v.requestRaid(4)
  for(let i=0;i<5;i++)v.delayRisk()
  v.advance(10)
  v.requestAid()
  for(let k=0;k<400&&v.incident;k++){
    v.step()
    if(k%30===0)v=clone(v)
  }
  expect(v.incident).toBeNull()
  expect(manifest()).toBe(before)
  v.advance(120)
  expect(v.ship.voyages).toBeGreaterThan(0)
  expect(validShipping(v)).toBe(true)
})
it('loads a pre-shipping snapshot and rejects duplicated freight',()=>{
  const sim=new Village(8)
  const data=JSON.parse(JSON.stringify(sim.snapshot()))
  delete data.world.ship;delete data.world.alarms;delete data.world.effects
  expect(Village.restore(data).ship.phase).toBe('waiting')
  sim.ship={phase:'moored',hold:['fish','fish'],voyages:0,ticks:0}
  expect(()=>clone(sim)).toThrow()
})
