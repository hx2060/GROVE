import {describe,it,expect} from 'vitest'
import {begin12 as begin,beginLegacy,builtCount,rehearse,resolveDay} from '../src/day10'
import {progressUnits} from '../src/build12'
import {listen,proposals} from '../src/council12'
import {isPost,settlements} from '../src/frontier'
import {pack,unpack} from '../src/vault'
import {shore} from '../src/trade'

describe('自主建村 · 目标与日常结算',()=>{
  it('同图不同居民从第一项工程分化，无须填满旧地址',()=>{
    const groups=[0,1,2].map(i=>begin(61,1,i))
    for(const r of groups){
      expect(r.v.civic.free.active).toBe(true)
      expect(builtCount(r.v)).toBe(0)
      const raw=pack(r)
      expect(listen(r.v).length).toBeGreaterThan(2)
      expect(proposals(r.v).every(p=>p.days===0)).toBe(true)
      expect(pack(r)).toBe(raw)
      rehearse(r,30)
      expect(r.v.built.length).toBeLessThan(11)
      expect(r.v.valley.days).toBe(0)
      expect(r.v.expansion.lots.length).toBeGreaterThan(0)
      expect(r.v.civic.free.starts.every(s=>s.reason&&s.who&&s.grant)).toBe(true)
    }
    expect(new Set(groups.map(r=>r.v.civic.free.starts.at(-1)?.name)).size).toBe(3)
    const other=begin(61,1,0)
    rehearse(other,30,'保持')
    expect(other.v.civic.free.starts.at(-1)?.name).not.toBe(groups[0].v.civic.free.starts.at(-1)?.name)
  })
  it('休息和失约仍需生活，但不能动工、重复领奖或消耗结余',()=>{
    const r=begin(61,1,1)
    rehearse(r,8,'优秀')
    const units=progressUnits(r.v),funds=r.v.civic.pending[0],last=r.v.frontier.grants
    rehearse(r,1,'休息')
    rehearse(r,1,'失约')
    expect(resolveDay(r,'优秀',10)).toBe(false)
    expect(r.v.life.day).toBe(10)
    expect(r.v.frontier.grants).toBe(last)
    expect(progressUnits(r.v)).toBe(units)
    expect(r.v.civic.pending[0]).toBe(funds)
    expect(r.v.civic.free.spent).toBe(units)
    expect(pack(unpack(pack(r)))).toBe(pack(r))
  })
  it('偏好可从开局传到下一班，不能凭空多领施工机会',()=>{
    const r=begin(61,1)
    r.v.civic.free.wish='orchard'
    const copy=unpack(pack(r))
    rehearse(copy,1)
    expect(copy.v.expansion.lots[0]?.signal).toBe('orchard')
    expect(proposals(copy.v).some(p=>p.key==='orchard')).toBe(false)
    expect(copy.v.civic.free.wish).toBe('')
    expect(progressUnits(copy.v)).toBe(1)
    const raw=JSON.parse(pack(copy))
    raw.snapshot.world.civic.free.spent++
    expect(()=>unpack(JSON.stringify(raw))).toThrow()
  })
  it('商船可在无羊圈时出发，货物按实际装载分别扣账',()=>{
    const r=begin(61,1),v=r.v
    for(let i=0;i<90&&!v.ship.voyages;i++)rehearse(r,1)
    expect(v.ship.voyages).toBeGreaterThan(0)
    expect(v.has('meadow')).toBe(false)
    expect(v.civic.free.shipments.shipped).toEqual({produce:1,fish:1,wool:0})
    expect(shore(v,'wool')).toBe(0)
    const data=JSON.parse(pack(r))
    data.snapshot.world.civic.free.shipments.shipped.wool=1
    expect(()=>unpack(JSON.stringify(data))).toThrow()
  })
  it('存取后连续演化一致，仓池不再主导后期新增地址',()=>{
    const r=begin(61,1,1)
    rehearse(r,57)
    const resumed=unpack(pack(r))
    for(const village of [r,resumed])rehearse(village,113)
    expect(pack(resumed)).toBe(pack(r))
    const {v}=r
    const late=new Set(v.civic.free.starts.filter(p=>p.day>60).map(p=>p.id))
    const actual=settlements(v).filter(p=>late.has(p.id)&&!isPost(p.id))
    expect(actual.length).toBeGreaterThan(2)
    expect(actual.filter(p=>['granary','cistern'].includes(p.kind)).length).toBeLessThan(actual.length/2)
    expect(v.civic.free.shipments.batches.some(x=>x>0)).toBe(true)
  },15000)
  it('旧档在原工地接班，迁入前已消耗的工程和航运分别建账',()=>{
    const old=beginLegacy(61,1)
    rehearse(old,36)
    const data=JSON.parse(pack(old))
    delete data.snapshot.world.civic.free
    delete data.snapshot.world.civic.routes
    delete data.snapshot.world.civic.legacy
    data.version=11;data.mapVersion=2
    const r=unpack(JSON.stringify(data)),{v}=r
    expect(v.civic.free.active).toBe(true)
    expect(settlements(v)).toEqual(settlements(old.v))
    expect(v.civic.free.shipments.seen[0]).toBe(v.ship.voyages)
    expect(v.civic.free.from).toBe(progressUnits(v))
    rehearse(r,20)
    expect(v.civic.free.spent).toBeGreaterThan(0)
    expect(pack(unpack(pack(r)))).toBe(pack(r))
  })
})
