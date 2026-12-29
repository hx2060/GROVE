import {expect,it} from 'vitest'
import {Rewards,samples} from '../src/calendar'
import {Journal,resumeEarned} from '../src/journal'
import {renewalOffers,seats} from '../src/renewal'
import {decode} from '../src/save'
import {Village} from '../src/village'

function ready(){
  const sim=new Village(11,0),book=new Journal(),rewards=new Rewards()
  sim.climate=samples[1]
  rewards.days=55
  book.roll(20);book.plan('读书',true)
  return {sim,book,rewards}
}
function data({sim,book,rewards}:ReturnType<typeof ready>){
  return JSON.parse(JSON.stringify({level:sim.level,pending:sim.work!=='idle',snapshot:sim.snapshot(),book,rewards}))
}
function waitForWork(v:Village){
  for(let n=0;n<1200&&(v.work!=='idle'||v.incident);n++)v.step()
  expect(v.work).toBe('idle')
  expect(v.incident).toBeNull()
}

it('keeps a mature v5 archive and its keepsakes untouched until a new date is claimed',()=>{
  const raw=data(ready())
  delete raw.snapshot.world.renewal
  delete raw.rewards.renewals
  raw.rewards.days=371
  const {sim,rewards,book}=decode(JSON.stringify(raw),0,true)
  sim.advance(270)
  expect(renewalOffers(sim)).toHaveLength(4)
  expect(resumeEarned(sim,rewards)).toBe(false)
  expect(book.settle('完成',20,rewards,sim)).toBe(true)
  expect(book.settle('完成',20,rewards,sim)).toBe(false)
  waitForWork(sim)
  expect(rewards.days).toBe(372)
  expect(sim.permitsUsed).toBe(55)
  expect(sim.renewal.used).toBe(1)
  expect(resumeEarned(sim,rewards)).toBe(false)
  expect(sim.renewal.site?.stage).toBe(1)
})

it('holds an earned step for a genuine proposal and never charges an extra, skipped or rest day',()=>{
  const {sim,book,rewards}=ready()
  book.add('散步');book.bloom(0)
  book.settle('休息',20,rewards,sim)
  expect(rewards.renewals).toBe(0)
  book.roll(71)
  expect(book.settle('完成',71,rewards,sim)).toBe(true)
  expect(sim.work).toBe('idle')
  expect(rewards.renewals).toBe(1)
  sim.advance(130)
  expect(resumeEarned(sim,rewards)).toBe(true)
  waitForWork(sim)
  expect(sim.renewal.used).toBe(1)
  expect(resumeEarned(sim,rewards)).toBe(false)
})

it('persists a preferred site, finishes a rescue first and restores the same shipment in transit',()=>{
  let state=ready()
  state.sim.advance(270)
  state.rewards.preference='hay'
  state=decode(JSON.stringify(data(state)),0,true)
  const {sim,book,rewards}=state
  expect(rewards.preference).toBe('hay')
  expect(book.settle('失约',21,rewards,sim)).toBe(true)
  expect(book.settle('完成',21,rewards,sim)).toBe(true)
  expect(sim.incident?.responding).toBe(true)
  expect(sim.renewal.used).toBe(0)
  waitForWork(sim)
  expect(resumeEarned(sim,rewards)).toBe(true)
  expect(sim.renewal.site?.id).toBe('hay')
  expect(rewards.preference).toBeUndefined()
  waitForWork(sim)
  book.roll(22);book.settle('完成',22,rewards,sim)
  for(let i=0;i<800&&!sim.team.some(w=>w.cargo==='建材');i++)sim.step()
  expect(sim.team.some(w=>w.cargo==='建材')).toBe(true)
  const saved=data(state)
  const restored=decode(JSON.stringify(saved),0,true)
  waitForWork(restored.sim)
  expect(restored.sim.renewal.site?.stage).toBe(2)
  expect(resumeEarned(restored.sim,restored.rewards)).toBe(false)
  saved.rewards.renewals=0
  expect(()=>decode(JSON.stringify(saved),0,true)).toThrow()
})

it('gives the longer meal boost only to residents who reached a bench',()=>{
  const {sim}=ready()
  sim.advance(270)
  for(let i=0;i<3;i++){
    expect(sim.requestRenewal('table')).toBe(true)
    waitForWork(sim)
  }
  let seated=0,local=0
  for(let i=0;i<1600;i++){
    const prev=sim.team.map(w=>w.fed)
    sim.step()
    sim.team.forEach((w,k)=>{
      if(w.fed<=prev[k])return
      // Accepting a task on the very same tick immediately uses the first boost.
      const ration=w.fed+Number(!!w.job?.bonus?.includes('饱餐'))
      if(ration===8){expect(seats.includes(w.pos)).toBe(true);seated++}
      else{expect(ration).toBe(5);local++}
    })
  }
  expect(seated).toBeGreaterThan(0)
  expect(local).toBeGreaterThan(0)
  expect(sim.renewal.built.table!.uses).toBe(seated)
})
