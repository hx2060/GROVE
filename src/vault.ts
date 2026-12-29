import {Village,type Worker} from './village'
import {Journal} from './journal'
import {Rewards} from './calendar'
import {newCivic,type Run} from './civic'
import {inheritLand} from './land11'
import {migrate9} from './vault-migrate'
import {newShipments} from './supply12'
import {inheritCrew} from './crew12'
import {progressUnits} from './build12'
import {newFree} from './free12'
import {inheritRoutes,newRoutes} from './routes13'
import {inheritLegacy,newLegacy} from './legacy13'
import {checkRun} from './vault-check'
import {commitSlot} from './vault-storage'
export {readSlot,revisionChannel,type Slot} from './vault-storage'

// File versions, map generation and the legacy Village schema are independent.
// Only the v9 migration may interpret an array offset as someone's identity.
// The release label is v1.3. Existing coordinates still use map revision 3.
const envelope={format:'GROVE',version:13,mapVersion:3}
const maxFile=6*1024*1024
type FileData=typeof envelope & {
  snapshot:{world:ReturnType<Village['snapshot']>['world'],residents:Worker[],order:string[]}
  book:Journal,rewards:Rewards
}
export function pack(run:Run):string{
  checkRun(run)
  const {v,book,rewards}=run
  const {world,residents}=v.snapshot()
  const data:FileData={...envelope,snapshot:{world,residents,order:v.team.map(w=>w.name)},book,rewards}
  const raw=JSON.stringify(data)
  if(raw.length>maxFile)throw Error('存档过大，无法覆盖原件。')
  return raw
}

function parse(raw:string):FileData{
  if(typeof raw!=='string'||!raw||raw.length>maxFile)throw Error('存档为空或超过大小限制。')
  return JSON.parse(raw,(key,value)=>{
    if(key==='__proto__'||key==='constructor'||key==='prototype'||typeof value==='number'&&!Number.isFinite(value))
      throw Error('存档字段无效。')
    return value
  })
}
function restore(data:FileData):Run{
  const {snapshot,book:old,rewards:ledger}=data
  const {world,residents,order}=snapshot
  if(!world?.civic?.active||!Array.isArray(world.built)||world.level!==world.built.length||
    !Array.isArray(residents)||!Array.isArray(order)||!Array.isArray(old?.history)||old.history.length>30)
    throw Error('村庄记录不完整。')
  const v=new Village(0,world.seed)
  // Never silently fill missing ledgers from Village's new-game defaults.
  const initial=v.snapshot()
  if(residents.length<initial.residents.length||Object.entries(initial.world).some(([key,value])=>
      value!==undefined&&!Object.hasOwn(world,key)))throw Error('村庄记录缺少必要字段。')
  // Copy data fields only. The file must not replace class methods, getters
  // or the authoritative roster through a second entry in the world data.
  for(const [key,value] of Object.entries(world)){
    if(key==='level')continue
    if(key==='team'||key==='residents'||!Object.hasOwn(v,key))throw Error('无法识别的村庄字段。')
    Reflect.set(v,key,value)
  }
  v.residents=residents
  const people=new Map(residents.map(w=>[w.name,w]))
  v.team=order.map(id=>{
    const person=people.get(id)
    if(!person)throw Error('无法匹配在村人员。')
    return person
  })
  const book=Journal.read(old)
  // Journal.read intentionally falls back to an empty book for old previews.
  // Permanent worlds must reject such a fallback, including an empty ledger.
  if(book.current!==old.current)throw Error('任务手册损坏，原件已保留。')
  const rewards=new Rewards()
  rewards.days=ledger.days
  rewards.last=ledger.last
  rewards.renewals=ledger.renewals
  if(ledger.preference!==undefined)rewards.preference=ledger.preference
  return {v,book,rewards}
}

function decodeFile(raw:string,allowOld:boolean):Run{
  try{
    const data=parse(raw)
    if(!data||typeof data!=='object')throw Error('无法识别的存档。')
    const legacy=!Object.hasOwn(data,'version')&&!Object.hasOwn(data,'format')&&!Object.hasOwn(data,'mapVersion')
    const native=data.format===envelope.format&&data.version===envelope.version&&data.mapVersion===envelope.mapVersion
    const twelve=data.format===envelope.format&&data.version===12&&data.mapVersion===3
    const eleven=data.format===envelope.format&&data.version===11&&data.mapVersion===2
    const prior=data.format===envelope.format&&data.version===10&&data.mapVersion===1
    if(!native&&!((legacy||prior||eleven||twelve)&&allowOld))throw Error('存档或地图版本不受支持。')
    const run=legacy?migrate9(data):restore(data)
    const v=run.v,c=v.civic
    if((native||twelve)&&typeof c.free?.active!=='boolean'||(prior||eleven)&&Object.hasOwn(c,'free'))throw Error('村庄开发记录版本不匹配。')
    if(!native&&!legacy){
      if(Object.hasOwn(c,'routes')||Object.hasOwn(c,'legacy'))throw Error('旧档含新版记录，拒绝降级。')
      c.routes=newRoutes()
      c.legacy=newLegacy()
    }
    if(legacy||prior){
      const blank=newCivic()
      if(prior&&['identity','land','industry','seasons'].some(k=>Object.hasOwn(c,k)))throw Error('旧档含新版记录，拒绝降级。')
      c.identity=blank.identity;c.seasons=blank.seasons;c.industry=blank.industry
      inheritLand(v,legacy)
      if(prior)c.events.push('从 v1.0（原 v10）副本迁入。已建地块保留原址，新项目由居民重新评估。')
    }
    checkRun(run)
    // v12 already tracks earned construction credits, residents and freight.
    // Replaying the earlier migration would erase working rosters and orders.
    if(!native&&!twelve){
      const free=c.free=newFree()
      free.active=true;free.since=v.frontier.grants;free.from=progressUnits(v)
      free.carried=c.pending[0]+c.pending[1]
      c.pending[0]=free.carried;c.pending[1]=0
      free.wish=v.valley.choice?.kind??''
      v.valley.choice=null
      inheritCrew(v)
      free.shipments=newShipments(v)
      c.events.push('迁入自主村庄，原有住户与工地保留，旧工程机会已合并。')
      checkRun(run)
    }
    if(!native){
      if(!c.free.active)throw Error('旧档缺少自主村庄记录。')
      // A v9 village can itself be a transfer from before frontier tracking.
      // Count those older main goals once for the monument. Keep the original
      // permit ledger, construction dates, assignments and streak intact.
      if(v.frontier.grants<run.rewards.days){
        c.events.push('旧村历另有 '+(run.rewards.days-v.frontier.grants)+' 天守约，计入累计纪念，不补发施工机会。')
        v.frontier.grants=run.rewards.days
      }
      inheritRoutes(v)
      inheritLegacy(v)
      c.events.push('迁入 v1.3，原有居民、工地与在途货物已保留。')
      checkRun(run)
    }
    // Historical test fixtures may round-trip in memory, never into the
    // permanent store. Only the active simulation can replace a live save.
    if((!native||!allowOld)&&!c.routes.enabled)throw Error('当前村庄缺少新版发展记录。')
    return run
  }catch(error){
    if(error instanceof TypeError||error instanceof SyntaxError||error instanceof RangeError)
      throw Error('无法解析村庄存档，原件已保留。')
    throw error
  }
}
export function unpack(raw:string):Run{
  return decodeFile(raw,true)
}

export function writeSlot(rev:number,raw:string,replace=false):Promise<number>{
  // Always commit the new format. Imported bytes become a preview first.
  return commitSlot(rev,raw,replace,s=>decodeFile(s,false))
}
