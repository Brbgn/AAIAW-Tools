/** Universal mapping: suggestions are advisory; normalization requires a confirmed profile. */
namespace AAIAWCore {
  export const MAPPING_LIMITS = Object.freeze({ fields: 100, aliases: 8, headerChars: 512, profileChars: 512 * 1024 });
  export interface MappingField {
    readonly id: string;
    readonly label: string;
    readonly aliases?: readonly string[];
    readonly required?: boolean;
  }
  export interface HeaderColumn {
    readonly id: string;
    readonly sourceIndex: number;
    readonly header: string;
    readonly label: string;
  }
  export interface HeaderLayout {
    readonly headerRow: number;
    readonly columns: readonly HeaderColumn[];
    readonly signature: readonly string[];
  }
  export interface HeaderSuggestion { readonly sourceRow: number; readonly score: number; readonly reason: string }
  export interface MappingSuggestion { readonly sourceColumnId: string; readonly score: number; readonly reason: string }
  export interface FieldSuggestions { readonly fieldId: string; readonly candidates: readonly MappingSuggestion[]; readonly ambiguous: boolean }

  const types = ["text","number","boolean","date","duration","unknown"] as const;
  const numberFormats = ["decimal-dot","decimal-comma"] as const;
  const numberInputs = ["number","percent-text","fraction-as-percent"] as const;
  const dateFormats = ["iso","dmy","mdy","excel-serial"] as const;
  const formats = ["csv","tsv","json","xlsx"] as const;
  const delimiters = [",",";","\t"] as const;
  const dateSystems = ["1900","1904"] as const;
  function choice<T extends string>(value: unknown, choices: readonly T[]): value is T {
    return typeof value === "string" && (choices as readonly string[]).includes(value);
  }
  function record(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
  function boundedString(value: unknown, max: number): value is string {
    return typeof value === "string" && value.length <= max;
  }
  function validFieldId(value: unknown): value is string {
    return typeof value === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value) &&
      !["constructor","prototype","__proto__"].includes(value.toLowerCase());
  }
  function headerId(index: number): string { return "column-" + index; }
  function normalizedHeader(value: string): string {
    return value.slice(0, MAPPING_LIMITS.headerChars).normalize("NFKD")
      .replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
  }
  export function suggestHeaderRows(table: RawTable): readonly HeaderSuggestion[] {
    if (table.objectKeys) return [{ sourceRow: 0, score: 100, reason: "JSON object keys are the headers." }];
    const sample = table.rows.slice(0, 30);
    const candidates: HeaderSuggestion[] = [];
    for (let index = 0; index < sample.length; index++) {
      const row = sample[index]!;
      const populated = row.cells.filter(c => c.status === "value" && String(c.raw ?? "").trim() !== "");
      if (!populated.length) continue;
      const text = populated.filter(c => typeof c.raw === "string" && /\p{L}/u.test(c.raw) &&
        !/^\s*[+-]?\d[\d.,/% -]*\s*$/.test(c.raw)).length;
      const unique = new Set(populated.map(c => normalizedHeader(String(c.raw ?? "")))).size;
      const following = sample[index + 1];
      const nextNumeric = following?.cells.filter(c => c.status === "value" &&
        (typeof c.raw === "number" || /^\s*[+-]?\d+(?:[.,]\d+)?%?\s*$/.test(String(c.raw ?? "")))).length ?? 0;
      const score = Math.round(Math.min(populated.length, 5) * 8 + 30 * text / populated.length +
        15 * unique / populated.length + 15 * Math.min(nextNumeric / populated.length, 1));
      candidates.push({ sourceRow: row.sourceRow, score, reason: populated.length + " populated cells; " +
        text + " text-like labels; " + unique + " distinct labels" + (nextNumeric ? "; numeric-looking values below" : "") + "." });
    }
    return candidates.sort((a,b) => b.score - a.score || a.sourceRow - b.sourceRow).slice(0, 5);
  }
  /** Header row 0 means no consumed data row (JSON object keys or generated column names). */
  export function getHeaderLayout(table: RawTable, headerRow: number): Result<HeaderLayout> {
    if (!Number.isInteger(headerRow) || headerRow < 0 || headerRow > IMPORT_LIMITS.rows)
      return failure("mapping.header_row", "Choose a valid source header row.");
    if (!Number.isInteger(table.columnCount) || table.columnCount < 1 || table.columnCount > IMPORT_LIMITS.columns)
      return failure("mapping.columns", "The table has an unsupported number of columns.");
    if (table.objectKeys && headerRow !== 0) return failure("mapping.json_headers", "JSON object keys are fixed headers; choose row 0.");
    const source = headerRow === 0 ? undefined : table.rows.find(row => row.sourceRow === headerRow);
    if (headerRow !== 0 && !source) return failure("mapping.header_row", "The selected source row does not exist.");
    const cells = new Map((source?.cells ?? []).map(cell => [cell.sourceColumn, cell]));
    const columns: HeaderColumn[] = [];
    for (let i=1; i<=table.columnCount; i++) {
      const cell = cells.get(i);
      if (cell?.status === "unavailable" || cell?.status === "invalid")
        return failure("mapping.header_invalid", "The selected header contains an invalid or unavailable cell.");
      const header = table.objectKeys ? table.objectKeys[i-1] ?? "" :
        headerRow === 0 ? "Column " + i : String(cell?.raw ?? "");
      if (header.length > MAPPING_LIMITS.headerChars)
        return failure("mapping.header_limit", "A header exceeds 512 characters; choose a different header row.");
      columns.push({ id: headerId(i), sourceIndex: i, header,
        label: (header.trim() || "(blank)") + " [column " + i + "]" });
    }
    return success({ headerRow, columns, signature: columns.map(c => c.header) });
  }
  function validateFields(fields: readonly MappingField[]): Result<true> {
    if (!Array.isArray(fields) || fields.length < 1 || fields.length > MAPPING_LIMITS.fields)
      return failure("mapping.fields", "Define between 1 and 100 target fields.");
    const ids = new Set<string>();
    for (const field of fields) {
      if (!record(field) || !validFieldId(field.id) || !boundedString(field.label, 128) || !field.label.trim() ||
          ids.has(field.id) || (field.required !== undefined && typeof field.required !== "boolean") ||
          (field.aliases !== undefined && (!Array.isArray(field.aliases) || field.aliases.length > MAPPING_LIMITS.aliases ||
            !field.aliases.every(alias => boundedString(alias,128)))))
        return failure("mapping.fields", "Target fields need unique valid identifiers, labels and bounded aliases.");
      ids.add(field.id);
    }
    return success(true);
  }
  function editDistance(a: string, b: string): number {
    let previous = Array.from({length:b.length+1},(_,i)=>i);
    for(let i=1;i<=a.length;i++) {
      const current = [i];
      for(let j=1;j<=b.length;j++) current[j] = Math.min((current[j-1] ?? 0)+1,(previous[j] ?? 0)+1,
        (previous[j-1] ?? 0)+(a[i-1]===b[j-1]?0:1));
      previous = current;
    }
    return previous[b.length] ?? Math.max(a.length,b.length);
  }
  function matchHeader(header: string, field: MappingField): {score:number;reason:string} | undefined {
    const source = normalizedHeader(header);
    if (!source) return undefined;
    const label = normalizedHeader(field.label), id = normalizedHeader(field.id);
    if (source===label || source===id) return {score:100,reason:"Exact normalized field name"};
    const aliases=(field.aliases ?? []).map(normalizedHeader).filter(Boolean);
    if (aliases.includes(source)) return {score:95,reason:"Exact configured alias"};
    if(source.length<4) return undefined;
    const sourceTokens = new Set(source.split(" "));
    let best = 0;
    for(const target of [label,id,...aliases]) {
      if(target.length<4) continue;
      const targetTokens = new Set(target.split(" "));
      const overlap = [...sourceTokens].filter(token=>targetTokens.has(token)).length;
      const union = new Set([...sourceTokens,...targetTokens]).size;
      if(overlap && union) best=Math.max(best,overlap/union);
    }
    if(best>=0.5) return {score:Math.round(65+20*best),reason:"Overlapping name tokens; confirm meaning"};
    if(label.length>=4 && label.length<=32 && source.length<=32 && Math.abs(source.length-label.length)<=2) {
      const distance=editDistance(source,label);
      if(distance<=2 && 1-distance/Math.max(source.length,label.length)>=0.75)
        return {score:Math.round(70+15*(1-distance/Math.max(source.length,label.length))),reason:"Similar spelling; confirm meaning"};
    }
    return undefined;
  }
  export function suggestMappings(layout: HeaderLayout, fields: readonly MappingField[]): Result<readonly FieldSuggestions[]> {
    const validated=validateFields(fields);
    if(validated.status!=="ok") return validated;
    const suggestions=fields.map(field=>{
      const candidates: MappingSuggestion[]=[];
      for(const column of layout.columns) {
        const match=matchHeader(column.header,field);
        if(match) candidates.push({sourceColumnId:column.id,...match});
      }
      candidates.sort((a,b)=>b.score-a.score || Number(a.sourceColumnId.slice(7))-Number(b.sourceColumnId.slice(7)));
      const first=candidates[0], second=candidates[1];
      return {fieldId:field.id,candidates:candidates.slice(0,5),ambiguous:!!first && !!second && first.score-second.score<5};
    });
    return success(suggestions);
  }

  /** Validates and copies only supported profile fields. Imported JSON is not trusted. */
  export function validateImportProfile(input: unknown): Result<ImportProfile> {
    if (!record(input)) return failure("mapping.profile", "Expected an import profile object.");
    const {schemaVersion,format,sheet,delimiter,excelDateSystem,headerRow,headerSignature,mappings,excludedRows,transformations}=input;
    if(schemaVersion!==1 || !choice(format,formats) || !boundedString(sheet,512) || !sheet ||
       typeof headerRow!=="number" || !Number.isInteger(headerRow) || headerRow<0 || headerRow>IMPORT_LIMITS.rows ||
       !Array.isArray(headerSignature) || headerSignature.length<1 || headerSignature.length>IMPORT_LIMITS.columns ||
       !headerSignature.every(value=>boundedString(value,MAPPING_LIMITS.headerChars)) ||
       !Array.isArray(mappings) || mappings.length<1 || mappings.length>MAPPING_LIMITS.fields ||
       !Array.isArray(excludedRows) || excludedRows.length!==0 || !Array.isArray(transformations) || transformations.length!==0 ||
       (delimiter!==undefined && !choice(delimiter,delimiters)) || (excelDateSystem!==undefined && !choice(excelDateSystem,dateSystems)) ||
       ((format==="csv" || format==="tsv") !== (delimiter!==undefined)) ||
       ((format==="xlsx") !== (excelDateSystem!==undefined)))
      return failure("mapping.profile", "Unsupported or malformed profile. Row exclusions and workflows are not supported in this version.");
    const sources=new Set<string>(), targets=new Set<string>(), clean: FieldMapping[]=[];
    for(const item of mappings as unknown[]) {
      if(!record(item)) return failure("mapping.profile_field","Invalid field mapping.");
      const {sourceColumnId,observedHeader,targetFieldId,type,unit,locale,numberFormat,numberInput,dateFormat}=item;
      if(typeof sourceColumnId!=="string" || !/^column-[1-9]\d{0,2}$/.test(sourceColumnId) ||
         !validFieldId(targetFieldId) || !choice(type,types) || !boundedString(observedHeader,MAPPING_LIMITS.headerChars) ||
         (unit!==undefined && !boundedString(unit,64)) || (locale!==undefined && !boundedString(locale,64)) ||
         sources.has(sourceColumnId) || targets.has(targetFieldId))
        return failure("mapping.profile_field","Mappings must have distinct valid source columns and target identifiers.");
      const index=Number(sourceColumnId.slice(7))-1;
      if(index<0 || index>=headerSignature.length || headerSignature[index]!==observedHeader)
        return failure("mapping.profile_field","A mapped source column does not match its saved header.");
      if(type==="number" || type==="duration") {
        if(!choice(numberFormat,numberFormats) || !choice(numberInput,numberInputs) || dateFormat!==undefined ||
           (numberInput!=="number" && (type!=="number" || unit!=="%")) ||
           (type==="duration" && (!unit || !["seconds","minutes","hours"].includes(unit))))
          return failure("mapping.number_format","Choose an explicit number convention; percent conversion requires unit %, and duration requires seconds, minutes or hours.");
      } else if(type==="date") {
        if(!choice(dateFormat,dateFormats) || numberFormat!==undefined || numberInput!==undefined ||
           (dateFormat==="excel-serial" && format!=="xlsx"))
          return failure("mapping.date_format","Choose an explicit date format; Excel serial dates require an XLSX workbook.");
      } else if(numberFormat!==undefined || numberInput!==undefined || dateFormat!==undefined)
        return failure("mapping.profile_field","Conversion settings must match the selected type.");
      sources.add(sourceColumnId); targets.add(targetFieldId);
      clean.push({sourceColumnId,observedHeader,targetFieldId,type,
        ...(typeof unit==="string" && unit?{unit}:{}),...(typeof locale==="string" && locale?{locale}:{}),
        ...(choice(numberFormat,numberFormats)?{numberFormat}:{}),...(choice(numberInput,numberInputs)?{numberInput}:{}),
        ...(choice(dateFormat,dateFormats)?{dateFormat}:{})});
    }
    return success({schemaVersion:1,format,sheet,headerRow,headerSignature:[...headerSignature] as string[],
      mappings:clean,excludedRows:[],transformations:[],
      ...(choice(delimiter,delimiters)?{delimiter}:{}),...(choice(excelDateSystem,dateSystems)?{excelDateSystem}:{})});
  }
  export function decodeImportProfile(text: string): Result<ImportProfile> {
    if(typeof text!=="string" || text.length>MAPPING_LIMITS.profileChars)
      return failure("mapping.profile_limit","The profile exceeds the supported size.");
    try { return validateImportProfile(JSON.parse(text)); }
    catch { return failure("mapping.profile_json","Invalid profile JSON."); }
  }
  export function createImportProfile(table: RawTable, headerRow: number, fields: readonly MappingField[],
    mappings: readonly FieldMapping[]): Result<ImportProfile> {
    const schema=validateFields(fields);
    if(schema.status!=="ok") return schema;
    const layout=getHeaderLayout(table,headerRow);
    if(layout.status!=="ok") return layout;
    const ids=new Set(fields.map(f=>f.id)), selected=new Set(mappings.map(m=>m.targetFieldId));
    if(mappings.some(m=>!ids.has(m.targetFieldId)) || fields.some(f=>f.required && !selected.has(f.id)))
      return failure("mapping.required","Map every required field and use only defined target fields.");
    const result=validateImportProfile({schemaVersion:1,format:table.format,sheet:table.sheet,
      headerRow,headerSignature:layout.value.signature,mappings,excludedRows:[],transformations:[],
      ...(table.delimiter!==undefined?{delimiter:table.delimiter}:{}),
      ...(table.excelDateSystem!==undefined?{excelDateSystem:table.excelDateSystem}:{})});
    if(result.status!=="ok") return result;
    if(JSON.stringify(result.value).length>MAPPING_LIMITS.profileChars) return failure("mapping.profile_limit","The profile exceeds the supported size.");
    return result;
  }
  export function checkProfileDrift(table: RawTable, input: unknown): Result<ImportProfile> {
    const profile=validateImportProfile(input);
    if(profile.status!=="ok") return profile;
    const saved=profile.value;
    if(table.format!==saved.format || table.sheet!==saved.sheet || table.delimiter!==saved.delimiter ||
       table.excelDateSystem!==saved.excelDateSystem)
      return failure("mapping.drift","File format, worksheet, delimiter or Excel date system changed. Review mappings again.");
    const layout=getHeaderLayout(table,saved.headerRow);
    if(layout.status!=="ok") return failure("mapping.drift","The saved header row is no longer available. Review mappings again.");
    if(layout.value.signature.length!==saved.headerSignature.length ||
       layout.value.signature.some((header,index)=>header!==saved.headerSignature[index]))
      return failure("mapping.drift","Column headers or their order changed. Review mappings again.");
    const notices: Notice[]=saved.headerRow===0 && !table.objectKeys
      ? [{severity:"warning",code:"mapping.headerless",message:"Headerless files are matched by position only; verify their meaning and layout."}]
      : [];
    return success(saved,notices);
  }

  function parseMappedNumber(raw: CellScalar, format: NumberFormat, input: NumberInput, excelNumeric: boolean): number | undefined {
    if(typeof raw==="boolean" || raw===null) return undefined;
    let number: number;
    if(typeof raw==="number") {
      if(input==="percent-text") return undefined;
      number=raw;
    } else {
      let text=raw.trim();
      if(input==="percent-text") {
        if(!text.endsWith("%")) return undefined;
        text=text.slice(0,-1).trim();
      }
      if(text.length>128) return undefined;
      if(excelNumeric) {
        if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return undefined;
      } else if(format==="decimal-dot") {
        if(!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return undefined;
        text=text.replace(/,/g,"");
      } else {
        if(!/^[+-]?(?:(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?|,\d+)(?:[eE][+-]?\d+)?$/.test(text)) return undefined;
        text=text.replace(/\./g,"").replace(",",".");
      }
      number=Number(text);
    }
    if(input==="fraction-as-percent") number*=100;
    return Number.isFinite(number) && (!Number.isInteger(number) || Number.isSafeInteger(number)) ? number : undefined;
  }
  function validCalendarDate(year:number,month:number,day:number): string | undefined {
    if(!Number.isInteger(year) || year<1 || year>9999 || month<1 || month>12 || day<1 || day>31) return undefined;
    const date=new Date(0); date.setUTCFullYear(year,month-1,day); date.setUTCHours(0,0,0,0);
    if(date.getUTCFullYear()!==year || date.getUTCMonth()!==month-1 || date.getUTCDate()!==day) return undefined;
    return date.toISOString().slice(0,10);
  }
  function parseMappedDate(raw: CellScalar, format: DateFormat, system?: "1900"|"1904"): string | undefined {
    if(typeof raw==="boolean" || raw===null) return undefined;
    const text=String(raw).trim();
    if(format==="excel-serial") {
      if(!system || !/^\d+(?:\.0+)?$/.test(text)) return undefined;
      const serial=Number(text);
      if(!Number.isSafeInteger(serial) || serial>2958465 || (system==="1900" && (serial===0 || serial===60))) return undefined;
      const offset=system==="1904"?Date.UTC(1904,0,1):Date.UTC(1899,11,31);
      const adjusted=system==="1900" && serial>60?serial-1:serial;
      const date=new Date(offset+adjusted*86400000);
      return validCalendarDate(date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate());
    }
    if(format==="iso") {
      const match=text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return match?validCalendarDate(Number(match[1]),Number(match[2]),Number(match[3])):undefined;
    }
    const match=text.match(/^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/);
    if(!match) return undefined;
    return validCalendarDate(Number(match[4]),Number(format==="dmy"?match[3]:match[1]),Number(format==="dmy"?match[1]:match[3]));
  }
  function normalizeCell(cell: RawCell|undefined, mapping: FieldMapping, table: RawTable): Cell {
    if(!cell) return {raw:null,value:null,status:"missing"};
    const raw=cell.raw;
    const metadata=cell.formula?{formula:{...cell.formula}}:{};
    if(cell.status!=="value") return {raw,value:null,status:cell.status,...metadata};
    if(raw===null || (typeof raw==="string" && !raw.trim() && mapping.type!=="text" && mapping.type!=="unknown"))
      return {raw,value:null,status:"missing",...metadata};
    let value: CellScalar|undefined;
    switch(mapping.type) {
      case "text": value=String(raw); break;
      case "unknown": value=raw; break;
      case "boolean": {
        const text=String(raw).trim().toLowerCase();
        if(text==="true"||text==="1") value=true; else if(text==="false"||text==="0") value=false;
        break;
      }
      case "number": case "duration":
        value=parseMappedNumber(raw,mapping.numberFormat!,mapping.numberInput!,cell.excelType==="n");
        if(mapping.type==="duration" && typeof value==="number" && value<0) value=undefined;
        break;
      case "date": value=parseMappedDate(raw,mapping.dateFormat!,table.excelDateSystem); break;
    }
    return value===undefined?{raw,value:null,status:"invalid",...metadata}:{raw,value,status:"value",...metadata};
  }
  /** Applies a previously human-confirmed, drift-checked profile. No KPI aggregation or inference. */
  export function applyImportProfile(table: RawTable, input: unknown, datasetId: string): Result<Dataset> {
    if(!boundedString(datasetId,128) || !datasetId.trim()) return failure("mapping.dataset_id","Provide a dataset identifier.");
    const checked=checkProfileDrift(table,input);
    if(checked.status!=="ok") return checked;
    const profile=checked.value;
    const sourceRows=table.rows.filter(row=>row.sourceRow>profile.headerRow);
    if(sourceRows.length*profile.mappings.length>IMPORT_LIMITS.cells)
      return failure("mapping.cell_limit","The normalized table would exceed the supported cell limit.");
    const columns: Column[]=profile.mappings.map(m=>({id:m.targetFieldId,header:m.observedHeader,
      sourceIndex:Number(m.sourceColumnId.slice(7)),type:m.type,...(m.unit?{unit:m.unit}:{}),...(m.locale?{locale:m.locale}:{})}));
    const invalid=new Map<string,number>(), rows: Row[]=[];
    for(const row of sourceRows) {
      const source=new Map(row.cells.map(cell=>[cell.sourceColumn,cell]));
      const cells: Record<string,Cell>=Object.create(null) as Record<string,Cell>;
      for(const m of profile.mappings) {
        const cell=normalizeCell(source.get(Number(m.sourceColumnId.slice(7))),m,table);
        cells[m.targetFieldId]=cell;
        if(cell.status==="invalid") invalid.set(m.targetFieldId,(invalid.get(m.targetFieldId)??0)+1);
      }
      rows.push({sourceRow:row.sourceRow,cells});
    }
    const notices: Notice[]=[...checked.diagnostics];
    for(const [columnId,count] of invalid) notices.push({severity:"warning",code:"mapping.invalid_value",
      message:count+" value(s) could not be converted in "+columnId+". Original values retained.",location:{datasetId,columnId}});
    if(!rows.length) notices.push({severity:"warning",code:"mapping.no_data",message:"No data rows follow the selected header."});
    return success({id:datasetId,sourceLabel:table.sourceLabel,sheet:table.sheet,columns,rows,
      provenance:["Confirmed import profile; source row positions retained."]},notices);
  }
}
