import {describe,it,expect} from 'vitest'
import {beginLegacy as begin,builtCount,rehearse} from '../src/day10'
import {finishMeals,prepareCrew,runShift} from '../src/labor'
import {Roster} from '../src/labor-shift'
import {recruit,supper} from '../src/labor-crew'
import {operate} from '../src/labor-production'
import {firstTown} from '../src/growth'
import {items,withdraw,deposit} from '../src/inventory'
import {validShipping} from '../src/trade'
import {walkLength} from '../src/paths10'
import type {Village} from '../src/village'

function fullTown(){
  const {v}=begin(61,1)
  v.built=firstTown(11)
  prepareCrew(v)
  return v
}
function auditOrders(v:Village){
  const end=new Map<string,number>()
  for(const o of v.civic.orders){
    if(o.start<(end.get(o.name)??0)||o.start<0||o.end>1||o.start>=o.end)throw Error('工单重叠 '+o.name)
    if(!Number.isFinite(walkLength(v,o.from,o.to)))throw Error('没有通路 '+o.task)
    end.set(o.name,o.end)
  }
  const b=v.civic.labor
  if(b.used>b.total||Object.values(b.hours).some(h=>h<0||h>8))throw Error('工时透支')
}

describe('v10 · 班次与村民',()=>{
  it('新村只有护林员，无法超额施工，未执行工单不扣木料',()=>{
    const {v}=begin(11,1)
    expect(v.team.map(w=>w.role)).toEqual(['护林员'])
    v.wood=8
    const tasks=Array.from({length:8},(_,i)=>({to:0,task:'立桩'+i,wood:1}))
    const {builders}=runShift(v,tasks)
    const assigned=builders.filter(Boolean)
    expect(assigned.length).toBeGreaterThan(0)
    expect(assigned.length).toBeLessThan(tasks.length)
    expect(v.wood).toBe(8-assigned.length)
    expect(v.civic.labor.waiting.length).toBeGreaterThan(0)
    auditOrders(v)
    finishMeals(v)
  })

  it('驻地独占当班工时，停工没有收获或冶炼',()=>{
    const v=fullTown()
    v.life.day=3;v.civic.ore=6;v.wood=4
    v.frontier.order=[3,3,3,3]
    const roster=new Roster(v)
    expect(roster.stations()[3]).toBe(true)
    const miner=v.civic.orders.find(o=>o.to===26)!
    expect(miner.end).toBe(1)
    expect(roster.book({to:0,worker:miner.name,kind:'prune',task:'采木',role:'护林员',minutes:30})).toBeUndefined()
    for(const w of v.team.filter(w=>w.name!==miner.name)){
      expect(roster.book({to:-1,worker:w.name,kind:'patrol',task:'值守',role:w.role,exclusive:true,minutes:30})).toBeDefined()
    }
    const before=JSON.stringify([v.life.stock,v.pantry,v.wood,v.civic.ore])
    operate(roster,0)
    expect(JSON.stringify([v.life.stock,v.pantry,v.wood,v.civic.ore])).toBe(before)
    expect(v.harvested).toBe(0)
  })

  it('只加工实际签收的矿石，接力磨粉和烘焙遵守材料到达时间',()=>{
    const v=fullTown()
    v.districts[3].cargo=6;v.wood=6
    const first=new Roster(v)
    operate(first,0)
    expect(v.pantry.repaired).toBe(0)
    expect(v.civic.ingots).toBe(0)
    const second=fullTown()
    second.civic.grade='优秀'
    second.civic.ore=2;second.wood=6
    second.pantry.flour=0
    operate(new Roster(second),0)
    const jobs=second.civic.orders
    const check=(a:string,b:string)=>{
      const from=jobs.find(o=>o.task===a),to=jobs.find(o=>o.task===b)
      expect(from,a).toBeDefined()
      expect(to,b).toBeDefined()
      expect(to!.start).toBeGreaterThanOrEqual(from!.end)
    }
    expect(second.civic.ore).toBe(0)
    expect(second.wood).toBe(5)
    check('营地小炉冶炼','锻造工具送仓')
    check('领谷磨粉','送粉到炉前')
    check('送粉到炉前','烘焙面包送仓')
    expect(second.pantry.baked).toBeGreaterThan(0)
    auditOrders(second)
  })

  it('缺粮缺水引发健康下降和离开，食水恢复两天后归队',()=>{
    const v=fullTown(),n=v.team.length
    for(const item of items)withdraw(v,item,v.life.stock[item])
    for(let d=0;d<5;d++){v.life.day++;supper(v)}
    expect(v.team.length).toBeLessThan(n)
    expect(v.team.every(w=>v.life.people[w.name].health<100)).toBe(true)
    expect(v.team.some(w=>w.name==='松果')).toBe(true)
    for(let d=0;d<2;d++){
      deposit(v,'grain',36);deposit(v,'water',36)
      v.life.day++;supper(v)
    }
    expect(v.team).toHaveLength(n)
    expect(new Set(v.team.map(w=>w.name)).size).toBe(n)
  })

  it('持续缺工也必须有空床和足额食水才能邀请新住户',()=>{
    const v=fullTown(),n=v.team.length
    v.civic.grade='达标'
    const shift=new Roster(v)
    shift.delayed.push('匠人')
    deposit(v,'grain',36);deposit(v,'water',36)
    for(let d=0;d<7;d++){v.life.day++;recruit(v,shift)}
    expect(v.team).toHaveLength(n)
    v.districts[3].hamlet=2
    withdraw(v,'water',36)
    v.life.day++;recruit(v,shift)
    expect(v.team).toHaveLength(n)
    deposit(v,'water',36)
    for(let d=0;d<3;d++){v.life.day++;recruit(v,shift)}
    expect(v.team).toHaveLength(n+1)
    const next=v.team.at(-1)!
    expect(v.civic.labor.homes[next.name]).toBe(26)
    expect(v.civic.labor.hours[next.name]).toBe(0)
  })

  it('连续日结覆盖建设、消费、招募、运输与货物守恒',()=>{
    const r=begin(61,1),v=r.v,c=v.civic
    for(let day=1;day<=110;day++){
      const before=v.districts.map(d=>d.produced)
      rehearse(r,1)
      auditOrders(v)
      const b=c.labor
      expect(b.food).toBe(b.total/8)
      expect(b.water).toBe(b.total/8)
      expect(validShipping(v)).toBe(true)
      for(const k of items)expect(v.life.stock[k]).toBe(v.life.incoming[k]-v.life.outgoing[k])
      for(const [i,d] of v.districts.entries()){
        expect(d.produced).toBe(d.delivered+d.pile+d.cargo)
        if(d.produced>before[i])expect(Object.values(b.posts)).toContain(i)
      }
    }
    expect(builtCount(v)).toBeGreaterThanOrEqual(23)
    expect(v.team.length).toBeGreaterThan(9)
    expect(v.team.length).toBeLessThanOrEqual(c.labor.beds)
    expect(v.districts[3].trips).toBeGreaterThan(0)
    expect(v.pantry.repaired).toBeGreaterThan(0)
    expect(v.ship.voyages).toBeGreaterThan(0)
  })
})
