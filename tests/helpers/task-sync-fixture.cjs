const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
const clone = value => structuredClone(value);
const field = (row, key) => key.split(/->>?/).reduce((value, part) => value?.[part], row);

class Database {
  constructor() { this.tables = { tw_tasks: [], tw_task_events: [], tw_sync_state: [], tw_series: [] }; this.sequence = 0; }
  from(table) { return new Query(this, table); }
  enabled(value) {
    const row = this.tables.tw_sync_state.find(r => r.key === 'tweek_sync_enabled');
    if (row) row.value = value;
    else this.tables.tw_sync_state.push({ key: 'tweek_sync_enabled', value });
  }
}
class Query {
  constructor(db, table) { this.db=db; this.table=table; this.filters=[]; this.mode='read'; this.max=Infinity; this.start=0; }
  select() { return this; }
  eq(k,v) { this.filters.push(r=>field(r,k)===v); return this; }
  is(k,v) { this.filters.push(r=>v===null?field(r,k)==null:field(r,k)===v); return this; }
  not(k,op,v) { this.filters.push(r=>v===null?field(r,k)!=null:field(r,k)!==v); return this; }
  in(k,values) { this.filters.push(r=>values.includes(field(r,k))); return this; }
  gte(k,v) { this.filters.push(r=>field(r,k)>=v);return this; }
  lte(k,v) { this.filters.push(r=>field(r,k)<=v);return this; }
  or() { return this; }
  order(k,{ascending=true}={}) { this.sort={k,ascending};return this; }
  limit(max) { this.max=max;return this; }
  range(start,end) { this.start=start;this.max=end-start+1;return this; }
  insert(values) { this.mode='insert';this.values=Array.isArray(values)?values:[values];return this; }
  upsert(values,options={}) { this.insert(values);this.mode='upsert';this.options=options;return this; }
  update(values) { this.mode='update';this.values=values;return this; }
  delete() { this.mode='delete';return this; }
  single() { this.one=true;this.required=true;return this; }
  maybeSingle() { this.one=true;return this; }
  then(resolve,reject) { return Promise.resolve().then(()=>this.execute()).then(resolve,reject); }
  execute() {
    const table=this.db.tables[this.table];
    let rows=table.filter(r=>this.filters.every(f=>f(r)));
    if (this.sort) rows.sort((a,b)=>String(field(a,this.sort.k)).localeCompare(String(field(b,this.sort.k)))*(this.sort.ascending?1:-1));
    rows=rows.slice(this.start,this.start+this.max);
    if (this.mode==='insert'||this.mode==='upsert') {
      rows=[];
      for (const value of this.values) {
        const key=this.table==='tw_sync_state'?'key':this.table==='tw_tasks'?'tweek_id':'id';
        const existing=table.find(r=>value[key]!=null&&r[key]===value[key]);
        if(existing) {
          if(this.mode==='insert') return {data:null,error:{code:'23505',message:'unique violation'}};
          if(this.options.ignoreDuplicates) continue;
          Object.assign(existing,clone(value));rows.push(existing);continue;
        }
        const row={id:`row-${++this.db.sequence}`,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),deleted_at:null,local:{},...clone(value)};
        table.push(row);rows.push(row);
      }
    } else if (this.mode==='update') for(const row of rows) Object.assign(row,clone(this.values));
    else if (this.mode==='delete') this.db.tables[this.table]=table.filter(r=>!rows.includes(r));
    return {data:clone(this.one?rows[0]??null:rows),error:this.required&&!rows.length?{message:'no rows'}:null};
  }
}
function fixture() {
  const db=new Database(), cache=new Map(), remote=new Map(), calls=[];
  let intercept=null, serial=0;
  db.tables.tw_sync_state.push({key:'default_target',value:{calendarId:'calendar',listId:'personal',lists:[{id:'personal',name:'Personal'}]}});
  function load(relative) {
    const file=relative.startsWith('@/')?path.join(root,relative.slice(2)+'.ts'):path.resolve(root,relative);
    if(cache.has(file))return cache.get(file).exports;
    const mod=new Module(file,module);cache.set(file,mod);
    mod.require=id=>id==='@/lib/supabase-admin'?{admin:()=>db}:id==='@/lib/tasks-auth'?{guard:async()=>null}:id.startsWith('@/')?load(id):require(id);
    mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
    return mod.exports;
  }
  async function fetch(url,init={}) {
    const parsed=new URL(url), pathname=parsed.pathname.replace('/api/v1',''), method=init.method??'GET';
    const body=init.body?JSON.parse(init.body):null;
    calls.push({pathname,method,body});
    if(intercept) await intercept({pathname,method,body});
    let result;
    if(pathname==='/calendars') result=[{id:'calendar',isDefault:true,lists:[{id:'personal',name:'Personal'}]}];
    else if(pathname==='/custom-colors') result=[];
    else if(pathname==='/tasks'&&method==='POST') {
      const id=`remote-${++serial}`;remote.set(id,{id,...body});result={id};
    } else if(pathname==='/tasks') {
      result={data:[...remote.values()].filter(t=>parsed.searchParams.get('someday')==='true'?!t.date:!!t.date),nextDocId:null};
    } else {
      const id=decodeURIComponent(pathname.split('/').at(-1));
      if(!remote.has(id))return new Response('not found',{status:404});
      if(method==='DELETE'){remote.delete(id);return new Response(null,{status:204});}
      if(method==='PATCH')Object.assign(remote.get(id),body);
      result=remote.get(id);
    }
    return new Response(JSON.stringify(result),{status:200});
  }
  async function seed(input={}) {
    const task={id:'existing',calendarId:'calendar',text:'Original',done:false,date:'2026-11-30',note:null,...input};
    remote.set(task.id,clone(task));
    const {data}=await db.from('tw_tasks').insert(load('lib/tweek-model.ts').toRow(task)).select('*').single();
    return data;
  }
  return {db,load,remote,calls,fetch,seed,setIntercept:fn=>{intercept=fn;}};
}
module.exports={fixture};
