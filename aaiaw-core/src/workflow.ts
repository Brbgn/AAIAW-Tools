/** Versioned, allowlisted workflow runner. No source code, network or storage side effects. */
namespace AAIAWCore {
  export const WORKFLOW_LIMITS=Object.freeze({steps:12,recipeChars:128*1024,retainedCells:1500000});
  export interface WorkflowRecipe extends WorkflowDefinition {
    readonly outputId:string;
    readonly analysis?:SavedAnalysis;
  }
  export interface WorkflowTrace {
    readonly step:number;readonly operation:string;readonly outputId:string;
    readonly inputRows:number;readonly outputRows:number;readonly notices:readonly Notice[];
  }
  export interface WorkflowRun {
    readonly dataset:Dataset;readonly trace:readonly WorkflowTrace[];
    readonly analysis?:AnalysisResult;readonly configuration?:SavedAnalysis;
    readonly scores?:readonly {key:string;score:number|null}[];
  }
  export interface WorkflowRunOptions {
    readonly signal?:AbortSignal;
    /** Browser adapters may yield between synchronous steps to allow cancellation. */
    readonly yieldBetweenSteps?:()=>Promise<void>;
  }
  function obj(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==="object"&&!Array.isArray(x);}
  function exact(x:Record<string,unknown>,keys:readonly string[]):boolean{return Object.keys(x).every(k=>keys.includes(k));}
  function id(x:unknown):x is string{return typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x.toLowerCase());}
  function ids(x:unknown,max:number,empty=false):x is string[]{return Array.isArray(x)&&(empty||x.length>0)&&x.length<=max&&x.every(id)&&new Set(x).size===x.length;}
  function choice<T extends string>(x:unknown,choices:readonly T[]):x is T{return typeof x==="string"&&(choices as readonly string[]).includes(x);}
  function scalar(x:unknown):x is CellScalar{return x===null||typeof x==="boolean"||(typeof x==="string"&&x.length<=512)||
    (typeof x==="number"&&Number.isFinite(x)&&(!Number.isInteger(x)||Number.isSafeInteger(x)));}
  function bad<T>(message:string):Result<T>{return failure("workflow.recipe",message);}
  /** Check structure and references without executing. Dataset-dependent validation occurs on run. */
  export function decodeWorkflowRecipe(text:string):Result<WorkflowRecipe>{
    if(typeof text!=="string"||text.length>WORKFLOW_LIMITS.recipeChars)return bad("Recipe exceeds 128 Ki characters.");
    // Bound nesting before JSON.parse, including malicious expression/configuration input.
    let depth=0,quoted=false,escaped=false;
    for(const c of text){
      if(quoted){if(escaped)escaped=false;else if(c==="\\")escaped=true;else if(c==='"')quoted=false;}
      else if(c==='"')quoted=true;
      else if(c==="{"||c==="["){if(++depth>24)return bad("Recipe nesting is too deep.");}
      else if(c==="}"||c==="]")depth--;
    }
    let raw:unknown;try{raw=JSON.parse(text);}catch{return bad("Recipe is not valid JSON.");}
    if(!obj(raw)||!exact(raw,["schemaVersion","steps","outputId","analysis"])||raw.schemaVersion!==1||
      !Array.isArray(raw.steps)||raw.steps.length>WORKFLOW_LIMITS.steps||!id(raw.outputId))
      return bad("Expected workflow schema 1 with up to 12 ordered steps and an output ID.");
    const available=new Set(["input","reference"]),steps:WorkflowStep[]=[];
    for(const entry of raw.steps as unknown[]){
      if(!obj(entry)||!exact(entry,["operation","inputIds","outputId","parameters"])||
        !choice(entry.operation,["filter","sort","select","deduplicate","join","validate"] as const)||
        !ids(entry.inputIds,2)||entry.inputIds.length!==(entry.operation==="join"?2:1)||
        entry.inputIds.some(k=>!available.has(k))||!id(entry.outputId)||available.has(entry.outputId)||!obj(entry.parameters))
        return bad("Invalid operation, duplicate output, or forward/missing step reference.");
      const p=entry.parameters;
      switch(entry.operation){
        case "filter":{
          if(!exact(p,["columnId","operator","value"])||!id(p.columnId)||
            !choice(p.operator,["eq","ne","contains","gt","gte","lt","lte","missing","invalid","unavailable"] as const))return bad("Invalid filter parameters.");
          const status=["missing","invalid","unavailable"].includes(p.operator);
          if(status?p.value!==undefined:!scalar(p.value)||p.value===null)return bad("Provide a typed filter value, or a status-only filter.");
          break;
        }
        case "sort":if(!exact(p,["columnId","direction"])||!id(p.columnId)||!choice(p.direction,["asc","desc"] as const))return bad("Invalid sort parameters.");break;
        case "select":if(!exact(p,["columns"])||!ids(p.columns,TRANSFORM_LIMITS.columns))return bad("Invalid selected columns.");break;
        case "deduplicate":if(!exact(p,["keys","keep"])||!ids(p.keys,TRANSFORM_LIMITS.keys)||!choice(p.keep,["first","last"] as const))return bad("Invalid duplicate policy.");break;
        case "join":if(!exact(p,["leftKey","rightKey","mode","cardinality"])||!id(p.leftKey)||!id(p.rightKey)||
          !choice(p.mode,["left","inner"] as const)||!choice(p.cardinality,["one-to-one","many-to-one"] as const))return bad("Invalid join configuration.");break;
        case "validate":if(!exact(p,["required","uniqueKeys","strict"])||!ids(p.required,TRANSFORM_LIMITS.columns,true)||
          !ids(p.uniqueKeys,TRANSFORM_LIMITS.keys,true)||typeof p.strict!=="boolean")return bad("Invalid validation gate.");break;
      }
      steps.push({operation:entry.operation,inputIds:entry.inputIds,outputId:entry.outputId,parameters:p as Record<string,Parameter>});
      available.add(entry.outputId);
    }
    if(!available.has(raw.outputId))return bad("Workflow output must reference an input or a completed step.");
    // Complete nested analysis validation uses the actual output schema, never an inferred schema.
    if(raw.analysis!==undefined&&(!obj(raw.analysis)||!exact(raw.analysis,["definitions","options","cap"])||
      !Array.isArray(raw.analysis.definitions)||!raw.analysis.definitions.length||raw.analysis.definitions.length>ANALYTICS_LIMITS.metrics||
      !obj(raw.analysis.options)||typeof raw.analysis.cap!=="number"||!Number.isFinite(raw.analysis.cap)))
      return bad("Invalid analysis configuration.");
    return success({schemaVersion:1,steps,outputId:raw.outputId,...(raw.analysis!==undefined?{analysis:raw.analysis as unknown as SavedAnalysis}:{})});
  }
  /** Run from a fresh normalized input. A failed or cancelled run never exposes a partial dataset. */
  export async function runWorkflow(text:string,input:Dataset,reference?:Dataset,options:WorkflowRunOptions={}):Promise<Result<WorkflowRun>>{
    const decoded=decodeWorkflowRecipe(text);if(decoded.status!=="ok")return decoded;
    const checked=checkDataset(input);if(checked.status!=="ok")return checked;
    if(reference){const valid=checkDataset(reference);if(valid.status!=="ok")return valid;}
    const recipe=decoded.value,values=new Map<string,Dataset>([["input",input]]);
    if(reference)values.set("reference",reference);
    let retained=input.rows.length*input.columns.length+(reference?reference.rows.length*reference.columns.length:0);
    const trace:WorkflowTrace[]=[],notices:Notice[]=[];
    const pause=async()=>{if(options.yieldBetweenSteps)await options.yieldBetweenSteps();return options.signal?.aborted===true;};
    const failed=(index:number,r:Result<unknown>):Result<never>=>failure("workflow.step","Step "+index+" failed: "+r.diagnostics.map(d=>d.code+": "+d.message).join(" "));
    if(options.signal?.aborted)return cancelled();
    try{
      for(const [index,step] of recipe.steps.entries()){
        if(await pause())return cancelled();
        const left=values.get(step.inputIds[0]!),right=values.get(step.inputIds[1]??"");
        if(!left||(step.operation==="join"&&!right))return failure("workflow.input","Step "+(index+1)+" requires an available input/reference dataset.");
        const p=step.parameters;
        let result:Result<Dataset>;
        switch(step.operation){
          case "filter":result=filterRows(left,{columnId:p.columnId as string,operator:p.operator as FilterOperator,
            ...(p.value!==undefined?{value:p.value as CellScalar}:{})});break;
          case "sort":result=sortRows(left,[{columnId:p.columnId as string,direction:p.direction as "asc"|"desc"}]);break;
          case "select":result=selectColumns(left,p.columns as string[]);break;
          case "deduplicate":{
            const r=deduplicateRows(left,p.keys as string[],p.keep as "first"|"last");
            result=r.status==="ok"?success(r.value.dataset,[...r.diagnostics,{severity:"info",code:"workflow.removed",message:r.value.removed+" duplicate rows removed."}]):r;break;
          }
          case "join":{
            // Alias IDs are independent of source lineage. Use a fresh output identity.
            let output="workflow_"+step.outputId;while(output===left.id||output===right!.id)output+="_";
            const r=joinDatasets(left,right!,{leftKey:p.leftKey as string,rightKey:p.rightKey as string,
              mode:p.mode as "left"|"inner",cardinality:p.cardinality as "one-to-one"|"many-to-one",outputId:output});
            result=r.status==="ok"?success(r.value.dataset,r.diagnostics):r;break;
          }
          case "validate":{
            const r=validateDataset(left,{required:p.required as string[],uniqueKeys:p.uniqueKeys as string[]});
            if(r.status!=="ok"){result=r;break;}
            const q=r.value;
            if(p.strict&&(q.requiredIssues||q.duplicateGroups||q.unusableKeys||!q.rows))
              result=failure("workflow.quality_gate","Required values, unique keys or nonempty dataset check failed. "+r.diagnostics.map(d=>d.message).join(" "));
            else result=success(left,r.diagnostics);
            break;
          }
          default:return bad("Unsupported operation.");
        }
        if(result.status!=="ok")return failed(index+1,result);
        const dataset=result.value;retained+=dataset.rows.length*dataset.columns.length;
        if(retained>WORKFLOW_LIMITS.retainedCells)return failure("workflow.resource_limit","Workflow exceeds the cumulative 1.5 million retained-cell budget. Reduce its size or steps.");
        values.set(step.outputId,dataset);notices.push(...result.diagnostics);
        trace.push({step:index+1,operation:step.operation,outputId:step.outputId,inputRows:left.rows.length,outputRows:dataset.rows.length,notices:result.diagnostics});
      }
      if(await pause())return cancelled();
      const dataset=values.get(recipe.outputId);
      if(!dataset)return failure("workflow.output","Selected output dataset is not available.");
      if(!recipe.analysis)return success({dataset,trace},notices);
      // Reuse the strict snapshot configuration validator with a schema-only dataset.
      // No project storage or data serialization occurs for the actual workflow rows.
      const schema:Dataset={...dataset,rows:[],provenance:[]};
      const config=validateProjectSnapshot({id:"workflow",name:"Workflow configuration",dataset:schema,analysis:recipe.analysis});
      if(config.status!=="ok")return failure("workflow.analysis_config",config.diagnostics.map(d=>d.message).join(" "));
      const configuration=config.value.analysis!;
      const analysis=analyzeMetrics(dataset,configuration.definitions,configuration.options);
      if(analysis.status!=="ok")return failure("workflow.analysis",analysis.diagnostics.map(d=>d.message).join(" "));
      notices.push(...analysis.diagnostics);
      const scores:{key:string;score:number|null}[]=[];
      if(configuration.definitions.some(d=>d.weight!==undefined))for(const group of analysis.value.groups){
        const score=weightedScorecard(configuration.definitions.map((definition,i)=>({definition,result:group.metrics[i]!})),configuration.cap);
        if(score.status!=="ok")return failure("workflow.scorecard",score.diagnostics.map(d=>d.message).join(" "));
        scores.push({key:group.key,score:score.value.score});notices.push(...score.diagnostics);
      }
      if(await pause())return cancelled();
      return success({dataset,trace,analysis:analysis.value,configuration,...(scores.length?{scores}:{})},notices);
    }catch{return failure("workflow.execution","Workflow could not finish. No partial result was applied.");}
  }
}
