import {describe,it,expect} from 'vitest'
import {begin12 as begin} from '../src/day10'
import {extensionStart} from '../src/frontier'
import {commitLand} from '../src/land11'
import {nextParcel} from '../src/land-planner'
import {firstTown} from '../src/growth'
import {kindFor} from '../src/expansion'
import {lotKind,type ValleyKind,type Craft} from '../src/facilities'
import {deposit,items,supplies,valleyCount,withdraw} from '../src/inventory'
import {gather,operate,sites} from '../src/labor-production'
import {Roster} from '../src/labor-shift'
import {newShipments,shipmentReport,storageNeed,validShipments} from '../src/supply12'
import {settleDistricts,stepDistricts} from '../src/districts'
import {demand} from '../src/seasons11'
import {offerRefit} from '../src/industry11'
import type {Village} from '../src/village'

function camp(){
  const v=begin(61,1,1).v
  v.life.day=1;v.civic.grade='达标';v.wood=4
  return v
}
function build(v:Village,id:1|3|4|6){
  commitLand(v,id)
  v.built.push(firstTown(8)[id])
}
function add(v:Village,signal:ValleyKind|Craft|'packing'|'canteen'|'toolshop'){
  const p=nextParcel(v,lotKind({kind:kindFor(signal),signal}))
  if(!p)throw Error('缺少候选地 '+signal)
  v.expansion.lots.push({...p,signal,kind:kindFor(signal),phase:4,hits:3,reason:'试运行',start:1,turn:4})
  return extensionStart+v.expansion.lots.length-1
}
function shift(v:Village){
  v.civic.orders=[]
  const s=new Roster(v)
  gather(s,true);operate(s,0);s.end()
  return v.civic.orders
}

describe('v12 营地供应、替代工序和原址扩容',()=>{
  it('无固定职业、无原始建筑的贫瘠营地需真实采集食水',()=>{
    const v=camp()
    for(const k of items)withdraw(v,k,99)
    v.climate={season:'夏',hour:12,weather:'晴'}
    const orders=shift(v)
    expect(orders.every(o=>o.from===-1&&o.to===-1)).toBe(true)
    const {food,water}=supplies(v)
    expect(food).toBeGreaterThanOrEqual(demand(v).food)
    expect(water).toBeGreaterThanOrEqual(demand(v).water)
    expect(water).toBe(3*orders.filter(o=>o.task==='营地取泉水').length)
    expect(food).toBe(3*orders.filter(o=>o.task==='采集营地野果').length)
    expect(v.civic.labor.used).toBeGreaterThan(0)
  })
  it('独立钓台先送营地，有集市后就近交鱼，不引入不存在的西仓',()=>{
    const v=camp()
    build(v,6)
    expect(shift(v).find(o=>o.task==='钓鱼上岸')).toMatchObject({from:6,to:-1})
    expect(v.marketFish).toBe(0)
    const market=add(v,'market')
    v.life.day++
    expect(shift(v).find(o=>o.task==='钓鱼上岸')).toMatchObject({from:6,to:market})
    expect(v.marketFish).toBe(1)
    expect(v.connected).toBe(false)
    expect(v.ship.voyages).toBe(0)
  })
  it('面包坊可手磨，磨坊可把面粉送营地，缺原料则不生产',()=>{
    for(const signal of ['mill','bakery'] as const){
      const v=camp()
      const id=add(v,signal)
      withdraw(v,'grain',99)
      deposit(v,'fruit',16)
      shift(v)
      expect(v.pantry.rations).toBe(0)
      deposit(v,'grain',8)
      v.life.day++
      const orders=shift(v)
      const grind=orders.find(o=>o.cargo==='谷物')!
      const bake=orders.find(o=>o.cargo==='面包')!
      expect(grind.to).toBe(id)
      expect(bake.from).toBe(signal==='mill'?-1:id)
      expect(bake.start).toBeGreaterThanOrEqual(grind.end)
      expect(v.life.stock.grain).toBe(7)
      expect(v.pantry.rations).toBe(signal==='mill'?1:2)
      expect(valleyCount(v,'mill')).toBe(Number(signal==='mill'))
    }
  })
  it('林地扩建按实际行业生产，果园与蜂场不会作为菜地再次收获',()=>{
    const v=camp()
    const apples=add(v,'orchard'),honey=add(v,'apiary')
    const orders=shift(v)
    expect(sites(v,'garden')).toEqual([])
    expect(valleyCount(v,'garden')).toBe(0)
    expect(orders.some(o=>o.task==='采摘苹果送仓'&&o.from===apples)).toBe(true)
    expect(orders.some(o=>o.task==='收蜜送仓'&&o.from===honey)).toBe(true)
    expect(v.pantry.apples).toBe(1)
    expect(v.pantry.honey).toBe(1)
    expect(v.harvested).toBe(0)
  })
  it('矿石已到村时营地可少量锻造，铁匠铺增产且不冒充磨坊',()=>{
    for(const forge of [false,true]){
      const v=camp(),id=forge?add(v,'forge'):-1
      v.civic.ore=2
      const orders=shift(v)
      expect(orders.find(o=>o.cargo==='矿石与木料')?.to).toBe(id)
      expect(orders.find(o=>o.cargo==='工具')?.from).toBe(id)
      expect(v.wood).toBe(3)
      expect(v.civic.ore).toBe(0)
      expect(v.pantry.tools).toBe(forge?12:5)
      expect(sites(v,'mill')).toEqual([])
    }
  })
  it('只为已发出的货物留仓位，有限容量优先在旧址扩建',()=>{
    const v=camp()
    // Capacity planning reads headcount, not the hard-coded set of professions.
    v.team=[...v.residents.slice(0,9)]
    v.climate={season:'春',hour:12,weather:'晴'}
    v.districts[0].pile=6
    expect(storageNeed(v)).toMatchObject({foodGap:0,waterGap:0})
    v.districts[0].cargo=2;v.districts[1].cargo=4
    expect(storageNeed(v)).toMatchObject({foodGap:2,waterGap:4,foodRefit:false,waterRefit:false})
    build(v,1)
    expect(storageNeed(v).waterRefit).toBe(true)
    build(v,3)
    expect(supplies(v).foodCap).toBe(44)
    v.climate.season='冬';v.climate.weather='雪'
    expect(storageNeed(v)).toMatchObject({foodGap:0,waterGap:4})
    v.team.push({...v.team[0],name:'临时住户'})
    expect(storageNeed(v)).toMatchObject({foodGap:5,foodRefit:true,waterRefit:true})
    add(v,'granary');add(v,'cistern')
    expect(storageNeed(v)).toMatchObject({foodGap:0,waterGap:0,foodRefit:false,waterRefit:false})
  })
  it('小村原址无需七日仓容，改造不为低库存另造空仓',()=>{
    const v=camp()
    add(v,'granary');add(v,'cistern')
    v.frontier.grants=12
    v.civic.identity.scores=[1,0,0,0]
    expect(storageNeed(v).foodGap).toBe(0)
    expect(offerRefit(v)?.task??'').not.toMatch(/通风粮窖|滤水蓄池/)
  })
})

describe('v12 沿线商号按已签收的车船订单开工',()=>{
  function depot(){
    const v=camp()
    add(v,'packing');add(v,'canteen');add(v,'toolshop')
    v.team[0].role='匠人'
    v.stock=Array(8).fill('小麦')
    v.pantry.tools=30;v.pantry.rations=16
    deposit(v,'water',16);deposit(v,'grain',16)
    return v
  }
  it('只接新单，不能按底图作为磨坊或集市重复产出',()=>{
    const v=depot(),h=v.civic.free.shipments
    expect(sites(v,'mill')).toEqual([])
    expect(sites(v,'market')).toEqual([])
    expect(valleyCount(v,'mill')).toBe(0)
    expect(valleyCount(v,'market')).toBe(0)
    shift(v)
    expect(h.batches).toEqual([0,0,0])
    v.life.day++;v.ship.voyages++;v.districts[3].trips++
    const orders=shift(v)
    expect(h.batches).toEqual([1,1,1])
    expect(orders.filter(o=>o.to>=extensionStart&&o.task!=='前往取货')).toHaveLength(3)
    expect(v.stock.length).toBe(6)
    expect(v.wood).toBe(5)
    expect(v.pantry.rations).toBe(13);expect(v.pantry.tools).toBe(24)
    expect(h.meals).toBe(3);expect(h.repairs).toBe(3)
    expect(shipmentReport(v)).toHaveLength(3)
    expect(validShipments(v)).toBe(true)
    v.life.day++;shift(v)
    expect(h.batches).toEqual([1,1,1])
    h.repairs=4
    expect(validShipments(v)).toBe(false)
  })
  it('迁移前的货运、吃紧的口粮与工具、缺勤的匠人均不能虚构订单',()=>{
    const v=depot()
    v.ship.voyages=9;v.districts[3].trips=6
    const h=v.civic.free.shipments=newShipments(v)
    v.life.day++;shift(v)
    expect(h.batches).toEqual([0,0,0])
    v.pantry.tools=19;v.pantry.rations=9;v.wood=9
    v.life.day++;v.ship.voyages++;v.districts[3].trips++;shift(v)
    expect(h.batches).toEqual([0,0,0])
    v.pantry.tools=24
    for(const w of v.team)w.role='农人'
    v.life.day++;v.districts[3].trips++;shift(v)
    expect(h.batches).toEqual([0,0,0])
    expect(v.pantry.tools).toBe(24)
  })
  it('加速额度只在发车时扣一次，出发后不重写承诺到达时间',()=>{
    const run=(stock:number)=>{
      const v=camp(),h=v.civic.free.shipments,d=v.districts[0]
      v.frontier.order.push(0,0,0,0)
      h.meals=h.repairs=stock
      settleDistricts(v,'完成',[true,false,false,false])
      const due=d.due
      v.clock=due-1;stepDistricts(v)
      expect(d.due).toBe(due)
      expect(h.meals).toBe(Math.max(0,stock-1));expect(h.repairs).toBe(stock)
      v.clock=due;stepDistricts(v)
      expect(d.phase).toBe('return')
      expect(h.repairs).toBe(Math.max(0,stock-1))
      return [due,d.due-d.start]
    }
    const plain=run(0),served=run(3)
    expect(served[0]).toBeLessThan(plain[0])
    expect(served[1]).toBeLessThan(plain[1])
  })
})
