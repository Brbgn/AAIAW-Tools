/** Data-quality report; never silently repairs or removes records. */
namespace AAIAWCore {
  export interface ColumnQuality {
    readonly columnId:string;readonly value:number;readonly missing:number;readonly invalid:number;readonly unavailable:number;
  }
  export interface ValidationOptions {
    readonly required?:readonly string[];
    readonly uniqueKeys?:readonly string[];
  }
  export interface QualityReport {
    readonly rows:number;readonly columns:readonly ColumnQuality[];
    readonly requiredIssues:number;readonly rowsWithRequiredIssues:number;
    readonly duplicateGroups:number;readonly duplicateRows:number;readonly duplicateExcess:number;readonly unusableKeys:number;
    readonly duplicateExamples:readonly number[];
  }
  export function validateDataset(dataset:Dataset,options:ValidationOptions={}):Result<QualityReport>{
    const checked=checkDataset(dataset);if(checked.status!=="ok")return checked;
    const required=options.required??[],keys=options.uniqueKeys??[];
    if(!Array.isArray(required)||new Set(required).size!==required.length||
      required.some(id=>!dataset.columns.some(c=>c.id===id))||
      !Array.isArray(keys)||(keys.length>0&&!validateKeyColumns(dataset,keys)))
      return failure("validation.config","Choose existing required fields and unique key columns.");
    const counts=new Map(dataset.columns.map(c=>[c.id,{columnId:c.id,value:0,missing:0,invalid:0,unavailable:0}]));
    const needed=new Set(required),groups=new Map<string,{count:number;first:number}>();
    let requiredIssues=0,rowsWithRequiredIssues=0,unusableKeys=0;
    for(const row of dataset.rows){
      let rowIssues=0;
      for(const column of dataset.columns){
        const cell=row.cells[column.id]!;
        counts.get(column.id)![cell.status]++;
        if(needed.has(column.id)&&(cell.status!=="value"||(typeof cell.value==="string"&&!cell.value.trim())))rowIssues++;
      }
      requiredIssues+=rowIssues;if(rowIssues)rowsWithRequiredIssues++;
      if(keys.length){
        const key=rowKey(row,keys);
        if(key===undefined)unusableKeys++;
        else{const group=groups.get(key);if(group)group.count++;else groups.set(key,{count:1,first:row.sourceRow});}
      }
    }
    let duplicateGroups=0,duplicateRows=0;const duplicateExamples:number[]=[];
    for(const group of groups.values())if(group.count>1){
      duplicateGroups++;duplicateRows+=group.count;if(duplicateExamples.length<20)duplicateExamples.push(group.first);
    }
    const notices:Notice[]=[];
    if(requiredIssues)notices.push({severity:"warning",code:"validation.required",message:requiredIssues+" required cells are missing, invalid, unavailable or blank."});
    if(duplicateGroups)notices.push({severity:"warning",code:"validation.duplicate",message:duplicateRows+" rows belong to "+duplicateGroups+" duplicate key groups."});
    if(unusableKeys)notices.push({severity:"warning",code:"validation.key",message:unusableKeys+" rows have unusable keys."});
    if(dataset.rows.length===0)notices.push({severity:"warning",code:"validation.empty",message:"Dataset has no rows."});
    return success({rows:dataset.rows.length,columns:[...counts.values()],requiredIssues,rowsWithRequiredIssues,
      duplicateGroups,duplicateRows,duplicateExcess:duplicateRows-duplicateGroups,unusableKeys,duplicateExamples},notices);
  }
}
