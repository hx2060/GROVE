export type Pen=CanvasRenderingContext2D
export function pixel(c:Pen,color:string,x:number,y:number,w=1,h=1){
  c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),w,h)
}
export function oval(c:Pen,color:string,x:number,y:number,w:number,h:number){
  for(let i=-h;i<=h;i++){
    const r=Math.round(w*Math.sqrt(1-i*i/(h+.25)**2))
    pixel(c,color,x-r,y+i,r*2+1)
  }
}
