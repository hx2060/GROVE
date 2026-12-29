import {expect,it} from 'vitest'
import {Village} from '../src/village'
import {newTrends,receiveFodder,updateTrends,validTrends} from '../src/economy'
import {needs} from '../src/cooperation'
import {Rewards,samples} from '../src/calendar'
import {resumeEarned} from '../src/journal'
import {land} from '../src/growth'
import {node} from '../src/navigation'

function reload(v:Village){
  return Village.restore(JSON.parse(JSON.stringify(v.snapshot())))
}
it('bundles crop residues only on arrival, carries halves across saves and respects capacity',()=>{
  let v=new Village(8,2)
  receiveFodder(v,'南瓜')
  expect([v.hay,v.trends.straw]).toEqual([0,0])
  receiveFodder(v,'面粉')
  expect(v.hay).toBe(0)
  v=reload(v)
  receiveFodder(v,'甘蓝')
  expect([v.hay,v.trends.straw]).toEqual([1,0])
  receiveFodder(v,'胡萝卜')
  expect(v.hay).toBe(4)
  for(let i=0;i<8;i++)receiveFodder(v,'胡萝卜')
  expect(v.hay).toBe(18)
  expect(v.trends.deliveredHay).toBe(18)
})
it('does not flip a standing crop on a brief dip or while a sowing job is already claimed',()=>{
  const v=new Village(8)
  v.trends={...newTrends(),fieldAge:19,harvests:4}
  for(let i=0;i<4;i++){v.clock+=16;updateTrends(v)}
  expect(v.trends.nextCrop).toBe('')
  v.hay=4
  v.clock+=16;updateTrends(v)
  expect(v.trends.shortage).toBe(0)
  v.hay=0
  for(let i=0;i<5;i++){v.clock+=16;updateTrends(v)}
  expect(v.trends.nextCrop).toBe('胡萝卜')
  expect(v.crops[1]).toBe('甘蓝')
  v.rows[4].stage=0
  expect(needs(v).some(n=>n.key==='row4')).toBe(false)
  for(const row of v.rows.slice(4,8))row.stage=0
  v.team[0].job={kind:'sow',id:4,key:'row4',left:false,title:'播种',target:v.team[0].pos,duration:9,priority:4}
  updateTrends(v)
  expect(v.crops[1]).toBe('甘蓝')
  v.team[0].job=null
  updateTrends(v)
  expect(v.crops[1]).toBe('胡萝卜')
})
it('rotates the crop after the entire previous crop has been taken and can later return to cabbage',()=>{
  let v=new Village(8,2)
  v.climate=samples[1]
  let previous=v.crops[1],changes=0
  for(let i=0;i<7200&&changes<2;i++){
    const rowsBefore=v.rows.slice(4,8).map(r=>r.stage)
    v.step()
    if(previous!==v.crops[1]){
      expect(rowsBefore).toEqual([0,0,0,0])
      v=reload(v);previous=v.crops[1];changes++
      expect(v.trends.rotations).toBe(changes)
    }
    const cargo=v.team.filter(w=>['小麦','甘蓝','胡萝卜','南瓜','面粉'].includes(w.cargo)).length
    if(v.harvested+1!==v.delivered+v.stock.length+v.localUse+cargo)throw Error('Crop balance')
  }
  expect(changes).toBe(2)
  expect(previous).toBe('甘蓝')
  expect(v.trends.deliveredHay).toBeGreaterThan(0)
},15000)
it('freezes planning observations and the crop clock through alarms and rejects corrupt records',()=>{
  let v=new Village(8,0)
  v.advance(50)
  const ledger=structuredClone(v.trends)
  expect(v.requestRaid(2)).toBe(true)
  v.advance(60)
  v=reload(v)
  expect(v.trends).toEqual(ledger)
  v.trends.lowHay=2
  expect(validTrends(v.trends)).toBe(false)
  expect(()=>reload(v)).toThrow()
})
it('lets an earned second step wait for the survey, including a change of site and a reload',()=>{
  let v=new Village(8,1)
  const rewards=new Rewards()
  rewards.days=v.permitsUsed+2
  expect(resumeEarned(v,rewards)).toBe(true)
  for(let t=0;t<1000&&!v.editable;t++)v.step()
  expect(v.editable).toBe(true)
  expect(resumeEarned(v,rewards)).toBe(false)
  const alt=v.suggestions().find(d=>d.plot!==v.site!.plot)!
  expect(v.revise(alt.plot,alt.design)).toBe(true)
  let visited=false,reloaded=false
  for(let t=0;t<2000&&v.reflag;t++){
    const worker=v.team.find(w=>w.job?.key==='reflag')
    if(worker&&!worker.path.length)visited=worker.pos===node(...land[alt.plot].stand)
    if(worker&&!reloaded){v=reload(v);reloaded=true}
    if(resumeEarned(v,rewards))throw Error('Spent permit while moving stakes')
    v.step()
  }
  expect(visited&&reloaded).toBe(true)
  expect(v.reflag).toBe(false)
  expect(v.permitsUsed).toBe(rewards.days-1)
  v.advance(12)
  expect(resumeEarned(v,rewards)).toBe(true)
  v.advance(150)
  expect(v.site?.stage).toBe(2)
  expect(v.permitsUsed).toBe(rewards.days)
})
it('handles an in-flight reroute and a manual second step without crediting an abandoned stake',()=>{
  let v=new Village(8,1)
  v.requestBuild();v.advance(150)
  const old=v.site!.plot
  const a=v.suggestions().find(p=>p.plot!==old)!
  const b=v.suggestions().find(p=>p.plot!==old&&p.plot!==a.plot)!
  expect(v.revise(a.plot,a.design)).toBe(true)
  for(let t=0;t<500&&!v.team.some(w=>w.job?.key==='reflag');t++)v.step()
  expect(v.revise(b.plot,b.design)).toBe(true)
  expect(v.requestBuild()).toBe(true)
  v=reload(v);v.advance(240)
  expect(v.site).toMatchObject({plot:b.plot,design:b.design,stage:2})
  expect(v.reflag).toBe(false)
  expect(v.permitsUsed).toBe(42)
})
