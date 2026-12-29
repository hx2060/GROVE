import {it,expect} from 'vitest'
import {originalMask} from '../src/growth'
import {TILE,tiles,extent,H,ground,houses,fields,bridge,river,pathDistance} from '../src/world'

it('covers the full landscape with 16px cells',()=>{
  expect(tiles.length*TILE).toBe(H)
  expect(tiles.every(row=>row.length*TILE===extent)).toBe(true)
})
it('continues the road across both banks for the entire bridge width',()=>{
  for(let y=bridge.y-8;y<=bridge.y+8;y++){
    const {left,right}=river(y)
    expect(left).toBeGreaterThan(bridge.x-bridge.span/2)
    expect(right).toBeLessThan(bridge.x+bridge.span/2)
  }
  for(let x=bridge.x-50;x<=bridge.x+50;x++){
    expect(['path','deck']).toContain(ground(x,bridge.y))
  }
})
it('puts the doorstep of each cottage on its approach path',()=>{
  for(const {x,y} of houses)expect(ground(x,y+4)).toBe('path')
})
it('reserves separate crop cells clear of footpaths and water',()=>{
  const cells=new Set<string>()
  for(const f of fields)for(let i=0;i<f.cols;i++)for(let j=0;j<f.rows;j++){
    const x=f.x+i*TILE,y=f.y+j*TILE
    expect(ground(x,y)).toBe('field')
    expect(pathDistance(x,y)).toBeGreaterThanOrEqual(8)
    expect(cells.has(x+','+y)).toBe(false)
    cells.add(x+','+y)
  }
  expect(cells.size).toBe(64)
})
it('keeps the demonstration watering positions on the footpaths',()=>{
  for(const f of fields.slice(1))for(let row=0;row<f.rows;row++)
    expect(ground(f.x-TILE,f.y+row*TILE+4)).toBe('path')
})

it('joins the mill to the woodland track and protects the pond',()=>{
  for(let x=588;x<=680;x++){
    expect(ground(x,159)).toBe('path')
    expect(pathDistance(x,159,originalMask(6))).toBeLessThan(0)
  }
  expect(ground(950,246)).toBe('water')
  expect(pathDistance(-1,179)).toBe(Infinity)
  expect(pathDistance(extent,179)).toBe(Infinity)
})
