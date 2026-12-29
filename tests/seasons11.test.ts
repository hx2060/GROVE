import {describe,expect,it} from 'vitest'
import {beginLegacy as begin,rehearse} from '../src/day10'
import {firstTown} from '../src/growth'
import {prepareCrew,supper,recruit,validHousing} from '../src/labor-crew'
import {Roster} from '../src/labor-shift'
import {deposit,items,supplies,withdraw} from '../src/inventory'
import {beginSeason,demand,demoClimate,seasonalYield,seasonReport,validSeasons} from '../src/seasons11'
import {pack,unpack} from '../src/vault'
import type {Village} from '../src/village'
import type {Climate} from '../src/calendar'

function household(season:Climate['season'],weather:Climate['weather']='晴'){
  const {v}=begin(61,1)
  v.built=firstTown(11);prepareCrew(v)
  for(const k of items)withdraw(v,k,v.life.stock[k])
  v.life.day=1;v.climate={season,weather,hour:12};v.civic.grade='达标'
  beginSeason(v)
  v.civic.labor.total=8*v.team.length
  return v
}
function feed(v:Village,food:number,water:number){
  deposit(v,'grain',food);deposit(v,'water',water);supper(v)
  for(const k of items)expect(v.life.stock[k]).toBe(v.life.incoming[k]-v.life.outgoing[k])
}

describe('v11 · 四季民生',()=>{
  it('演示每 21 个结算日换季，天气独立于村庄地图与成绩',()=>{
    expect([1,21,22,43,64,85].map(d=>demoClimate(d).season)).toEqual(['春','春','夏','秋','冬','春'])
    const one=begin(61,1),two=begin(78,1,4)
    for(let d=1;d<=84;d++){
      rehearse(one,1,'保持');rehearse(two,1,'优秀')
      expect(one.v.climate).toEqual(two.v.climate)
      expect(one.v.climate).toEqual(demoClimate(d))
      if(demoClimate(d).weather==='雪')expect(demoClimate(d).season).toBe('冬')
    }
    const v=household('春','雨')
    expect(seasonalYield(v,1,4)).toBe(5)
    v.climate=demoClimate(43)
    expect(seasonalYield(v,1,4)).toBe(5)
    v.climate={season:'冬',weather:'雪',hour:12}
    expect(seasonalYield(v,1,3)).toBe(2)
    expect(seasonalYield(v,5,1)).toBe(1)
  })
  it('夏多饮、冬加餐，库存按实际份数扣除，供给和人口分开记',()=>{
    const a=household('夏'),b=household('冬','雪'),n=a.team.length
    expect(demand(a)).toEqual({food:n,water:n+Math.floor(n/2)})
    expect(demand(b)).toEqual({food:n+Math.floor(n/2),water:n})
    for(const v of [a,b]){
      feed(v,30,30)
      const need=demand(v),stock=supplies(v)
      expect(stock.food).toBe(30-need.food);expect(stock.water).toBe(30-need.water)
      expect(v.civic.labor.food).toBe(n);expect(v.civic.labor.water).toBe(n)
      expect(v.civic.seasons.shortage).toBe(0);expect(validSeasons(v)).toBe(true)
      const before=JSON.stringify(v.civic.seasons)
      beginSeason(v);seasonReport(v);expect(JSON.stringify(v.civic.seasons)).toBe(before)
    }
  })
  it('先保证基本食水，季节缺口给出预警，健康可恢复，剩余餐包可救急',()=>{
    const v=household('夏'),n=v.team.length
    feed(v,n,n)
    expect(v.civic.labor.water).toBe(n)
    expect(v.civic.seasons.shortage).toBe(1)
    expect(Object.values(v.life.people).filter(p=>p.health<100).length).toBe(Math.floor(n/2))
    expect(seasonReport(v).join('')).toContain('未足额')
    v.life.day++;beginSeason(v);v.pantry.rations=2
    feed(v,n-2,30)
    expect(v.civic.seasons.bread).toBe(2)
    expect(v.civic.seasons.shortage).toBe(0)
    expect(Object.values(v.life.people).every(p=>p.health===100)).toBe(true)
  })
  it('夏季招募要为新住民预留足够饮水',()=>{
    const v=household('夏'),n=v.team.length
    const shift=new Roster(v);shift.delayed=['农人'];v.districts[1].hamlet=2
    deposit(v,'grain',36);deposit(v,'water',2*(n+1))
    for(let i=0;i<7;i++){v.life.day++;recruit(v,shift)}
    expect(v.team).toHaveLength(n)
    deposit(v,'water',36)
    for(let i=0;i<3;i++){v.life.day++;recruit(v,shift)}
    expect(v.team).toHaveLength(n+1)
    expect(v.civic.labor.hours[v.team.at(-1)!.name]).toBe(0)
  })
  it('桥已通且能供养的聚落可按需求提前招人，保留原居民的身份和专用床',()=>{
    const {v}=begin(99,1,11)
    v.built=firstTown(4)
    v.districts[0].hamlet=2
    v.civic.grade='达标'
    prepareCrew(v)
    const names=v.residents.slice(0,9).map(w=>w.name)
    expect(v.completeTown).toBe(false)
    const shift=new Roster(v)
    shift.delayed=['园丁']
    deposit(v,'grain',32);deposit(v,'water',32)
    for(let i=0;i<9;i++){v.life.day++;recruit(v,shift)}
    const hired=v.residents[9]
    expect(hired.role).toBe('园丁')
    expect(v.civic.labor.homes[hired.name]).toBe(23)
    v.built=firstTown(11)
    prepareCrew(v)
    expect(v.team.length).toBe(10)
    expect(new Set(v.team.map(w=>w.name))).toEqual(new Set([...names,hired.name]))
    expect(validHousing(v)).toBe(true)
    v.civic.labor.homes[hired.name]=1
    expect(validHousing(v)).toBe(false)
    v.civic.labor.homes[hired.name]=23
    v.districts[0].hamlet=1
    expect(validHousing(v)).toBe(false)
  })
  it('客舍新床在下一班开放，再次升级当天原住户仍有床',()=>{
    const v=household('春'),b=v.civic.labor,day=v.life.day
    const start=b.beds
    v.civic.industry.done[0]={id:0,key:'inn',level:1,worker:v.team[0].name,reason:'需要床位',day}
    prepareCrew(v)
    expect(b.beds).toBe(start)
    v.life.day++
    prepareCrew(v)
    expect(b.beds).toBe(start+1)
    deposit(v,'water',36);deposit(v,'grain',36)
    const shift=new Roster(v)
    shift.delayed=['搬运工']
    for(let i=0;i<6;i++){v.life.day++;recruit(v,shift)}
    expect(v.team.length).toBe(start+1)
    expect(b.homes[v.team.at(-1)!.name]).toBe(0)
    Object.assign(v.civic.industry.done[0],{day:v.life.day,level:2})
    prepareCrew(v)
    expect(b.beds).toBe(start+1)
    expect(validHousing(v)).toBe(true)
    v.life.day++
    prepareCrew(v)
    expect(b.beds).toBe(start+2)
    expect(validHousing(v)).toBe(true)
  })
  it('两名暂离住户不能同时占用一份回村储备',()=>{
    const v=household('春'),all=v.team.length
    const away=v.team.splice(-2)
    for(const w of away)v.life.people[w.name].away=1
    for(let i=0;i<2;i++){
      for(const k of items)withdraw(v,k,v.life.stock[k])
      v.life.day++;beginSeason(v);feed(v,2*all-3,2*all-3)
    }
    expect(v.team.length).toBe(all-2)
    for(let i=0;i<2;i++){v.life.day++;beginSeason(v);feed(v,30,30)}
    expect(v.team.length).toBe(all)
  })
  it('跨季重载不会再次扣粮，篡改供餐份数无法通过校验',()=>{
    const r=begin(78,1)
    rehearse(r,63)
    const copy=unpack(pack(r))
    rehearse(copy,2);rehearse(r,2)
    expect(pack(copy)).toBe(pack(r))
    expect(r.v.civic.seasons.season).toBe('冬')
    r.v.civic.seasons.servedFood+=100
    expect(validSeasons(r.v)).toBe(false)
    expect(()=>pack(r)).toThrow()
  })
})
