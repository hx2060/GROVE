import type {Village} from './village'

type Crop='甘蓝'|'胡萝卜'|''
export function newTrends(){
  return {
    samples:0,lowFood:0,lowHay:0,crowded:0,flour:0,wood:0,
    straw:0,rotations:0,crop:'' as Crop,nextCrop:'' as Crop,reason:'',
    fieldAge:0,shortage:0,surplus:0,harvests:0,deliveredHay:0
  }
}
type Trends=ReturnType<typeof newTrends>

export function validTrends(s:Trends){
  const crops=['','甘蓝','胡萝卜']
  return !!s&&[s.samples,s.fieldAge,s.straw,s.rotations,s.surplus,s.shortage,s.harvests,s.deliveredHay]
    .every(n=>Number.isSafeInteger(n)&&n>=0)&&s.samples<=16&&s.straw<=1&&
    [s.lowFood,s.lowHay,s.crowded].every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&
    [s.flour,s.wood].every(n=>Number.isFinite(n)&&n>=0)&&
    crops.includes(s.crop)&&crops.includes(s.nextCrop)&&typeof s.reason==='string'&&s.reason.length<160
}

export function fieldCrop(v:Village){
  return v.trends.crop||(v.owns('carrot')?'胡萝卜':'甘蓝')
}

// Only actual westbound deliveries contribute. The first run after building
// a drying rack also dries any bundle left over from the old two-bundle rule.
export function receiveFodder(v:Village,cargo:string){
  const s=v.trends
  const rack=v.renewal.built.hay
  let gain=0
  if(cargo==='胡萝卜')gain=3
  else if(cargo==='面粉'||cargo==='小麦'||cargo==='甘蓝'){
    s.straw++
    if(rack||s.straw===2){gain=rack?s.straw:1;s.straw=0}
  }
  const added=Math.min(gain,Math.max(0,18-v.hay))
  if(rack&&cargo!=='胡萝卜')rack.uses+=added
  s.deliveredHay+=added
  v.hay+=added
}

// Four active seconds per observation. Older samples fade so a single delivery
// cannot decide the village's next permanent building. No wall-clock updates.
export function updateTrends(v:Village){
  const s=v.trends
  if(s.nextCrop&&v.has('terrace')&&v.rows.slice(4,8).every(r=>r.stage===0)&&
     !v.team.some(w=>w.job?.kind==='sow'&&w.job.id>=4&&w.job.id<8)){
    s.crop=s.nextCrop
    s.nextCrop=''
    s.rotations++
    s.shortage=0;s.surplus=0;s.fieldAge=0
    v.events.unshift('向阳台地 · 收完旧茬，改种'+s.crop)
    v.events.length=Math.min(8,v.events.length)
  }
  if(v.clock%16)return
  const size=s.samples=Math.min(16,s.samples+1)
  const average=(old:number,value:number)=>old+(value-old)/size
  s.flour=average(s.flour,v.pantry.flour)
  s.wood=average(s.wood,v.wood)
  s.crowded=average(s.crowded,Number(v.stock.length>=Math.floor(v.capacity*.6)))
  s.lowFood=average(s.lowFood,Number(v.stock.length<Math.max(3,v.team.length)&&v.pantry.rations<2))
  s.lowHay=average(s.lowHay,Number(v.has('meadow')&&v.hay<3))
  if(!v.has('terrace')||s.nextCrop)return
  s.fieldAge++
  if(!v.has('meadow'))return
  s.shortage=v.hay<=2?s.shortage+1:0
  s.surplus=v.hay>=9?s.surplus+1:0
  // Keep at least one genuine crop cycle before reconsidering. Once committed,
  // hold back sowing only on empty rows. Finish already claimed work as usual.
  if(s.fieldAge<18||s.harvests<4)return
  if(fieldCrop(v)==='甘蓝'&&s.shortage>=5){
    s.nextCrop='胡萝卜'
    s.reason='西仓连续五次盘点都不足三份草料，留萝卜缨喂羊。'
  }else if(fieldCrop(v)==='胡萝卜'&&s.surplus>=6){
    s.nextCrop='甘蓝'
    s.reason='西仓连续六次盘点都有九份以上草料，换一茬快熟甘蓝。'
  }
  if(s.nextCrop){
    s.harvests=0
    v.events.unshift('农人商量 · 收完这茬改种'+s.nextCrop)
    v.events.length=Math.min(8,v.events.length)
  }
}
