import {SeededRng,hashSeed} from './rng'
import {plots,designs} from './growth'
import type {Village} from './village'
import {valleyNames} from './valley'

export type XY={x:number,y:number}
export const width=4096,height=4096
export const lands=['常青森林','赤金沙漠','霜白雪原','紫晶矿山']
export const outposts=['护林站','绿洲驿站','雪林猎屋','晶石矿洞']
export const yields=['日采 2 份鲜果，运抵入库','日取 4 份水，运抵入库','每日冰钓 2 份鲜鱼，运抵入库','每 3 天产 6 份矿石，运抵修补工具']
export const outpostKinds=['grove','oasis','hut','mine']
export const steps=['踏勘插旗','清林修路','搭起梁架','落成启用']
export const dist=(a:XY,b:XY)=>Math.hypot(a.x-b.x,a.y-b.y)
const sq=(n:number)=>n*n
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n))
export function geography(seed:number){
  const r=new SeededRng(hashSeed('溪桥河谷·'+(seed>>>0)))
  const hub={x:2048+r.int(-150,150),y:2048+r.int(-135,135)}
  const side=r.pick([-1,1]),phase=r.next()*6.28
  // One bank for the old square, one for the quays. The river is constrained
  // only in town, leaving its course in the wilderness free to meander.
  const river=Array.from({length:height},(_,y)=>{
    const u=y-hub.y,s=clamp((Math.abs(u)-300)/560,0,1)
    const bend=6*Math.sin(u/60+phase)+2*Math.sin(u/21+phase)
    const wild=232*Math.sin(u/289+phase)+80*Math.cos(u/123)+17*Math.cos(u/29)+5*Math.sin(u/9)
    return {x:hub.x+side*176+Math.round(bend+wild*s),half:Math.round(16+2*Math.cos(y/27+phase)+s*(19+11*Math.cos(u/45)))}
  })
  const angle=r.next()*Math.PI*2
  const regions=lands.map((_,i)=>{
    const a=angle+i*Math.PI/2+(r.next()-.5)*.38
    const range=r.int(1320,1540)
    return {x:hub.x+Math.round(range*Math.cos(a)),y:hub.y+Math.round(range*Math.sin(a)),scale:r.int(780,1020)}
  })
  const lakes:{x:number,y:number,rx:number,ry:number}[]=[]
  for(let i=0;i<42;i++){
    const p={x:r.int(157,width-157),y:r.int(138,height-138),rx:r.int(72,203),ry:r.int(57,153)}
    if(dist(p,hub)>720&&lakes.every(k=>dist(p,k)>330)&&regions.every(k=>dist(p,k)>254))lakes.push(p)
  }
  const rows=river.map((_,y)=>lakes.filter(p=>Math.abs(p.y-y)<=p.ry).map(p=>({
    left:p.x+12*Math.sin(y/23+phase),size:Math.sqrt(1-sq((p.y-y)/p.ry))*p.rx+5*Math.cos(y/10+phase)
  })))
  function shore(x:number,y:number){
    y=clamp(Math.round(y),0,height-1)
    let v=river[y].half-Math.abs(x-river[y].x)
    for(const p of rows[y])v=Math.max(v,Math.round(p.size-Math.abs(x-p.left)))
    return v
  }
  function biome(x:number,y:number){
    const range=sq(x-hub.x)+sq(y-hub.y)
    if(range<sq(512))return 0
    const u=x+74*Math.sin(y/137+phase)+23*Math.cos((x+y)/32)+6*Math.sin(y/9)
    const v=y+83*Math.cos(x/125+phase)+19*Math.cos((x-y)/24)+5*Math.cos(x/8)
    let value=clamp((sq(780)-range)/346256,0,1),id=0
    for(let k=1;k<4;k++){
      const p=regions[k]
      const weight=1-(sq(p.x-u)+sq(p.y-v))/sq(p.scale)
      if(weight>value){id=k;value=weight}
    }
    return id
  }
  const stations=regions.map((p,i)=>{
    let best:XY|undefined,score=Infinity
    for(let j=0;j<540;j++){
      const x=p.x+r.int(-216,216),y=p.y+r.int(-214,214)
      if(x<140||x>=width-140||y<150||y>=height-150||biome(x,y)!==i||
        ![-48,-24,0,24,48].every(d=>shore(x,y+d)<-74))continue
      const cost=dist({x,y},p)*.32+dist({x,y},hub)*.47+(i===1?-shore(x,y)*.56:0)+r.int(0,58)
      if(cost<score){score=cost;best={x,y}}
    }
    if(!best)throw Error('Unreachable outpost on map '+seed)
    return best
  })
  // Preserve actual doorways and frontage. Each house belongs to a lane.
  // Mirrored banks, crooked lanes and small variations in block depth come
  // from the seed. Neither opening order nor a reload moves an existing plot.
  const positions:number[][]=[
    [-1,0],[1,0],[1,-1],[2,0],[3,-1],[0,-1],[2,1],[1,1],[-1,2],[0,2],[1,2],
    [-2,-1],[-1,-1],[2,-1],[3,0],[3,1],[3,2],[-2,0],[-2,1],[-1,1],[0,1],[-2,2],[2,2]]
  for(const [a,b] of [[2,5],[8,10],[11,17],[12,19],[13,22],[14,16],[15,18],[20,19],[21,18]]){
    if(r.next()>.5)[positions[a],positions[b]]=[positions[b],positions[a]]
  }
  // An orchard or workshop can extend the western fringe, no extra road grid.
  if(r.next()<.54)positions.find(p=>p[0]===3&&p[1]===2)!.splice(0,2,-3,r.pick([0,1]))
  const lane=(row:number,x:number)=>hub.y+row*104+46+Math.round(8*Math.sin((x-hub.x)/84+phase+row*.65)+5*Math.sin(x/35+row*.62)+2*Math.cos(x/18+row))
  const column=(col:number)=>hub.x+side*(col*105+(col>=2?37:0))
  const lots=positions.map(([col,row])=>{
    const x=column(col)+r.int(-4,4)+(col<0?Math.round(Math.sin(row*2+phase)*6):0)
    return {x,y:lane(row,x)-46+r.int(-3,3),col,row}
  })
  const center={x:hub.x+side*(lots.some(l=>l.col===-3)?12:60),y:hub.y+42}
  // Assign the four entrances together so that simultaneous full carts
  // can never occupy the same gate, even for diagonal constellations.
  const bank=(sign:number)=>{
    const col=sign===side?3:Math.min(...lots.map(l=>l.col))
    const x=column(col)+sign*78
    return {x,y:lane(0,x)}
  }
  const gatesAround=[bank(1),{x:hub.x-side*53,y:hub.y+298},bank(-1),{x:hub.x-side*53,y:hub.y-207}]
  const rotations=gatesAround.map((_,offset)=>stations.map((_,i)=>gatesAround[(i+offset)%4]))
  const travel=(gates:XY[])=>gates.reduce((sum,p,i)=>sum+dist(p,stations[i]),0)
  const gates=rotations.sort((a,b)=>travel(a)-travel(b))[0]
  return {width,height,hub,center,side,seed,stations,gates,lots,biome,shore,lane,column,river}
}
export type Region=ReturnType<typeof geography>
let cache:Region|undefined
export function region(seed:number){
  if(cache?.seed!==seed)cache=geography(seed)
  return cache
}
export function newFrontier(){
  return {order:[] as number[],target:-1,grants:0,streak:0,best:0,lastSuccess:-1}
}
export function validFrontier(v:Village){
  const f=v.frontier
  if(!f||!Array.isArray(f.order)||f.order.length>16||!Number.isSafeInteger(f.grants)||f.grants<0||
    f.grants>v.valley.days||f.order.length!==Math.min(16,Math.floor(f.grants/3)))return false
  if(!Number.isSafeInteger(f.streak)||!Number.isSafeInteger(f.best)||!Number.isSafeInteger(f.lastSuccess)||
    f.streak<0||f.best<f.streak||f.best>f.grants||f.lastSuccess< -1||
    (f.best===0)!==(f.lastSuccess===-1))return false
  const legal=(n:number)=>Number.isInteger(n)&&n>=0&&n<4
  return f.order.every(legal)&&lands.every((_,i)=>stage(v,i)<=4)&&
    (f.target===-1||legal(f.target)&&stage(v,f.target)<4)
}
export const stage=(v:Village,i:number)=>v.frontier.order.filter(n=>n===i).length
export function nextStation(v:Village){
  const {grain,fruit,fish,water}=v.life.stock,n=v.team.length
  const g=region(v.seed)
  const costs=[grain+fruit+fish<n?150:grain+fruit+fish<2*n?77:34,water<n?165:water<2*n?90:32,
    fish<3?48:25,v.pantry.tools===0&&v.has('hill')?66:32]
  const score=(i:number)=>costs[i]+stage(v,i)*31-dist(g.hub,g.stations[i])/35+(v.frontier.target===i?48:0)
  return [0,1,2,3].filter(i=>stage(v,i)<4).sort((a,b)=>score(b)-score(a))[0]??-1
}
export const streakDays=[3,7,14,28]
export const streakGifts=['樱树扎根','石泉花篱','花灯长街','村庄庆典']
export const giftTier=(v:Village)=>streakDays.filter(n=>n<=v.frontier.best).length
export function explore(v:Village,day:number){
  const f=v.frontier
  f.streak=f.lastSuccess!==-1&&day===f.lastSuccess+1?f.streak+1:1
  f.best=Math.max(f.best,f.streak)
  f.lastSuccess=day
  if(++v.frontier.grants%3!==0||v.frontier.order.length>=16)return
  const i=nextStation(v)
  v.frontier.order.push(i)
  if(stage(v,i)===4&&v.frontier.target===i)v.frontier.target=-1
}
export type Hamlet=XY & {id:number,kind:string,name:string,phase:number,variant:number}
export function settlements(v:Village,g=region(v.seed)){
  const list:Hamlet[]=[{...g.hub,id:-1,name:giftTier(v)?'樱树广场':'林间营地',kind:'camp',phase:4,variant:v.seed%4}]
  for(const d of [...v.built,...(v.site?[v.site]:[])]){
    const id=plots.indexOf(d.plot)
    list.push({...g.lots[id],id,kind:d.design,name:designs[d.design].name,phase:'stage'in d?
      [1,1,2,2,3,4][Number(d.stage)]:4,variant:(v.seed+id)%4})
  }
  for(const l of v.valley.lots){
    const id=11+l.plot
    list.push({...g.lots[id],id,kind:l.kind,name:valleyNames[l.kind],phase:l.stage,variant:l.variant})
  }
  for(let i=0;i<4;i++)if(stage(v,i))list.push({...g.stations[i],id:23+i,name:outposts[i],kind:outpostKinds[i],phase:stage(v,i),variant:i})
  return list
}
