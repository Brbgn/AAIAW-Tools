/** Engineering KPI preview. All configurations and results are in memory. */
const AAIAWAnalyticsPreview=(()=>{
  function el<K extends keyof HTMLElementTagNameMap>(id:string,tag:K):HTMLElementTagNameMap[K]{
    const found=document.getElementById(id);if(!found||found.tagName.toLowerCase()!==tag)throw new Error("Missing KPI control: "+id);
    return found as HTMLElementTagNameMap[K];
  }
  const panel=el("analytics-panel","section"),group=el("metric-group","select"),grain=el("metric-grain","select"),
    confirmed=el("metric-independent","input"),fields=el("metric-fields","div"),out=el("analytics-output","div"),
    status=el("analytics-status","p"),cap=el("metric-cap","input"),add=el("add-metric","button");
  let dataset:AAIAWCore.Dataset|undefined,serial=0;
  interface Controls {id:string;box:HTMLFieldSetElement;name:HTMLInputElement;unit:HTMLInputElement;
    aggregation:HTMLSelectElement;field:HTMLSelectElement;denominator:HTMLSelectElement;scale:HTMLSelectElement;
    direction:HTMLSelectElement;target:HTMLInputElement;weight:HTMLInputElement;missing:HTMLSelectElement;zero:HTMLSelectElement}
  let controls:Controls[]=[];
  let configuration:AAIAWCore.SavedAnalysis|undefined,hasEditedSettings=false;
  function options(select:HTMLSelectElement,entries:readonly (readonly [string,string])[]){
    select.replaceChildren();for(const [v,label] of entries){const option=document.createElement("option");option.value=v;option.textContent=label;select.append(option);}
  }
  function control<K extends "input"|"select">(parent:HTMLElement,labelText:string,tag:K):HTMLElementTagNameMap[K]{
    const label=document.createElement("label");label.append(document.createTextNode(labelText+" "));
    const item=document.createElement(tag);label.append(item);parent.append(label);return item;
  }
  function clearResults(){AAIAWDashboard.setAnalysis();out.replaceChildren();AAIAWCore.setPreviewKeyboardRegion(out);}
  function invalidate(){clearResults();status.textContent=dataset?"Configure and calculate metrics. Confirm the row grain and metric meaning first.":"";}
  function settingsChanged(){configuration=undefined;hasEditedSettings=true;invalidate();}
  function addMetric(savedId?:string){
    if(!dataset||controls.length>=AAIAWCore.ANALYTICS_LIMITS.metrics)return;
    do{serial++;}while(!savedId&&controls.some(c=>c.id==="metric_"+serial));
    const id=savedId??"metric_"+serial,box=document.createElement("fieldset");box.className="mapping-field";
    const legend=document.createElement("legend");legend.textContent="Metric "+serial;box.append(legend);
    const name=control(box,"Metric name","input");name.value="Metric "+serial;name.maxLength=128;
    const unit=control(box,"Output unit","input");unit.maxLength=64;
    const aggregation=control(box,"Aggregation","select");
    options(aggregation,[["ratio","Ratio of summed numerator and denominator"],["sum","Sum"],["mean","Unweighted mean"],["direct","Direct (one row per group)"]]);
    aggregation.value="sum";
    const numeric=dataset.columns.filter(c=>c.type==="number"||c.type==="duration").map(c=>[c.id,c.id] as const);
    const field=control(box,"Value / numerator field","select"),denominator=control(box,"Denominator field","select");
    options(field,numeric);options(denominator,numeric);
    const scale=control(box,"Ratio output scale","select");options(scale,[["1","Ratio as entered"],["100","Percentage (×100, unit %)"]]);
    const direction=control(box,"Performance direction","select");options(direction,[["neutral","No target comparison"],["higher","Higher is better"],["lower","Lower is better"]]);
    const target=control(box,"Target (optional)","input");target.type="number";target.step="any";
    const weight=control(box,"Scorecard weight % (optional)","input");weight.type="number";weight.min="0";weight.max="100";weight.step="any";
    const missing=control(box,"Missing / invalid inputs","select");options(missing,[["error","Block calculation"],["exclude","Exclude and report"]]);
    const zero=control(box,"Zero denominator","select");options(zero,[["error","Block calculation"],["unavailable","Exclude pair and report"]]);
    const remove=document.createElement("button");remove.type="button";remove.textContent="Remove metric";box.append(remove);
    const sync=()=>{const ratio=aggregation.value==="ratio";denominator.disabled=!ratio;scale.disabled=!ratio;zero.disabled=!ratio;};
    sync();aggregation.addEventListener("change",sync);
    box.addEventListener("input",settingsChanged);box.addEventListener("change",settingsChanged);
    remove.addEventListener("click",()=>{controls=controls.filter(c=>c.id!==id);box.remove();settingsChanged();});
    fields.append(box);controls.push({id,box,name,unit,aggregation,field,denominator,scale,direction,target,weight,missing,zero});
  }
  function setDataset(value?:AAIAWCore.Dataset,keepSettings=false){
    // A sort or row subset can reuse the same field choices, but not the old results.
    if(keepSettings&&dataset&&value&&dataset.columns.length===value.columns.length&&
      dataset.columns.every((column,i)=>column.id===value.columns[i]?.id&&column.type===value.columns[i]?.type)){
      dataset=value;clearResults();
      status.textContent="Working rows changed. KPI settings are kept; calculate again for current results.";
      return;
    }
    dataset=value;panel.hidden=!value;controls=[];serial=0;fields.replaceChildren();confirmed.checked=false;
    configuration=undefined;hasEditedSettings=false;cap.value=cap.defaultValue;
    options(group,[["","All rows"],...(value?.columns??[]).map(c=>[c.id,c.id] as const)]);
    options(grain,[["","No declared key (confirm independent rows)"],...(value?.columns??[]).map(c=>[c.id,c.id] as const)]);
    if(value)addMetric();invalidate();
  }
  function readSettings():AAIAWCore.SavedAnalysis{
    const definitions:AAIAWCore.MetricDefinition[]=controls.map(c=>{
      const aggregation=c.aggregation.value as AAIAWCore.MetricDefinition["aggregation"];
      return {id:c.id,name:c.name.value.trim(),unit:c.unit.value.trim(),direction:c.direction.value as AAIAWCore.MetricDefinition["direction"],
        aggregation,grain:grain.value?[grain.value]:[],missingPolicy:c.missing.value==="exclude"?"exclude":"error",
        zeroDenominatorPolicy:c.zero.value==="unavailable"?"unavailable":"error",precision:2,
        ...(c.target.value!==""?{target:c.target.valueAsNumber}:{}),...(c.weight.value!==""?{weight:c.weight.valueAsNumber}:{}),
        ...(aggregation==="ratio"?{numeratorField:c.field.value,denominatorField:c.denominator.value,ratioScale:c.scale.value==="100"?100 as const:1 as const}:{valueField:c.field.value})};
    });
    return {definitions,options:{groupBy:group.value?[group.value]:[],independentRowsConfirmed:confirmed.checked,missingGroupPolicy:"error"},cap:cap.valueAsNumber};
  }
  function isAdvanced(saved:AAIAWCore.SavedAnalysis){
    return saved.options.groupBy.length>1||saved.options.missingGroupPolicy!=="error"||saved.definitions.some(d=>d.expression||d.precision!==2||d.grain.length>1||JSON.stringify(d.grain)!==JSON.stringify(saved.definitions[0]?.grain));
  }
  const advancedNotice="Saved advanced KPI definitions are retained for backup, but require the Core API to edit or calculate. Changing preview controls replaces them.";
  // Persist the settings the user can see, not whether the current rows have a result.
  function snapshotConfiguration():AAIAWCore.Result<AAIAWCore.SavedAnalysis|undefined>{
    if(!dataset)return AAIAWCore.success(undefined);
    if(!hasEditedSettings)return AAIAWCore.success(configuration);
    if(!controls.length)return AAIAWCore.success(undefined);
    const settings=readSettings(),notice="Fix or remove unfinished KPI settings before saving or downloading a backup.";
    if(!Number.isFinite(settings.cap)||settings.cap<100||settings.cap>AAIAWCore.ANALYTICS_LIMITS.scoreCap||
      controls.some(c=>c.target.validity.badInput||c.weight.validity.badInput))
      return AAIAWCore.failure("storage.kpi_settings",notice+" Check the cap, target and weight fields.");
    for(const definition of settings.definitions){
      const checked=AAIAWCore.validateMetricDefinition(dataset,definition);
      if(checked.status!=="ok")return AAIAWCore.failure("storage.kpi_settings",notice+" "+checked.diagnostics.map(d=>d.message).join(" "));
    }
    return AAIAWCore.success(settings);
  }
  function calculate(){
    invalidate();if(!dataset)return;
    if(configuration&&isAdvanced(configuration)){status.textContent=advancedNotice;return;}
    const settings=readSettings(),{definitions}=settings;
    const result=AAIAWCore.analyzeMetrics(dataset,definitions,settings.options);
    if(result.status!=="ok"){status.textContent=result.diagnostics.map(d=>d.message).join(" ");return;}
    const analysis=result.value,weights=definitions.some(d=>d.weight!==undefined);
    const rankings=new Map<string,Map<string,AAIAWCore.RankedValue>>();
    for(const [i,d] of definitions.entries())if(d.direction!=="neutral"){
      const ranked=AAIAWCore.rankValues(analysis.groups.map(g=>({key:g.key,value:g.metrics[i]?.value??null})),d.direction);
      if(ranked.status!=="ok"){status.textContent=ranked.diagnostics.map(x=>x.message).join(" ");return;}
      rankings.set(d.id,new Map(ranked.value.map(x=>[x.key,x])));
    }
    const scores=new Map<string,number|null>();
    if(weights)for(const g of analysis.groups){
      const score=AAIAWCore.weightedScorecard(definitions.map((definition,i)=>({definition,result:g.metrics[i]!})),cap.valueAsNumber);
      if(score.status!=="ok"){status.textContent=score.diagnostics.map(d=>d.message).join(" ");return;}
      scores.set(g.key,score.value.score);
    }
    const table=document.createElement("table");table.createCaption().textContent="Metric results (first 200 groups; calculations use all rows)";
    const head=table.createTHead().insertRow();
    for(const text of ["Group","Metric","Value","Target","Target met","Included / total","Missing","Zero denom.","Rank","IQR flag",...(weights?["Scorecard %"]:[])]){
      const th=document.createElement("th");th.scope="col";th.textContent=text;head.append(th);
    }
    const body=table.createTBody();
    for(const g of analysis.groups.slice(0,200))for(const [i,m] of g.metrics.entries()){
      const d=definitions[i]!,rank=rankings.get(d.id)?.get(g.key),score=scores.get(g.key);
      const row=body.insertRow(),display=m.value===null?"Unavailable":m.value.toFixed(d.precision)+(d.unit?" "+d.unit:"");
      const cells=[g.labels.length?g.labels.map(String).join(" / "):"All rows",d.name,display,
        d.target===undefined?"Not set":String(d.target),m.targetMet===null?"N/A":m.targetMet?"Yes":"No",
        m.includedRows+" / "+m.inputRows,String(m.missingRows),String(m.zeroRows),String(rank?.rank??"N/A"),
        rank?.outlier===null||rank?.outlier===undefined?"N/A":rank.outlier?"Flagged":"No",...(weights?[score===null||score===undefined?"Unavailable":score.toFixed(2)]:[])];
      for(const text of cells)row.insertCell().textContent=text;
    }
    configuration=settings;
    out.append(table);AAIAWCore.setPreviewKeyboardRegion(out,"KPI results");
    AAIAWDashboard.setAnalysis(analysis,definitions);
    const notes=result.diagnostics.map(d=>d.message);
    status.textContent=analysis.groups.length+" groups · "+analysis.inputRows+" input rows. "+notes.join(" ");
  }
  add.addEventListener("click",()=>{
    if(!dataset||controls.length>=AAIAWCore.ANALYTICS_LIMITS.metrics)return;
    addMetric();settingsChanged();
  });
  el("calculate-metrics","button").addEventListener("click",calculate);
  for(const item of [group,grain,confirmed,cap]){
    item.addEventListener("input",settingsChanged);item.addEventListener("change",settingsChanged);
  }
  function restoreConfiguration(saved?:AAIAWCore.SavedAnalysis){
    if(!dataset||!saved)return;
    hasEditedSettings=false;
    if(isAdvanced(saved)){
      configuration=saved;
      status.textContent=advancedNotice;return;
    }
    controls=[];serial=0;fields.replaceChildren();
    group.value=saved.options.groupBy[0]??"";grain.value=saved.definitions[0]?.grain[0]??"";confirmed.checked=saved.options.independentRowsConfirmed;cap.value=String(saved.cap);
    for(const d of saved.definitions){
      addMetric(d.id);const c=controls[controls.length-1];if(!c)continue;
      c.name.value=d.name;c.unit.value=d.unit;c.aggregation.value=d.aggregation;
      c.field.value=d.valueField??d.numeratorField??"";c.denominator.value=d.denominatorField??"";c.scale.value=String(d.ratioScale??1);
      c.direction.value=d.direction;c.target.value=d.target===undefined?"":String(d.target);c.weight.value=d.weight===undefined?"":String(d.weight);
      c.missing.value=d.missingPolicy;c.zero.value=d.zeroDenominatorPolicy;c.aggregation.dispatchEvent(new Event("change"));
    }
    configuration=saved;status.textContent="Saved KPI configuration loaded. Review row grain, units and metric definitions before calculating.";
  }
  return {setDataset,getConfiguration:()=>configuration,snapshotConfiguration,restoreConfiguration};
})();
