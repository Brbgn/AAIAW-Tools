/** Explicitly opened browser adapter. Read-modify-write in one IndexedDB transaction. */
namespace AAIAWCore {
  export async function openIndexedProjectStorage(namespace:string):Promise<Result<ProjectStorageAdapter>>{
    if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(namespace))return failure("storage.namespace","Invalid storage namespace.");
    try{
      const db=await new Promise<IDBDatabase>((resolve,reject)=>{
        const request=indexedDB.open("aaiaw-core-"+namespace,1);
        let settled=false;
        const fail=()=>{if(!settled){settled=true;reject(new Error("Cannot open local storage."));}};
        request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains("projects"))request.result.createObjectStore("projects");};
        request.onerror=fail;request.onblocked=fail;
        request.onsuccess=()=>{if(settled){request.result.close();return;}settled=true;resolve(request.result);};
      });
      let closed=false;
      db.onversionchange=()=>{closed=true;db.close();};
      const adapter:ProjectStorageAdapter={
        mode:"indexeddb",
        transact<T>(change:(raw:string|null)=>StorageChange<T>):Promise<Result<T>>{
          if(closed)return Promise.resolve(failure("storage.closed","Local storage was closed. Reopen it."));
          return new Promise(resolve=>{
            try{
              const tx=db.transaction("projects","readwrite"),store=tx.objectStore("projects"),request=store.get("collection");
              let result:Result<T>=failure("storage.operation","Local storage operation failed.");
              tx.oncomplete=()=>resolve(result);
              tx.onabort=()=>resolve(failure("storage.write","Local storage transaction failed or exceeded quota. No replacement was committed."));
              tx.onerror=()=>{/* abort handler reports the atomic failure */};
              request.onsuccess=()=>{
                try{
                  const raw:unknown=request.result;
                  if(raw!==undefined&&typeof raw!=="string"){result=failure("storage.corrupt","Stored collection has an unsupported format.");return;}
                  const action=change(typeof raw==="string"?raw:null);
                  result=action.result;
                  if(action.next!==undefined&&result.status==="ok")store.put(action.next,"collection");
                }catch{tx.abort();}
              };
            }catch{resolve(failure("storage.unavailable","Local storage is unavailable or blocked."));}
          });
        },
        close(){closed=true;db.close();}
      };
      return success(adapter);
    }catch{return failure("storage.unavailable","Persistent browser storage is blocked or unavailable. Choose session-only storage or download a backup.");}
  }
}
