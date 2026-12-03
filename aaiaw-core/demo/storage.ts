/** Explicit storage and backup controls. No data is saved automatically. */
const AAIAWStoragePreview=(()=>{
  function el<K extends keyof HTMLElementTagNameMap>(id:string,tag:K):HTMLElementTagNameMap[K]{
    const found=document.getElementById(id);if(!found||found.tagName.toLowerCase()!==tag)throw new Error("Missing storage control: "+id);return found as HTMLElementTagNameMap[K];
  }
  const notRestored="Original source file, pinned reference and workflow recipe are not included. Save a recipe separately.";
  const namespace="core-preview",mode=el("storage-mode","p"),status=el("storage-status","p"),id=el("project-id","input"),name=el("project-name","input"),
    list=el("saved-projects","select"),backup=el("backup-file","input"),preview=el("backup-preview","p"),
    save=el("save-project","button"),load=el("load-project","button"),remove=el("delete-project","button"),restore=el("restore-backup","button");
  let store:AAIAWCore.ProjectStore|undefined,selected:AAIAWCore.ProjectEnvelope|undefined,pending:AAIAWCore.ProjectEnvelope|undefined,busy=false;
  function message(r:AAIAWCore.Result<unknown>){status.textContent=r.diagnostics.map(d=>d.message).join(" ");}
  function sync(){backup.disabled=busy;list.disabled=busy||!store;save.disabled=busy||!store;load.disabled=busy||!store||!list.value;remove.disabled=load.disabled;restore.disabled=busy||!pending;}
  async function refresh(){
    selected=undefined;list.replaceChildren();
    if(store){
      const r=await store.list();
      if(r.status!=="ok"){message(r);sync();return;}
      const blank=document.createElement("option");blank.value="";blank.textContent="Choose a saved project";list.append(blank);
      for(const p of r.value){const option=document.createElement("option");option.value=p.id;option.textContent=p.name+" ("+p.rows+" rows, revision "+p.revision+")";list.append(option);}
    }
    sync();
  }
  async function run(fn:()=>Promise<void>){
    if(busy)return;busy=true;sync();
    try{await fn();}catch{status.textContent="Storage operation failed. Existing saved projects were not intentionally changed.";}
    finally{busy=false;sync();}
  }
  function snapshot():AAIAWCore.Result<AAIAWCore.ProjectSnapshot>{
    const dataset=AAIAWTransformPreview.getDataset();
    if(!dataset)return AAIAWCore.failure("storage.no_dataset","Import and confirm a dataset first.");
    const settings=AAIAWAnalyticsPreview.snapshotConfiguration();
    if(settings.status!=="ok")return settings;
    const analysis=settings.value,profile=AAIAWMappingPreview.getProfile();
    return AAIAWCore.validateProjectSnapshot({id:id.value.trim(),name:name.value.trim(),dataset,...(analysis?{analysis}:{}),...(profile?{profile}:{})});
  }
  function apply(p:AAIAWCore.ProjectEnvelope){
    // Restore only the normalized working dataset, not the original workbook or mapping session.
    const source=el("source-file","input");source.value="";source.dispatchEvent(new Event("change"));
    AAIAWMappingPreview.setTable();
    AAIAWTransformPreview.clearReference();AAIAWWorkflowPreview.clearRecipe();
    AAIAWTransformPreview.setDataset(p.payload.dataset);
    AAIAWAnalyticsPreview.restoreConfiguration(p.payload.analysis);
    AAIAWMappingPreview.showProfile(p.payload.profile);
    id.value=p.payload.id;name.value=p.payload.name;
  }
  function download(text:string){
    const url=URL.createObjectURL(new Blob([text],{type:"application/json"})),a=document.createElement("a");
    a.href=url;a.download="aaiaw-project-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  el("enable-persistent","button").addEventListener("click",()=>void run(async()=>{
    if(store&&!window.confirm("Switch storage mode? Session-only projects will be discarded. Persistent projects remain on disk."))return;
    if(!window.confirm("Enable persistent storage on this browser? Project contents are not encrypted by AAIAW. Use fictional or approved data only."))return;
    const opened=await AAIAWCore.openIndexedProjectStorage(namespace);
    if(opened.status!=="ok"){message(opened);return;}
    store?.close();store=AAIAWCore.createProjectStore(namespace,opened.value);mode.textContent="Persistent browser storage enabled (explicit saves only).";status.textContent="Storage opened.";await refresh();
  }));
  el("enable-memory","button").addEventListener("click",()=>void run(async()=>{
    if(store&&!window.confirm("Switch to session-only storage? Unsaved session projects will be lost; persistent projects remain in the browser."))return;
    store?.close();store=AAIAWCore.createProjectStore(namespace,AAIAWCore.memoryProjectStorage());mode.textContent="Session-only storage enabled. Saved projects disappear when this page closes.";status.textContent="Session store opened.";await refresh();
  }));
  el("close-storage","button").addEventListener("click",()=>void run(async()=>{
    if(store&&!window.confirm("Close storage? Session-only projects will be lost. Persistent projects are not deleted."))return;
    store?.close();store=undefined;mode.textContent="Storage closed. No automatic persistence.";status.textContent="Working data remains in memory.";await refresh();
  }));
  list.addEventListener("change",()=>{selected=undefined;sync();});
  save.addEventListener("click",()=>void run(async()=>{
    if(!store)return;const p=snapshot();if(p.status!=="ok"){message(p);return;}
    const same=selected?.payload.id===p.value.id?selected:undefined;
    if(same&&!window.confirm("Replace saved revision "+same.revision+" of this project?"))return;
    // A project must be explicitly loaded before replacement. New IDs expect no existing record.
    const result=await store.save(p.value,same?.revision??null);
    if(result.status!=="ok"){message(result);return;}
    await refresh();selected=result.value;list.value=result.value.payload.id;
    status.textContent="Saved revision "+result.value.revision+" in "+store.mode+" storage.";
  }));
  load.addEventListener("click",()=>void run(async()=>{
    if(!store||!list.value)return;const p=await store.load(list.value);
    if(p.status!=="ok"){message(p);return;}
    if(!window.confirm("Load "+p.value.payload.name+" ("+p.value.payload.dataset.rows.length+" rows)? This replaces the current working dataset and KPI configuration."))return;
    apply(p.value);selected=p.value;status.textContent="Loaded revision "+p.value.revision+". Review definitions before recalculating.";
  }));
  remove.addEventListener("click",()=>void run(async()=>{
    if(!store||!list.value)return;const p=await store.load(list.value);if(p.status!=="ok"){message(p);return;}
    if(!window.confirm("Delete saved project "+p.value.payload.name+" at revision "+p.value.revision+"? Download a backup first if needed. This does not securely erase browser files."))return;
    const r=await store.remove(p.value.payload.id,p.value.revision);if(r.status!=="ok"){message(r);return;}
    status.textContent="Saved project deleted. Current working data and downloaded backups are not deleted.";await refresh();
  }));
  el("download-backup","button").addEventListener("click",()=>{
    if(busy)return;const p=snapshot();if(p.status!=="ok"){message(p);return;}
    if(!window.confirm("Download a JSON backup containing full normalized and raw cell values, configuration and source metadata? Original source file, pinned reference and workflow recipe are not included. Save only in an approved location."))return;
    const r=AAIAWCore.encodeProjectBackup({namespace,schemaVersion:1,coreVersion:AAIAWCore.VERSION,revision:1,payload:p.value});
    if(r.status!=="ok"){message(r);return;}download(r.value);status.textContent="Backup prepared. No persistent save was performed.";
  });
  let backupRevision=0;
  backup.addEventListener("change",()=>void run(async()=>{
    const revision=++backupRevision;pending=undefined;preview.textContent="";const file=backup.files?.[0];
    if(!file)return;
    if(file.size>4*(AAIAWCore.STORAGE_LIMITS.projectChars+1024)){status.textContent="Backup file exceeds supported size.";return;}
    const r=AAIAWCore.decodeProjectBackup(await file.text(),namespace);
    if(revision!==backupRevision)return;
    if(r.status!=="ok"){message(r);return;}
    pending=r.value;preview.textContent="Validated backup: "+r.value.payload.name+" · "+r.value.payload.dataset.rows.length+" rows · "+r.value.payload.dataset.columns.length+" fields · schema "+r.value.schemaVersion+". Restores normalized working data"+(r.value.payload.analysis?", KPI settings":"")+(r.value.payload.profile?", mapping profile":"")+". "+notRestored+" No data has been replaced.";
    status.textContent="Review backup before restoring.";
  }));
  restore.addEventListener("click",()=>void run(async()=>{
    if(!pending)return;
    if(!window.confirm("Restore the reviewed backup? This replaces the working dataset and clears the current source, reference and recipe. Saved projects are not overwritten."))return;
    apply(pending);selected=undefined;list.value="";pending=undefined;backup.value="";preview.textContent="";
    status.textContent="Backup restored into memory. Save explicitly under a new ID, or load a saved project before replacing it.";
  }));
  sync();
})();
