import {describe,expect,it} from 'vitest'
import {begin,rehearse} from '../src/day10'
import {pack,unpack} from '../src/vault'
import {legacyTotals,monument,nextMilestone,patina,recordLegacy,validLegacy} from '../src/legacy13'

describe('岁月记录',()=>{
  it('累计天数只来自完成主约定，休息和失约保留已有装饰，回放与读档不发双份',()=>{
    const r=begin(61,1)
    rehearse(r,59)
    expect(monument(r.v)).toBe(0)
    expect(nextMilestone(r.v).remaining).toBe(1)
    const before=JSON.stringify(r.v.civic.legacy)
    rehearse(r,1,'休息');rehearse(r,1,'失约')
    expect(JSON.stringify(r.v.civic.legacy)).toBe(before)
    rehearse(r,1,'保持')
    expect(r.v.frontier.streak).toBe(1)
    expect(monument(r.v)).toBe(1)
    const raw=pack(r),x=unpack(raw)
    recordLegacy(x.v)
    expect(pack(x)).toBe(raw)
    expect(nextMilestone(x.v).remaining).toBe(60)
  },15000)

  it('同址一个守约日最多累计一次到访，住宅、商铺、庭院按各自经历变化',()=>{
    const r=begin(61,1,1),v=r.v
    let visits=0,quiet=0
    for(let i=0;i<96;i++){
      const old=Object.entries(v.civic.legacy.homes).map(([id,h])=>({id:Number(id),before:h.work}))
      rehearse(r,1)
      for(const {id,before} of old){
        const used=v.civic.orders.some(o=>o.from===id||o.to===id)
        if(used)visits++;else quiet++
        if(v.civic.legacy.homes[id].work!==before+Number(used))throw Error('地址使用量与实际工单不符')
      }
    }
    expect(visits).toBeGreaterThan(0);expect(quiet).toBeGreaterThan(0)
    const homes=Object.keys(v.civic.legacy.homes).map(id=>patina(v,Number(id)))
    expect(new Set(homes.map(h=>h.style)).size).toBeGreaterThan(1)
    expect(new Set(homes.map(h=>h.roof+' '+h.yard)).size).toBeGreaterThan(1)
    const raw=JSON.parse(pack(r)),home=Object.keys(v.civic.legacy.homes)[0]
    raw.snapshot.world.civic.legacy.homes[home].work=4000
    expect(()=>unpack(JSON.stringify(raw))).toThrow()
  },15000)

  it('两年内五座纪念物依次点亮，成熟期原地址仍可继续焕新',()=>{
    let r=begin(61,1)
    const steps=[60,120,240,365,730]
    let previous=0
    for(const [i,t] of steps.entries()){
      const addresses=Object.keys(r.v.civic.legacy.homes).map(Number)
      const old=addresses.map(id=>patina(r.v,id))
      rehearse(r,t-previous)
      expect(monument(r.v)).toBe(i+1)
      expect(validLegacy(r.v)).toBe(true)
      if(t>60)expect(addresses.some((id,k)=>{
        const next=patina(r.v,id)
        return next.roof>old[k].roof||next.yard>old[k].yard
      })).toBe(true)
      expect(legacyTotals(r.v).changes).toBeGreaterThan(0)
      r=unpack(pack(r));previous=t
    }
    expect(nextMilestone(r.v).remaining).toBe(365)
    expect(r.v.civic.legacy.memories.length).toBeLessThanOrEqual(24)
  },35000)
})
