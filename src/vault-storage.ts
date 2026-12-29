// Reads and writes use a single object store. A successful put request alone
// is insufficient: only transaction completion acknowledges the new revision.
export type Slot={rev:number,raw:string|null,backup:string|null}
export const revisionChannel='grove-v13-revision'
const database='grove-v13',store='saves',slot='home'
const blank=():Slot=>({rev:0,raw:null,backup:null})

function openDB():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(database,1)
    let blocked=false
    req.onupgradeneeded=()=>req.result.createObjectStore(store)
    req.onerror=()=>reject(new Error('本机存档不可用。请保留当前进度并导出副本。'))
    req.onblocked=()=>{
      blocked=true
      reject(new Error('其他窗口正在使用本机存档。请先关闭其他村庄窗口。'))
    }
    req.onsuccess=()=>{
      if(blocked){req.result.close();return}
      req.result.onversionchange=()=>req.result.close()
      resolve(req.result)
    }
  })
}

export function checkSlot(data:Slot|undefined):Slot{
  if(data===undefined)return blank()
  if(!data||!Number.isSafeInteger(data.rev)||data.rev<1||typeof data.raw!=='string'||
    data.backup!==null&&typeof data.backup!=='string')throw Error('存档索引异常，已保留原件。')
  return data
}

// The backup is the most recent known-good state. A damaged head may only
// be replaced deliberately. Keep those bytes separately for manual rescue.
export function advanceSlot(head:Slot,rev:number,raw:string,replace:boolean,validate:(s:string)=>void){
  if(rev!==head.rev)throw Error('另一个窗口已保存，请刷新后再操作。')
  if(!Number.isSafeInteger(rev+1))throw Error('存档版本异常，已停止写入。')
  let backup=head.backup,rejected:string|undefined
  if(head.raw!==null){
    try{validate(head.raw);backup=head.raw}
    catch{
      if(!replace)throw Error('原存档已损坏，请先导出原件或恢复备份。')
      rejected=head.raw
    }
  }
  return {next:{rev:rev+1,raw,backup},rejected}
}

async function transact(update?:(head:Slot)=>ReturnType<typeof advanceSlot>):Promise<Slot>{
  const db=await openDB()
  try{
    return await new Promise<Slot>((resolve,reject)=>{
      const tx=db.transaction(store,update?'readwrite':'readonly')
      const table=tx.objectStore(store),req=table.get(slot)
      let result:Slot|undefined,failure:unknown
      tx.onabort=()=>reject(failure??Error('本机保存事务未完成，请检查可用空间，原件已保留。'))
      tx.oncomplete=()=>result?resolve(result):reject(Error('未读到存档。'))
      req.onsuccess=()=>{
        try{
          const head=checkSlot(req.result)
          result=head
          if(!update)return
          const {next,rejected}=update(head)
          if(rejected!==undefined)table.put(rejected,'last-damaged')
          table.put(next,slot)
          result=next
        }catch(err){failure=err;tx.abort()}
      }
    })
  }finally{db.close()}
}

export const readSlot=()=>transact()
export async function commitSlot(rev:number,raw:string,replace:boolean,validate:(s:string)=>void){
  validate(raw)
  const saved=await transact(head=>advanceSlot(head,rev,raw,replace,validate))
  // Broadcasting is advisory. The indexed transaction above enforces the lock.
  try{
    const notice=new BroadcastChannel(revisionChannel)
    notice.postMessage(saved.rev);notice.close()
  }catch{ /* Focus refresh still works when channels are unavailable. */ }
  return saved.rev
}
