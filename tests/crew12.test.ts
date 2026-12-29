import {describe,it,expect} from 'vitest'
import {begin12 as begin,beginLegacy} from '../src/day10'
import {prepareCrew,recruit,validHousing} from '../src/labor-crew'
import {needsHousing,crewVacancies,inheritCrew} from '../src/crew12'
import {Roster} from '../src/labor-shift'
import type {Role,Village} from '../src/village'
import {supplies,withdraw} from '../src/inventory'

function beginShift(v:Village){
  v.life.day++
  v.civic.orders=[]
  prepareCrew(v)
  return new Roster(v)
}
function busyShift(v:Village,role:Role){
  const s=beginShift(v)
  // Clock each available person into a full-day shift, leaving one job open.
  for(let i=0;i<=v.team.length;i++){
    s.book({to:-1,role,kind:'pick',minutes:85,task:'紧急支援',exclusive:true})
  }
  s.end()
  recruit(v,s)
}
describe('v12 由真实班次决定职业与迁入',()=>{
  it('同图可以带不同的同伴与手艺开村，空地没有预先登记的工种',()=>{
    const starts=new Set<string>(),roles=new Set<string>()
    for(let i=0;i<10;i++){
      const v=begin(61,1,i).v
      expect(v.team.length).toBeGreaterThanOrEqual(2)
      expect(v.team.length).toBeLessThanOrEqual(3)
      expect(v.team.some(w=>w.name==='松果')).toBe(true)
      expect(v.built).toHaveLength(0)
      expect(v.civic.labor.beds).toBe(4)
      starts.add(v.team.map(w=>w.name).join(','))
      roles.add(v.team.map(w=>w.role).sort().join(','))
      expect(validHousing(v)).toBe(true)
    }
    expect(starts.size).toBeGreaterThan(1)
    expect(roles.size).toBeGreaterThan(1)
  })
  it('新农业设施不附赠住户与床位，客舍只交付床位',()=>{
    const v=begin(61,1).v
    const initial=[...v.team]
    v.built.push({plot:'brook',design:'wheat',reason:'需要谷物'})
    prepareCrew(v)
    expect(v.team).toEqual(initial)
    expect(v.civic.labor.beds).toBe(4)
    v.built.push({plot:'camp',design:'lodge',reason:'准备客舍'})
    prepareCrew(v)
    expect(v.team).toEqual(initial)
    expect(v.civic.labor.beds).toBe(6)
    expect(validHousing(v)).toBe(true)
  })
  it('即使没有桥梁和专门工场，持续缺岗也可招募，入村实际扣除路粮，次班才可接活',()=>{
    const v=begin(61,1).v
    const n=v.team.length
    for(let i=0;i<6;i++){
      v.civic.grade=i%2?'休息':'失约'
      busyShift(v,'园丁')
    }
    expect(v.team).toHaveLength(n)
    const before=supplies(v)
    v.civic.grade='达标'
    busyShift(v,'园丁')
    const person=v.team.at(-1)!
    expect(v.team).toHaveLength(n+1)
    expect(person.role).toBe('园丁')
    expect(v.civic.orders.every(o=>o.name!==person.name)).toBe(true)
    expect(v.civic.labor.hours[person.name]).toBe(0)
    expect(supplies(v)).toMatchObject({food:before.food-1,water:before.water-1})
    expect(validHousing(v)).toBe(true)
    for(let i=0;i<15;i++)busyShift(v,'渔夫')
    expect(v.team).toHaveLength(4)
    expect(crewVacancies(v)).toHaveLength(0)
    expect(needsHousing(v)).toBe(true)
  })
  it('沿线聚落在交班前新增实床，当日迁入会同步容量，次日能正常上工',()=>{
    const v=begin(61,1).v
    v.civic.grade='达标'
    for(let i=0;i<18;i++)busyShift(v,'园丁')
    expect(v.team).toHaveLength(4)
    expect(needsHousing(v)).toBe(true)
    const crew=beginShift(v)
    for(let i=0;i<5;i++)crew.book({to:-1,role:'园丁',kind:'pick',minutes:85,task:'采摘',exclusive:true})
    crew.end()
    v.districts[0].hamlet=2
    recruit(v,crew)
    expect(v.team).toHaveLength(5)
    expect(v.civic.labor.beds).toBe(5)
    expect(validHousing(v)).toBe(true)
    const worker=v.team.at(-1)!
    const next=beginShift(v)
    expect(next.book({to:v.civic.labor.homes[worker.name],worker:worker.name,role:'园丁',kind:'pick',minutes:85,task:'林场采摘'})).toBeDefined()
  })
  it('授艺依靠已完成的跨职工单，转岗后短期不会重复跳槽',()=>{
    const v=begin(61,1).v,w=v.team[0],first=w.role
    v.civic.grade='优秀'
    const role=first==='匠人'?'渔夫':'匠人'
    for(let i=0;i<12;i++){
      const crew=beginShift(v)
      crew.book({worker:w.name,role:i<5?role:first,to:-1,task:'学徒实作',kind:'forge',minutes:157})
      crew.end()
      recruit(v,crew)
      expect(w.role).toBe(i<4?first:role)
    }
    expect(validHousing(v)).toBe(true)
    v.civic.free.crew.recent[0].work[0].minutes=481
    expect(validHousing(v)).toBe(false)
  })
  it('水源见底时不扩员，假床位与未登记的住户不会通过校验',()=>{
    const v=begin(61,1).v,n=v.team.length
    withdraw(v,'water',supplies(v).water)
    v.civic.grade='优秀'
    for(let i=0;i<12;i++)busyShift(v,'农人')
    expect(v.team).toHaveLength(n)
    expect(validHousing(v)).toBe(true)
    v.civic.labor.homes[v.team[0].name]=2
    expect(validHousing(v)).toBe(false)
    v.civic.labor.homes[v.team[0].name]=-1
    v.civic.labor.homes['路人甲']=-1
    expect(validHousing(v)).toBe(false)
  })
  it('旧版实际入住的岗位床位可迁入，职业继续按工单观察',()=>{
    const v=beginLegacy(61,1).v
    v.built.push({plot:'brook',design:'wheat',reason:'旧址'})
    prepareCrew(v)
    const previous={...v.civic.labor.homes}
    v.civic.free.active=true
    inheritCrew(v)
    expect(validHousing(v)).toBe(true)
    prepareCrew(v)
    expect(v.civic.labor.homes).toEqual(previous)
    expect(crewVacancies(v)).toHaveLength(3)
    v.civic.free.crew.legacy.push(2)
    expect(validHousing(v)).toBe(false)
  })
})
