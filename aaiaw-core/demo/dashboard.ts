/** Shared report UI attached to the existing calculation preview. */
const AAIAWDashboard=(()=>{
  function el<K extends keyof HTMLElementTagNameMap>(id:string,tag:K):HTMLElementTagNameMap[K]{
    const found=document.getElementById(id);if(!found||found.tagName.toLowerCase()!==tag)throw new Error("Missing dashboard control: "+id);return found as HTMLElementTagNameMap[K];
  }
  const panel=el("dashboard-panel","section"),metric=el("dashboard-metric","select"),chart=el("dashboard-chart","div"),
    summary=el("dashboard-summary","div"),status=el("dashboard-status","p"),download=el("dashboard-xlsx","button");
  let analysis:AAIAWCore.AnalysisResult|undefined,definitions:readonly AAIAWCore.MetricDefinition[]=[],report:AAIAWCore.ReportTable|undefined,revision=0;
  function clearChart(){chart.replaceChildren();AAIAWCore.setPreviewKeyboardRegion(chart);}
  function show(){
    clearChart();if(!analysis)return;const d=definitions.find(x=>x.id===metric.value);if(!d)return;
    const model=AAIAWCore.metricChart(analysis,d);
    if(model.status!=="ok"){status.textContent=model.diagnostics.map(x=>x.message).join(" ");return;}
    AAIAWCore.renderMetricChart(chart,model.value);
    AAIAWCore.setPreviewKeyboardRegion(chart,"Dashboard chart and values");
  }
  function setAnalysis(value?:AAIAWCore.AnalysisResult,defs:readonly AAIAWCore.MetricDefinition[]=[]){
    revision++;analysis=value;definitions=defs;report=undefined;panel.hidden=!value;metric.replaceChildren();clearChart();summary.replaceChildren();status.textContent="";download.disabled=true;
    if(!value)return;
    const cards:[string,string][]=[["Input rows",String(value.inputRows)],["Analysis groups",String(value.groups.length)],["Excluded group rows",String(value.excludedGroupRows)],["Defined metrics",String(defs.length)]];
    for(const [label,number] of cards){const item=document.createElement("div");item.className="core-kpi";const labelEl=document.createElement("p");labelEl.textContent=label;const numberEl=document.createElement("strong");numberEl.textContent=number;item.append(labelEl,numberEl);summary.append(item);}
    for(const d of defs){const option=document.createElement("option");option.value=d.id;option.textContent=d.name;metric.append(option);}
    const r=AAIAWCore.analysisReport(value,defs);
    if(r.status==="ok"){report=r.value;download.disabled=false;status.textContent="Workbook includes all calculated metric rows, not just plotted groups.";}
    else status.textContent=r.diagnostics.map(d=>d.message).join(" ");
    show();
  }
  metric.addEventListener("change",show);
  download.addEventListener("click",async()=>{
    if(!report)return;const current=revision;download.disabled=true;
    const result=await AAIAWCore.exportReportXlsx(report);
    if(current!==revision)return;
    download.disabled=false;
    if(result.status!=="ok"){status.textContent=result.diagnostics.map(d=>d.message).join(" ");return;}
    AAIAWCore.downloadLocalFile(result.value,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","aaiaw-metric-report.xlsx");status.textContent="Metric workbook prepared.";
  });
  el("print-dashboard","button").addEventListener("click",()=>window.print());
  el("theme-toggle","button").addEventListener("click",()=>{
    const active=document.body.classList.toggle("light-theme");el("theme-toggle","button").textContent=active?"Switch to dark theme":"Switch to light theme";
  });
  return {setAnalysis};
})();
