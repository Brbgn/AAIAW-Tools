/** Safe normalized CSV export. CSV cannot guarantee spreadsheet type preservation. */
namespace AAIAWCore {
  export const CSV_EXPORT_LIMIT = 32*1024*1024;
  export interface CsvOptions {readonly includeStatus?:boolean;readonly includeSourceRow?:boolean}
  function csvField(value:CellScalar):string{
    let text=value===null?"":String(value);
    // String values only: retain actual signed numeric values, neutralize spreadsheet formulas.
    if(typeof value==="string"&&(/^[\s]*[=+\-@]/.test(text)||/^[\t\r\n]/.test(text)))text="'"+text;
    return '"'+text.replace(/"/g,'""')+'"';
  }
  export function exportDatasetCsv(dataset:Dataset,options:CsvOptions={}):Result<string>{
    const checked=checkDataset(dataset);if(checked.status!=="ok")return checked;
    const header:string[]=[];
    if(options.includeSourceRow)header.push("Source row");
    for(const column of dataset.columns){header.push(column.id);if(options.includeStatus)header.push(column.id+" [status]");}
    const lines:string[]=[header.map(csvField).join(",")];
    let size=lines[0]!.length+1;
    for(const row of dataset.rows){
      const values:CellScalar[]=[];
      if(options.includeSourceRow)values.push(row.sourceRow);
      for(const column of dataset.columns){
        const cell=row.cells[column.id]!;
        values.push(cell.status==="value"?cell.value:null);
        if(options.includeStatus)values.push(cell.status);
      }
      // Bound the row before joining it; repeated large cells can otherwise
      // allocate an oversized string before the output limit is checked.
      const fields:string[]=[];size+=2;
      for(const value of values){
        const encoded=csvField(value);size+=encoded.length+(fields.length?1:0);
        if(size>CSV_EXPORT_LIMIT)return failure("export.csv_limit","CSV output exceeds the supported 32 Mi-character limit.");
        fields.push(encoded);
      }
      lines.push(fields.join(","));
    }
    return success("\uFEFF"+lines.join("\r\n"),[{severity:"info",code:"export.csv_types",message:"CSV contains normalized values; non-value cells are blank. Spreadsheet programs may infer types, including leading-zero identifiers. Use status columns to distinguish missing, invalid and unavailable cells."}]);
  }
}
