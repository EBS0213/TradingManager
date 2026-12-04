import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeObservations,selectedObservation,POSITION_TTL} from '../lib/aviation/observations.mjs';
const now=Date.now();
const plane=(id,time=now,lon=129)=>({id,asOf:new Date(time).toISOString(),lat:35.5,lon,stale:false});
test('missing aircraft survive successful, empty and failed snapshots with unchanged observation time',()=>{
 const a=plane('abc120'),b=plane('abc121');
 let result=mergeObservations([a,b],[b],now+10000);
 assert.equal(result.length,2);assert.equal(result[0].stale,true);assert.equal(result[0].asOf,a.asOf);
 result=mergeObservations(result,[],now+20000);assert.equal(result.length,2);assert.ok(result.every(a=>a.stale));
 assert.deepEqual(mergeObservations(result,[],now+POSITION_TTL),[]);
});
test('a selected aircraft survives a change of query area and pending/empty responses',()=>{
 const tokyo=plane('abc120',now,139.78);
 let selected=selectedObservation([tokyo],null,tokyo.id,now);
 selected=selectedObservation([],selected,tokyo.id,now+10000);
 assert.equal(selected.id,tokyo.id);assert.equal(selected.lon,139.78);assert.equal(selected.asOf,tokyo.asOf);assert.equal(selected.stale,true);
 const next=plane(tokyo.id,now+20000,139.8);
 selected=selectedObservation([next],selected,tokyo.id,now+20000);
 assert.equal(selected.lon,139.8);assert.equal(selected.stale,false);
 selected=selectedObservation([tokyo],selected,tokyo.id,now+30000);
 assert.equal(selected.lon,139.8);assert.equal(selected.asOf,next.asOf);
 assert.equal(selectedObservation([],selected,tokyo.id,now+20000+POSITION_TTL),null);
 assert.equal(selectedObservation([],selected,null,now+30000),null);
});
test('new observations restore marker; old cached snapshots cannot move it backwards or prolong its life',()=>{
 const old=plane('abc120',now-30000,128),fresh=plane('abc120',now,129);
 let result=mergeObservations([{...old,stale:true}],[fresh],now);assert.equal(result[0].lon,129);assert.equal(result[0].stale,false);
 result=mergeObservations(result,[old],now+10000);assert.equal(result[0].lon,129);assert.equal(result[0].asOf,fresh.asOf);
 assert.deepEqual(mergeObservations([], [plane('abc120',now-POSITION_TTL),{...fresh,asOf:'bad'}],now),[]);
});

test('panning through pending, empty and revisited areas retains all recent observations',()=>{
 const korea=plane('abc120',now,129),japan=plane('abc121',now,135);
 let retained=mergeObservations([], [korea], now);
 // The rounded query key changes here; these are responses from other areas.
 retained=mergeObservations(retained, [], now+1000);
 assert.deepEqual(retained.map(a=>a.id),[korea.id]);
 retained=mergeObservations(retained, [japan], now+2000);
 assert.equal(retained.length,2);
 retained=mergeObservations(retained, [], now+3000);
 assert.equal(retained.length,2);
 const latest={...korea,lon:129.1,asOf:new Date(now+4000).toISOString()};
 retained=mergeObservations(retained, [latest], now+4000);
 retained=mergeObservations(retained, [korea], now+5000);
 assert.equal(retained.find(a=>a.id===korea.id).lon,129.1);
 assert.equal(retained.find(a=>a.id===japan.id).asOf,japan.asOf);
 retained=mergeObservations(retained, [], now+POSITION_TTL);
 assert.deepEqual(retained.map(a=>a.id),[korea.id]);
 assert.deepEqual(mergeObservations(retained, [], now+POSITION_TTL+4000),[]);
});
