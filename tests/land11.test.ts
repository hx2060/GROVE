import {describe,it,expect} from 'vitest'
import {beginLegacy as begin,rehearse} from '../src/day10'
import {geography,surveyLand,commitLand,endSurvey,inheritLand,validateLand} from '../src/land11'
import {settlements,region,isPost} from '../src/frontier'
import {corridor} from '../src/corridors'
import {streets} from '../src/streets'
import {walkLength} from '../src/paths10'
import {address} from '../src/parcel-links'
import {valleyOptions,grantValley} from '../src/valley'
import {Village} from '../src/village'
import {pack,unpack} from '../src/vault'

describe('v11 逐班勘地与落址',()=>{
  it('勘探、未派工及轮休不锁定地址，新的河谷用途不受旧槽位清单限制',()=>{
    const r=begin(61,1)
    expect(r.v.civic.land.plots.every(p=>p===null)).toBe(true)
    const original=pack(r)
    surveyLand(r.v)
    geography(r.v)
    expect(valleyOptions(r.v,0)).toHaveLength(8)
    expect(valleyOptions(r.v,12)).toHaveLength(0)
    endSurvey(r.v)
    expect(pack(r)).toEqual(original)
    rehearse(r,2,'休息')
    expect(r.v.civic.land.plots.every(p=>p===null)).toBe(true)
    rehearse(r,1)
    const placed=settlements(r.v).filter(h=>h.id>=0&&!isPost(h.id))
    expect(r.v.civic.land.plots.filter(Boolean)).toHaveLength(placed.length)
    expect(placed.length).toBeGreaterThan(0)
  })
  it('同一河流、地貌、出入口和铁路，不同目标及人物能形成不同街区',()=>{
    const plans=[begin(61,1),begin(61,1),begin(61,1,83)]
    rehearse(plans[0],106,'保持')
    rehearse(plans[1],106,'优秀')
    rehearse(plans[2],106,'保持')
    const maps=plans.map(r=>geography(r.v))
    for(const g of maps){
      expect(g.river).toBe(maps[0].river)
      expect(g.gates).toBe(maps[0].gates)
      expect(corridor(g,3)).toBe(corridor(maps[0],3))
      expect(new Set(g.lots.map(address)).size).toBe(23)
    }
    const ids=maps.map(g=>g.lots.map(address).join('|'))
    expect(new Set(ids).size).toBe(3)
    expect(maps[0].lots.map(address).sort()).not.toEqual(maps[1].lots.map(address).sort())
  },18000)
  it('改变近期习惯和季节不会搬迁已落址的建筑，读档后的新候选也相同',()=>{
    const r=begin(78,1)
    rehearse(r,17,'保持')
    const early=structuredClone(r.v.civic.land.plots)
    const copy=unpack(pack(r))
    expect(geography(r.v).lots).toEqual(geography(copy.v).lots)
    rehearse(copy,81,'优秀')
    for(const [id,p] of early.entries())if(p)expect(copy.v.civic.land.plots[id]).toEqual(p)
    expect(validateLand(copy.v)).toBe(true)
    const land=copy.v.civic.land.plots
    land[0]={...land[1]!}
    expect(validateLand(copy.v)).toBe(false)
    expect(()=>pack(copy)).toThrow()
  })
  it('新主街、合院、扩建和多个货栈的门口都可达，除正桥外不穿河',()=>{
    for(const seed of [61,78,1095]){
      const r=begin(seed,1)
      rehearse(r,115)
      const v=r.v,g=geography(v),lots=settlements(v)
      for(const h of lots)expect(Number.isFinite(walkLength(v,-1,h.id))).toBe(true)
      const roads=streets(g,v,lots)
      expect(roads.quay).toBeDefined()
      for(const road of roads.roads)for(let i=1;i<road.points.length;i++){
        const a=road.points[i-1],b=road.points[i]
        expect(a.x===b.x||a.y===b.y).toBe(true)
        if(a.y===b.y&&a.y===roads.quay!.y)continue
        const dx=b.x-a.x,dy=b.y-a.y,n=Math.max(Math.abs(dx),Math.abs(dy))
        for(let t=0;t<=n;t+=4)if(g.shore(a.x+t*Math.sign(dx),a.y+t*Math.sign(dy))>=0)
          throw Error('unexpected water crossing in village '+seed)
      }
    }
  },18000)
  it('v10 已占地块按旧址继承，未占地块保留选择权',()=>{
    const v=new Village(11,78)
    for(let i=0;i<11;i++)grantValley(v)
    v.civic.active=true
    const original=region(v.seed)
    inheritLand(v)
    expect(validateLand(v)).toBe(true)
    expect(v.civic.land.plots.some(p=>!p)).toBe(true)
    for(const [id,p] of v.civic.land.plots.entries())if(p)expect(p).toEqual(original.lots[id])
  })
  it('乱序派工仍保留桥位与可用码头，不把同一块地发给两个岗位',()=>{
    for(const seed of [140042,364950,401734,61]){
      const v=begin(seed,1).v
      for(let i=0;i<23;i++){
        const ids=geography(v).lots.map((_,id)=>id).filter(id=>!v.civic.land.plots[id])
        surveyLand(v)
        commitLand(v,ids[(seed+i*13)%ids.length])
        endSurvey(v)
        v.civic.identity.days++
      }
      const places=geography(v).lots
      expect(new Set(places.map(address)).size).toBe(23)
      expect(address(places[3])).toBe('2,0')
      expect(places[6].col).toBe(2)
    }
  })
})
