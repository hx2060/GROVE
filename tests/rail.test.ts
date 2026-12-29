import {it,expect} from 'vitest'
import {corridor} from '../src/corridors'
import {dist,geography,region} from '../src/frontier'

it('avoids the mine lake on map 61 with a short level bridge and a straight village approach',()=>{
  const g=region(61),rail=corridor(g,3)
  const wet=rail.points.filter(p=>g.shore(p.x,p.y)>=0)
  expect(wet.length).toBeGreaterThan(0)
  expect(wet.length).toBeLessThan(70)
  expect(wet.every(p=>p.y===wet[0].y)).toBe(true)
  expect(rail.points.slice(-120).every(p=>p.x===rail.end.x)).toBe(true)
  expect(rail.points.some(p=>Math.abs(Math.sin(2*p.angle))>.7)).toBe(true)
  expect(rail.length).toBeGreaterThan(dist(rail.at(0),rail.end))
  expect(corridor(g,3)).toBe(rail)
  const replay=corridor(geography(61),3)
  expect(replay.stop).toEqual(rail.stop)
  expect(replay.at(.36)).toEqual(rail.at(.36))
})

it('keeps stations, freight and approach roads connected while avoiding lakes on all four lines',()=>{
  const seeds=[...Array.from({length:48},(_,i)=>i),2022,2079,2856,3422,6417,6586,6856,0xffffffff]
  for(const seed of seeds){
    const g=region(seed)
    for(let i=0;i<4;i++){
      const route=corridor(g,i),{stop,entrance,points}=route
      expect(stop).toBeDefined()
      expect(g.biome(stop!.x,stop!.y)).toBe(i)
      expect(stop!.x===entrance.x||stop!.y+14===entrance.y).toBe(true)
      expect(dist(stop!,entrance)).toBeGreaterThan(98)
      expect(route.at(1)).toMatchObject(g.gates[i])
      const end=route.at(1)
      expect(Math.abs(Math.sin(2*end.angle))).toBeLessThan(.001)
      let length=0,longestStep=0,invalid=0
      for(let j=1;j<points.length;j++){
        const p=points[j],step=dist(p,points[j-1])
        longestStep=Math.max(longestStep,step)
        length+=step
        if(g.shore(p.x,p.y)<0)continue
        const row=g.river[Math.round(p.y)]
        if(Math.abs(p.x-row.x)>row.half||Math.abs(Math.sin(p.angle))>.001)invalid++
      }
      expect(invalid).toBe(0)
      expect(longestStep).toBeLessThanOrEqual(1.001)
      expect(Math.abs(route.length-length)).toBeLessThan(.5)
    }
  }
})
