import {expect,it} from 'vitest'
import {Village} from '../src/village'
import {samples} from '../src/calendar'
import {benefitText,renewalNeed,renewalOffers,renewalProgress,upgrades,upgradeIds} from '../src/renewal'
import {node,route} from '../src/navigation'
import {openings} from '../src/jobs'
import {receiveFodder} from '../src/economy'

function reload(v:Village){
  return Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
}
function settle(v:Village){
  for(let n=0;n<900&&v.work!=='idle';n++)v.step()
  expect(v.work).toBe('idle')
}
function mature(){
  const v=new Village(11,61)
  v.climate=samples[1]
  v.advance(240)
  return v
}

it('requires real completed errands and the last deed, never just elapsed time or a selected name',()=>{
  const almost=new Village(10,61)
  almost.advance(150)
  expect(renewalNeed(almost,'hay').count).toBeGreaterThan(0)
  expect(almost.requestRenewal()).toBe(false)
  const v=new Village(11,61)
  expect(renewalOffers(v)).toEqual([])
  expect(v.requestRenewal('well')).toBe(false)
  v.climate=samples[0]
  v.advance(240)
  expect(renewalNeed(v,'well').count).toBe(0)
  expect(v.requestRenewal('well')).toBe(false)
  expect(v.renewal.used).toBe(0)
  expect(v.renewal.site).toBeNull()
  expect(v.renewal.built).toEqual({})
})

it('ranks a resident’s suggestion, holds it during an incident and rejects a replacement mid-project',()=>{
  const v=mature(),offers=renewalOffers(v)
  expect(offers).toHaveLength(upgradeIds.length)
  for(const [i,o] of offers.entries()){
    expect(v.team.some(w=>w.name===o.proposer)).toBe(true)
    expect(o.reason).toContain(String(o.count))
    expect(o.count).toBeGreaterThanOrEqual(renewalNeed(v,o.id).target)
    if(i)expect(o.score).toBeLessThanOrEqual(offers[i-1].score)
  }
  expect(v.requestRenewal()).toBe(true)
  expect(v.renewal.site?.id).toBe(offers[0].id)
  settle(v)
  expect(v.requestRenewal(offers[1].id)).toBe(false)
  const site=structuredClone(v.renewal.site)
  expect(v.requestRaid(1)).toBe(true)
  expect(v.requestRenewal()).toBe(false)
  expect(v.requestAid()).toBe(true)
  for(let n=0;n<1500&&v.incident;n++)v.step()
  expect(v.incident).toBeNull()
  expect(reload(v).renewal.site).toEqual(site)
  expect(v.renewal.used).toBe(1)
  expect(v.requestRenewal()).toBe(true)
  settle(v)
  expect(v.renewal.site?.stage).toBe(2)
})

it('walks to every stop, charges one timber per project, resumes in transit and delivers benefits',()=>{
  let v=mature()
  const oldPermits=v.permitsUsed
  let used=0
  for(const id of upgradeIds){
    const stand=node(...upgrades[id].stand)
    expect(route(v.woodStore,stand)).not.toBeNull()
    const visits:string[]=[]
    for(let i=0;i<3;i++){
      if(i===1)v.wood=0
      expect(v.requestRenewal(id)).toBe(true)
      expect(v.requestRenewal()).toBe(false)
      expect(v.requestRaid(1)).toBe(false)
      expect(v.requestBuild()).toBe(false)
      expect(v.renewal.used).toBe(++used)
      let last=0,restored=false
      for(let n=0;n<900&&v.work!=='idle';n++){
        const p=renewalProgress(v)!
        if(p.done!==i||p.ratio<last||p.ratio>1||!p.detail)throw Error(JSON.stringify(p))
        last=p.ratio
        const active=v.team.filter(w=>w.job?.key==='construction')
        if(active.length>1)throw Error('Duplicate crew')
        const w=active[0]
        if(w&&!w.path.length&&w.elapsed===w.job!.duration-1){
          const kind=w.job!.kind
          expect(w.pos).toBe(kind==='supply'?v.woodStore:stand)
          visits.push(kind)
          if(kind==='unload')expect(w.cargo).toBe('建材')
          if(kind==='supply')expect(v.wood).toBeGreaterThan(0)
        }
        if(w&&!restored&&(i!==1||w.cargo==='建材'&&w.path.length)){
          if(i===1){
            const invalid=structuredClone(v.snapshot())
            invalid.world.renewal.site!.stage=2
            invalid.world.renewal.used++
            expect(()=>Village.restore(invalid)).toThrow()
          }
          v=reload(v)
          expect(renewalProgress(v)).toEqual(p)
          restored=true
        }
        v.step()
      }
      expect(v.work).toBe('idle')
      expect(restored).toBe(true)
      expect(v.permitsUsed).toBe(oldPermits)
      if(i<2){
        expect(v.renewal.built[id]).toBeUndefined()
        const checkpoint=structuredClone(v.renewal.site)
        v.advance(20)
        expect(v.renewal.site).toEqual(checkpoint)
        expect(renewalProgress(v)).toMatchObject({done:i+1,total:3,ratio:0})
      }
    }
    expect(visits).toEqual(['stake','supply','unload','finish'])
    expect(v.renewal.site).toBeNull()
    expect(v.requestRenewal(id)).toBe(false)
  }
  expect(v.requestRenewal()).toBe(false)
  expect(renewalOffers(v)).toEqual([])
  v.advance(320)
  v=reload(v)
  for(const id of upgradeIds){
    expect(v.renewal.built[id]!.uses).toBeGreaterThan(0)
    expect(benefitText(v,id)).toContain(String(v.renewal.built[id]!.uses))
  }
  // Late effects apply to actual actions only. An unused bundle, a full
  // warehouse and a carrot load must all be accounted for separately.
  const hay=v.renewal.built.hay!,before=hay.uses
  v.trends.straw=1;v.hay=0
  receiveFodder(v,'小麦')
  expect([v.hay,v.trends.straw,hay.uses-before]).toEqual([2,0,2])
  receiveFodder(v,'甘蓝')
  receiveFodder(v,'胡萝卜')
  expect([v.hay,hay.uses-before]).toEqual([6,3])
  v.hay=18
  receiveFodder(v,'面粉')
  expect([v.hay,hay.uses-before]).toEqual([18,3])
  const fisher=v.team.find(w=>w.role==='渔夫')!
  expect(openings(v,{...fisher,cargo:'鲜鱼'})[0].duration).toBe(3)
},15000)

it('loads old villages with an empty ledger and rejects made-up stages or residents',()=>{
  const v=mature()
  const previous=JSON.parse(JSON.stringify(v.snapshot()))
  delete previous.world.renewal
  expect(Village.restore(previous).renewal).toEqual(new Village(11).renewal)
  const data=structuredClone(v.snapshot())
  data.world.renewal.used=1
  expect(()=>Village.restore(data)).toThrow()
  data.world.renewal.used=0
  data.world.renewal.seen.hay.proposer='过客'
  expect(()=>Village.restore(data)).toThrow()
})
