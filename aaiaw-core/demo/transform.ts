/** End-to-end transformation preview; all datasets remain in memory. */
const AAIAWTransformPreview=(()=>{
  function el<K extends keyof HTMLElementTagNameMap>(id:string,tag:K):HTMLElementTagNameMap[K]{
    const found=document.getElementById(id);if(!found||found.tagName.toLowerCase()!==tag)throw new Error("Missing transform control: "+id);
    return found as HTMLElementTagNameMap[K];
  }
  const panel=el("transform-panel","section"),column=el("transform-column","select"),operator=el("filter-op","select"),
    value=el("filter-value","input"),sort=el("sort-direction","select"),status=el("transform-status","p"),
    summary=el("quality-report","div"),preview=el("transform-preview","div"),selected=el("selected-columns","div"),
    required=el("required-key","input"),rightKey=el("right-key","select"),pinnedLabel=el("pinned-label","p"),
    joinMode=el("join-mode","select"),cardinality=el("join-cardinality","select"),exportButton=el("export-csv","button"),excelButton=el("export-xlsx","button");
  let initial:AAIAWCore.Dataset|undefined,current:AAIAWCore.Dataset|undefined,pinned:AAIAWCore.Dataset|undefined,serial=0,fromConfirmedMapping=false;
  function showError(result:AAIAWCore.Result<unknown>){status.textContent=result.diagnostics.map(d=>d.message).join(" ");}
  function options(select:HTMLSelectElement,columns:readonly AAIAWCore.Column[],previous:string){
    select.replaceChildren();
    for(const c of columns){const option=document.createElement("option");option.value=c.id;option.textContent=c.id+" ("+c.type+")";select.append(option);}
    if(columns.some(c=>c.id===previous))select.value=previous;
  }
  function renderTable(container:HTMLElement,headers:readonly string[],rows:readonly (readonly string[])[],caption:string){
    container.replaceChildren();const table=document.createElement("table");table.createCaption().textContent=caption;
    const head=table.createTHead().insertRow();for(const h of headers){const th=document.createElement("th");th.scope="col";th.textContent=h;head.append(th);}
    const body=table.createTBody();for(const row of rows){const tr=body.insertRow();for(const x of row)tr.insertCell().textContent=x;}
    container.append(table);
  }
  function quality(){
    if(!current)return;
    const id=column.value;
    const result=AAIAWCore.validateDataset(current,{uniqueKeys:id?[id]:[],required:required.checked&&id?[id]:[]});
    if(result.status!=="ok"){showError(result);return;}
    const r=result.value;
    renderTable(summary,["Field","Valid","Missing","Invalid","Unavailable"],r.columns.map(c=>[c.columnId,String(c.value),String(c.missing),String(c.invalid),String(c.unavailable)]),"Column data quality");
    const text=document.createElement("p");text.textContent="Key "+id+": "+r.duplicateGroups+" duplicate groups, "+r.duplicateExcess+" excess rows, "+r.unusableKeys+" unusable keys. Required cell issues: "+r.requiredIssues+".";
    summary.prepend(text);
  }
  function render(keepKpiSettings=false){
    AAIAWAnalyticsPreview.setDataset(current,keepKpiSettings);
    AAIAWWorkflowPreview.setDataset(current);
    panel.hidden=!current;exportButton.disabled=!current;excelButton.disabled=!current;
    if(!current){preview.replaceChildren();summary.replaceChildren();selected.replaceChildren();return;}
    options(column,current.columns,column.value);
    selected.replaceChildren();
    for(const c of current.columns){const label=document.createElement("label"),checkbox=document.createElement("input");checkbox.type="checkbox";checkbox.value=c.id;checkbox.checked=true;label.append(checkbox,document.createTextNode(" "+c.id));selected.append(label);}
    const cols=current.columns.slice(0,10);
    renderTable(preview,["Source row",...cols.map(c=>c.id)],current.rows.slice(0,20).map(row=>[String(row.sourceRow),...cols.map(c=>{
      const cell=row.cells[c.id];return cell?.status==="value"?String(cell.value):"["+String(cell?.status??"missing")+"]";
    })]),"First 20 transformed rows (up to 10 fields)");
    quality();
  }
  function commit(result:AAIAWCore.Result<AAIAWCore.Dataset>,keepKpiSettings=false){
    if(result.status!=="ok"){showError(result);return;}
    current=result.value;render(keepKpiSettings);status.textContent=current.rows.length+" rows · "+current.columns.length+" fields. "+result.diagnostics.map(d=>d.message).join(" ");
  }
  function setDataset(dataset?:AAIAWCore.Dataset,confirmedMapping=false){
    fromConfirmedMapping=!!dataset&&confirmedMapping;
    initial=dataset?{...dataset,id:"preview-"+(++serial)}:undefined;current=initial;render();
    status.textContent=current?current.rows.length+" rows ready for processing.":"";
  }
  el("apply-filter","button").addEventListener("click",()=>{
    if(!current)return;const field=current.columns.find(c=>c.id===column.value);
    const op=operator.value as AAIAWCore.FilterOperator;
    if(!field)return;
    if(["missing","invalid","unavailable"].includes(op)){commit(AAIAWCore.filterRows(current,{columnId:field.id,operator:op}),true);return;}
    let typed:AAIAWCore.CellScalar=value.value;
    if(field.type==="number"||field.type==="duration"){
      if(!value.value.trim()||!Number.isFinite(Number(value.value))){status.textContent="Enter a normalized decimal-dot number.";return;}typed=Number(value.value);
    }else if(field.type==="boolean"){
      if(!["true","false"].includes(value.value)){status.textContent="Enter true or false.";return;}typed=value.value==="true";
    }
    commit(AAIAWCore.filterRows(current,{columnId:field.id,operator:op,value:typed}),true);
  });
  el("apply-sort","button").addEventListener("click",()=>{if(current)commit(AAIAWCore.sortRows(current,[{columnId:column.value,direction:sort.value==="desc"?"desc":"asc"}]),true);});
  el("apply-select","button").addEventListener("click",()=>{if(current)commit(AAIAWCore.selectColumns(current,Array.from(selected.querySelectorAll<HTMLInputElement>("input:checked")).map(i=>i.value)));});
  el("dedup-first","button").addEventListener("click",()=>{
    if(!current)return;
    const result=AAIAWCore.deduplicateRows(current,[column.value],"first");
    if(result.status!=="ok"){showError(result);return;}
    if(!window.confirm("Remove "+result.value.removed+" duplicate rows by "+column.value+"? Unusable keys are retained. Reset can restore the original mapped dataset."))return;
    commit(AAIAWCore.success(result.value.dataset,result.diagnostics),true);
    status.textContent+=" Removed "+result.value.removed+" duplicate rows.";
  });
  el("reset-transform","button").addEventListener("click",()=>{if(initial)commit(AAIAWCore.success(initial));});
  column.addEventListener("change",quality);required.addEventListener("change",quality);
  el("pin-right","button").addEventListener("click",()=>{
    if(!current)return;
    if(pinned&&!window.confirm("Replace the previously pinned reference dataset?"))return;
    pinned={...current,id:"reference-"+(++serial)};
    pinnedLabel.textContent="Pinned reference: "+pinned.sourceLabel+" ("+pinned.rows.length+" rows). Import and map a different file for the left side.";
    options(rightKey,pinned.columns,rightKey.value);AAIAWWorkflowPreview.setDataset(current);
  });
  function clearReference(){pinned=undefined;pinnedLabel.textContent="No reference dataset pinned.";rightKey.replaceChildren();AAIAWWorkflowPreview.setDataset(current);}
  el("clear-right","button").addEventListener("click",clearReference);
  el("apply-join","button").addEventListener("click",()=>{
    if(!current||!pinned){status.textContent="Pin a reference dataset, then import and map the left dataset.";return;}
    const result=AAIAWCore.joinDatasets(current,pinned,{leftKey:column.value,rightKey:rightKey.value,
      mode:joinMode.value==="inner"?"inner":"left",cardinality:cardinality.value==="one-to-one"?"one-to-one":"many-to-one",outputId:"join-"+(++serial)});
    if(result.status!=="ok"){showError(result);return;}
    const j=result.value;commit(AAIAWCore.success(j.dataset,result.diagnostics));
    status.textContent+=" Matched "+j.matched+"; unmatched left "+j.unmatchedLeft+"; unmatched right "+j.unmatchedRight+".";
  });
  exportButton.addEventListener("click",()=>{
    if(!current)return;
    const result=AAIAWCore.exportDatasetCsv(current,{includeStatus:true,includeSourceRow:true});
    if(result.status!=="ok"){showError(result);return;}
    const url=URL.createObjectURL(new Blob([result.value],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="aaiaw-normalized-data.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    status.textContent="CSV export prepared. "+result.diagnostics.map(d=>d.message).join(" ");
  });
  excelButton.addEventListener("click",async()=>{
    if(!current)return;const snapshot=current;
    const report=AAIAWCore.datasetReport(snapshot,{includeSourceRow:true,includeStatus:true});
    if(report.status!=="ok"){showError(report);return;}
    excelButton.disabled=true;const result=await AAIAWCore.exportReportXlsx(report.value);
    if(current!==snapshot)return;
    excelButton.disabled=false;
    if(result.status!=="ok"){showError(result);return;}
    AAIAWCore.downloadLocalFile(result.value,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","aaiaw-normalized-data.xlsx");
    status.textContent="Excel export prepared. "+result.diagnostics.map(d=>d.message).join(" ");
  });
  return {setDataset,getDataset:()=>current,isOriginalMappedInput:()=>fromConfirmedMapping&&initial===current,getReference:()=>pinned,clearReference,applyWorkflow:(dataset:AAIAWCore.Dataset)=>commit(AAIAWCore.success(dataset))};
})();
