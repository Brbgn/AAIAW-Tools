/** Minimal typed OOXML workbook writer using the already bundled JSZip. */
interface CoreZipWriter {
  file(name:string,content:string):CoreZipWriter;
  generateAsync(options:{type:"arraybuffer";compression:"DEFLATE"}):Promise<ArrayBuffer>;
}
namespace AAIAWCore {
  const XML_LIMIT=24*1024*1024;
  const MAIN_NS="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const REL_NS="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const PKG_NS="http://schemas.openxmlformats.org/package/2006/relationships";
  function xmlText(text:string):string {
    // Excel limits text to 32,767 UTF-16 code units. Reject unsupported XML characters.
    if(text.length>32767||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(text))
      throw new Error("Unsupported spreadsheet text length or control character.");
    for(let i=0;i<text.length;i++){
      const n=text.charCodeAt(i);
      if(n>=0xD800&&n<=0xDBFF){const next=text.charCodeAt(++i);if(!(next>=0xDC00&&next<=0xDFFF))throw new Error("Invalid Unicode text.");}
      else if(n>=0xDC00&&n<=0xDFFF)throw new Error("Invalid Unicode text.");
    }
    return text.replace(/_x[0-9a-f]{4}_/gi,m=>"_x005F_"+m.slice(1))
      .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\r/g,"&#13;");
  }
  function letters(index:number):string {let name="";for(let n=index+1;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;return name;}
  function xcell(value:CellScalar,ref:string):string{
    if(value===null)return "";
    if(typeof value==="number"){
      if(!Number.isFinite(value)||(!Number.isSafeInteger(value)&&Number.isInteger(value)))throw new Error("Unsafe numeric value.");
      return '<c r="'+ref+'" t="n"><v>'+String(value)+'</v></c>';
    }
    if(typeof value==="boolean")return '<c r="'+ref+'" t="b"><v>'+(value?"1":"0")+'</v></c>';
    if(typeof value!=="string")throw new Error("Unsupported cell type.");
    // Text is explicitly typed, including formula-like strings and leading-zero identifiers.
    return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xmlText(value)+'</t></is></c>';
  }
  export function worksheetXml(table:ReportTable):Result<string>{
    if(!table||!Array.isArray(table.headers)||!Array.isArray(table.rows)||!table.headers.length||table.headers.length>201||
      table.rows.length>24999||table.headers.length*(table.rows.length+1)>500000||
      table.headers.some(h=>typeof h!=="string"))
      return failure("export.xlsx_limit","Workbook exceeds 201 columns, 24,999 data rows or 500,000 cells.");
    try{
      const start='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="'+MAIN_NS+'"><sheetData>';
      const chunks=[start];let bytes=start.length;
      const append=(line:string)=>{bytes+=line.length*3;if(bytes>XML_LIMIT)throw new Error("Workbook XML exceeds the conservative size limit.");chunks.push(line);};
      const row=(values:readonly CellScalar[],n:number)=>{
        if(!Array.isArray(values)||values.length!==table.headers.length)throw new Error("Report rows must match header width.");
        append('<row r="'+n+'">');
        for(let i=0;i<values.length;i++)append(xcell(values[i]!,letters(i)+n));
        append("</row>");
      };
      row(table.headers,1);table.rows.forEach((values,i)=>row(values,i+2));chunks.push("</sheetData></worksheet>");
      return success(chunks.join(""));
    }catch(error){return failure("export.xlsx_cell",error instanceof Error?error.message:"Workbook contains unsupported values.");}
  }
  export async function exportReportXlsx(table:ReportTable):Promise<Result<ArrayBuffer>>{
    const sheet=worksheetXml(table);if(sheet.status!=="ok")return sheet;
    try{
      const Zip=JSZip as unknown as {new():CoreZipWriter};const zip=new Zip();
      zip.file("[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
      zip.file("_rels/.rels",'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="'+PKG_NS+'"><Relationship Id="rId1" Type="'+REL_NS+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
      zip.file("xl/workbook.xml",'<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="'+MAIN_NS+'" xmlns:r="'+REL_NS+'"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>');
      zip.file("xl/_rels/workbook.xml.rels",'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="'+PKG_NS+'"><Relationship Id="rId1" Type="'+REL_NS+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
      zip.file("xl/worksheets/sheet1.xml",sheet.value);
      const data=await zip.generateAsync({type:"arraybuffer",compression:"DEFLATE"});
      if(data.byteLength>IMPORT_LIMITS.fileBytes)return failure("export.xlsx_limit","Workbook exceeds the 10 MiB output limit.");
      return success(data,[{severity:"info",code:"export.xlsx_types",message:"Text, numbers and booleans are typed; dates and percentages use normalized values. No formulas, macros or external links."}]);
    }catch{return failure("export.xlsx_zip","Could not generate the workbook.");}
  }
}
