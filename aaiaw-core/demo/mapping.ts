/** Mapping demonstration UI; presets are application examples, not Core assumptions. */
const AAIAWMappingPreview=(()=>{
  function element<K extends keyof HTMLElementTagNameMap>(id:string, tag:K):HTMLElementTagNameMap[K] {
    const found=document.getElementById(id);
    if(!found || found.tagName.toLowerCase()!==tag) throw new Error("Missing mapping control: "+id);
    return found as HTMLElementTagNameMap[K];
  }
  const panel=element("mapping-panel","section"), header=element("header-row","input"),
    hint=element("header-hint","p"), preset=element("mapping-preset","select"),
    body=element("mapping-fields","div"), add=element("add-mapping-field","button"),
    confirm=element("confirm-mapping","button"), status=element("mapping-status","p"),
    output=element("mapped-preview","div"), profileText=element("profile-json","textarea"),
    restore=element("review-profile","button"), download=element("download-profile","button");
  type DemoField=AAIAWCore.MappingField & {readonly type:AAIAWCore.ColumnType;readonly unit?:string};
  const presets:Record<string,readonly DemoField[]>={
    contact:[
      {id:"employee_id",label:"Employee identifier",aliases:["agent id","employee","user","id","agent identifier"],required:true,type:"text"},
      {id:"satisfaction",label:"Satisfaction",aliases:["CSAT","guest satisfaction","customer satisfaction","PSAT"],type:"number",unit:"%"},
      {id:"productivity",label:"Productivity",aliases:["CPH","contacts per hour","cases per hour"],type:"number"},
      {id:"positive_surveys",label:"Positive surveys",aliases:["positive","positive responses"],type:"number"},
      {id:"survey_count",label:"Survey count",aliases:["surveys","total responses"],type:"number"},
      {id:"period",label:"Reporting date",aliases:["date","period","reporting date"],type:"date"}
    ],
    sales:[
      {id:"seller_id",label:"Seller identifier",aliases:["seller id","employee id","rep id","id"],required:true,type:"text"},
      {id:"revenue",label:"Revenue",aliases:["sales","sales value","net sales"],type:"number"},
      {id:"conversion",label:"Conversion",aliases:["conversion rate","close rate"],type:"number",unit:"%"},
      {id:"period",label:"Reporting date",aliases:["date","period"],type:"date"}
    ],
    logistics:[
      {id:"record_id",label:"Record identifier",aliases:["shipment id","order id","id"],required:true,type:"text"},
      {id:"delivery_time",label:"Delivery time",aliases:["duration","delivery duration"],type:"duration",unit:"hours"},
      {id:"delivery_cost",label:"Delivery cost",aliases:["cost","shipping cost"],type:"number"},
      {id:"period",label:"Reporting date",aliases:["date","period"],type:"date"}
    ],custom:[]
  };
  interface ControlRow {
    readonly field:DemoField;
    readonly id:HTMLInputElement;
    readonly source:HTMLSelectElement;
    readonly type:HTMLSelectElement;
    readonly unit:HTMLInputElement;
    readonly numberFormat:HTMLSelectElement;
    readonly numberInput:HTMLSelectElement;
    readonly dateFormat:HTMLSelectElement;
  }
  let table:AAIAWCore.RawTable|undefined, layout:AAIAWCore.HeaderLayout|undefined;
  let rows:ControlRow[]=[], accepted:AAIAWCore.ImportProfile|undefined;
  let customCount=0;
  function fail(result:AAIAWCore.Result<unknown>) {status.textContent=result.diagnostics.map(d=>d.message).join(" ");}
  function invalidate() {AAIAWTransformPreview.setDataset();accepted=undefined;download.disabled=true;output.replaceChildren();status.textContent="Review and confirm the mapping before normalization.";}
  function selectOptions(select:HTMLSelectElement, values:readonly (readonly [string,string])[]) {
    for(const [value,label] of values) {const option=document.createElement("option");option.value=value;option.textContent=label;select.append(option);}
  }
  function labeled<K extends "input"|"select">(parent:HTMLElement,labelText:string,tag:K):HTMLElementTagNameMap[K] {
    const label=document.createElement("label");
    label.append(document.createTextNode(labelText+" "));
    const control=document.createElement(tag);label.append(control);parent.append(label);return control;
  }
  function showField(field:DemoField,suggestion?:AAIAWCore.FieldSuggestions,saved?:AAIAWCore.FieldMapping) {
    if(!layout || rows.length>=AAIAWCore.MAPPING_LIMITS.fields) return;
    const fieldset=document.createElement("fieldset");fieldset.className="mapping-field";
    const legend=document.createElement("legend");legend.textContent=field.label+(field.required?" (required)":"");fieldset.append(legend);
    const id=labeled(fieldset,"Target field identifier","input");id.value=field.id;id.maxLength=64;
    const source=labeled(fieldset,"Source column","select");
    selectOptions(source,[["","Not mapped"],...layout.columns.map(c=>[c.id,c.label] as const)]);
    const type=labeled(fieldset,"Data type","select");
    selectOptions(type,[["text","Text / identifier"],["number","Number"],["boolean","Boolean"],["date","Date"],["duration","Duration"],["unknown","Unchanged raw value"]]);
    type.value=saved?.type??field.type;
    const unit=labeled(fieldset,"Unit (optional)","input");unit.maxLength=64;unit.value=saved?.unit??field.unit??"";
    const numberFormat=labeled(fieldset,"Numeric convention","select");
    selectOptions(numberFormat,[["decimal-dot","1,234.56 (decimal dot)"],["decimal-comma","1.234,56 (decimal comma)"]]);numberFormat.value=saved?.numberFormat??"decimal-dot";
    const numberInput=labeled(fieldset,"Numeric input","select");
    selectOptions(numberInput,[["number","Number / percentage points as entered"],["percent-text","Percent text: 89% → 89"],["fraction-as-percent","Fraction: 0.89 → 89"]]);numberInput.value=saved?.numberInput??"number";
    const dateFormat=labeled(fieldset,"Date convention","select");
    selectOptions(dateFormat,[["iso","YYYY-MM-DD"],["dmy","DD/MM/YYYY"],["mdy","MM/DD/YYYY"],["excel-serial","Excel serial date"]]);dateFormat.value=saved?.dateFormat??"iso";
    const note=document.createElement("p");note.className="mapping-hint";
    if(saved) {source.value=saved.sourceColumnId;note.textContent="Loaded from profile. Confirm before applying.";}
    else if(suggestion?.candidates[0]) {
      const best=suggestion.candidates[0], column=layout.columns.find(c=>c.id===best.sourceColumnId);
      note.textContent=(suggestion.ambiguous?"Ambiguous match; choose manually. ":"Suggested: ")+(column?.label??best.sourceColumnId)+" ("+best.reason+"). Verify meaning.";
      if(!suggestion.ambiguous) source.value=best.sourceColumnId;
    } else note.textContent="No confident name match. Select a source manually.";
    fieldset.append(note);
    const sync=()=>{
      const numeric=type.value==="number"||type.value==="duration";
      numberFormat.disabled=!numeric;numberInput.disabled=!numeric||type.value==="duration";dateFormat.disabled=type.value!=="date";
      if(type.value==="duration") numberInput.value="number";
    };
    sync();type.addEventListener("change",sync);
    fieldset.addEventListener("input",invalidate);fieldset.addEventListener("change",invalidate);
    body.append(fieldset);rows.push({field,id,source,type,unit,numberFormat,numberInput,dateFormat});
  }
  function rebuild() {
    invalidate();body.replaceChildren();rows=[];layout=undefined;customCount=0;
    if(!table) return;
    const selected=header.valueAsNumber;
    const result=AAIAWCore.getHeaderLayout(table,selected);
    if(result.status!=="ok") {fail(result);confirm.disabled=true;add.disabled=true;return;}
    layout=result.value;confirm.disabled=false;add.disabled=false;
    const fields=presets[preset.value]??[];
    if(!fields.length) {status.textContent="Add your own target fields.";return;}
    const proposals=AAIAWCore.suggestMappings(layout,fields);
    if(proposals.status!=="ok") {fail(proposals);return;}
    for(const field of fields) showField(field,proposals.value.find(s=>s.fieldId===field.id));
  }
  function addCustom() {
    let id:string;
    do {id="field_"+(++customCount);} while(rows.some(row=>row.id.value===id));
    showField({id,label:"Custom field "+customCount,type:"text"});invalidate();
  }
  function renderDataset(dataset:AAIAWCore.Dataset, diagnostics:readonly AAIAWCore.Diagnostic[]) {
    output.replaceChildren();
    const grid=document.createElement("table");
    const cap=grid.createCaption();cap.textContent="First 20 normalized data rows"; 
    const tr=grid.createTHead().insertRow();
    const index=document.createElement("th");index.scope="col";index.textContent="Source row";tr.append(index);
    for(const column of dataset.columns.slice(0,10)) {const th=document.createElement("th");th.scope="col";th.textContent=column.id;tr.append(th);}
    const tb=grid.createTBody();
    for(const row of dataset.rows.slice(0,20)) {
      const line=tb.insertRow();line.insertCell().textContent=String(row.sourceRow);
      for(const column of dataset.columns.slice(0,10)) {
        const cell=row.cells[column.id];const td=line.insertCell();
        td.textContent=cell?.status==="invalid"?"[Invalid] "+String(cell.raw??""):cell?.status==="unavailable"?"[Unavailable]":String(cell?.value??"");
      }
    }
    output.append(grid);
    status.textContent=dataset.rows.length+" normalized rows · "+dataset.columns.length+" mapped fields"+
      (diagnostics.length?" · "+diagnostics.map(d=>d.message).join(" "):"");
  }
  function confirmCurrent() {
    invalidate();
    if(!table||!layout||header.valueAsNumber!==layout.headerRow) {status.textContent="Select and review the current header row first.";return;}
    const fields:AAIAWCore.MappingField[]=rows.map(r=>({id:r.id.value.trim(),label:r.field.label,...(r.field.required?{required:true}:{})}));
    const mappings:AAIAWCore.FieldMapping[]=[];
    for(const row of rows) {
      if(!row.source.value) continue;
      const column=layout.columns.find(c=>c.id===row.source.value);
      if(!column) {status.textContent="Choose a valid source column.";return;}
      const type=row.type.value as AAIAWCore.ColumnType;
      const numeric=type==="number"||type==="duration";
      mappings.push({sourceColumnId:column.id,observedHeader:column.header,targetFieldId:row.id.value.trim(),type,
        ...(row.unit.value.trim()?{unit:row.unit.value.trim()}:{}),
        ...(numeric?{numberFormat:row.numberFormat.value as AAIAWCore.NumberFormat,numberInput:row.numberInput.value as AAIAWCore.NumberInput}:{}),
        ...(type==="date"?{dateFormat:row.dateFormat.value as AAIAWCore.DateFormat}:{})});
    }
    const profile=AAIAWCore.createImportProfile(table,layout.headerRow,fields,mappings);
    if(profile.status!=="ok") {fail(profile);return;}
    const normalized=AAIAWCore.applyImportProfile(table,profile.value,"mapping-preview");
    if(normalized.status!=="ok") {fail(normalized);return;}
    accepted=profile.value;profileText.value=JSON.stringify(accepted,null,2);download.disabled=false;
    renderDataset(normalized.value,normalized.diagnostics);
    AAIAWTransformPreview.setDataset(normalized.value,true);
  }
  function loadProfile() {
    invalidate();
    if(!table) return;
    const decoded=AAIAWCore.decodeImportProfile(profileText.value);
    if(decoded.status!=="ok") {fail(decoded);return;}
    const checked=AAIAWCore.checkProfileDrift(table,decoded.value);
    if(checked.status!=="ok") {fail(checked);return;}
    header.value=String(checked.value.headerRow);preset.value="custom";rebuild();
    for(const m of checked.value.mappings) showField({id:m.targetFieldId,label:m.targetFieldId,type:m.type},undefined,m);
    status.textContent="Profile loaded for review. Confirm the mappings before applying."+
      (checked.diagnostics.length?" "+checked.diagnostics.map(d=>d.message).join(" "):"");
  }
  function setTable(value?:AAIAWCore.RawTable) {
    AAIAWTransformPreview.setDataset();table=value;layout=undefined;rows=[];body.replaceChildren();output.replaceChildren();accepted=undefined;download.disabled=true;
    panel.hidden=!value;
    if(!value) return;
    const suggestions=AAIAWCore.suggestHeaderRows(value);
    header.value=String(suggestions[0]?.sourceRow??0);header.disabled=!!value.objectKeys;
    hint.textContent=value.objectKeys?"JSON object keys are used as headers.":
      "Suggested header rows: "+suggestions.map(s=>s.sourceRow+" ("+s.reason+")").join(" ")+" Set 0 for no header. Confirm the actual row.";
    rebuild();
  }
  header.addEventListener("change",rebuild);preset.addEventListener("change",rebuild);
  add.addEventListener("click",addCustom);confirm.addEventListener("click",confirmCurrent);
  restore.addEventListener("click",loadProfile);
  download.addEventListener("click",()=>{
    if(!accepted) return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(accepted,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="aaiaw-import-profile.json";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  return {setTable,getProfile:()=>accepted,showProfile:(profile?:AAIAWCore.ImportProfile)=>{accepted=profile;profileText.value=profile?JSON.stringify(profile,null,2):"";}};
})();
