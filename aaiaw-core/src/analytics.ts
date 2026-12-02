/** Explicit KPI semantics, bounded arithmetic and descriptive analytics. */
namespace AAIAWCore {
  export const ANALYTICS_LIMITS=Object.freeze({metrics:20,groups:2000,expressionNodes:64,expressionDepth:12,scoreCap:200});
  export interface MetricValue {
    readonly metricId:string; readonly value:number|null; readonly status:"value"|"unavailable";
    readonly inputRows:number; readonly includedRows:number; readonly excludedRows:number;
    readonly missingRows:number; readonly zeroRows:number; readonly numerator?:number; readonly denominator?:number;
    readonly targetMet:boolean|null;
  }
  export interface MetricGroup { readonly key:string; readonly labels:readonly CellScalar[]; readonly metrics:readonly MetricValue[] }
  export interface AnalysisResult { readonly groups:readonly MetricGroup[];readonly inputRows:number;readonly excludedGroupRows:number }
  export interface AnalysisOptions {
    readonly groupBy:readonly string[];
    /** Confirm each row is a non-overlapping observation when no unique grain is supplied. */
    readonly independentRowsConfirmed:boolean;
    readonly missingGroupPolicy:"error"|"exclude";
  }
  export interface ScorecardItem {readonly definition:MetricDefinition;readonly result:MetricValue}
  export interface ScorecardResult {readonly score:number|null;readonly components:readonly {metricId:string;achievement:number|null;weight:number}[]}
  export interface RankedValue {readonly key:string;readonly value:number|null;readonly rank:number|null;readonly outlier:boolean|null}
  function finite(value:unknown):value is number {
    return typeof value==="number"&&Number.isFinite(value)&&(!Number.isInteger(value)||Number.isSafeInteger(value));
  }
  function object(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==="object"&&!Array.isArray(value);}
  function numericColumn(dataset:Dataset,id:unknown):boolean {
    return typeof id==="string"&&dataset.columns.some(c=>c.id===id&&(c.type==="number"||c.type==="duration"));
  }
  function validateExpression(input:unknown,dataset:Dataset):boolean {
    let count=0;
    function visit(node:unknown,depth:number):boolean {
      if(++count>ANALYTICS_LIMITS.expressionNodes||depth>ANALYTICS_LIMITS.expressionDepth||!object(node))return false;
      switch(node.kind){
        case "constant":return finite(node.value);
        case "field":return numericColumn(dataset,node.columnId);
        case "operation":return typeof node.operator==="string"&&["add","subtract","multiply","divide"].includes(node.operator)&&
          visit(node.left,depth+1)&&visit(node.right,depth+1);
        default:return false;
      }
    }
    return visit(input,1);
  }
  export function validateMetricDefinition(dataset:Dataset,input:unknown):Result<MetricDefinition>{
    if(!object(input))return failure("metric.definition","Expected a metric definition.");
    const d=input;
    if(typeof d.id!=="string"||!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(d.id)||
       typeof d.name!=="string"||!d.name.trim()||d.name.length>128||typeof d.unit!=="string"||d.unit.length>64||
       typeof d.direction!=="string"||!["higher","lower","neutral"].includes(d.direction)||
       typeof d.aggregation!=="string"||!["sum","mean","ratio","direct"].includes(d.aggregation)||
       typeof d.missingPolicy!=="string"||!["exclude","error"].includes(d.missingPolicy)||
       typeof d.zeroDenominatorPolicy!=="string"||!["unavailable","error"].includes(d.zeroDenominatorPolicy)||
       typeof d.precision!=="number"||!Number.isInteger(d.precision)||d.precision<0||d.precision>8||
       (d.target!==undefined&&!finite(d.target))||
       (d.weight!==undefined&&(!finite(d.weight)||d.weight<0||d.weight>100))||
       !Array.isArray(d.grain)||(d.grain.length>0&&!validateKeyColumns(dataset,d.grain)))
      return failure("metric.definition","Metric name, unit, policies, precision, target, weight or grain are invalid.");
    if(d.aggregation==="ratio"){
      if(!numericColumn(dataset,d.numeratorField)||!numericColumn(dataset,d.denominatorField)||
         (d.ratioScale!==1&&d.ratioScale!==100)||(d.ratioScale===100&&d.unit!=="%")||
         d.valueField!==undefined||d.expression!==undefined)
        return failure("metric.ratio_config","Ratio requires numeric numerator and denominator fields and explicit scale (100 requires unit %).");
    }else{
      const hasField=d.valueField!==undefined,hasExpression=d.expression!==undefined;
      if(hasField===hasExpression||(hasField&&!numericColumn(dataset,d.valueField))||
         (hasExpression&&!validateExpression(d.expression,dataset))||
         d.numeratorField!==undefined||d.denominatorField!==undefined||d.ratioScale!==undefined)
        return failure("metric.formula_config","Select one numeric field or a bounded arithmetic expression, not both.");
    }
    return success(d as unknown as MetricDefinition);
  }
  type NumericValue={kind:"value";value:number}|{kind:"missing"|"zero"|"arithmetic"};
  function readNumber(row:Row,id:string):NumericValue {
    const cell=row.cells[id];
    return cell?.status==="value"&&finite(cell.value)?{kind:"value",value:cell.value}:{kind:"missing"};
  }
  function expressionValue(node:NumericExpression,row:Row):NumericValue {
    if(node.kind==="constant")return {kind:"value",value:node.value};
    if(node.kind==="field")return readNumber(row,node.columnId);
    const a=expressionValue(node.left,row),b=expressionValue(node.right,row);
    if(a.kind!=="value")return a;if(b.kind!=="value")return b;
    if(node.operator==="divide"&&b.value===0)return {kind:"zero"};
    const value=node.operator==="add"?a.value+b.value:node.operator==="subtract"?a.value-b.value:
      node.operator==="multiply"?a.value*b.value:a.value/b.value;
    return finite(value)?{kind:"value",value}:{kind:"arithmetic"};
  }
  /** Compensated sum; reject unsafe totals, never replace them with zero. */
  class Sum {
    total=0;private correction=0;
    add(value:number):boolean {
      const adjusted=value-this.correction,next=this.total+adjusted;
      this.correction=(next-this.total)-adjusted;this.total=next;
      return finite(next);
    }
  }
  function targetMet(value:number|null,d:MetricDefinition):boolean|null {
    if(value===null||d.target===undefined||d.direction==="neutral")return null;
    return d.direction==="higher"?value>=d.target:value<=d.target;
  }
  function evaluateRows(rows:readonly Row[],d:MetricDefinition):Result<MetricValue>{
    if(d.aggregation==="direct"&&rows.length!==1)
      return failure("metric.direct_grain","Direct metrics require exactly one source row per group.");
    let included=0,missing=0,zero=0;
    const numerator=new Sum(),denominator=new Sum();
    for(const row of rows){
      let a:NumericValue,b:NumericValue={kind:"value",value:1};
      if(d.aggregation==="ratio"){
        a=readNumber(row,d.numeratorField!);b=readNumber(row,d.denominatorField!);
      }else a=d.expression?expressionValue(d.expression,row):readNumber(row,d.valueField!);
      if(a.kind==="arithmetic"||b.kind==="arithmetic")return failure("metric.arithmetic","Arithmetic overflow or unsafe numeric result.");
      if(a.kind==="missing"||b.kind==="missing"){
        missing++;
        if(d.missingPolicy==="error")return failure("metric.missing","A metric input is missing, invalid or unavailable.");
        continue;
      }
      if(a.kind==="zero"||b.kind==="zero"||(d.aggregation==="ratio"&&b.kind==="value"&&b.value===0)){
        zero++;
        if(d.zeroDenominatorPolicy==="error")return failure("metric.zero_denominator","A denominator is zero.");
        // Exclude the entire pair, never add an unmatched numerator to a ratio.
        continue;
      }
      if(a.kind!=="value"||b.kind!=="value")return failure("metric.arithmetic","Invalid numeric operation.");
      if(d.aggregation==="ratio"&&b.value<0)return failure("metric.negative_denominator","Ratio denominators must be positive.");
      if(!numerator.add(a.value)||!denominator.add(b.value))return failure("metric.arithmetic","Metric total exceeds supported numeric precision.");
      included++;
    }
    let value:number|null=null;
    if(included){
      const scaled=numerator.total*(d.ratioScale??1);
      value=d.aggregation==="ratio"?(finite(scaled)?scaled/denominator.total:numerator.total/denominator.total*d.ratioScale!):
        d.aggregation==="mean"?numerator.total/included:numerator.total;
      if(!finite(value))return failure("metric.arithmetic","Metric output exceeds supported numeric precision.");
    }
    return success({metricId:d.id,value,status:value===null?"unavailable":"value",inputRows:rows.length,includedRows:included,
      excludedRows:missing+zero,missingRows:missing,zeroRows:zero,targetMet:targetMet(value,d),
      ...(d.aggregation==="ratio"?{numerator:numerator.total,denominator:denominator.total}:{})});
  }
  /** Require explicit row grain; duplicate/unusable declared keys block calculations. */
  export function analyzeMetrics(dataset:Dataset,definitions:readonly MetricDefinition[],options:AnalysisOptions):Result<AnalysisResult>{
    const checked=checkDataset(dataset);if(checked.status!=="ok")return checked;
    if(!Array.isArray(definitions)||!definitions.length||definitions.length>ANALYTICS_LIMITS.metrics||
      !options||typeof options.independentRowsConfirmed!=="boolean"||!Array.isArray(options.groupBy)||
      (options.groupBy.length>0&&!validateKeyColumns(dataset,options.groupBy))||
      !["error","exclude"].includes(options.missingGroupPolicy))
      return failure("metric.config","Select valid metrics and grouping fields.");
    const ids=new Set<string>(),metrics:MetricDefinition[]=[];
    for(const input of definitions){
      const valid=validateMetricDefinition(dataset,input);if(valid.status!=="ok")return valid;
      const d=valid.value;if(ids.has(d.id))return failure("metric.duplicate_id","Metric identifiers must be unique.");
      ids.add(d.id);metrics.push(d);
      if(!d.grain.length&&!options.independentRowsConfirmed)
        return failure("metric.grain","Confirm non-overlapping observations or supply a unique row grain.");
      if(d.grain.length){
        const keys=new Set<string>();
        for(const row of dataset.rows){
          const key=rowKey(row,d.grain);
          if(key===undefined||keys.has(key))return failure("metric.grain","Declared grain has duplicate or unusable keys.");
          keys.add(key);
        }
      }
    }
    const partitions=new Map<string,{labels:CellScalar[];rows:Row[]}>();
    if(!options.groupBy.length)partitions.set("[]",{labels:[],rows:[]});
    let excludedGroupRows=0;
    for(const row of dataset.rows){
      const key=rowKey(row,options.groupBy);
      // rowKey([]) is []: no grouping field required.
      if(key===undefined){
        if(options.missingGroupPolicy==="error")return failure("metric.group_key","A grouping key is missing or invalid.");
        excludedGroupRows++;continue;
      }
      let group=partitions.get(key);
      if(!group){
        if(partitions.size>=ANALYTICS_LIMITS.groups)return failure("metric.group_limit","Too many analysis groups.");
        group={labels:options.groupBy.map(id=>row.cells[id]!.value),rows:[]};partitions.set(key,group);
      }
      group.rows.push(row);
    }
    const groups:MetricGroup[]=[];let excludedMetricRows=0;
    for(const [key,group] of partitions){
      const values:MetricValue[]=[];
      for(const d of metrics){
        const value=evaluateRows(group.rows,d);if(value.status!=="ok")return value;
        values.push(value.value);excludedMetricRows+=value.value.excludedRows;
      }
      groups.push({key,labels:group.labels,metrics:values});
    }
    const notices:Notice[]=[];
    if(excludedGroupRows)notices.push({severity:"warning",code:"metric.group_excluded",message:excludedGroupRows+" rows excluded for unusable group keys."});
    if(excludedMetricRows)notices.push({severity:"warning",code:"metric.input_excluded",message:excludedMetricRows+" metric-row exclusions (a row can be counted for multiple metrics). Review each metric's counts."});
    return success({groups,inputRows:dataset.rows.length,excludedGroupRows},notices);
  }
  /** Achievement is unrounded. Explicit cap; no silent reweighting when a metric is unavailable. */
  export function weightedScorecard(items:readonly ScorecardItem[],cap:number):Result<ScorecardResult>{
    if(!Array.isArray(items)||!items.length||items.length>ANALYTICS_LIMITS.metrics||!finite(cap)||cap<100||cap>ANALYTICS_LIMITS.scoreCap)
      return failure("scorecard.config","Set a score cap between 100 and 200 percent.");
    const ids=new Set<string>(),components:{metricId:string;achievement:number|null;weight:number}[]=[];
    let weights=0,score=0,unavailable=false;
    for(const item of items){
      const d=item.definition,r=item.result,w=d.weight,t=d.target;
      if(ids.has(d.id)||r.metricId!==d.id||!finite(w)||w<=0||!finite(t)||t<=0||!["higher","lower"].includes(d.direction))
        return failure("scorecard.config","Each weighted metric needs a distinct ID, positive target and weight, and a performance direction.");
      ids.add(d.id);weights+=w;
      let achievement:number|null=null;
      if(r.status==="value"&&finite(r.value)&&r.value>=0){
        const actual=r.value;
        // Saturate before multiplying to avoid overflow; zero is best for lower-is-better.
        const ratio=d.direction==="higher"?actual/t:actual===0?Infinity:t/actual;
        achievement=Math.min(cap,ratio*100);
        score+=achievement*w/100;
      }else unavailable=true;
      components.push({metricId:d.id,achievement,weight:w});
    }
    if(Math.abs(weights-100)>1e-8)return failure("scorecard.weights","Metric weights must total 100%.");
    return success({score:unavailable?null:score,components},unavailable?[{severity:"warning",code:"scorecard.unavailable",message:"Score unavailable: one or more metrics are missing or negative. Weights were not redistributed."}]:[]);
  }
  /** Linear interpolation, p in [0,1]. Excludes no values implicitly. */
  export function percentile(values:readonly number[],p:number):Result<number|null>{
    if(!Array.isArray(values)||values.length>TRANSFORM_LIMITS.rows||!finite(p)||p<0||p>1||values.some(v=>!finite(v)))
      return failure("analytics.percentile","Provide bounded finite values and a percentile between 0 and 1.");
    if(!values.length)return success(null);
    const sorted=[...values].sort((a,b)=>a-b),index=(sorted.length-1)*p;
    const low=Math.floor(index),high=Math.ceil(index),fraction=index-low;
    const result=sorted[low]!*(1-fraction)+sorted[high]!*fraction;
    return finite(result)?success(result):failure("analytics.arithmetic","Percentile exceeds supported numeric precision.");
  }
  /** Competition ranks (1,1,3); IQR flag is descriptive, not a performance judgment. */
  export function rankValues(values:readonly {key:string;value:number|null}[],direction:"higher"|"lower"):Result<readonly RankedValue[]>{
    if(!Array.isArray(values)||values.length>ANALYTICS_LIMITS.groups||!["higher","lower"].includes(direction)||
       new Set(values.map(v=>v.key)).size!==values.length||values.some(v=>typeof v.key!=="string"||(v.value!==null&&!finite(v.value))))
      return failure("analytics.rank","Provide unique group keys, valid values and a ranking direction.");
    const available=values.filter((v):v is {key:string;value:number}=>v.value!==null);
    const nums=available.map(v=>v.value),q1=percentile(nums,.25),q3=percentile(nums,.75);
    if(q1.status!=="ok")return q1;if(q3.status!=="ok")return q3;
    const bounds=nums.length>=4&&q1.value!==null&&q3.value!==null?
      {low:q1.value-1.5*(q3.value-q1.value),high:q3.value+1.5*(q3.value-q1.value)}:undefined;
    available.sort((a,b)=>direction==="higher"?b.value-a.value:a.value-b.value);
    const ranked=new Map<string,RankedValue>();let rank=0,previous:number|undefined;
    available.forEach((v,i)=>{if(v.value!==previous)rank=i+1;previous=v.value;
      ranked.set(v.key,{...v,rank,outlier:bounds?v.value<bounds.low||v.value>bounds.high:null});});
    return success(values.map(v=>ranked.get(v.key)??{...v,rank:null,outlier:null}));
  }
}
