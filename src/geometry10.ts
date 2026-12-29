export type XY={x:number,y:number}
export const dist=(a:XY,b:XY)=>Math.hypot(a.x-b.x,a.y-b.y)
