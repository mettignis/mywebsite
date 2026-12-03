const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('./helpers/task-sync-fixture.cjs');
function setup(t) {
  const f=fixture(), original=global.fetch, key=process.env.TWEEK_API_KEY;
  global.fetch=f.fetch;process.env.TWEEK_API_KEY='fixture-key';
  t.after(()=>{global.fetch=original;if(key===undefined)delete process.env.TWEEK_API_KEY;else process.env.TWEEK_API_KEY=key;});
  return f;
}

test('defaults to enabled and blocks every Tweek API entry point when paused',async t=>{
 const f=setup(t), state=f.load('lib/tasks-state.ts'), api=f.load('lib/tweek.ts');
 assert.equal(await state.getTweekSyncEnabled(),true);
 f.db.enabled(false);
 for(const call of [()=>api.getCalendars(),()=>api.getTask('x'),()=>api.createTask({text:'x'}),()=>api.updateTask('x',{}),()=>api.deleteTask('x')])
  await assert.rejects(call,api.TweekSyncPausedError);
 assert.equal(f.calls.length,0);
});

test('paused creation, completion, move and deletion are durable without remote calls',async t=>{
 const f=setup(t), old=await f.seed(), store=f.load('lib/tasks-store.ts');
 f.db.enabled(false);
 const created=await store.createLocalAndRemote({text:'Offline',date:'2026-12-01'});
 assert.match(created.tweek_id,/^local:/);
 const changed=await store.updateLocalAndRemote(created.id,{done:true,date:'2026-12-02',note:'Keep this',sort:5,checklist:[{text:'Subtask'}]});
 assert.equal(changed.done,true);assert.equal(changed.date,'2026-12-02');assert.ok(changed.completed_at);
 assert.equal(changed.local.tweek_pending.patch.done,true);
 assert.equal(changed.local.sort,5);assert.equal(changed.local.checklist.length,1);
 await store.deleteLocalAndRemote(old.id);
 assert.ok(f.db.tables.tw_tasks.find(r=>r.id===old.id).deleted_at);
 assert.equal(f.db.tables.tw_task_events.length,3);
 assert.equal(f.calls.length,0);
 const paused=await f.load('lib/sync.ts').runSync({force:true});
 assert.equal(paused.disabled,true);assert.equal(f.calls.length,0);
});

test('explicit resume exports pending changes before import, preserving IDs and unrelated remote fields',async t=>{
 const f=setup(t), old=await f.seed(), store=f.load('lib/tasks-store.ts');
 const removed=await f.seed({id:'to-delete'});
 f.db.enabled(false);
 await store.updateLocalAndRemote(old.id,{text:'Edited here',done:true});
 const created=await store.createLocalAndRemote({text:'New here',date:'2026-12-01'});
 await store.deleteLocalAndRemote(removed.id);
 f.remote.get('existing').note='Changed on phone';
 f.db.enabled(true);
 const result=await f.load('lib/sync.ts').runSync({force:true});
 assert.equal(result.skipped,undefined);
 const row=f.db.tables.tw_tasks.find(r=>r.id===old.id);
 assert.equal(row.text,'Edited here');assert.equal(row.note,'Changed on phone');
 assert.equal(row.local.tweek_pending,undefined);
 const uploaded=f.db.tables.tw_tasks.find(r=>r.id===created.id);
 assert.match(uploaded.tweek_id,/^remote-/);assert.equal(uploaded.local.tweek_pending,undefined);
 assert.equal(f.remote.has('to-delete'),false);
 const importIndex=f.calls.findIndex(c=>c.pathname==='/calendars');
 assert.ok(importIndex>f.calls.findIndex(c=>c.method==='POST'));
 assert.ok(importIndex>f.calls.findIndex(c=>c.method==='DELETE'));
});

test('a failed post-create read keeps the remote identity so retry cannot create twice',async t=>{
 const f=setup(t), store=f.load('lib/tasks-store.ts');f.db.enabled(false);
 const row=await store.createLocalAndRemote({text:'Only once',date:'2026-12-01'});
 f.db.enabled(true);
 f.setIntercept(({pathname,method})=>{if(pathname.startsWith('/tasks/remote-')&&method==='GET')throw new Error('temporary read error');});
 await assert.rejects(()=>f.load('lib/sync.ts').runSync({force:true}),/temporary read error/);
 assert.match(f.db.tables.tw_tasks.find(r=>r.id===row.id).tweek_id,/^remote-/);
 f.setIntercept(null);await f.load('lib/sync.ts').runSync({force:true});
 assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
});

test('an ambiguous create failure is not retried blindly',async t=>{
 const f=setup(t), store=f.load('lib/tasks-store.ts');f.db.enabled(false);
 await store.createLocalAndRemote({text:'Uncertain',date:'2026-12-01'});f.db.enabled(true);
 f.setIntercept(({method})=>{if(method==='POST')throw new Error('response lost');});
 await assert.rejects(()=>f.load('lib/sync.ts').runSync({force:true}),/response lost/);
 f.setIntercept(null);
 await assert.rejects(()=>f.load('lib/sync.ts').runSync({force:true}),/verification/);
 assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
});

test('newer local edits survive an export acknowledgement and remain pending',async t=>{
 const f=setup(t), old=await f.seed(), store=f.load('lib/tasks-store.ts');f.db.enabled(false);
 await store.updateLocalAndRemote(old.id,{text:'First'});f.db.enabled(true);
 f.setIntercept(async({method})=>{if(method==='PATCH'){f.setIntercept(null);await store.updateLocalAndRemote(old.id,{text:'Newer'});}});
 await assert.rejects(()=>f.load('lib/sync.ts').runSync({force:true}),/newer changes/);
 const row=f.db.tables.tw_tasks.find(r=>r.id===old.id);
 assert.equal(row.text,'Newer');assert.equal(row.local.tweek_pending.patch.text,'Newer');
 await f.load('lib/sync.ts').runSync({force:true});assert.equal(f.remote.get('existing').text,'Newer');
});

test('pause during an ongoing update stops subsequent reads and saves the edit locally',async t=>{
 const f=setup(t), old=await f.seed();
 f.setIntercept(({method})=>{if(method==='PATCH')f.db.enabled(false);});
 const row=await f.load('lib/tasks-store.ts').updateLocalAndRemote(old.id,{done:true});
 assert.equal(row.done,true);assert.ok(row.local.tweek_pending);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].method,'PATCH');
});

test('only one export owns the shared sync lease',async t=>{
 const f=setup(t), {withSyncLease}=f.load('lib/tasks-outbox.ts');
 let release;const waiting=new Promise(resolve=>{release=resolve;});
 const first=withSyncLease(()=>waiting);
 // Let the first acquisition reach its callback without wall-clock sleeps.
 while(!f.db.tables.tw_sync_state.some(r=>r.key==='tweek_sync_lease'))await Promise.resolve();
 let ran=false;assert.equal(await withSyncLease(async()=>{ran=true;}),null);assert.equal(ran,false);
 release('done');assert.equal(await first,'done');
 assert.equal(f.db.tables.tw_sync_state.some(r=>r.key==='tweek_sync_lease'),false);
});

test('settings rejects non-boolean input and persists a valid shared setting',async t=>{
 const f=setup(t), route=f.load('app/api/tasks/settings/route.ts');
 assert.equal((await route.PATCH({json:async()=>({tweekSyncEnabled:'false'})})).status,400);
 const saved=await route.PATCH({json:async()=>({tweekSyncEnabled:false})});
 assert.equal(saved.status,200);assert.equal(await f.load('lib/tasks-state.ts').getTweekSyncEnabled(),false);
 assert.equal(f.calls.length,0);
});

test('creating and deleting a task while paused never exports it',async t=>{
 const f=setup(t), store=f.load('lib/tasks-store.ts');f.db.enabled(false);
 const row=await store.createLocalAndRemote({text:'Discard locally',date:'2026-12-01'});
 await store.deleteLocalAndRemote(row.id);f.db.enabled(true);
 await f.load('lib/sync.ts').runSync({force:true});
 assert.equal(f.calls.filter(c=>c.method==='POST'||c.method==='DELETE').length,0);
 const stored=f.db.tables.tw_tasks.find(r=>r.id===row.id);
 assert.ok(stored.deleted_at);assert.equal(stored.local.tweek_pending,undefined);
});

test('paused use does not need cached Tweek account metadata',async t=>{
 const f=setup(t);f.db.enabled(false);
 f.db.tables.tw_sync_state=f.db.tables.tw_sync_state.filter(r=>r.key!=='default_target');
 const row=await f.load('lib/tasks-store.ts').createLocalAndRemote({text:'Local someday',someday:true});
 assert.equal(row.calendar_id,'local');assert.equal(f.calls.length,0);
});

test('a settings read failure never falls back to calling Tweek',async t=>{
 const f=setup(t);
 f.db.from=()=>({select(){return this;},eq(){return this;},maybeSingle(){return Promise.resolve({data:null,error:{message:'database unavailable'}});}});
 await assert.rejects(()=>f.load('lib/tweek.ts').getTask('x'),/database unavailable/);
 assert.equal(f.calls.length,0);
});

test('local-only API writes still reject invalid remote field types',async t=>{
 const f=setup(t);f.db.enabled(false);
 const create=f.load('app/api/tasks/route.ts');
 for(const body of [null,{text:'x',note:{}},{text:'x',color:42},{text:'x',someday:'yes'}])
  assert.equal((await create.POST({json:async()=>body})).status,400);
 const edit=f.load('app/api/tasks/[id]/route.ts');
 for(const body of [null,{done:'true'},{date:42},{listId:{}},{text:''},{checklist:[{text:42}]}])
  assert.equal((await edit.PATCH({json:async()=>body},{params:Promise.resolve({id:'unused'})})).status,400);
 assert.equal(f.calls.length,0);
});


test('removing the final subtask leaves an explicit empty override in either sync mode',async t=>{
 const f=setup(t), store=f.load('lib/tasks-store.ts');
 for (const enabled of [true,false]) {
  f.db.enabled(enabled);
  const row=await f.seed({id:`checklist-${enabled}`,checklist:[{id:'first',text:'First',done:false},{id:'second',text:'Second',done:true}]});
  const remaining=await store.updateLocalAndRemote(row.id,{checklist:[row.checklist[1]]});
  assert.deepEqual(store.effectiveChecklist(remaining),[{id:'second',text:'Second',done:true}]);
  const cleared=await store.updateLocalAndRemote(row.id,{checklist:null});
  assert.deepEqual(cleared.local.checklist,[]);
  assert.equal(store.effectiveChecklist(cleared),null);
 }
 assert.equal(f.calls.length,0);
});
