/** Versioned, bounded project snapshots. No automatic persistence. */
namespace AAIAWCore {
  export const STORAGE_LIMITS=Object.freeze({projects:20,projectChars:2*1024*1024,storeChars:8*1024*1024,provenance:200});
  export interface SavedAnalysis {
    readonly definitions:readonly MetricDefinition[];
    readonly options:AnalysisOptions;
    readonly cap:number;
  }
  export interface ProjectSnapshot {
    readonly id:string;
    readonly name:string;
    readonly dataset:Dataset;
    readonly profile?:ImportProfile;
    readonly analysis?:SavedAnalysis;
  }
  export type ProjectEnvelope=StorageEnvelope<ProjectSnapshot>;
  export interface ProjectSummary {readonly id:string;readonly name:string;readonly revision:number;readonly rows:number;readonly columns:number}
  interface StoreState {schemaVersion:1; counter:number; projects:ProjectEnvelope[]}
  export interface StorageChange<T> {readonly result:Result<T>;readonly next?:string}
  export interface ProjectStorageAdapter {
    readonly mode:"memory"|"indexeddb";
    transact<T>(change:(raw:string|null)=>StorageChange<T>):Promise<Result<T>>;
    close():void;
  }
  function obj(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==="object"&&!Array.isArray(x);}
  function str(x:unknown,n:number):x is string{return typeof x==="string"&&x.length<=n;}
  function identifier(x:unknown):x is string{return typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x);}
  function positiveInt(x:unknown):x is number{return typeof x==="number"&&Number.isSafeInteger(x)&&x>0;}
  function scalar(x:unknown):x is CellScalar{return x===null||typeof x==="boolean"||str(x,IMPORT_LIMITS.fieldChars)||
    (typeof x==="number"&&Number.isFinite(x)&&(!Number.isInteger(x)||Number.isSafeInteger(x)));}
  function only(x:Record<string,unknown>,keys:readonly string[]):boolean{return Object.keys(x).every(k=>keys.includes(k));}
  function invalid<T>():Result<T>{return failure("storage.snapshot","Invalid or unsupported project snapshot.");}
  /** Strictly whitelist nested fields before accepting data from a backup. */
  export function validateProjectSnapshot(input:unknown):Result<ProjectSnapshot>{
    if(!obj(input)||!only(input,["id","name","dataset","profile","analysis"])||!identifier(input.id)||
       !str(input.name,128)||!input.name.trim()||!obj(input.dataset))return invalid();
    const d=input.dataset;
    if(!only(d,["id","sourceLabel","sheet","columns","rows","grain","provenance"])||!str(d.id,128)||!d.id.trim()||
      !str(d.sourceLabel,2048)||(d.sheet!==undefined&&!str(d.sheet,512))||
      !Array.isArray(d.columns)||!Array.isArray(d.rows)||!Array.isArray(d.provenance)||
      d.provenance.length>STORAGE_LIMITS.provenance||!d.provenance.every(x=>str(x,2048))||
      d.columns.length<1||d.columns.length>TRANSFORM_LIMITS.columns||d.rows.length>TRANSFORM_LIMITS.rows||
      d.columns.length*d.rows.length>TRANSFORM_LIMITS.cells)return invalid();
    for(const c of d.columns as unknown[]){
      if(!obj(c)||!only(c,["id","header","sourceIndex","type","unit","locale"])||
        !str(c.id,64)||!str(c.header,512)||!positiveInt(c.sourceIndex)||c.sourceIndex>TRANSFORM_LIMITS.columns||
        (c.unit!==undefined&&!str(c.unit,64))||(c.locale!==undefined&&!str(c.locale,64)))return invalid();
    }
    const ids=new Set((d.columns as Column[]).map(c=>c.id));
    if(d.grain!==undefined&&(!Array.isArray(d.grain)||!d.grain.length||d.grain.length>TRANSFORM_LIMITS.keys||
      new Set(d.grain).size!==d.grain.length||!d.grain.every(id=>typeof id==="string"&&ids.has(id))))return invalid();
    let cellChars=0;
    for(const r of d.rows as unknown[]){
      if(!obj(r)||!only(r,["sourceRow","cells","origins"])||!positiveInt(r.sourceRow)||!obj(r.cells)||
        Object.keys(r.cells).length!==ids.size||Object.keys(r.cells).some(id=>!ids.has(id)))return invalid();
      for(const cell of Object.values(r.cells)){
        if(!obj(cell)||!only(cell,["raw","value","status","formula"])||!scalar(cell.raw)||!scalar(cell.value)||
          (cell.formula!==undefined&&(!obj(cell.formula)||!only(cell.formula,["cached"])||typeof cell.formula.cached!=="boolean")))return invalid();
        cellChars+=JSON.stringify(cell).length;
        if(cellChars>STORAGE_LIMITS.projectChars)return failure("storage.project_limit","Project exceeds 2 Mi characters. Export CSV or reduce the dataset.");
      }
      if(r.origins!==undefined){
        if(!Array.isArray(r.origins)||!r.origins.length||r.origins.length>TRANSFORM_LIMITS.origins)return invalid();
        for(const origin of r.origins as unknown[])if(!obj(origin)||!only(origin,["datasetId","sourceRow","sheet"])||
          !str(origin.datasetId,128)||!origin.datasetId.trim()||!positiveInt(origin.sourceRow)||
          (origin.sheet!==undefined&&!str(origin.sheet,512)))return invalid();
      }
    }
    const dataset=d as unknown as Dataset;
    const valid=checkDataset(dataset);if(valid.status!=="ok")return valid;
    // Do not accept arbitrary extra fields in metric expressions or metric configuration.
    function expression(node:unknown,depth:number,count:{n:number}):boolean{
      if(++count.n>ANALYTICS_LIMITS.expressionNodes||depth>ANALYTICS_LIMITS.expressionDepth||!obj(node))return false;
      if(node.kind==="constant")return only(node,["kind","value"])&&typeof node.value==="number";
      if(node.kind==="field")return only(node,["kind","columnId"])&&str(node.columnId,64);
      return node.kind==="operation"&&only(node,["kind","operator","left","right"])&&typeof node.operator==="string"&&
        expression(node.left,depth+1,count)&&expression(node.right,depth+1,count);
    }
    let analysis:SavedAnalysis|undefined;
    if(input.analysis!==undefined){
      const a=input.analysis;
      if(!obj(a)||!only(a,["definitions","options","cap"])||!Array.isArray(a.definitions)||!a.definitions.length||
        a.definitions.length>ANALYTICS_LIMITS.metrics||!obj(a.options)||!only(a.options,["groupBy","independentRowsConfirmed","missingGroupPolicy"])||
        !Array.isArray(a.options.groupBy)||!a.options.groupBy.every(id=>typeof id==="string")||
        (a.options.groupBy.length>0&&!validateKeyColumns(dataset,a.options.groupBy))||
        typeof a.options.independentRowsConfirmed!=="boolean"||
        typeof a.options.missingGroupPolicy!=="string"||!["error","exclude"].includes(a.options.missingGroupPolicy)||
        typeof a.cap!=="number"||!Number.isFinite(a.cap)||a.cap<100||a.cap>ANALYTICS_LIMITS.scoreCap)return invalid();
      const metricIds=new Set<string>();
      for(const m of a.definitions as unknown[]){
        if(!obj(m)||!only(m,["id","name","unit","direction","target","weight","aggregation","valueField","expression","numeratorField","denominatorField","ratioScale","grain","missingPolicy","zeroDenominatorPolicy","precision"])||
          !["id","name","unit","direction","aggregation","missingPolicy","zeroDenominatorPolicy"].every(k=>typeof m[k]==="string")||
          (m.expression!==undefined&&!expression(m.expression,1,{n:0})))return invalid();
        const checked=validateMetricDefinition(dataset,m);if(checked.status!=="ok")return checked;
        if(metricIds.has(checked.value.id))return invalid();metricIds.add(checked.value.id);
      }
      analysis=a as unknown as SavedAnalysis;
    }
    let profile:ImportProfile|undefined;
    if(input.profile!==undefined){
      const checked=validateImportProfile(input.profile);if(checked.status!=="ok")return checked;
      profile=checked.value;
    }
    const result:ProjectSnapshot={id:input.id,name:input.name,dataset,...(profile?{profile}:{}),...(analysis?{analysis}:{})};
    // Clone and size-check before persistence; callers cannot mutate the stored object.
    try{
      const text=JSON.stringify(result);
      if(text.length>STORAGE_LIMITS.projectChars)return failure("storage.project_limit","Project exceeds 2 Mi characters. Export CSV or reduce the dataset.");
      return success(JSON.parse(text) as ProjectSnapshot);
    }catch{return invalid();}
  }
  function envelope(input:unknown,namespace:string):Result<ProjectEnvelope>{
    if(!obj(input)||!only(input,["namespace","schemaVersion","coreVersion","revision","payload"])||
       input.namespace!==namespace||input.schemaVersion!==1||!str(input.coreVersion,32)||
       !/^\d+\.\d+\.\d+$/.test(input.coreVersion)||!positiveInt(input.revision))
      return failure("storage.schema","Incompatible namespace or backup schema. No automatic migration is available.");
    const checked=validateProjectSnapshot(input.payload);if(checked.status!=="ok")return checked;
    return success({namespace,schemaVersion:1,coreVersion:input.coreVersion,revision:input.revision,payload:checked.value});
  }
  export function decodeProjectBackup(text:string,namespace:string):Result<ProjectEnvelope>{
    if(typeof text!=="string"||text.length>STORAGE_LIMITS.projectChars+1024)return failure("storage.backup_limit","Backup exceeds the supported size.");
    try{return envelope(JSON.parse(text),namespace);}catch{return failure("storage.backup_json","Backup is not valid JSON.");}
  }
  export function encodeProjectBackup(project:ProjectEnvelope):Result<string>{
    const checked=envelope(project,project.namespace);if(checked.status!=="ok")return checked;
    const text=JSON.stringify(checked.value);
    return text.length<=STORAGE_LIMITS.projectChars+1024?success(text):failure("storage.backup_limit","Backup exceeds the supported size.");
  }
  function readState(raw:string|null,namespace:string):Result<StoreState>{
    if(raw===null)return success({schemaVersion:1,counter:0,projects:[]});
    if(raw.length>STORAGE_LIMITS.storeChars)return failure("storage.store_limit","Stored collection exceeds supported size.");
    try{
      const parsed:unknown=JSON.parse(raw);
      if(!obj(parsed)||!only(parsed,["schemaVersion","counter","projects"])||parsed.schemaVersion!==1||
        typeof parsed.counter!=="number"||!Number.isSafeInteger(parsed.counter)||parsed.counter<0||
        !Array.isArray(parsed.projects)||parsed.projects.length>STORAGE_LIMITS.projects)return failure("storage.schema","Unsupported stored collection schema.");
      const projects:ProjectEnvelope[]=[],ids=new Set<string>();
      for(const input of parsed.projects as unknown[]){
        const p=envelope(input,namespace);if(p.status!=="ok")return p;
        if(ids.has(p.value.payload.id)||p.value.revision>parsed.counter)return failure("storage.corrupt","Stored project identifiers or revisions are inconsistent.");
        ids.add(p.value.payload.id);projects.push(p.value);
      }
      return success({schemaVersion:1,counter:parsed.counter,projects});
    }catch{return failure("storage.corrupt","Stored collection cannot be decoded. It was not overwritten.");}
  }
  function writeState<T>(state:StoreState,result:T):StorageChange<T>{
    const next=JSON.stringify(state);
    if(next.length>STORAGE_LIMITS.storeChars)return {result:failure("storage.store_limit","Local collection exceeds 8 Mi characters. Delete an approved project or export a backup.")};
    return {result:success(result),next};
  }
  export function memoryProjectStorage():ProjectStorageAdapter{
    let raw:string|null=null,closed=false;
    return {mode:"memory",async transact<T>(change:(raw:string|null)=>StorageChange<T>){
      if(closed)return failure("storage.closed","Storage session is closed.");
      try{const action=change(raw);if(action.next!==undefined&&action.result.status==="ok")raw=action.next;return action.result;}
      catch{return failure("storage.operation","Storage operation failed without replacing the collection.");}
    },close(){closed=true;raw=null;}};
  }
  /** Revision is monotonic across the entire collection, preventing delete/recreate ABA conflicts. */
  export function createProjectStore(namespace:string,adapter:ProjectStorageAdapter){
    if(!identifier(namespace))throw new Error("Invalid project storage namespace.");
    function transact<T>(fn:(state:StoreState)=>StorageChange<T>):Promise<Result<T>>{
      return adapter.transact(raw=>{const state=readState(raw,namespace);return state.status==="ok"?fn(state.value):{result:state};});
    }
    return {
      mode:adapter.mode,namespace,
      list():Promise<Result<readonly ProjectSummary[]>>{return transact(state=>({result:success(state.projects.map(p=>({id:p.payload.id,name:p.payload.name,revision:p.revision,rows:p.payload.dataset.rows.length,columns:p.payload.dataset.columns.length})))}));},
      load(id:string):Promise<Result<ProjectEnvelope>>{return transact(state=>{const p=state.projects.find(x=>x.payload.id===id);return {result:p?success(p):failure("storage.not_found","Project not found.")};});},
      save(input:unknown,expectedRevision:number|null):Promise<Result<ProjectEnvelope>>{
        const checked=validateProjectSnapshot(input);if(checked.status!=="ok")return Promise.resolve(checked);
        return transact(state=>{
          const p=checked.value,index=state.projects.findIndex(x=>x.payload.id===p.id),existing=state.projects[index];
          if((existing?.revision??null)!==expectedRevision)return {result:failure("storage.conflict","Project changed in another session. Reload and review before replacing.")};
          if(!existing&&state.projects.length>=STORAGE_LIMITS.projects)return {result:failure("storage.project_count","Local collection is limited to 20 projects.")};
          if(state.counter>=Number.MAX_SAFE_INTEGER)return {result:failure("storage.revision","Revision limit reached.")};
          const saved:ProjectEnvelope={namespace,schemaVersion:1,coreVersion:VERSION,revision:++state.counter,payload:p};
          if(existing)state.projects[index]=saved;else state.projects.push(saved);
          return writeState(state,saved);
        });
      },
      remove(id:string,expectedRevision:number):Promise<Result<true>>{
        return transact(state=>{
          const index=state.projects.findIndex(x=>x.payload.id===id),existing=state.projects[index];
          if(!existing||existing.revision!==expectedRevision)return {result:failure("storage.conflict","Project is missing or changed. Reload and review before deleting.")};
          state.projects.splice(index,1);return writeState(state,true as const);
        });
      },
      close(){adapter.close();}
    };
  }
  export type ProjectStore=ReturnType<typeof createProjectStore>;
}
