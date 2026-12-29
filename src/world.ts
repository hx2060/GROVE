import {allLand,contains,type Plot} from './growth'
import type { CropKind } from './village-types'
export const TILE=16, COLS=70, ROWS=22, extent=COLS*TILE, W=640, H=ROWS*TILE
// The camera is narrower than the continuous terrain and navigation grid.
export const pondShore=(x:number,y:number)=>Math.min(100,39-Math.hypot((x-950)*.68,y-246)-Math.sin((x-640)*.1)*3)
export type Point=[number,number]
export const bridge={x:184,y:168,span:80}
export const houses=[
  {x:88,y:126,roof:0,wide:false},
  {x:304,y:119,roof:1,wide:true},
  {x:416,y:122,roof:0,wide:false},
  {x:536,y:135,roof:2,wide:false}
]
export const fields: {x:number,y:number,cols:number,rows:number,crop:CropKind}[]=[
  {x:264,y:216,cols:6,rows:4,crop:'wheat'},
  {x:392,y:216,cols:6,rows:4,crop:'cabbage'},
  {x:520,y:216,cols:4,rows:4,crop:'pumpkin'}
]
export const paths:Point[][]=[
  [[-8,195],[38,186],[67,168],[231,168],[281,160],[331,159],[385,169],[440,164],[492,171],[550,168],[582,156],[648,158]],
  ...houses.map(({x,y}):Point[]=>[[x,y-3],[x,y+14],[x+(x===416?8:-7),166]]),
  [[383,167],[378,188],[376,215],[376,279],[387,307],[420,327],[438,360]],
  [[497,171],[506,190],[504,215],[504,281],[495,300]],
  [[251,168],[242,202],[245,261],[261,300],[315,302],[382,299],[449,302],[522,296],[603,295]],
  [[242,203],[320,199],[377,200],[483,199],[577,198]],
  [[85,169],[98,193],[104,233],[85,266]]
]
export function river(y:number) {
  const bend=Math.sin((y-168)/44)
  const mid=184+Math.round(25*bend+10*Math.sin((y-168)/25))
  const r= Math.round(21+Math.min(1,Math.abs(y-168)/80)*(11+5*Math.cos(y/23)))
  const edge=(n:number)=>Math.round(1.8*Math.sin(n/6)+Math.sin(n/2))
  // Keep a dry shoulder beside the west edge of the wheat field.
  const shoulder=Math.round(9*Math.exp(-(((y-232)/29)**2)))
  return {left:mid-r+edge(y),right:mid+r+edge(y+37)-shoulder,mid:mid-Math.round(shoulder/2)}
}
export type Ground='water'|'bank'|'path'|'grass'|'field'|'deck'
function distance(x:number,y:number,[a,b]:Point,[u,v]:Point) {
  const dx=u-a,dy=v-b
  const t=Math.min(1,Math.max(0,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy)))
  return Math.sqrt((x-a-dx*t)**2+(y-b-dy*t)**2)
}
// Each road segment appears once there is a destination at both ends.
// Bucket by tile so rebuilding the terrain only evaluates nearby paths.
const roads=new Map<number,((x:number,y:number)=>number)[][]>()
function roadsAt(mask:number){
  if(roads.has(mask))return roads.get(mask)!
  const has=(p:Plot)=>contains(mask,p)
  const cells=Array.from({length:COLS*ROWS},()=>[] as ((x:number,y:number)=>number)[])
  const lay=(track:Point[],radius:number)=>{
    for(let k=1;k<track.length;k++){
      const a=track[k-1],b=track[k],margin=radius+16
      const startX=Math.max(0,Math.floor((Math.min(a[0],b[0])-margin)/16))
      const startY=Math.max(0,Math.floor((Math.min(a[1],b[1])-margin)/16))
      const endX=Math.min(COLS-1,Math.floor((Math.max(a[0],b[0])+margin)/16))
      const endY=Math.min(ROWS-1,Math.floor((Math.max(a[1],b[1])+margin)/16))
      const d=(x:number,y:number)=>distance(x,y,a,b)-radius
      for(let j=startY;j<=endY;j++)for(let i=startX;i<=endX;i++)cells[j*COLS+i].push(d)
    }
  }
  const east:Point[]=[[648,158],[676,164],[708,189],[735,191],[782,180],[820,183],[867,187],[910,172],[950,157],[982,132],[1024,123],[1061,124],[1128,145]]
  const mill=has('hill'),garden=has('terrace'),joined=has('crossing')
  lay(east.slice(mill?0:1),mill?10:7)
  lay([[777,139],[777,162],[782,180]],5)
  lay([[1025,99],[1024,123]],6)
  if(has('clearing'))lay([[776,181],[781,203],[776,225],[776,270]],5)
  if(has('ridge'))lay([[951,157],[943,139],[942,113]],5)
  if(has('lake'))lay([[1052,124],[1061,153],[1084,175],[1096,203],[1096,254],[1086,269],[1048,272],[1048,259]],5)
  if(has('camp'))lay(has('brook')?paths[2]:[[304,119],[304,134],[316,139],[329,139]],has('brook')?5:4)
  if(has('brook')){
    lay(paths[0].slice(joined?0:3,mill?undefined:garden?9:7),joined?10:7)
    lay(paths[5],6)
    lay(paths[7].slice(0,mill?undefined:garden?8:6),6)
    lay(paths[8].slice(0,mill?undefined:garden?4:3),6)
  }
  if(garden)lay(paths[3],5)
  if(garden||mill)lay(paths[6],6)
  if(joined)lay(paths[1],5)
  if(has('meadow'))lay(paths[9],6)
  if(mill)lay(paths[4],5)
  if(has('pier'))lay([[85,169],[103,194],[147,184],[178,201]],4)
  if(has('market'))lay([[103,194],[103,211],[115,224],[150,224],[178,201]],4)
  // Sandbox villages can have many different road networks.
  if(roads.size>=24)roads.delete(roads.keys().next().value!)
  roads.set(mask,cells)
  return cells
}
export function pathDistance(x:number,y:number,mask=allLand){
  if(x<0||x>=extent||y<0||y>=H)return Infinity
  let d=Infinity
  for(const f of roadsAt(mask)[Math.floor(y/16)*COLS+Math.floor(x/16)]??[])d=Math.min(d,f(x,y))
  return d
}
export function ground(x:number,y:number):Ground{
  const {left,right}=river(y)
  if(Math.abs(x-bridge.x)<bridge.span/2 && Math.abs(y-bridge.y)<=9)return 'deck'
  if(x>=left && x<=right||pondShore(x,y)>=0)return 'water'
  if(pondShore(x,y)>-6)return 'bank'
  if(x>left-5 && x<right+5)return 'bank'
  if(fields.some(f=>x>=f.x-8 && x<f.x+f.cols*TILE-8 && y>=f.y-8 && y<f.y+f.rows*TILE-8))return 'field'
  return pathDistance(x,y)<=0?'path':'grass'
}
export const tiles=Array.from({length:ROWS},(_,j)=>Array.from({length:COLS},(_,i)=>ground(i*TILE+8,j*TILE+8)))
export const views={
  all:[320,176,1],grove:[800,176,1],valley:[1440,176,1], bridge:[175,155,2],homes:[404,109,2], farm:[419,243,2]
} as const
export type View=keyof typeof views
