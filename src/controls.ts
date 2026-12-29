import {W,H,type Point} from './world'
export type Camera={x:number,y:number,z:number}
type Controls={
  view:()=>Camera,
  move:(camera:Camera,drag:boolean)=>void,
  tap:(u:number,v:number)=>void,
  hover:(u:number,v:number)=>boolean
}
const zoom=(n:number)=>Math.max(1,Math.min(3,n))
export function target(camera:Camera,[a,b]:Point):Point{
  return [camera.x+(a-.5)*W/camera.z,camera.y+(b-.5)*H/camera.z]
}
// Keep the world point beneath the pointer (or midpoint of both fingers)
// fixed while changing scale. Panning is the case with a zoom factor of 1.
export function transform(camera:Camera,before:Point,after:Point,scale:number):Camera{
  const z=zoom(scale)
  const [u,v]=target(camera,before)
  return {x:u-(after[0]-.5)*W/z,y:v-(after[1]-.5)*H/z,z}
}
export function bindControls(canvas:HTMLCanvasElement,input:Controls){
  const touches=new Map<number,Point>()
  let drag=false
  function local([x,y]:Point):Point{
    const r=canvas.getBoundingClientRect()
    return [(x-r.left)/r.width,(y-r.top)/r.height]
  }
  function span(){
    const [a,b]=touches.values()
    if(!b)return {center:local(a),width:0}
    return {center:local([(a[0]+b[0])/2,(a[1]+b[1])/2]),width:Math.hypot(b[0]-a[0],b[1]-a[1])}
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    const p=local([e.clientX,e.clientY]),camera=input.view()
    input.move(transform(camera,p,p,camera.z-Math.sign(e.deltaY)*.25),false)
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0||touches.size>=2)return
    drag=touches.size>0
    touches.set(e.pointerId,[e.clientX,e.clientY])
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    const p=touches.get(e.pointerId),next:Point=[e.clientX,e.clientY]
    if(!p){
      if(e.pointerType==='mouse'){
        const hot=input.hover(...target(input.view(),local(next)))
        canvas.style.cursor=hot?'pointer':input.view().z>1?'grab':'default'
      }
      return
    }
    if(!drag&&Math.hypot(next[0]-p[0],next[1]-p[1])<4)return
    drag=true
    const before=span()
    touches.set(e.pointerId,next)
    const after=span(),camera=input.view()
    const scale=before.width>4?camera.z*after.width/before.width:camera.z
    input.move(transform(camera,before.center,after.center,scale),true)
    canvas.style.cursor='grabbing'
  }
  canvas.onpointerup=e=>{
    if(!touches.delete(e.pointerId))return
    if(!drag)input.tap(...target(input.view(),local([e.clientX,e.clientY])))
    if(!touches.size)canvas.style.cursor='grab'
  }
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    touches.delete(e.pointerId)
    if(!touches.size)canvas.style.cursor='grab'
  }
  canvas.onkeydown=e=>{
    const {x,y,z}=input.view(),d=32/z
    if(e.key==='0')input.move({x:W/2,y:H/2,z:1},true)
    else if(e.key==='+'||e.key==='=')input.move({x,y,z:zoom(z+.25)},false)
    else if(e.key==='-')input.move({x,y,z:zoom(z-.25)},false)
    else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
      input.move({x:x+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),
        y:y+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0),z},true)
    }else return
    e.preventDefault()
  }
}
