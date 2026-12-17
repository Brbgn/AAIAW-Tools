(() => {
  type DayDraft = {label:string; arrivals:string; a:string; b:string};
  type BucketDraft = {source:string; due:string; count:string};
  type Draft = {opening:string; days:DayDraft[]; deadlines:boolean; alternative:boolean; hasB:boolean; buckets:BucketDraft[]};
  type Projection = ReturnType<typeof CatchUp.project>;
  function element<K extends HTMLElement>(id:string): K {
    const node=document.getElementById(id);
    if (!node) throw new Error('Missing control: '+id);
    return node as K;
  }
  function tag<K extends keyof HTMLElementTagNameMap>(name:K, value?:string, cls?:string) {
    const node=document.createElement(name);
    if (value !== undefined) node.textContent=value;
    if (cls) node.className=cls;
    return node;
  }
  const form=element<HTMLFormElement>('planner'), opening=element<HTMLInputElement>('opening'),
    alternative=element<HTMLInputElement>('use-alternative'), useDeadlines=element<HTMLInputElement>('use-deadlines'),
    daysNode=element('days'), bucketsNode=element('buckets'), deadlinesNode=element('deadlines'),
    results=element('results'), handoff=element('handoff'), error=element('error'), status=element('status'),
    brief=element<HTMLTextAreaElement>('brief'), printBrief=element('print-brief'), copyStatus=element('copy-status'),
    addDay=element<HTMLButtonElement>('add-day'), removeDay=element<HTMLButtonElement>('remove-day'),
    addBucket=element<HTMLButtonElement>('add-bucket'), editorMode=element('mode-label');
  const int=(text:string)=> /^\d{1,6}$/.test(text.trim()) ? Number(text) : NaN;
  const format=(n:number)=>n.toLocaleString('en-US');
  const blankDay=(number:number):DayDraft=>({label:'Day '+number,arrivals:'0',a:'0',b:'0'});
  const blank=():Draft=>({opening:'0',days:[blankDay(1),blankDay(2),blankDay(3)],deadlines:false,alternative:false,hasB:false,buckets:[]});
  const fictional=():Draft=>({opening:'60',deadlines:true,alternative:true,hasB:true,days:[
    {label:'Mon',arrivals:'30',a:'15',b:'20'},{label:'Tue',arrivals:'15',a:'35',b:'30'},
    {label:'Wed',arrivals:'0',a:'40',b:'40'},{label:'Thu',arrivals:'0',a:'15',b:'15'}
  ],buckets:[
    {source:'0',due:'1',count:'20'},{source:'0',due:'2',count:'40'},
    {source:'1',due:'3',count:'30'},{source:'2',due:'4',count:'15'}
  ]});
  let draft=blank(), outputRevision=0, changed=false;
  function hideOutput(message='Inputs changed. Calculate again to update the results.') {
    outputRevision++;results.hidden=true;handoff.hidden=true;brief.value='';copyStatus.textContent='';
    printBrief.textContent='';
    for(const control of Array.from(form.querySelectorAll('[aria-invalid="true"]'))){
      control.removeAttribute('aria-invalid');control.removeAttribute('aria-describedby');
    }
    error.hidden=true;error.textContent='';status.textContent=message;
  }
  function edit() {changed=true;editorMode.textContent='Your plan';hideOutput();}
  function field(text:string, control:HTMLElement, extra='') {
    const label=tag('label',text,('field '+extra).trim());
    label.append(control);
    return label;
  }
  function input(id:string, value:string, numeric:boolean, write:(v:string)=>void) {
    const control=tag('input');
    control.id=id;control.type='text';control.value=value;control.autocomplete='off';
    if(numeric) control.inputMode='numeric';
    control.addEventListener('input',()=>{write(control.value);edit();updateAllocation();});
    return control;
  }
  function selection(id:string, value:string, options:[string,string][], write:(v:string)=>void) {
    const control=tag('select');control.id=id;
    for(const [key,name] of options){const o=tag('option',name);o.value=key;control.append(o);}
    control.value=value;
    control.addEventListener('change',()=>{edit();write(control.value);updateAllocation();});
    return control;
  }
  function updateAllocation() {
    if (!draft.deadlines) return;
    const demand=[draft.opening,...draft.days.map(x=>x.arrivals)].map(int);
    let known=0;const accounted=demand.map(()=>0);
    for(const b of draft.buckets){
      const source=int(b.source), count=int(b.count);
      const due=b.due==='later'? Infinity : int(b.due);
      if(!Number.isFinite(count)||count<=0||!Number.isInteger(source)||source>=demand.length||
         (due!==Infinity&&(!Number.isInteger(due)||due<source||due>draft.days.length))){
        element('allocation-summary').textContent='Finish entering the deadline groups to see how much work is covered.';
        return;
      }
      accounted[source]+=count;known+=count;
    }
    const total=demand.reduce((acc,n)=>acc+n,0);
    const invalid=accounted.findIndex((count,i)=>count>demand[i]);
    element('allocation-summary').textContent= !Number.isFinite(total) ? 'Fill in all demand counts to see deadline coverage.' :
      invalid>=0 ? 'Too many items assigned to '+(invalid===0?'the opening backlog.':'Day '+invalid+' arrivals.') :
      'Known deadline groups: '+format(known)+' of '+format(total)+' items. Unallocated: '+format(total-known)+'.';
  }
  function dayOption(index:number) {
    const number='Day '+(index+1), label=draft.days[index].label.trim().slice(0,24);
    return label && label!==number ? number+' · '+label : number;
  }
  function renameOptions(index:number) {
    // Change display only. Selections keep their original numbered source and due day.
    const value=String(index+1);
    for(const select of Array.from(bucketsNode.querySelectorAll<HTMLSelectElement>('select'))){
      const option=Array.from(select.options).find(o=>o.value===value);
      if(option)option.textContent=dayOption(index)+(select.id.startsWith('source-')?' arrivals':'');
    }
  }
  function renderDays() {
    daysNode.replaceChildren();
    draft.days.forEach((day,i)=>{
      const block=tag('div',undefined,'entry');
      const n=i+1;
      block.append(
        field('Day '+n+' label',input('label-'+n,day.label,false,v=>{day.label=v;renameOptions(i);}),'day-label'),
        field('Day '+n+' arrivals',input('arrivals-'+n,day.arrivals,true,v=>{day.arrivals=v;})),
        field('Day '+n+' capacity'+(draft.alternative?' A':''),input('a-'+n,day.a,true,v=>{day.a=v;}))
      );
      if(draft.alternative)block.append(field('Day '+n+' capacity B',input('b-'+n,day.b,true,v=>{day.b=v;})));
      daysNode.append(block);
    });
    addDay.disabled=draft.days.length>=CatchUp.MAX_DAYS;
    removeDay.disabled=draft.days.length<=1;
  }
  function renderBuckets() {
    deadlinesNode.hidden=!draft.deadlines;
    bucketsNode.replaceChildren();
    if(!draft.deadlines)return;
    const labels:[string,string][]=draft.days.map((_,i)=>[String(i+1),dayOption(i)]);
    const sources:[string,string][]=[['0','Opening backlog'],...labels.map(([key,label])=>[key,label+' arrivals'] as [string,string])];
    const allDue:[string,string][]=[['0','Already overdue at start'],...labels,['later','After the last day']];
    const needsDue=([key]:[string,string],source:string)=>key==='later'||Number(key)>=Number(source);
    draft.buckets.forEach((bucket,i)=>{
      const block=tag('div',undefined,'entry allocation'), n=i+1;
      const remove=tag('button','Remove group '+n);remove.type='button';
      remove.addEventListener('click',()=>{draft.buckets.splice(i,1);edit();renderBuckets();(document.getElementById('source-'+n)??document.getElementById('source-'+i)??addBucket).focus();});
      const makeDue=()=>selection('due-'+n,bucket.due,
        [['','Choose a due day'],...allDue.filter(option=>needsDue(option,bucket.source))],v=>{bucket.due=v;});
      block.append(
        field('Group '+n+' work source',selection('source-'+n,bucket.source,sources,v=>{
          bucket.source=v;
          const dueChanged=bucket.due!=='' && bucket.due!=='later' && Number(bucket.due)<Number(v);
          if(dueChanged)bucket.due='';
          const current=element('due-'+n);
          current.replaceWith(makeDue());
          if(dueChanged)status.textContent='Group '+n+': deadline cleared. Choose a new due day.';
        })),
        field('Group '+n+' due',makeDue()),
        field('Group '+n+' items',input('count-'+n,bucket.count,true,v=>{bucket.count=v;})),remove);
      bucketsNode.append(block);
    });
    addBucket.disabled=draft.buckets.length>=CatchUp.MAX_BUCKETS;
    updateAllocation();
  }
  function render() {
    opening.value=draft.opening;alternative.checked=draft.alternative;useDeadlines.checked=draft.deadlines;
    renderDays();renderBuckets();
  }
  function snapshot():CatchUp.Plan {
    return {opening:int(draft.opening), deadlines:draft.deadlines,
      days:draft.days.map(d=>({label:d.label.trim(),arrivals:int(d.arrivals),capacityA:int(d.a),
        ...(draft.alternative?{capacityB:int(d.b)}:{})})),
      buckets:draft.buckets.map(b=>({source:int(b.source),due:b.due==='later'?'later':int(b.due),count:int(b.count)}))};
  }
  function zero(p:Projection) {return p.firstZero===null?'Not within listed days':p.results[p.firstZero].label;}
  function reopened(p:Projection) {
    return p.firstZero===null ? undefined : p.results.slice(p.firstZero+1).find(d=>d.remaining>0);
  }
  function staysClear(p:Projection):number|null {
    let i=p.results.length-1;
    if(p.results[i].remaining!==0)return null;
    while(i>0 && p.results[i-1].remaining===0)i--;
    return i;
  }
  function sustained(p:Projection) {
    const i=staysClear(p);
    return i===null?'Not within listed days':p.results[i].label;
  }
  function unused(p:Projection) {return p.results.reduce((n,d)=>n+d.unused,0);}
  function card(name:string,p:Projection,track:boolean) {
    const outer=tag('article',undefined,'result-card');
    const dl=tag('dl');
    const metrics=[['First zero backlog (end of day)',zero(p)],['End backlog',format(p.remaining)],['Zero through last day, from',sustained(p)],['Unused capacity across days',format(unused(p))]];
    if(track) metrics.push(['Newly overdue (known)',format(p.newlyOverdue)],['Open overdue at end',format(p.openOverdue)],['Undated at end',format(p.unknown)]);
    for(const [label,value] of metrics){const r=tag('div');r.append(tag('dt',label),tag('dd',value));dl.append(r);}
    outer.append(tag('h3',name),dl);
    const reopening=reopened(p);
    if(reopening)outer.append(tag('p','The queue builds up again on '+reopening.label+'.','small'));
    return outer;
  }
  function drawChart(a:Projection,b:Projection|undefined,openingCount:number) {
    const fig=element('chart'), title=tag('figcaption','Opening backlog and end-of-day backlog','small'), frame=tag('div',undefined,'chart-frame');
    const legend=tag('div',undefined,'legend');
    const max=Math.max(1,openingCount,...a.results.map(r=>r.remaining),...(b?b.results.map(r=>r.remaining):[]));
    const Y=(n:number)=>Math.round((108-96*n/max)*100)/100;
    const svgNS='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(svgNS,'svg');svg.setAttribute('class','trend');svg.setAttribute('viewBox','0 0 550 120');svg.setAttribute('aria-hidden','true');
    const axis=document.createElementNS(svgNS,'line');
    for(const [key,value] of Object.entries({x1:'12',x2:'538',y1:'108',y2:'108',class:'axis'}))axis.setAttribute(key,value);
    svg.append(axis);
    for(const [i,p] of [a,b].entries())if(p){
      const points=[openingCount,...p.results.map(r=>r.remaining)].map((n,j)=> (12+526*j/p.results.length)+','+Y(n));
      const line=document.createElementNS(svgNS,'polyline');line.setAttribute('class',i?'line-b':'line-a');line.setAttribute('points',points.join(' '));
      svg.append(line);
      legend.append(tag('span',i?'Plan B':'Plan A',i?'key-b':'key-a'));
    }
    legend.append(tag('span','Scale: 0 to '+format(max)+' items · opening through '+a.results[a.results.length-1].label));
    frame.append(svg,legend);fig.replaceChildren(title,frame);
  }
  function table(name:string,p:Projection,track:boolean) {
    const wrap=tag('div',undefined,'results-wrap');wrap.tabIndex=0;
    wrap.setAttribute('role','region');wrap.setAttribute('aria-label',name+' daily results, scrollable');
    const table=tag('table',undefined,'results');table.createCaption().textContent=name+' daily results';
    const head=table.createTHead().insertRow();
    const headers=['Day','Opening','Arrivals','Capacity','Completed','Unused','End backlog'];
    if(track)headers.push('Newly overdue','Open overdue','Undated left');
    for(const h of headers){const th=tag('th',h);th.scope='col';head.append(th);}
    const body=table.createTBody();
    for(const d of p.results){
      const tr=body.insertRow(), day=tag('th',d.label);day.scope='row';tr.append(day);
      const numbers=[d.opening,d.arrivals,d.capacity,d.completed,d.unused,d.remaining];
      if(track)numbers.push(d.newlyOverdue,d.openOverdue,d.unknown);
      for(const value of numbers)tr.insertCell().textContent=format(value);
    }
    wrap.append(table);return wrap;
  }
  function line(name:string,p:Projection,track:boolean){
    const reopening=reopened(p);
    const capacity=p.results.reduce((n,d)=>n+d.capacity,0);
    return name+': capacity '+format(capacity)+' items; first end-of-day zero '+zero(p)+'; ends with '+format(p.remaining)+' waiting. Unused capacity across days: '+format(unused(p))+' items.'+
      (reopening?' The queue builds up again on '+reopening.label+'.':'')+' Zero through last day, from: '+sustained(p)+'.'+
      (track?' Known newly overdue: '+format(p.newlyOverdue)+'; open overdue at end: '+format(p.openOverdue)+'.':'');
  }
  function compare(a:Projection,b:Projection,track:boolean) {
    const difference=(av:number,bv:number,metric:string,same:string) => av===bv?same:
      (av<bv?'Plan A':'Plan B')+' has '+format(Math.abs(av-bv))+' fewer '+metric+'.';
    const sa=staysClear(a),sb=staysClear(b);
    const clear=sa===sb ? (sa===null?'Neither plan stays clear through the last day.':'Both plans stay clear from '+sustained(a)+'.') :
      (sa!==null&&(sb===null||sa<sb)?'Plan A stays clear from '+sustained(a):'Plan B stays clear from '+sustained(b))+
      (sa===null||sb===null?'; the other plan still has work waiting at the end.':' and stays clear sooner.');
    return [
      difference(a.remaining,b.remaining,'items waiting at the end','Both plans finish with the same backlog.'),
      difference(unused(a),unused(b),'unused slots','Both plans have the same unused capacity.'),
      clear,
      track?difference(a.newlyOverdue,b.newlyOverdue,'modeled new misses','Both plans have the same modeled new misses.'):''
    ].filter(Boolean).join(' ');
  }
  function calculate(focus:boolean) {
    const plan=snapshot(), issue=CatchUp.validationIssue(plan);
    hideOutput('');
    if(issue){
      error.textContent=issue.message;error.hidden=false;
      const control=issue.field?document.getElementById(issue.field):null;
      if(control){
        control.setAttribute('aria-invalid','true');control.setAttribute('aria-describedby','error');
      }
      if(focus){error.tabIndex=-1;(control??error).focus();}
      return;
    }
    const a=CatchUp.project(plan),b=draft.alternative?CatchUp.project(plan,true):undefined;
    const total=plan.opening+plan.days.reduce((n,d)=>n+d.arrivals,0);
    const track=plan.deadlines && plan.buckets.length>0;
    const mode=track?'Known deadlines only':'Backlog only';
    const method=track?
      format(total-a.unknownTotal)+' of '+format(total)+' items have due information; '+format(a.unknownTotal)+' are undated. '+format(a.priorOverdue)+' already overdue at the start.' + (a.unknownTotal?' The model handles undated work last; it may be urgent in the real queue.':''):
      'No deadline outcome is estimated. Unknown due dates do not mean work is on time.';
    element('results-mode').textContent=mode;element('method').textContent=method;
    element('cards').replaceChildren(card('Plan A',a,track),...(b?[card('Plan B',b,track)]:[]));
    drawChart(a,b,plan.opening);
    element('tables').replaceChildren(table('Plan A',a,track),...(b?[table('Plan B',b,track)]:[]));
    const comparison=b?compare(a,b,track):'';
    element('comparison-note').textContent=comparison;element('comparison-note').hidden=!comparison;
    brief.value=['How Long Until We Catch Up? · Queue projection','Horizon: '+plan.days[0].label+' to '+plan.days[plan.days.length-1].label+' ('+plan.days.length+' days).',
      'Shared demand: '+format(plan.opening)+' opening + '+format(total-plan.opening)+' arrivals = '+format(total)+' items.',
      line('Plan A',a,track),b?line('Plan B',b,track):'',comparison,method,
      'Assumes same-day arrivals before completions, no carryover of unused capacity'+(track?', and earlier known due dates first.':'.'),
      'Decision to confirm: are these arrival and completion assumptions realistic for the listed days?'].filter(Boolean).join('\n');
    printBrief.textContent=brief.value;
    results.hidden=false;handoff.hidden=false;
    status.textContent='Projection updated.';
    if(focus)element('results-title').focus();
  }
  function replace(next:Draft,example:boolean) {
    if(changed&&!window.confirm('Replace your current inputs with '+(example?'the fictional example?':'a blank plan?')))return;
    draft=next;changed=false;editorMode.textContent=example?'Fictional example · Mon–Thu':'Your plan';
    hideOutput(example?'':'Enter your counts, then calculate.');
    render();
    if(example)calculate(true);else opening.focus();
  }
  opening.addEventListener('input',()=>{draft.opening=opening.value;edit();updateAllocation();});
  alternative.addEventListener('change',()=>{
    draft.alternative=alternative.checked;
    if(draft.alternative&&!draft.hasB){draft.days.forEach(d=>{d.b=d.a;});draft.hasB=true;}
    edit();renderDays();
    status.textContent=draft.alternative?'Plan B starts with a copy of Plan A the first time you enable it. Edit either capacity before calculating.':'Plan B is excluded from the projection.';
  });
  useDeadlines.addEventListener('change',()=>{draft.deadlines=useDeadlines.checked;edit();renderBuckets();});
  addDay.addEventListener('click',()=>{
    if(draft.days.length>=CatchUp.MAX_DAYS)return;
    if(draft.buckets.some(b=>b.due==='later') &&
      !window.confirm('Some groups are due after the last day. Add a day and keep those groups after the new last day? Review their deadlines before you recalculate.'))return;
    const n=draft.days.length+1;draft.days.push(blankDay(n));edit();render();
    if(draft.buckets.some(b=>b.due==='later'))status.textContent='Review deadlines marked After the last day before recalculating.';
    element('label-'+n).focus();
  });
  removeDay.addEventListener('click',()=>{
    const n=draft.days.length;
    if(n<=1)return;
    if(draft.buckets.some(b=>Number(b.source)===n||Number(b.due)===n)){
      status.textContent='Day '+n+' is still used by a deadline group. '+(!draft.deadlines?'Turn on deadline groups, then ':'')+'Change or remove that group first.';
      return;
    }
    if(!window.confirm('Remove the last day and its counts?'))return;
    draft.days.pop();edit();render();element('label-'+(n-1)).focus();
  });
  addBucket.addEventListener('click',()=>{
    if(draft.buckets.length>=CatchUp.MAX_BUCKETS)return;
    draft.buckets.push({source:'0',due:'1',count:''});edit();renderBuckets();element('count-'+draft.buckets.length).focus();
  });
  form.addEventListener('submit',e=>{e.preventDefault();calculate(true);});
  element('load-example').addEventListener('click',()=>replace(fictional(),true));
  element('start-blank').addEventListener('click',()=>replace(blank(),false));
  element('copy-brief').addEventListener('click',async()=>{
    if(handoff.hidden)return;
    const revision=outputRevision;
    try{
      await navigator.clipboard.writeText(brief.value);
      if(revision===outputRevision)copyStatus.textContent='Brief copied.';
    }catch{
      if(revision===outputRevision){brief.focus();brief.select();copyStatus.textContent='Copy unavailable. The text is selected for manual copying.';}
    }
  });
  render();status.textContent="Enter your counts, then calculate.";form.hidden=false;element('buttons').hidden=false;
})();
