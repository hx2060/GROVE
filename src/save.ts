import {importWatch} from './watch'
import {renewalOffers,upgradeIds} from './renewal'
import {readCheckpoint} from './growth'
import {Journal} from './journal'
import {Rewards} from './calendar'
import {Village} from './village'

export function newSeed(){
  return crypto.getRandomValues(new Uint32Array(1))[0]
}
export function decode(raw:string|null,seed:number,strict=false){
  const cp=readCheckpoint(raw)
  const data=JSON.parse(raw??'null')
  const ledger=data?.rewards
  const rewards=new Rewards()
  const book=Journal.read(data?.book)
  const snapshot=data?.snapshot
  const current=snapshot?.world?.schema===2
  const sim=snapshot?Village.restore(snapshot):Village.fromCheckpoint(cp.level,cp.pending,seed)
  if(snapshot&&!snapshot.world?.watch)importWatch(sim,book)
  if(data&&(data.level!==sim.level||data.pending!==(sim.work!=='idle')))throw Error('Checkpoint mismatch')
  if(strict&&(!snapshot||book.current.day<0))throw Error('Incomplete transfer')
  const min=sim.permitsUsed
  if(Number.isSafeInteger(ledger?.days)&&ledger.days>=min&&Number.isSafeInteger(ledger.last))
    Object.assign(rewards,{days:ledger.days,last:ledger.last})
  else if(strict||current)throw Error('Invalid reward ledger')
  else rewards.days=min
  // Existing keepsakes stay earned. Only outstanding progress on the old
  // next building can fund steps. Years of gifts cannot instantly fill the east.
  if(!current)sim.permitsUsed=cp.level===8?rewards.days:Math.max(min,rewards.days-4)
  if(current){
    if(sim.valley.days>rewards.days)throw Error('Invalid valley progress')
    const credits=ledger?.renewals??0
    if(!Number.isSafeInteger(credits)||credits<sim.renewal.used||credits>upgradeIds.length*3||
      credits>rewards.days-sim.permitsUsed)throw Error('Invalid renewal credits')
    rewards.renewals=credits
    const choice=ledger?.preference
    if(choice!==undefined){
      if(!renewalOffers(sim).some(offer=>offer.id===choice))throw Error('Invalid renewal preference')
      rewards.preference=choice
    }
  }
  return {sim,rewards,book,migrated:!!data&&!current}
}
