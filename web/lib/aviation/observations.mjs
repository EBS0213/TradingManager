export const POSITION_TTL = 300000;

/**
 * Preserve actual last observations across incomplete snapshots. Never extend
 * their lifetime with a request timestamp or replace a newer position with an older one.
 * @param {import('../../components/fincept/AviationDesk').Aircraft[]} previous
 * @param {import('../../components/fincept/AviationDesk').Aircraft[]} incoming
 */
export function mergeObservations(previous, incoming, now = Date.now()) {
 const observations = new Map();
 for (const aircraft of previous) {
  const age = now - Date.parse(aircraft.asOf);
  if (Number.isFinite(age) && age >= -60000 && age < POSITION_TTL) {
   observations.set(aircraft.id, {...aircraft, stale: true});
  }
 }
 for (const aircraft of incoming) {
  const age = now - Date.parse(aircraft.asOf);
  if (!Number.isFinite(age) || age < -60000 || age >= POSITION_TTL) continue;
  const old = observations.get(aircraft.id);
  if (!old || Date.parse(aircraft.asOf) >= Date.parse(old.asOf)) {
   observations.set(aircraft.id, {...aircraft, stale: aircraft.stale || age > 60000});
  }
 }
 return [...observations.values()];
}

// Selecting a plane pans the map and can change the queried area. A pending
// response from that area must not discard the actual position just selected.
export function selectedObservation(incoming, previous, id, now = Date.now()) {
 if(!id)return null;
 const candidates=[...incoming,previous].filter(aircraft=>{
  if(aircraft?.id!==id)return false;
  const age=now-Date.parse(aircraft.asOf);
  return Number.isFinite(age)&&age>=-60000&&age<POSITION_TTL;
 });
 const newest=candidates.reduce((best,item)=>!best||Date.parse(item.asOf)>Date.parse(best.asOf)?item:best,null);
 if(!newest)return null;
 return incoming.includes(newest)?newest:{...newest,stale:true};
}
