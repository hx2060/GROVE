import {describe,expect,it} from 'vitest'
import {begin,begin12,rehearse} from '../src/day10'
import {pack,revisionChannel,unpack,writeSlot} from '../src/vault'
import {legacyTotals,monument} from '../src/legacy13'
import {settlements} from '../src/frontier'

function archive(days:number){
  const original=begin12(61,1)
  rehearse(original,days)
  const file=JSON.parse(pack(original))
  file.version=12
  delete file.snapshot.world.civic.routes
  delete file.snapshot.world.civic.legacy
  return {original,raw:JSON.stringify(file)}
}

describe('v1.3 · 商路与纪念物存档',()=>{
  it('地图版本不变，存档格式和本机写入渠道独立',async()=>{
    const current=pack(begin(61,1))
    expect(JSON.parse(current)).toMatchObject({format:'GROVE',version:13,mapVersion:3})
    expect(revisionChannel).toBe('grove-v13-revision')
    const {raw}=archive(0)
    expect(()=>unpack(raw)).not.toThrow()
    await expect(writeSlot(0,raw)).rejects.toThrow(/版本/)
    await expect(writeSlot(0,pack(begin12(61,1)))).rejects.toThrow(/发展记录/)
  })
  it('v12 的居民、住房、工单、工程和在途货物按原账迁入，旧货流不追补交易',()=>{
    const {original,raw}=archive(145)
    const restored=unpack(raw),{v}=restored,old=original.v
    expect(v.civic.free).toEqual(old.civic.free)
    expect(v.civic.pending).toEqual(old.civic.pending)
    expect(v.civic.orders).toEqual(old.civic.orders)
    expect(v.civic.labor).toEqual(old.civic.labor)
    expect(v.team).toEqual(old.team)
    expect(v.team.every(p=>v.residents.includes(p))).toBe(true)
    expect(settlements(v)).toEqual(settlements(old))
    expect(v.districts).toEqual(old.districts)
    expect(v.ship).toEqual(old.ship)
    expect(v.civic.routes.seen).toEqual([...v.districts.map(d=>d.trips),v.ship.voyages])
    expect(v.civic.routes.base).toEqual(v.civic.routes.seen)
    expect(v.civic.routes.deals.every(n=>n===0)).toBe(true)
    expect(v.civic.legacy.since).toBe(145)
    expect(monument(v)).toBe(2)
    expect(legacyTotals(v).changes).toBe(0)
    expect(pack(unpack(raw))).toBe(pack(restored))
    const forged=JSON.parse(pack(restored))
    forged.snapshot.world.civic.routes.deals[0]=1
    forged.snapshot.world.civic.routes.uses=2
    forged.snapshot.world.civic.routes.last[0]='旧货重新入账'
    expect(()=>unpack(JSON.stringify(forged))).toThrow(/产业与贸易/)
    rehearse(restored,35)
    expect(legacyTotals(v).changes).toBeGreaterThan(0)
    expect(pack(unpack(pack(restored)))).toBe(pack(restored))
  },20000)
  it('旧村在开拓账本启用前已经守约，补计累计纪念且保留每一笔工作和机会',()=>{
    const {raw}=archive(14)
    const data=JSON.parse(raw)
    // Simulate an earlier chain of upgrades. Only the latest 14 days were
    // logged on the frontier. Pre-frontier goals each carried one point.
    const {world}=data.snapshot
    data.rewards.days+=60
    world.civic.points+=60
    const r=unpack(JSON.stringify(data)),{v}=r
    expect(v.frontier.grants).toBe(74)
    expect(v.frontier.streak).toBe(14)
    expect(monument(v)).toBe(1)
    expect(v.civic.legacy.memories).toHaveLength(0)
    expect(v.civic.pending).toEqual(world.civic.pending)
    expect(v.civic.free).toEqual(world.civic.free)
    expect(v.civic.orders).toEqual(world.civic.orders)
    expect(v.civic.labor).toEqual(world.civic.labor)
    expect(v.team.map(w=>w.role)).toEqual(data.snapshot.order.map((id:string)=>
      data.snapshot.residents.find((w:{name:string})=>w.name===id).role))
    rehearse(r,5)
    const copy=unpack(pack(r))
    expect(copy.v.frontier.grants).toBe(79)
    expect(copy.v.civic.legacy.since).toBe(74)
    expect(pack(copy)).toBe(pack(r))
  })
  it('重载不回放昨日交易，不给休息日发放纪念物，下一次达标只结算一次',()=>{
    const a=begin(61,1,1)
    rehearse(a,59)
    const b=unpack(pack(a))
    for(const r of [a,b]){
      rehearse(r,2,'休息')
      expect(monument(r.v)).toBe(0)
      rehearse(r,1,'保持')
      expect(monument(r.v)).toBe(1)
      expect(r.v.civic.legacy.memories.filter(m=>m.id===-1&&m.grant===60)).toHaveLength(1)
      rehearse(r,26,'优秀')
    }
    expect(pack(a)).toBe(pack(b))
    expect(pack(unpack(pack(a)))).toBe(pack(a))
  },15000)
  it('拒绝删账、冒充旧版本、越界的货运日期与虚构的工时',()=>{
    const r=begin(78,1)
    rehearse(r,35)
    const raw=pack(r)
    for(const corrupt of [
      (x:any)=>{x.version=12},
      (x:any)=>{delete x.snapshot.world.civic.routes},
      (x:any)=>{delete x.snapshot.world.civic.legacy},
      (x:any)=>{x.snapshot.world.civic.legacy.enabled=false},
      (x:any)=>{x.snapshot.world.civic.routes.day++},
      (x:any)=>{x.snapshot.world.civic.legacy.last++},
      (x:any)=>{const h=x.snapshot.world.civic.legacy.homes;h[Object.keys(h)[0]].work=999},
      (x:any)=>{x.snapshot.world.civic.routes.enabled=x.snapshot.world.civic.legacy.enabled=false}
    ]){
      const data=JSON.parse(raw)
      corrupt(data)
      expect(()=>unpack(JSON.stringify(data))).toThrow()
    }
    const {raw:prior}=archive(1)
    for(const key of ['legacy','routes','free']){
      const file=JSON.parse(prior)
      if(key==='free')delete file.snapshot.world.civic.free
      else file.snapshot.world.civic[key]={enabled:false}
      expect(()=>unpack(JSON.stringify(file))).toThrow()
    }
    expect(pack(r)).toBe(raw)
  })
})
