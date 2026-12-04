/** Studio workflow panel and fictional, cross-industry examples. */
const AAIAWWorkflowPreview=(()=>{
  function el<K extends keyof HTMLElementTagNameMap>(id:string,tag:K):HTMLElementTagNameMap[K]{
    const found=document.getElementById(id);if(!found||found.tagName.toLowerCase()!==tag)throw new Error("Missing workflow control: "+id);return found as HTMLElementTagNameMap[K];
  }
  const recipe=el("workflow-json","textarea"),status=el("workflow-status","p"),trace=el("workflow-trace","div"),
    report=el("workflow-report","div"),chart=el("workflow-chart","div"),scores=el("workflow-scores","div"),
    run=el("preview-workflow","button"),apply=el("apply-workflow","button"),cancel=el("cancel-workflow","button"),
    exportButton=el("workflow-export","button"),metricExport=el("workflow-metric-export","button"),
    sample=el("studio-example","select"),operation=el("workflow-operation","select"),columns=el("workflow-columns","input"),
    rule=el("workflow-rule","input"),argument=el("workflow-argument","input"),context=el("workflow-context","p");
  let dataset:AAIAWCore.Dataset|undefined,pending:AAIAWCore.WorkflowRun|undefined,controller:AbortController|undefined,revision=0;
  let metricReport:AAIAWCore.ReportTable|undefined;
  const saveWeekly=el("weekly-save","button");
  const empty=():AAIAWCore.WorkflowRecipe=>({schemaVersion:1,steps:[],outputId:"input"});
  function invalidate(){
    revision++;controller?.abort();controller=undefined;pending=undefined;metricReport=undefined;
    trace.replaceChildren();report.replaceChildren();chart.replaceChildren();scores.replaceChildren();
    AAIAWCore.setPreviewKeyboardRegion(chart);
    apply.disabled=true;saveWeekly.disabled=true;cancel.disabled=true;exportButton.disabled=true;metricExport.disabled=true;run.disabled=!dataset;
  }
  function setDataset(value?:AAIAWCore.Dataset){
    dataset=value;invalidate();context.textContent=value?"Working input: "+value.rows.length+" rows · "+value.columns.map(c=>c.id).join(", "):"Import and confirm data, or load a fictional example.";
    status.textContent=value?"Review the recipe before running a preview.":"No working dataset.";
  }
  function setRecipe(value:AAIAWCore.WorkflowRecipe){
    invalidate();recipe.value=JSON.stringify(value,null,2);status.textContent="Recipe ready for review.";
  }
  function decoded(){const r=AAIAWCore.decodeWorkflowRecipe(recipe.value);if(r.status!=="ok")status.textContent=r.diagnostics.map(d=>d.message).join(" ");return r;}
  function weeklyRunbook(){
    const profile=AAIAWMappingPreview.getProfile();
    if(!profile||!pending?.analysis||!AAIAWTransformPreview.isOriginalMappedInput())return;
    const r=AAIAWCore.decodeWorkflowRecipe(recipe.value);
    if(r.status!=="ok")return;
    const checked=AAIAWCore.createWeeklyRunbook(profile,r.value);
    return checked.status==="ok"?checked.value:undefined;
  }
  saveWeekly.addEventListener("click",()=>{
    const value=weeklyRunbook();
    if(value)AAIAWCore.downloadLocalFile(JSON.stringify(value),"application/json","aaiaw-report-runbook.json");
  });
  function addStep(){
    const r=decoded();if(r.status!=="ok")return;
    if(r.value.steps.length>=AAIAWCore.WORKFLOW_LIMITS.steps){status.textContent="Recipe is limited to 12 steps.";return;}
    const ids=columns.value.split(",").map(x=>x.trim()).filter(Boolean),op=operation.value;
    let parameters:Record<string,AAIAWCore.Parameter>;
    switch(op){
      case "filter":{
        const operator=rule.value.trim(),p:Record<string,AAIAWCore.Parameter>={columnId:ids[0]??"",operator};
        if(!["missing","invalid","unavailable"].includes(operator)){try{p.value=JSON.parse(argument.value) as AAIAWCore.CellScalar;}catch{status.textContent='Filter value must be JSON scalar: e.g. 85 or "Team A".';return;}}
        parameters=p;break;
      }
      case "sort":parameters={columnId:ids[0]??"",direction:rule.value.trim()||"asc"};break;
      case "select":parameters={columns:ids};break;
      case "deduplicate":parameters={keys:ids,keep:rule.value.trim()||"first"};break;
      case "validate":parameters={required:ids,uniqueKeys:[],strict:true};break;
      default:return;
    }
    const existing=new Set(r.value.steps.map(s=>s.outputId));let i=r.value.steps.length+1;while(existing.has("step_"+i))i++;
    const step:AAIAWCore.WorkflowStep={operation:op,inputIds:[r.value.outputId],outputId:"step_"+i,parameters};
    const next={...r.value,steps:[...r.value.steps,step],outputId:step.outputId};
    const checked=AAIAWCore.decodeWorkflowRecipe(JSON.stringify(next));if(checked.status!=="ok"){status.textContent=checked.diagnostics.map(d=>d.message).join(" ");return;}
    setRecipe(checked.value);
  }
  interface Example {
    readonly label:string;readonly csv:string;readonly delimiter:AAIAWCore.Delimiter;readonly headerRow:number;
    readonly ids:readonly string[];readonly types:readonly AAIAWCore.ColumnType[];readonly definitions:readonly AAIAWCore.MetricDefinition[];
  }
  function ratio(id:string,name:string,numeratorField:string,denominatorField:string,unit:string,ratioScale:1|100,target:number,weight:number):AAIAWCore.MetricDefinition{
    return {id,name,unit,direction:"higher",target,weight,aggregation:"ratio",numeratorField,denominatorField,ratioScale,grain:["record_id"],missingPolicy:"error",zeroDenominatorPolicy:"error",precision:2};
  }
  const examples:Record<string,Example>={
    contact:{label:"Fictional contact center",csv:"Agent ID,Team,Positive,Surveys,Contacts,Hours\n001,A,9,10,20,4\n002,A,1,2,18,6\n003,B,6,10,10,2\n004,B,4,10,12,4",delimiter:",",headerRow:1,
      ids:["record_id","team","positive","surveys","contacts","hours"],types:["text","text","number","number","number","number"],
      definitions:[ratio("csat","Customer satisfaction","positive","surveys","%",100,80,60),ratio("cph","Contacts per hour","contacts","hours","contacts/hour",1,5,40)]},
    sales:{label:"Fictional sales",csv:"Weekly sales export\nRep;Region;Won;Leads;Revenue\n001;North;8;20;1200,5\n002;North;2;10;400,5\n003;South;9;15;1500,0\n004;South;3;5;500,0",delimiter:";",headerRow:2,
      ids:["record_id","team","won","leads","revenue"],types:["text","text","number","number","number"],
      definitions:[ratio("conversion","Conversion rate","won","leads","%",100,40,60),{id:"revenue",name:"Revenue",unit:"EUR",direction:"higher",target:1600,weight:40,aggregation:"sum",valueField:"revenue",grain:["record_id"],missingPolicy:"error",zeroDenominatorPolicy:"error",precision:2}]},
    logistics:{label:"Fictional logistics",csv:"Shipment\tDepot\tOn time\tShipments\tHours\n001\tEast\t9\t10\t24\n002\tEast\t3\t5\t16\n003\tWest\t8\t10\t18\n004\tWest\t4\t5\t12",delimiter:"\t",headerRow:1,
      ids:["record_id","team","on_time","shipments","hours"],types:["text","text","number","number","number"],
      definitions:[ratio("ontime","On-time shipment rate","on_time","shipments","%",100,85,60),{id:"hours",name:"Mean observation hours",unit:"hours",direction:"lower",target:20,weight:40,aggregation:"mean",valueField:"hours",grain:["record_id"],missingPolicy:"error",zeroDenominatorPolicy:"error",precision:2}]}
  };
  function loadExample(){
    const example=examples[sample.value];if(!example)return;
    if(dataset&&!window.confirm("Replace working data with the selected fictional example? Saved projects are unchanged."))return;
    const raw=AAIAWCore.parseDelimited(example.csv,example.label,example.delimiter==="\t"?"tsv":"csv",example.delimiter);
    if(raw.status!=="ok"){status.textContent=raw.diagnostics.map(d=>d.message).join(" ");return;}
    const layout=AAIAWCore.getHeaderLayout(raw.value,example.headerRow);if(layout.status!=="ok")return;
    const mappings:AAIAWCore.FieldMapping[]=example.ids.map((id,i)=>({
      targetFieldId:id,sourceColumnId:layout.value.columns[i]!.id,observedHeader:layout.value.columns[i]!.header,
      type:example.types[i]!,...(example.types[i]==="number"?{numberFormat:sample.value==="sales"?"decimal-comma" as const:"decimal-dot" as const,numberInput:"number" as const}:{})
    }));
    const profile=AAIAWCore.createImportProfile(raw.value,example.headerRow,example.ids.map(id=>({id,label:id,required:true})),mappings);
    if(profile.status!=="ok")return;
    const normalized=AAIAWCore.applyImportProfile(raw.value,profile.value,"fictional_sample");
    if(normalized.status!=="ok")return;
    const source=el("source-file","input");source.value="";source.dispatchEvent(new Event("change"));
    AAIAWTransformPreview.clearReference();
    AAIAWMappingPreview.showProfile(profile.value);
    AAIAWTransformPreview.setDataset(normalized.value,true);
    setRecipe({schemaVersion:1,steps:[{operation:"validate",inputIds:["input"],outputId:"checked",parameters:{required:example.ids,uniqueKeys:["record_id"],strict:true}}],outputId:"checked",
      analysis:{definitions:example.definitions,options:{groupBy:["team"],independentRowsConfirmed:false,missingGroupPolicy:"error"},cap:100}});
    status.textContent=example.label+" loaded with an explicit fictional mapping and example KPI recipe. Review, then preview.";
  }
  async function preview(){
    if(!dataset)return;
    invalidate();const current=++revision;const active=new AbortController();controller=active;
    run.disabled=true;cancel.disabled=false;status.textContent="Running preview. No working data or saved project is changed.";
    const r=await AAIAWCore.runWorkflow(recipe.value,dataset,AAIAWTransformPreview.getReference(),{
      signal:active.signal,yieldBetweenSteps:()=>new Promise(resolve=>setTimeout(resolve,0))});
    if(current!==revision)return;
    controller=undefined;run.disabled=false;cancel.disabled=true;
    if(r.status!=="ok"){status.textContent=r.status==="cancelled"?"Workflow cancelled. Nothing applied.":r.diagnostics.map(d=>d.message).join(" ");return;}
    pending=r.value;apply.disabled=false;exportButton.disabled=false;
    saveWeekly.disabled=!weeklyRunbook();
    AAIAWCore.renderReportTable(trace,{name:"Workflow steps",headers:["Step","Operation","Input rows","Output rows","Notices"],rows:r.value.trace.map(s=>[s.step,s.operation,s.inputRows,s.outputRows,s.notices.map(n=>n.message).join(" ")])},12);
    const data=AAIAWCore.datasetReport(r.value.dataset);
    if(data.status==="ok")AAIAWCore.renderReportTable(report,data.value,20);
    if(r.value.analysis&&r.value.configuration){
      const metrics=AAIAWCore.analysisReport(r.value.analysis,r.value.configuration.definitions);
      if(metrics.status==="ok"){
        metricReport=metrics.value;metricExport.disabled=false;
        const table=document.createElement("div");table.className="preview";AAIAWCore.setPreviewKeyboardRegion(table,"Workflow metric report");report.append(table);AAIAWCore.renderReportTable(table,metrics.value,50);
      }
      const first=r.value.configuration.definitions[0];
      if(first){
        const model=AAIAWCore.metricChart(r.value.analysis,first);
        if(model.status==="ok"){AAIAWCore.setPreviewKeyboardRegion(chart,"Workflow chart");AAIAWCore.renderMetricChart(chart,model.value);}
      }
      if(r.value.scores)AAIAWCore.renderReportTable(scores,{name:"Weighted scorecard (%)",headers:["Group","Score"],rows:r.value.scores.map(s=>[r.value.analysis!.groups.find(g=>g.key===s.key)?.labels.map(String).join(" / ")||"All rows",s.score])},50);
    }
    status.textContent="Preview complete: "+r.value.dataset.rows.length+" output rows. Nothing applied. "+r.diagnostics.map(d=>d.message).join(" ");
  }
  el("load-studio-example","button").addEventListener("click",loadExample);
  el("new-workflow","button").addEventListener("click",()=>setRecipe(empty()));
  el("add-workflow-step","button").addEventListener("click",addStep);
  el("attach-kpis","button").addEventListener("click",()=>{
    const r=decoded();if(r.status!=="ok")return;
    const analysis=AAIAWAnalyticsPreview.getConfiguration();
    if(!analysis){status.textContent="Calculate and review KPI definitions first, then attach them.";return;}
    setRecipe({...r.value,analysis});
  });
  el("save-workflow","button").addEventListener("click",()=>{
    const r=decoded();if(r.status!=="ok")return;
    AAIAWCore.downloadLocalFile(JSON.stringify(r.value,null,2),"application/json","aaiaw-workflow.json");
  });
  recipe.addEventListener("input",()=>{invalidate();status.textContent="Recipe changed. Review and preview again.";});
  el("workflow-file","input").addEventListener("change",async()=>{
    const input=el("workflow-file","input"),file=input.files?.[0];input.value="";if(!file)return;
    invalidate();const current=revision;
    if(file.size>AAIAWCore.WORKFLOW_LIMITS.recipeChars*4){status.textContent="Recipe file is too large.";return;}
    try{
      const text=await file.text();if(current!==revision)return;
      const r=AAIAWCore.decodeWorkflowRecipe(text);if(r.status!=="ok"){status.textContent=r.diagnostics.map(d=>d.message).join(" ");return;}
      setRecipe(r.value);status.textContent="Recipe loaded for review. It has not run.";
    }catch{if(current===revision)status.textContent="Could not read recipe file.";}
  });
  run.addEventListener("click",()=>void preview());cancel.addEventListener("click",()=>controller?.abort());
  apply.addEventListener("click",()=>{
    if(!pending||!window.confirm("Apply the reviewed workflow output to the working dataset? Reset restores the original mapped input."))return;
    const result=pending;AAIAWTransformPreview.applyWorkflow(result.dataset);
    AAIAWAnalyticsPreview.restoreConfiguration(result.configuration);
    status.textContent="Workflow output applied. Review KPI configuration before recalculating. Save the project explicitly if needed.";
  });
  exportButton.addEventListener("click",()=>{
    if(!pending)return;const r=AAIAWCore.exportDatasetCsv(pending.dataset,{includeStatus:true,includeSourceRow:true});
    if(r.status!=="ok"){status.textContent=r.diagnostics.map(d=>d.message).join(" ");return;}
    AAIAWCore.downloadLocalFile(r.value,"text/csv;charset=utf-8","aaiaw-workflow-output.csv");
  });
  metricExport.addEventListener("click",async()=>{
    if(!metricReport)return;const current=revision;metricExport.disabled=true;
    const r=await AAIAWCore.exportReportXlsx(metricReport);if(current!==revision)return;metricExport.disabled=false;
    if(r.status!=="ok"){status.textContent=r.diagnostics.map(d=>d.message).join(" ");return;}
    AAIAWCore.downloadLocalFile(r.value,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","aaiaw-workflow-metrics.xlsx");
  });
  setRecipe(empty());setDataset();
  return {setDataset,clearRecipe:()=>setRecipe(empty())};
})();
