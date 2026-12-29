import {it,expect} from 'vitest'
import {designs,land,plots,phases,allowed,type Plot,type Design} from '../src/growth'
import {action,Village} from '../src/village'
import {node} from '../src/navigation'
import {siteProgress,stageDetail,twoStops,siteMotion} from '../src/worksite'

const roundTrip=(v:Village)=>Village.restore(JSON.parse(JSON.stringify(v.snapshot())))

it('recovers one wood on the first clearing stop and none on the well or while waiting',()=>{
  let v=new Village(1,17)
  expect(v.requestBuild()).toBe(true)
  v.advance(90)
  expect(v.editable).toBe(true)
  if(v.site?.plot!=='brook')expect(v.revise('brook','wheat')).toBe(true)
  expect(v.team).toHaveLength(1)
  expect(v.requestBuild()).toBe(true)
  const yields:number[]=[]
  for(let n=0;n<720&&v.work!=='idle';n++){
    const w=v.team[0],before=v.wood
    const last=w.job?.kind==='clear'&&!w.path.length&&w.elapsed===w.job.duration-1
    if(last)v=roundTrip(v)
    v.step()
    if(last)yields.push(v.wood-before)
  }
  expect(yields).toEqual([1,0])
  expect(v.site?.stage).toBe(2)
  v=roundTrip(v)
  for(let n=0;n<600;n++){
    v.step()
    if(v.team.some(w=>w.job?.key==='construction'))throw Error('Repeated a finished operation')
  }
  expect(v.site?.stage).toBe(2)
})

it('describes every phase of the fourteen buildings and names their own operations',()=>{
  const plans=(Object.keys(designs) as Design[]).map(design=>{
    const ops=phases.map((_,i)=>stageDetail(design,i))
    expect(new Set(ops).size).toBe(phases.length)
    expect(ops.every(Boolean)).toBe(true)
    expect(stageDetail(design,5)).toBe('')
    return ops.join('/')
  })
  expect(new Set(plans).size).toBe(plans.length)
})

const examples:[Plot,Design][]=plots.flatMap(plot=>allowed[plot].map(design=>[plot,design] as [Plot,Design]))
it.each(examples)('builds %s as %s with real crews, five permissions and two material runs',(plot,design)=>{
  let v=new Village(Math.min(plots.indexOf(plot),8),17)
  const start=v.permitsUsed
  expect(siteProgress(v)).toBeNull()
  let loads=0,unloads=0
  for(let i=0;i<phases.length;i++){
    expect(v.requestBuild()).toBe(true)
    expect(v.requestBuild()).toBe(false)
    const stops=twoStops(v.site!)?2:1
    let last=0,secondSaved=false
    const visited=new Set<number>()
    for(let n=0;n<1200&&v.work!=='idle';n++){
      const s=v.site!,p=siteProgress(v)!
      if(p.done!==i||p.ratio<last||p.ratio<0||p.ratio>1||!p.detail)throw Error(JSON.stringify({s,p,last}))
      last=p.ratio
      const w=v.team.find(w=>w.job?.key==='construction'&&!w.path.length)
      if(w){
        const j=w.job!
        if(j.kind==='supply'||j.kind==='unload'){
          if(w.elapsed===0){
            if(j.kind==='supply')loads++
            else {unloads++;expect(w.cargo).toBe('建材')}
          }
        }else if(w.elapsed===0){
          visited.add(w.pos)
          expect(action(w,0,v)).toBe(siteMotion(s))
          if(i===2||i===3)expect(s.delivered).toBe(true)
        }
      }
      if(s.part===1&&!secondSaved){
        expect(stops).toBe(2)
        if(i===2||i===3){
          const broken=structuredClone(v.snapshot())
          broken.world.site!.delivered=false
          expect(()=>Village.restore(broken)).toThrow()
        }
        v=roundTrip(v)
        expect(siteProgress(v)).toEqual(p)
        secondSaved=true
      }
      v.step()
    }
    expect(v.work).toBe('idle')
    expect(visited.size).toBe(stops)
    if(i>0)expect(visited.has(node(...land[plot].stand))).toBe(true)
    if(stops===2)expect(visited.has(node(...land[plot].annex!.stand))).toBe(true)
    expect(v.permitsUsed).toBe(start+i+1)
    if(!i&&(v.site?.plot!==plot||v.site.design!==design))expect(v.revise(plot,design)).toBe(true)
    if(i<4){
      const snapshot=JSON.stringify(v.site)
      v.advance(i===1?150:3)
      expect(JSON.stringify(v.site)).toBe(snapshot)
      expect(siteProgress(v)).toMatchObject({done:i+1,total:5,ratio:0,label:stageDetail(design,i+1)})
    }
  }
  expect(v.lastBuilt).toMatchObject({plot,design})
  expect(siteProgress(v)).toBeNull()
  expect([loads,unloads]).toEqual([2,2])
})
