/** Bounded, non-mutating operations over normalized Core datasets. */
namespace AAIAWCore {
  export const TRANSFORM_LIMITS = Object.freeze({ rows: 25000, columns: 201, cells: 500000, keys: 10, origins: 16 });
  export type FilterOperator = "eq" | "ne" | "contains" | "gt" | "gte" | "lt" | "lte" | "missing" | "invalid" | "unavailable";
  export interface FilterRule { readonly columnId:string; readonly operator:FilterOperator; readonly value?:CellScalar }
  export interface SortRule { readonly columnId:string; readonly direction:"asc"|"desc" }
  export interface DedupResult { readonly dataset:Dataset; readonly removed:number; readonly unresolved:number }
  export interface JoinOptions {
    readonly leftKey:string; readonly rightKey:string; readonly mode:"left"|"inner";
    readonly cardinality:"one-to-one"|"many-to-one"; readonly outputId:string;
  }
  export interface JoinResult {
    readonly dataset:Dataset; readonly matched:number; readonly unmatchedLeft:number;
    readonly unmatchedRight:number; readonly unusableLeftKeys:number; readonly unusableRightKeys:number;
  }
  function own(object:object,key:string):boolean {return Object.prototype.hasOwnProperty.call(object,key);}
  function safeColumnId(id:unknown):id is string {
    return typeof id==="string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(id) &&
      !["constructor","prototype","__proto__"].includes(id.toLowerCase());
  }
  function scalarValue(value:unknown):value is CellScalar {
    return value===null || (typeof value==="string" && value.length<=IMPORT_LIMITS.fieldChars) || typeof value==="boolean" ||
      (typeof value==="number" && Number.isFinite(value) && (!Number.isInteger(value)||Number.isSafeInteger(value)));
  }
  /** Validate normalized shape and bounds before operations; not a persistence schema validator. */
  export function checkDataset(dataset:Dataset):Result<true> {
    if(!dataset || typeof dataset.id!=="string" || !dataset.id.trim() || !Array.isArray(dataset.columns) ||
      !Array.isArray(dataset.rows) || !Array.isArray(dataset.provenance) ||
      dataset.columns.length<1 || dataset.columns.length>TRANSFORM_LIMITS.columns ||
      dataset.rows.length>TRANSFORM_LIMITS.rows || dataset.columns.length*dataset.rows.length>TRANSFORM_LIMITS.cells)
      return failure("transform.dataset","Dataset shape or size exceeds supported limits.");
    const ids=new Set<string>();
    for(const column of dataset.columns) {
      if(!column || !safeColumnId(column.id) || ids.has(column.id) || typeof column.header!=="string" ||
        !["text","number","boolean","date","duration","unknown"].includes(column.type))
        return failure("transform.column","Dataset columns must have unique valid identifiers and types.");
      ids.add(column.id);
    }
    for(const row of dataset.rows) {
      if(!row || !Number.isSafeInteger(row.sourceRow) || row.sourceRow<1 || !row.cells || typeof row.cells!=="object" ||
         (row.origins!==undefined && (!Array.isArray(row.origins)||row.origins.length>TRANSFORM_LIMITS.origins)))
        return failure("transform.row","Dataset contains invalid source coordinates or cells.");
      for(const column of dataset.columns) {
        const cell=row.cells[column.id];
        if(!own(row.cells,column.id)||!cell||!scalarValue(cell.raw)||!scalarValue(cell.value)||
          !["value","missing","invalid","unavailable"].includes(cell.status)||
          (cell.status!=="value" && cell.value!==null)||(cell.status==="value" && cell.value===null))
          return failure("transform.cell","Dataset contains an invalid normalized cell.");
        if(cell.status==="value" && ((["number","duration"].includes(column.type)&&typeof cell.value!=="number")||
          (["text","date"].includes(column.type)&&typeof cell.value!=="string")||
          (column.type==="boolean"&&typeof cell.value!=="boolean")))
          return failure("transform.cell_type","Cell value does not match the confirmed column type.");
      }
    }
    return success(true);
  }
  function getColumn(dataset:Dataset,id:string):Column|undefined {return dataset.columns.find(c=>c.id===id);}
  function withRows(dataset:Dataset,rows:readonly Row[],note:string):Dataset {
    return {...dataset,rows:[...rows],provenance:[...dataset.provenance,note]};
  }
  function usable(cell:Cell|undefined):cell is Cell & {value:Exclude<CellScalar,null>} {
    return !!cell && cell.status==="value" && cell.value!==null;
  }
  function compareScalars(a:Exclude<CellScalar,null>,b:Exclude<CellScalar,null>):number {
    if(typeof a!==typeof b) return typeof a<typeof b?-1:1;
    return a===b?0:a<b?-1:1;
  }
  export function selectColumns(dataset:Dataset,ids:readonly string[]):Result<Dataset> {
    const checked=checkDataset(dataset);if(checked.status!=="ok")return checked;
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!getColumn(dataset,id)))
      return failure("transform.selection","Select distinct existing columns.");
    const columns=ids.map(id=>getColumn(dataset,id)!);
    const rows=dataset.rows.map(row=>{
      const cells:Record<string,Cell>=Object.create(null) as Record<string,Cell>;
      for(const id of ids)cells[id]=row.cells[id]!;
      return {...row,cells};
    });
    const retainedGrain=dataset.grain?.every(id=>ids.includes(id))?dataset.grain:undefined;
    const {grain:_grain,...rest}=dataset;
    return success({...rest,columns,rows,...(retainedGrain?{grain:retainedGrain}:{}),provenance:[...dataset.provenance,"Selected "+ids.length+" columns."]});
  }
  export function filterRows(dataset:Dataset,rule:FilterRule):Result<Dataset> {
    const checked=checkDataset(dataset);if(checked.status!=="ok")return checked;
    const column=getColumn(dataset,rule.columnId);
    if(!column||!["eq","ne","contains","gt","gte","lt","lte","missing","invalid","unavailable"].includes(rule.operator))
      return failure("transform.filter","Choose an existing column and supported filter.");
    const op=rule.operator,target=rule.value;
    const isStatus=["missing","invalid","unavailable"].includes(op);
    if(!isStatus) {
      if(target===undefined||target===null||!scalarValue(target))return failure("transform.filter_value","Provide a valid typed filter value.");
      if((["number","duration"].includes(column.type)&&typeof target!=="number")||
        (["text","date"].includes(column.type)&&typeof target!=="string")||(column.type==="boolean"&&typeof target!=="boolean")||
        (op==="contains"&&typeof target!=="string")||(["gt","gte","lt","lte"].includes(op)&&typeof target==="boolean"))
        return failure("transform.filter_value","Filter value or operator is incompatible with the column type.");
    }
    const rows=dataset.rows.filter(row=>{
      const cell=row.cells[rule.columnId];
      if(isStatus)return cell?.status===op;
      if(!usable(cell)||target===undefined||target===null||typeof cell.value!==typeof target)return false;
      const a=cell.value,b=target;
      switch(op){
        case "eq":return a===b;
        case "ne":return a!==b;
        case "contains":return typeof a==="string"&&typeof b==="string"&&a.includes(b);
        case "gt":return a>b;
        case "gte":return a>=b;
        case "lt":return a<b;
        case "lte":return a<=b;
        default:return false;
      }
    });
    return success(withRows(dataset,rows,"Filter "+rule.columnId+" ("+op+"): "+dataset.rows.length+" -> "+rows.length+" rows."));
  }
  export function sortRows(dataset:Dataset,rules:readonly SortRule[]):Result<Dataset> {
    const checked=checkDataset(dataset);if(checked.status!=="ok")return checked;
    if(!Array.isArray(rules)||!rules.length||rules.length>TRANSFORM_LIMITS.keys||
      new Set(rules.map(r=>r.columnId)).size!==rules.length||
      rules.some(r=>!getColumn(dataset,r.columnId)||!["asc","desc"].includes(r.direction)))
      return failure("transform.sort","Select distinct existing sort columns and directions.");
    const rows=dataset.rows.map((row,index)=>({row,index})).sort((a,b)=>{
      for(const rule of rules){
        const x=a.row.cells[rule.columnId],y=b.row.cells[rule.columnId];
        if(!usable(x)||!usable(y)){if(usable(x))return -1;if(usable(y))return 1;continue;}
        const order=compareScalars(x.value,y.value);
        if(order)return rule.direction==="asc"?order:-order;
      }
      return a.index-b.index;
    }).map(entry=>entry.row);
    return success(withRows(dataset,rows,"Sorted "+rules.map(r=>r.columnId+" "+r.direction).join(", ")+"."));
  }
  export function validateKeyColumns(dataset:Dataset,ids:readonly string[]):boolean {
    return Array.isArray(ids)&&ids.length>0&&ids.length<=TRANSFORM_LIMITS.keys&&new Set(ids).size===ids.length&&
      ids.every(id=>!!getColumn(dataset,id));
  }
  /** Typed exact composite key; no trimming, case folding, coercion or blank-key matching. */
  export function rowKey(row:Row,ids:readonly string[]):string|undefined {
    const values:CellScalar[]=[];
    for(const id of ids){
      const cell=row.cells[id];
      if(!usable(cell)||(typeof cell.value==="string"&&!cell.value.trim()))return undefined;
      values.push(cell.value);
    }
    return JSON.stringify(values);
  }
  export function deduplicateRows(dataset:Dataset,ids:readonly string[],keep:"first"|"last"):Result<DedupResult> {
    const checked=checkDataset(dataset);if(checked.status!=="ok")return checked;
    if(!validateKeyColumns(dataset,ids)||!["first","last"].includes(keep))return failure("transform.dedup","Choose valid key columns and which record to keep.");
    const chosen=new Map<string,number>();let unresolved=0;
    dataset.rows.forEach((row,index)=>{
      const key=rowKey(row,ids);if(key===undefined){unresolved++;return;}
      if(keep==="last"||!chosen.has(key))chosen.set(key,index);
    });
    const rows=dataset.rows.filter((row,index)=>{
      const key=rowKey(row,ids);return key===undefined||chosen.get(key)===index;
    });
    const removed=dataset.rows.length-rows.length;
    return success({dataset:withRows(dataset,rows,"Deduplicated "+ids.join(", ")+"; kept "+keep+"; removed "+removed+"."),
      removed,unresolved},unresolved?[{severity:"warning",code:"transform.unresolved_keys",message:unresolved+" rows have unusable keys and were retained."}]:[]);
  }
  function origins(dataset:Dataset,row:Row):readonly RowOrigin[]{
    return row.origins??[{datasetId:dataset.id,sourceRow:row.sourceRow,...(dataset.sheet?{sheet:dataset.sheet}:{})}];
  }
  /** Only one-to-one or many-to-one joins: no unchecked cartesian fan-out. */
  export function joinDatasets(left:Dataset,right:Dataset,options:JoinOptions):Result<JoinResult> {
    const a=checkDataset(left),b=checkDataset(right);if(a.status!=="ok")return a;if(b.status!=="ok")return b;
    const lk=getColumn(left,options.leftKey),rk=getColumn(right,options.rightKey);
    if(!lk||!rk||lk.type!==rk.type||lk.type==="unknown"||(lk.unit??"")!==(rk.unit??"")||
      !["left","inner"].includes(options.mode)||!["one-to-one","many-to-one"].includes(options.cardinality)||
      typeof options.outputId!=="string"||!options.outputId.trim()||options.outputId===left.id||options.outputId===right.id||left.id===right.id)
      return failure("transform.join_config","Choose distinct datasets/output ID, compatible typed keys with equal units, join mode and cardinality.");
    const rightColumns=right.columns.filter(c=>c.id!==rk.id);
    const ids=new Set(left.columns.map(c=>c.id));
    const extra:Column[]=[];
    for(const column of rightColumns){
      const id="right_"+column.id;
      if(!safeColumnId(id)||ids.has(id))return failure("transform.join_collision","Right-side output field collides with an existing field or is too long.");
      ids.add(id);extra.push({...column,id});
    }
    const columns=[...left.columns,...extra];
    if(columns.length>TRANSFORM_LIMITS.columns||columns.length*left.rows.length>TRANSFORM_LIMITS.cells)
      return failure("transform.join_limit","Potential join output exceeds the supported size.");
    const lookup=new Map<string,number>();let unusableRightKeys=0;
    for(const [index,row] of right.rows.entries()){
      const key=rowKey(row,[rk.id]);if(key===undefined){unusableRightKeys++;continue;}
      if(lookup.has(key))return failure("transform.join_duplicate_right","Right-side keys are not unique; resolve duplicates before joining.");
      lookup.set(key,index);
    }
    const leftSeen=new Set<string>(),matchedRight=new Set<number>(),rows:Row[]=[];
    let matched=0,unmatchedLeft=0,unusableLeftKeys=0;
    for(const row of left.rows){
      const key=rowKey(row,[lk.id]);
      if(key===undefined)unusableLeftKeys++;
      else if(options.cardinality==="one-to-one"&&leftSeen.has(key))
        return failure("transform.join_duplicate_left","Left-side keys are not unique for a one-to-one join.");
      if(key!==undefined)leftSeen.add(key);
      const index=key===undefined?undefined:lookup.get(key);
      const match=index===undefined?undefined:right.rows[index];
      if(match&&index!==undefined){matched++;matchedRight.add(index);}
      else{unmatchedLeft++;if(options.mode==="inner")continue;}
      const lineage=[...origins(left,row),...(match?origins(right,match):[])];
      if(lineage.length>TRANSFORM_LIMITS.origins)return failure("transform.join_lineage","Joined row has too many source origins.");
      const cells:Record<string,Cell>=Object.create(null) as Record<string,Cell>;
      for(const column of left.columns)cells[column.id]=row.cells[column.id]!;
      rightColumns.forEach((column,i)=>{cells[extra[i]!.id]=match?.cells[column.id]??{raw:null,value:null,status:"missing"};});
      rows.push({sourceRow:row.sourceRow,cells,origins:lineage});
    }
    const unmatchedRight=right.rows.length-matchedRight.size;
    const dataset:Dataset={id:options.outputId,sourceLabel:left.sourceLabel+" + "+right.sourceLabel,columns,rows,
      ...(left.grain?{grain:left.grain}:{}),provenance:[...left.provenance,...right.provenance,
        options.mode+" "+options.cardinality+" join on "+lk.id+" / "+rk.id+"; matched "+matched+", unmatched left "+unmatchedLeft+", unmatched right "+unmatchedRight+"."]};
    const notices:Notice[]=[];
    if(unmatchedLeft||unmatchedRight)notices.push({severity:"warning",code:"transform.join_unmatched",message:"Unmatched rows: left "+unmatchedLeft+", right "+unmatchedRight+". Review before export."});
    if(unusableLeftKeys||unusableRightKeys)notices.push({severity:"warning",code:"transform.join_unusable",message:"Missing or invalid join keys never match."});
    return success({dataset,matched,unmatchedLeft,unmatchedRight,unusableLeftKeys,unusableRightKeys},notices);
  }
}
