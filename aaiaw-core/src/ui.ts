/** Reusable, accessible DOM rendering and local download helpers. */
namespace AAIAWCore {
  export function setPreviewKeyboardRegion(container:HTMLElement,name?:string):void{
    if(name!==undefined){
      container.tabIndex=0;
      container.setAttribute("role","region");
      container.setAttribute("aria-label",name);
    }else{
      container.removeAttribute("tabindex");
      container.removeAttribute("role");
      container.removeAttribute("aria-label");
    }
  }
  export function renderReportTable(container:HTMLElement,table:ReportTable,limit=50):void{
    container.replaceChildren();
    const grid=document.createElement("table");
    grid.createCaption().textContent=table.name+" (first "+Math.min(limit,table.rows.length)+" of "+table.rows.length+" rows)";
    const head=grid.createTHead().insertRow();
    for(const label of table.headers){const th=document.createElement("th");th.scope="col";th.textContent=label;head.append(th);}
    const body=grid.createTBody();
    for(const row of table.rows.slice(0,Math.max(0,Math.min(limit,200)))){
      const tr=body.insertRow();for(const value of row)tr.insertCell().textContent=value===null?"Unavailable":String(value);
    }
    container.append(grid);
  }
  export function renderMetricChart(container:HTMLElement,model:MetricChart):void{
    container.replaceChildren();
    const title=document.createElement("h3");title.textContent=model.title+(model.unit?" ("+model.unit+")":"");container.append(title);
    const description=document.createElement("p");description.textContent="Showing "+model.points.length+" of "+model.totalGroups+" groups, in source order. Bars use a zero baseline. Unavailable values are not plotted.";container.append(description);
    const numbers=model.points.flatMap(p=>p.value===null?[]:[p.value]);
    if(model.target!==null)numbers.push(model.target);
    const lo=Math.min(0,...numbers),hi=Math.max(0,...numbers),span=hi-lo||1;
    const x=(value:number)=>210+(value-lo)/span*440;
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 760 "+(40+model.points.length*34));svg.setAttribute("aria-hidden","true");svg.classList.add("core-chart");
    const line=document.createElementNS(ns,"line");line.setAttribute("x1",String(x(0)));line.setAttribute("x2",String(x(0)));line.setAttribute("y1","10");line.setAttribute("y2",String(model.points.length*34+12));line.setAttribute("class","chart-axis");svg.append(line);
    if(model.target!==null){
      const target=document.createElementNS(ns,"line");target.setAttribute("x1",String(x(model.target)));target.setAttribute("x2",String(x(model.target)));target.setAttribute("y1","10");target.setAttribute("y2",String(model.points.length*34+12));target.setAttribute("class","chart-target");svg.append(target);
    }
    model.points.forEach((p,i)=>{
      const y=26+i*34,label=document.createElementNS(ns,"text");label.setAttribute("x","4");label.setAttribute("y",String(y));label.textContent=p.label.length>26?p.label.slice(0,25)+"…":p.label;svg.append(label);
      if(p.value!==null){
        const bar=document.createElementNS(ns,"rect");bar.setAttribute("x",String(Math.min(x(0),x(p.value))));bar.setAttribute("y",String(y-15));bar.setAttribute("width",String(Math.abs(x(p.value)-x(0))));bar.setAttribute("height","19");bar.setAttribute("class","chart-bar");svg.append(bar);
      }
      const value=document.createElementNS(ns,"text");value.setAttribute("x","660");value.setAttribute("y",String(y));value.textContent=p.value===null?"N/A":Number(p.value.toPrecision(5)).toString();svg.append(value);
    });
    container.append(svg);
    const caption=document.createElement("p");caption.textContent=model.target===null?"No target defined.":"Dashed reference line: target "+model.target+(model.unit?" "+model.unit:"")+".";container.append(caption);
    const table=document.createElement("div");table.className="preview";container.append(table);
    renderReportTable(table,{name:"Chart values",headers:["Group","Value","Target"],rows:model.points.map(p=>[p.label,p.value,model.target])},50);
  }
  export function downloadLocalFile(data:BlobPart,mime:string,name:string):void{
    const url=URL.createObjectURL(new Blob([data],{type:mime}));const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
}
