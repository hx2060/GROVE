import {describe,it,expect} from 'vitest'
import {beginLegacy as begin} from '../src/day10'
import {firstTown} from '../src/growth'
import {inheritLand} from '../src/land11'
import {prepareCrew,runShift} from '../src/labor'
import {deposit,supplies} from '../src/inventory'
import {levelOf,offerRefit,refitAt,siteActivity,validIndustry,expandingStorage,refitReport} from '../src/industry11'
import {Roster} from '../src/labor-shift'
import type {Village} from '../src/village'

// A controlled v10 import holds terrain, addresses, supplies and staffing
// constant. Only the four signals from residents and the diary change.
function town(branch:number){
  const v=begin(61,1).v
  v.built=firstTown(11)
  prepareCrew(v);inheritLand(v)
  v.civic.grade='达标';v.frontier.grants=12;v.life.day=12
  v.wood=12;v.flour=6;v.ship.voyages=1
  v.wool=v.marketFish=v.delivered=1
  v.civic.identity.scores=[0,0,0,0];v.civic.identity.scores[branch]=1
  deposit(v,'grain',35);deposit(v,'water',33)
  return v
}
function step(v:Village){
  v.frontier.grants++;v.life.day++;v.civic.orders=[]
  const work=offerRefit(v)!
  const {builders}=runShift(v,[work])
  expect(builders[0]).toBeTruthy()
  work.finish(builders[0]!)
  expect(validIndustry(v)).toBe(true)
  return work
}

describe('v11 旧址改建和产业分化',()=>{
  it('同图同用地按村民产业倾向转入不同方向，三班后生效',()=>{
    const branches=new Set<number>()
    for(let i=0;i<4;i++){
      const v=town(i)
      const land=JSON.stringify(v.civic.land)
      const task=step(v)
      expect(siteActivity(v,task.to)?.stage).toBe(1)
      expect(refitAt(v,task.to)).toBeUndefined()
      const material=step(v)
      expect(material.wood).toBe(2)
      expect(siteActivity(v,task.to)?.stage).toBe(2)
      step(v)
      expect(v.civic.industry.finished).toBe(1)
      expect(v.civic.industry.wood).toBe(2)
      expect(refitReport(v).length).toBeGreaterThan(1)
      expect(JSON.stringify(v.civic.land)).toBe(land)
      const store=refitAt(v,task.to)!
      branches.add(store.branch)
      const key=v.civic.industry.done[task.to].key
      expect(levelOf(v,task.to,key)).toBe(0)
      v.life.day++
      expect(levelOf(v,task.to,key)).toBe(1)
    }
    expect(branches.size).toBe(4)
  })
  it('拒绝无工单施工、同班重复施工和不成功日期的改造',()=>{
    const v=town(0)
    const draft=offerRefit(v)!
    draft.finish(v.team[0].name)
    expect(v.civic.industry.site).toBeNull()
    const started=step(v)
    started.finish(v.civic.industry.site!.worker)
    expect(v.civic.industry.site!.stage).toBe(1)
    expect(offerRefit(v)).toBeUndefined()
    for(const grade of ['休息','失约'] as const){
      v.life.day++;v.civic.grade=grade
      expect(offerRefit(v)).toBeUndefined()
      expect(v.civic.industry.site!.stage).toBe(1)
    }
  })
  it('二级粮窖扩容不会丢失原占用空间，未竣工不计新增仓位',()=>{
    const v=town(0),cap=supplies(v).foodCap
    const job=step(v)
    expect(expandingStorage(v,'granary')).toBe(true)
    step(v);step(v)
    expect(supplies(v).foodCap).toBe(cap)
    v.life.day+=12;v.frontier.grants+=12
    deposit(v,'grain',80)
    expect(supplies(v).food).toBe(cap+12)
    step(v);step(v);step(v)
    expect(refitAt(v,job.to)?.level).toBe(2)
    expect(supplies(v).foodCap).toBe(cap+12)
    v.life.day++
    expect(supplies(v).foodCap).toBe(cap+24)
    expect(v.civic.industry.wood).toBe(5)
  })
  it('不为满矿仓重复派工，救火单不会冒充哨塔巡防',()=>{
    const v=town(2)
    v.frontier.order=[3,3,3,3]
    v.civic.ore=30
    expect(new Roster(v).stations()[3]).toBe(false)
    v.civic.defender=v.team[0].name;v.civic.fire=true
    runShift(v,[])
    expect(v.civic.orders.some(o=>o.task==='西仓灭火')).toBe(true)
    expect(v.civic.labor.patrol).toBe(0)
  })
  it('改造账本拒绝不适用的建筑、无材料支出和越级',()=>{
    const v=town(0),a=step(v)
    step(v);step(v)
    const h=v.civic.industry
    h.wood=0;expect(validIndustry(v)).toBe(false)
    h.wood=2;h.done[a.to].level=2;expect(validIndustry(v)).toBe(false)
    h.done[a.to].level=1;h.done[a.to].key='herb'
    expect(validIndustry(v)).toBe(false)
  })
})
