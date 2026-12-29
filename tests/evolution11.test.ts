import {expect,it} from 'vitest'
import {beginLegacy as begin,rehearse,builtCount} from '../src/day10'
import type {Grade,Run} from '../src/civic'
import {townName,workReport} from '../src/identity11'
import {pack,unpack} from '../src/vault'
import {settlements,isPost,region,extensionStart} from '../src/frontier'

function settled(grade:Grade,people=0,days=85){
  const r=begin(61,1,people)
  rehearse(r,days,grade)
  return r
}
const shape=(r:Run)=>settlements(r.v).filter(p=>!isPost(p.id)).map(p=>p.x+'/'+p.y).sort()
const shops=(r:Run)=>Object.values(r.v.civic.industry.done).map(x=>x.key).sort()
it('keeps terrain and weather fixed while changing goals OR the founding traits',()=>{
  const original=settled('达标')
  for(const other of [settled('优秀'),settled('保持'),settled('达标',1),settled('达标',2)]){
    expect(other.v.climate).toEqual(original.v.climate)
    expect(region(other.v.seed).river).toEqual(region(original.v.seed).river)
    expect(townName(other.v)).not.toBe(townName(original.v))
    expect(shape(other)).not.toEqual(shape(original))
    expect(shops(other)).not.toEqual(shops(original))
    expect(new Set(shape(other)).size).toBe(shape(other).length)
    if(other.v.civic.grade==='达标'){
      expect(other.v.civic.points).toBe(original.v.civic.points)
      expect(other.v.residents[0].traits).not.toEqual(original.v.residents[0].traits)
    }else expect(other.v.residents[0].traits).toEqual(original.v.residents[0].traits)
  }
},20000)
it('does not strand the first crew or move committed land after a save',()=>{
  let run=begin(61,1)
  const control=begin(61,1)
  expect(run.v.civic.land.plots.every(p=>!p)).toBe(true)
  for(let d=0;d<100;d++){
    const lots=run.v.civic.land.plots.slice()
    rehearse(run,1)
    if(d%5===0)run=unpack(pack(run))
    for(const [i,p] of lots.entries())if(p)expect(run.v.civic.land.plots[i]).toEqual(p)
    if(d===39)expect(run.v.built.length).toBeGreaterThan(4)
  }
  rehearse(control,100)
  expect(builtCount(run.v)).toBeGreaterThan(23)
  expect(pack(run)).toEqual(pack(control))
  expect(run.v.civic.identity.week).toHaveLength(7)
  expect(workReport(run.v)).not.toMatch(/NaN|Infinity/)
},15000)
it('responds to chronology even for equal points and equal counts per grade',()=>{
  const a=begin(61,1),b=begin(61,1)
  for(let i=0;i<42;i++){rehearse(a,1,'优秀');rehearse(a,1,'保持')}
  rehearse(b,42,'优秀');rehearse(b,42,'保持')
  expect(a.v.civic.points).toBe(b.v.civic.points)
  expect(a.v.civic.identity.scores).not.toEqual(b.v.civic.identity.scores)
  expect(a.v.civic.land.plots).not.toEqual(b.v.civic.land.plots)
},12000)
it('retains a request over rest days, and spends it only when a worker advances a real refit',()=>{
  let r=settled('达标',0,14)
  r.v.civic.identity.priority=1
  const before=JSON.stringify(r.v.civic.industry.site)
  rehearse(r,1,'休息')
  r=unpack(pack(r))
  expect(JSON.stringify(r.v.civic.industry.site)).toBe(before)
  expect(r.v.civic.identity.priority).toBe(1)
  for(let i=0;i<45&&r.v.civic.identity.priority;i++)rehearse(r,1)
  expect(r.v.civic.identity.priority).toBe(0)
  expect(r.v.civic.industry.lastWork).toBe(r.v.life.day)
  expect(r.v.civic.events.some(s=>s.includes('先改造'))).toBe(true)
  const copy=JSON.parse(pack(r))
  copy.snapshot.world.civic.identity.week[0].hours=900
  expect(()=>unpack(JSON.stringify(copy))).toThrow()
})
it('accepts the v10 envelope without silently accepting new fields or awarding new permits',()=>{
  const old=begin(61,1)
  const data=JSON.parse(pack(old))
  data.version=10;data.mapVersion=1
  const c=data.snapshot.world.civic
  expect(()=>unpack(JSON.stringify(data))).toThrow()
  for(const k of ['land','industry','identity','seasons','free','routes','legacy'])delete c[k]
  const imported=unpack(JSON.stringify(data))
  expect(imported.v.civic.points).toBe(0)
  expect(imported.v.civic.land.enabled).toBe(true)
  rehearse(imported,14)
  expect(unpack(pack(imported)).v.civic.identity.days).toBe(14)
})

it('keeps one grade from dictating the same specialism to every founding family',()=>{
  for(const grade of ['保持','优秀'] as const){
    const names=new Set<string>()
    for(const seed of [61,98,123,124]){
      const r=begin(seed,1)
      rehearse(r,85,grade)
      names.add(townName(r.v))
    }
    expect(names.size).toBeGreaterThan(1)
  }
},20000)
it('runs actual jobs at mature workplaces with supplies from earlier shifts',()=>{
  const r=begin(61,1)
  let trade=0,tools=0
  for(let i=0;i<210;i++){
    const bread=r.v.pantry.rations,arrived=r.v.civic.trips.some(t=>t.b===1&&t.cargo>0)
    rehearse(r,1,'优秀')
    for(const o of r.v.civic.orders){
      if(o.task==='行商以餐包换木'){
        trade++
        expect(bread).toBeGreaterThanOrEqual(10)
        expect(arrived).toBe(true)
        expect(o.cargo).toBe('餐包')
        expect(r.v.expansion.lots[o.to-extensionStart].signal).toBe('caravan')
      }
      if(o.task==='水力修造工具'){
        tools++
        expect(o.cargo).toBe('铁锭')
        expect(r.v.expansion.lots[o.to-extensionStart].signal).toBe('repair')
      }
    }
  }
  expect(trade).toBeGreaterThan(0)
  expect(tools).toBeGreaterThan(0)
  expect(pack(unpack(pack(r)))).toBe(pack(r))
},15000)

it('can shift from a farming routine to staffed guest housing during an extended recovery',()=>{
  const r=settled('保持',0,100)
  let stays=0
  for(let i=0;i<108;i++){
    rehearse(r,1,i%4===0?'达标':i%4===1?'失约':'休息')
    for(const o of r.v.civic.orders){
      const l=r.v.expansion.lots[o.to-extensionStart]
      if(l?.signal==='guest'&&o.task==='客舍照看'){
        stays++
        expect(l.phase).toBe(4)
        expect(r.v.civic.labor.host).toBe(1)
      }
    }
  }
  expect(stays).toBeGreaterThan(0)
  expect(pack(unpack(pack(r)))).toBe(pack(r))
},12000)
