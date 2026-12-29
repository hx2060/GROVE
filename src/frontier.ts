import {SeededRng,hashSeed} from './rng'
import {plots,designs} from './growth'
import type {Village} from './village'
import {valleyNames} from './valley'

export type XY={x:number,y:number}
export const width=2048,height=1664
export const lands=['常青森林','赤金沙漠','霜白雪原','紫晶矿山']
export const outposts=['护林站','绿洲驿站','雪林猎屋','晶石矿洞']
export const yields=['每天提供 2 份鲜果','每天提供 4 份水','冰钓每天提供 2 份鲜鱼','每 3 天补充 6 次工具']
export const outpostKinds=['grove','oasis','hut','mine']
export const steps=['踏勘插旗','清林修路','搭起梁架','落成启用']
export const dist=(a:XY,b:XY)=>Math.hypot(a.x-b.x,a.y-b.y)
export type WildMap={width:number,height:number,hub:XY,seed:number,biomes:Uint8Array,water:Int16Array}
const sq=(n:number)=>n*n
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n))
export function geography(seed:number){
  const r=new SeededRng(hashSeed('溪桥大地·'+(seed>>>0)))
  const hub={x:1024+r.int(-135,135),y:832+r.int(-105,105)}
  const angle=r.next()*6.28
  const regions=lands.map((_,i)=>{
    const a=angle+i*1.570796+(r.next()-.5)*.34
    return {x:1024+Math.round(775*Math.cos(a)),y:832+Math.round(614*Math.sin(a)),scale:r.int(488,578)}
  })
  const phase=r.next()*6.28,side=r.pick([-1,1])
  const skew=(r.next()-.5)*.64
  const bend=(y:number)=>120*Math.sin(y/218+phase)+36*Math.sin(y/71-phase)+8*Math.sin(y/22+phase)+2*Math.sin(y/6)
  const intercept=hub.x+side*r.int(155,215)-bend(hub.y)
  const river=Array.from({length:height},(_,y)=>({
    x:Math.round(intercept+skew*(y-hub.y)+bend(y)),half:Math.round(25+7*Math.sin(y/100)+5*Math.cos(y/31+phase))}))
  const lakes:XY[]=[]
  for(let i=0;i<9;i++){
    const p={x:r.int(92,width-92),y:r.int(92,height-92)}
    if(dist(p,hub)>366&&lakes.every(k=>dist(p,k)>230))lakes.push(p)
  }
  const rows=river.map((_,y)=>lakes.filter(p=>Math.abs(p.y-y)<=87).map(p=>({
    left:p.x+9*Math.sin(y/19+phase),size:Math.sqrt(87**2-sq(p.y-y))*1.18+5*Math.cos(y/10+phase)
  })))
  function shore(x:number,y:number){
    let v=river[y].half-Math.abs(x-river[y].x)
    for(const p of rows[y])v=Math.max(v,Math.round(p.size-Math.abs(x-p.left)))
    return v
  }
  function biome(x:number,y:number){
    const u=x+43*Math.sin(y/87+phase)+14*Math.cos((x+y)/32)+6*Math.sin(y/9)
    const v=y+53*Math.cos(x/105+phase)+16*Math.cos((x-y)/24)+5*Math.cos(x/8)
    let value=Math.max(0,.93-(sq(x-hub.x)+sq(y-hub.y))/235000),id=0
    for(let k=1;k<4;k++){
      const p=regions[k]
      const weight=1-(sq(p.x-u)+sq(p.y-v))/sq(p.scale)
      if(weight>value){id=k;value=weight}
    }
    return id
  }
  const occupied=[hub]
  function free(x:number,y:number){
    return x>=84&&x<width-84&&y>=90&&y<height-84&&
      [-42,-22,0,22,42].every(d=>shore(x,y+d)<-52)&&
      occupied.every((p,i)=>sq(p.x-x)+sq(p.y-y)>sq(i?117:143))
  }
  // Select actual buildable patches on this seed, with waterside trades
  // preferring short trips to the bank. Plot identity stays stable on reload.
  const lots=Array.from({length:23},(_,i)=>{
    const radius=145+Math.sqrt(i)*62
    const bank=[1,3,6,7,10,13,14,19,20].includes(i)
    let best:XY|undefined,score=Infinity
    for(let j=0;j<440||(!best&&j<8000);j++){
      const a=r.next()*6.283185,range=r.int(135,Math.min(650,Math.round(radius+60+j*.42)))
      const x=hub.x+Math.round(range*Math.cos(a)),y=hub.y+Math.round(range*Math.sin(a))
      if(!free(x,y))continue
      const harsh=biome(x,y)!==0
      const farmland=[1,2,4,8,10].includes(i)
      const cost=Math.abs(range-radius)+(bank?-shore(x,y)*1.5:0)+r.int(0,64)+(harsh&&farmland?320:0)
      if(cost<score){score=cost;best={x,y}}
    }
    if(!best)throw Error('No dry patch on map '+seed)
    occupied.push(best)
    return best
  })
  const stations=regions.map((p,i)=>{
    let best:XY|undefined,score=Infinity
    for(let j=0;j<750||(!best&&j<8000);j++){
      const x=clamp(p.x+r.int(-338,338),95,width-95),y=clamp(p.y+r.int(-304,304),95,height-95)
      if(!free(x,y)||biome(x,y)!==i)continue
      const cost=dist({x,y},p)*.38+dist({x,y},hub)*.52+(i===1?-shore(x,y):0)+r.int(0,115)
      if(cost<score){score=cost;best={x,y}}
    }
    if(!best)throw Error('No dry patch on map '+seed)
    occupied.push(best)
    return best
  })
  return {width,height,hub,seed,stations,lots,biome,shore}
}
export type Region=ReturnType<typeof geography>
let cache:Region|undefined
export function region(seed:number){
  if(cache?.seed!==seed)cache=geography(seed)
  return cache
}
export function raster(g:Region):WildMap{
  const biomes=new Uint8Array(width*height),water=new Int16Array(width*height)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x
    biomes[i]=g.biome(x,y)
    water[i]=g.shore(x,y)
  }
  return {width,height,biomes,water,hub:g.hub,seed:g.seed}
}
export function newFrontier(){
  return {order:[] as number[],target:-1,grants:0}
}
export function validFrontier(v:Village){
  const f=v.frontier
  if(!f||!Array.isArray(f.order)||f.order.length>16||!Number.isSafeInteger(f.grants)||f.grants<0||
    f.grants>v.valley.days||f.order.length!==Math.min(16,Math.floor(f.grants/3)))return false
  const legal=(n:number)=>Number.isInteger(n)&&n>=0&&n<4
  return f.order.every(legal)&&lands.every((_,i)=>stage(v,i)<=4)&&
    (f.target===-1||legal(f.target)&&stage(v,f.target)<4)
}
export const stage=(v:Village,i:number)=>v.frontier.order.filter(n=>n===i).length
export function nextStation(v:Village){
  const {grain,fruit,fish,water}=v.life.stock,n=v.team.length
  const g=region(v.seed)
  const costs=[grain+fruit+fish<2*n?80:30,water<2*n?90:28,fish<3?48:24,v.has('hill')?50:18]
  const score=(i:number)=>costs[i]+stage(v,i)*37-dist(g.hub,g.stations[i])/18
  return v.frontier.target>=0?v.frontier.target:[0,1,2,3].filter(i=>stage(v,i)<4).sort((a,b)=>score(b)-score(a))[0]??-1
}
export function explore(v:Village){
  if(++v.frontier.grants%3!==0||v.frontier.order.length>=16)return
  const i=nextStation(v)
  v.frontier.order.push(i)
  if(stage(v,i)===4)v.frontier.target=-1
}
export type Hamlet=XY & {id:number,kind:string,name:string,phase:number,variant:number}
export function settlements(v:Village,g=region(v.seed)){
  const list:Hamlet[]=[{...g.hub,id:-1,name:'林间营地',kind:'camp',phase:4,variant:v.seed%4}]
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
