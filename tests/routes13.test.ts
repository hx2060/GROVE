import {describe,it,expect} from 'vitest'
import {begin,rehearse} from '../src/day10'
import {pack,unpack} from '../src/vault'
import {nextStation,onHomeBank,region,stage} from '../src/frontier'
import {Roster} from '../src/labor-shift'
import {withdraw} from '../src/inventory'
import {inheritRoutes,observeRoutes,regionProfile,routeNames,routeTitle,routeReport,routesFor,tradeShift,validRoutes} from '../src/routes13'

describe('商路与区域产业',()=>{
  it('河谷地貌由实际地势决定，换居民能改变同一张图上的产业和路线',()=>{
    const a=begin(61,1,0),b=begin(61,1,1)
    expect(regionProfile(a.v)).toEqual(regionProfile(b.v))
    expect(routesFor(a.v).ratings).not.toEqual(routesFor(b.v).ratings)
    rehearse(a,130)
    rehearse(b,130)
    expect(routeTitle(a.v)).not.toBe(routeTitle(b.v))
    expect(a.v.civic.routes.deals).not.toEqual(b.v.civic.routes.deals)
    expect(a.v.civic.free.starts.map(x=>x.name)).not.toEqual(b.v.civic.free.starts.map(x=>x.name))
    expect(pack(unpack(pack(a)))).toBe(pack(a))
  },20000)

  it('真实工单覆盖五条商路，陆路可在无船、无羊圈或无桥时经营，无需开通所有据点',()=>{
    const titles=new Set<string>()
    let landOnly=false,nearBank=false
    for(const [seed,people] of [[61,0],[61,1],[33,0],[124,1],[345,1]]){
      const r=begin(seed,1,people)
      rehearse(r,120)
      const {v}=r,c=v.civic.routes
      expect(validRoutes(v)).toBe(true)
      expect(Math.max(...c.deals)).toBeGreaterThan(0)
      expect(v.frontier.order.length).toBeLessThan(16)
      expect(c.uses+c.timber).toBeGreaterThan(0)
      expect(v.ship.voyages).toBe(c.deals[4])
      if(!v.has('pier')&&!v.has('meadow')&&c.deals.slice(0,4).some(n=>n>0))landOnly=true
      if(!v.connected&&c.deals.slice(0,4).some(n=>n>0))nearBank=true
      titles.add(routeTitle(v))
      expect(pack(unpack(pack(r)))).toBe(pack(r))
    }
    expect(landOnly).toBe(true)
    expect(nearBank).toBe(true)
    expect(titles).toEqual(new Set(routeNames))
  },20000)

  it('备货占用人力和库存，回款必须等下次到货，同一班不重复结算',()=>{
    const {v}=begin(33,1)
    v.frontier.order.push(1,1,1,1)
    const depot=v.districts[1],r=v.civic.routes,stock=v.life.stock.grain
    const shift=()=>{
      observeRoutes(v)
      tradeShift(new Roster(v),{rations:0,honey:0,tools:0},-1)
    }
    v.life.day++
    depot.trips++
    shift()
    expect(v.life.stock.grain).toBe(stock-2)
    expect(v.civic.orders.some(o=>o.task.includes('商队备粮'))).toBe(true)
    expect(r.pending[1]).toBe(2)
    expect(v.pantry.tools).toBe(0)
    shift()
    expect(v.life.stock.grain).toBe(stock-2)
    v.life.day++
    shift()
    expect(r.deals[1]).toBe(0)
    expect(r.pending[1]).toBe(2)
    withdraw(v,'grain',stock)
    depot.trips++
    v.life.day++
    shift()
    expect(r.deals[1]).toBe(1)
    expect(r.pending[1]).toBe(0)
    expect(v.pantry.tools).toBe(2)
    expect(validRoutes(v)).toBe(true)
  })

  it('缺人时无备货，申请对岸据点也不能绕过桥梁',()=>{
    const {v}=begin(61,1)
    const g=region(v.seed),i=g.gates.findIndex(p=>!onHomeBank(g,p))
    expect(i).toBeGreaterThanOrEqual(0)
    v.frontier.target=i
    expect(routesFor(v).across).toBe(true)
    expect(nextStation(v)).toBe(-1)
    const roster=new Roster(v)
    for(const w of v.team)roster.book({to:-1,task:'留守',role:w.role,worker:w.name,minutes:20,exclusive:true,kind:'pack'})
    v.life.day++;v.districts[1].trips++
    const grain=v.life.stock.grain
    observeRoutes(v)
    tradeShift(roster,{rations:0,honey:0,tools:0},-1)
    expect(v.life.stock.grain).toBe(grain)
    expect(v.civic.routes.pending[1]).toBe(0)
    expect(v.civic.labor.waiting).toContain('为绿洲商队备粮')
  })

  it('旧货运只作为基线，不能补发订单，导入后同样校验在途回款',()=>{
    const r=begin(61,1)
    rehearse(r,70)
    const {v}=r
    expect(v.ship.voyages).toBeGreaterThan(0)
    inheritRoutes(v)
    expect(v.civic.routes.base[4]).toBe(v.ship.voyages)
    expect(v.civic.routes.deals).toEqual([0,0,0,0,0])
    const before=pack(r)
    routesFor(v);routeReport(v)
    expect(pack(r)).toBe(before)
    const copy=unpack(before)
    rehearse(r,10)
    rehearse(copy,10)
    expect(pack(copy)).toBe(pack(r))
    const i=v.districts.findIndex((_,i)=>stage(v,i)===0)
    v.civic.routes.pending[i]=2
    expect(validRoutes(v)).toBe(false)
    expect(()=>pack(r)).toThrow()
  },15000)
})
