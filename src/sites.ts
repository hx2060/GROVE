import {SeededRng} from './rng'
import {river,pathDistance,H,W,extent,type Point} from './world'

export const fences: [number,number,number][]=[
  [257,289,3],[390,289,3],[519,289,2],[259,185,2],[406,185,2],[523,185,2],[14,218,2],[14,285,2]
]
export const rocks:Point[]=[[130,110],[222,114],[124,239],[34,154],[463,100],[592,122],[286,310],[153,286],[593,264]]
export const well:Point=[363,139]
export const timber:Point[]=[[475,135],[584,136],[234,135]]
export function forest(){
  // Keep existing obstacles stable for villagers already walking in saved games.
  const rng=new SeededRng(173),extra=new SeededRng(739)
  const trees:{x:number;y:number}[]=[]
  for(let y=0;y<H+40;y+=15)for(let x=-10;x<=extent+12;x+=19){
    const source=x<=W+12?rng:extra
    const u=x+source.int(-5,5),v=y+source.int(-3,4)
    const {left,right}=river(v)
    if(u>left-12&&u<right+12)continue
    const edge=48+12*Math.sin(x/32)+source.int(-8,8)
    if(v<edge||v>H-35+15*Math.cos(x/43)+source.int(-10,12)||
      (u<42&&v<143)||(u>595&&u<693&&(v<126-0.006*(u-624)**2||v>207+0.009*(u-622)**2))||
      (u>1070&&(v<105||v>292||u>1111&&v>200))||(u>810&&u<903&&v<74)||(u>984&&u<1048&&v<62)||
      (u>184&&u<254&&v<95)||(u<164&&v>300)||(u>231&&u<263&&v>272)){
      if(pathDistance(u,v)>8)trees.push({x:u,y:v})
    }
  }
  for(const [x,y] of [[982,95],[1065,95],[49,94],[131,91],[145,72],[250,110],[360,86],[384,65],[460,93],...timber,[121,285],[146,304],[224,318],[557,333],[315,343],[39,302]])trees.push({x,y})
  trees.sort((a,b)=>a.y-b.y)

  return {trees,rng}
}
export const plantings=forest().trees
