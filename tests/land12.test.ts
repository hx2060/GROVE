import {describe,it,expect} from 'vitest'
import {begin12 as begin,beginLegacy,rehearse} from '../src/day10'
import {settlements,isPost,extensionStart,region} from '../src/frontier'
import {plots,allowed} from '../src/growth'
import {geography,surveyLand,endSurvey,commitLand,validateLand,inheritLand} from '../src/land11'
import {nextParcel,validParcel} from '../src/land-planner'
import {address,bank,town} from '../src/parcel-links'
import {walkLength,plannedLength} from '../src/paths10'
import {streets} from '../src/streets'
import type {Village} from '../src/village'
import type {ValleyKind} from '../src/facilities'

function complete(v:Village,id:number){
  expect(Number.isFinite(walkLength(v,-1,id))).toBe(true)
  surveyLand(v)
  commitLand(v,id)
  v.built.push({plot:plots[id],design:allowed[plots[id]][0],reason:'测试街巷连通性'})
  endSurvey(v)
}
function addStreet(v:Village,kind:ValleyKind){
  const q=nextParcel(v,kind)!
  expect(q).toBeDefined()
  const before=plannedLength(v,q,-1)
  expect(Number.isFinite(before)).toBe(true)
  const i=v.expansion.lots.length
  v.expansion.lots.push({...q,kind,signal:kind,start:i+1,turn:i+4,phase:4,hits:3,reason:'手工测试地块'})
  expect(validParcel(v,i)).toBe(true)
  expect(walkLength(v,extensionStart+i,-1)).toBe(before)
}
function audit(v:Village){
  const lots=settlements(v),g=geography(v)
  expect(validateLand(v)).toBe(true)
  const parcels=town(g,v.expansion.lots)
  expect(parcels.size).toBe(lots.filter(l=>!isPost(l.id)).length)
  for(const l of lots)expect(Number.isFinite(walkLength(v,-1,l.id))).toBe(true)
  for(const [i] of v.expansion.lots.entries())expect(validParcel(v,i)).toBe(true)
  const plan=streets(g,v,lots)
  expect(!!plan.quay).toBe(v.connected)
  for(const s of plan.roads)for(let i=1;i<s.points.length;i++){
    const a=s.points[i-1],b=s.points[i]
    expect(a.x===b.x||a.y===b.y).toBe(true)
    if(a.y===b.y&&a.y===plan.quay?.y)continue
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.max(Math.abs(dx),Math.abs(dy))
    for(let d=0;d<=len;d+=3){
      if(g.shore(a.x+d*Math.sign(dx),a.y+d*Math.sign(dy))>=0)throw Error('街道穿水 '+v.seed)
    }
  }
}

describe('v12 无固定工程顺序的街巷',()=>{
  it('只有营地实际占地，首次拓街可挨着营地，未开工的旧编号不占地',()=>{
    for(const seed of [0,61,78,124,345]){
      const v=begin(seed,1).v
      expect(town(geography(v),[]).size).toBe(1)
      expect(walkLength(v,-1,4)).toBe(Infinity)
      expect(walkLength(v,-1,11)).toBe(Infinity)
      const p=nextParcel(v,'lodge')!
      expect(Math.abs(p.col)+Math.abs(p.row)).toBe(1)
      expect(p.via).toBe('0,0')
      expect(nextParcel(v,'lodge')).toEqual(p)
      expect(v.civic.land.plots.every(x=>x===null)).toBe(true)
      addStreet(v,'lodge')
      audit(v)
    }
  })
  it('先沿营地拓街，再分别开井、建渔台、通桥、混建新旧设施，工地门口均可达',()=>{
    for(const seed of [61,78,123,345,140042,364950]){
      const v=begin(seed,1,3).v
      for(let i=0;i<6;i++)addStreet(v,i%2?'mill':'garden')
      expect(v.expansion.lots.every(p=>!bank(p.col))).toBe(true)
      const early=structuredClone(v.expansion.lots)
      for(const id of seed%2?[6,1]:[1,6])complete(v,id)
      expect(geography(v).lots[6].col).toBe(1)
      expect(geography(v).lots[6].row).not.toBe(0)
      audit(v)
      complete(v,3)
      for(const i of [4,0,7,5,2,8,10,9]){
        addStreet(v,'market')
        complete(v,i)
      }
      audit(v)
      expect(v.expansion.lots.slice(0,6)).toEqual(early)
    }
  },18000)
  it('不能把新的街巷接到虚构门牌或重复地块上',()=>{
    const v=begin(61,1).v
    addStreet(v,'mill');addStreet(v,'lodge')
    const p=v.expansion.lots[1]
    p.via=address(p)
    expect(validParcel(v,1)).toBe(false)
    Object.assign(p,v.expansion.lots[0])
    expect(validParcel(v,1)).toBe(false)
    Object.assign(p,geography(v).parcel(2,0))
    expect(validParcel(v,1)).toBe(false)
  })
  it('迁入 v9 未通桥时的对岸河谷工地，保留工序并在近岸找邻街',()=>{
    const v=begin(61,1).v
    const id=region(v.seed).lots.findIndex((p,i)=>i>=plots.length&&bank(p.col))
    expect(id).toBeGreaterThanOrEqual(plots.length)
    v.valley.lots.push({plot:id-plots.length,kind:'garden',stage:2,variant:0,worker:'',reason:'',at:0,tier:0,turn:1})
    const jobs=structuredClone(v.valley.lots)
    inheritLand(v,true)
    expect(v.valley.lots).toEqual(jobs)
    expect(bank(geography(v).lots[id].col)).toBe(false)
    audit(v)
    addStreet(v,'market')
    audit(v)
  })
  it('旧村切入新路网时不改门牌，河谷工程未做完也能接入新街',()=>{
    for(const day of [15,40,120]){
      const r=beginLegacy(61,1)
      rehearse(r,day)
      const v=r.v,old=settlements(v)
      v.civic.free.active=true
      expect(settlements(v)).toEqual(old)
      audit(v)
      addStreet(v,'clinic')
      expect(settlements(v).slice(0,old.length)).toEqual(old)
      audit(v)
    }
  },14000)
})