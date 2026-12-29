import {describe,it,expect} from 'vitest'
import {beginLegacy as begin,resolveDay,builtCount,rehearse} from '../src/day10'
import {actorAt,trafficAt} from '../src/replay10'
import {pack,unpack} from '../src/vault'
import {settlements} from '../src/frontier'
import {suggest} from '../src/valley'

describe('v10 一份日结，多种回放',()=>{
  it('仅保留一个待补记日，未访问的日期不会欠账，日期倒退和同日重试均不发放',()=>{
    const r=begin(13,100)
    expect(resolveDay(r,'优秀',100)).toBe(false)
    r.book.plan('读完一章',true)
    expect(resolveDay(r,'优秀',99)).toBe(false)
    expect(resolveDay(r,'优秀',107)).toBe(true)
    expect(r.v.life.day).toBe(1)
    expect(r.v.civic.history[0].day).toBe(100)
    expect(r.book.current.day).toBe(107)
    expect(resolveDay(r,'达标',107)).toBe(true)
    const first=pack(r)
    for(const g of ['失约','优秀','保持'] as const)expect(resolveDay(r,g,107)).toBe(false)
    expect(pack(r)).toBe(first)
    expect(r.v.frontier.streak).toBe(1)
    expect(r.v.civic.points).toBe(5)
  })
  it('等级区分河谷、外区、工时和协建，缺工不吞许可',()=>{
    const [low,mid,high]=(['保持','达标','优秀'] as const).map(g=>{
      const r=begin(61,1);rehearse(r,12,g);return r.v
    })
    expect([low,mid,high].map(v=>v.valley.days+v.civic.pending[1])).toEqual([6,12,12])
    expect([low,mid,high].map(v=>v.frontier.order.length+v.civic.pending[2])).toEqual([2,4,6])
    expect([low,mid,high].map(v=>v.permitsUsed+v.civic.pending[0])).toEqual([12,12,16])
    expect([low,mid,high].map(v=>v.frontier.streak)).toEqual([12,12,12])
  })
  it('查看、跟随、回放和中途重载无法改变日结或下个班次',()=>{
    const r=begin(78,1);rehearse(r,84)
    const first=pack(r),twin=unpack(first)
    for(const t of [0,1.2,8,21.9,25,40,47.9,48,740]){
      for(const w of r.v.team)expect(Number.isFinite(actorAt(r.v,w.name,t).x)).toBe(true)
      for(let i=0;i<4;i++)expect(trafficAt(r.v,i,t).progress).toBeGreaterThanOrEqual(0)
      settlements(r.v)
    }
    expect(pack(r)).toBe(first)
    rehearse(r,12);rehearse(twin,12)
    expect(pack(r)).toBe(pack(twin))
    expect(builtCount(r.v)).toBeGreaterThan(23)
  })
  it('休息和失约可登记且不动工，反复失约会影响士气和仓库，守约可以恢复',()=>{
    const r=begin(61,1);rehearse(r,78)
    const v=r.v,before=builtCount(v),points=v.civic.points
    rehearse(r,1,'休息')
    expect(v.civic.loss).toBe('')
    rehearse(r,14,'失约')
    expect(r.book.misses).toBe(14)
    expect(v.civic.points).toBe(points)
    expect(v.frontier.streak).toBe(0)
    expect(builtCount(v)).toBe(before)
    expect(v.civic.history.some(d=>/失窃|火情/.test(d.note))).toBe(true)
    expect(v.civic.orders.some(o=>o.task==='协防村口'||o.task==='西仓灭火')).toBe(true)
    expect(Object.values(v.life.people).some(p=>p.discontent>=65)).toBe(true)
    const copy=unpack(pack(r))
    rehearse(copy,8,'优秀')
    expect(copy.v.civic.fatigue).toBe(0)
    expect(copy.v.frontier.streak).toBe(8)
  })
  it('每天丰收的村庄仍给已装车的果品和鲜鱼留仓位，运抵后才能签收',()=>{
    const r=begin(61,1);rehearse(r,90)
    const {v}=r
    for(const i of [0,2]){
      const d=v.districts[i]
      expect(d.trips).toBeGreaterThan(10)
      expect(d.produced).toBe(d.pile+d.cargo+d.delivered)
    }
    const trips=v.districts.map(d=>d.trips)
    rehearse(r,60)
    for(const i of [0,2])expect(v.districts[i].trips).toBeGreaterThan(trips[i]+12)
  })
  it('种子改变村貌，未实现的一次性偏好在休息日保留',()=>{
    const layout=(seed:number)=>{
      const r=begin(seed,1)
      suggest(r.v,2);rehearse(r,1,'休息');expect(r.v.valley.wish).toBe(2)
      rehearse(r,40)
      expect(r.v.valley.wish).toBe(0)
      return settlements(r.v).map(l=>[l.id,l.kind,l.x,l.y])
    }
    expect(layout(61)).not.toEqual(layout(78))
    expect(layout(61)).toEqual(layout(61))
  })
})
