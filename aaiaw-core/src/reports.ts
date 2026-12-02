/** Presentation-neutral report models; never recalculate or silently average metrics. */
namespace AAIAWCore {
  export interface ReportTable {readonly name:string;readonly headers:readonly string[];readonly rows:readonly (readonly CellScalar[])[]}
  export interface ChartPoint {readonly label:string;readonly value:number|null}
  export interface MetricChart {readonly title:string;readonly unit:string;readonly target:number|null;readonly points:readonly ChartPoint[];readonly totalGroups:number}
  export function metricChart(analysis:AnalysisResult,definition:MetricDefinition,limit=20):Result<MetricChart>{
    if(!Number.isInteger(limit)||limit<1||limit>50)return failure("report.chart_limit","Choose between 1 and 50 chart groups.");
    const points:ChartPoint[]=[];
    for(const g of analysis.groups.slice(0,limit)){
      const metric=g.metrics.find(m=>m.metricId===definition.id);
      if(!metric)return failure("report.metric","Metric is missing from the analysis result.");
      points.push({label:g.labels.length?g.labels.map(String).join(" / "):"All rows",value:metric.value});
    }
    return success({title:definition.name,unit:definition.unit,target:definition.target??null,points,totalGroups:analysis.groups.length});
  }
  export function analysisReport(analysis:AnalysisResult,definitions:readonly MetricDefinition[]):Result<ReportTable>{
    const rows:CellScalar[][]=[];
    if(!definitions.length||definitions.length>ANALYTICS_LIMITS.metrics||analysis.groups.length>ANALYTICS_LIMITS.groups)
      return failure("report.limit","Analysis exceeds report limits.");
    for(const g of analysis.groups)for(const d of definitions){
      const m=g.metrics.find(x=>x.metricId===d.id);
      if(!m)return failure("report.metric","Metric is missing from the analysis result.");
      rows.push([g.key,g.labels.length?g.labels.map(String).join(" / "):"All rows",d.id,d.name,d.unit,m.value,m.status,d.target??null,
        m.targetMet,m.inputRows,m.includedRows,m.excludedRows,m.missingRows,m.zeroRows,m.numerator??null,m.denominator??null]);
    }
    return success({name:"Metrics",headers:["Group key","Group","Metric ID","Metric","Unit","Value","Status","Target","Target met","Input rows","Included","Excluded","Missing","Zero denominator","Numerator","Denominator"],rows});
  }
  export function datasetReport(dataset:Dataset,options:CsvOptions={}):Result<ReportTable>{
    const checked=checkDataset(dataset);if(checked.status!=="ok")return checked;
    const headers:string[]=options.includeSourceRow?["Source row"]:[];
    for(const c of dataset.columns){headers.push(c.id);if(options.includeStatus)headers.push(c.id+" [status]");}
    if(headers.length>201||dataset.rows.length>24999||headers.length*dataset.rows.length>500000)
      return failure("report.limit","Export exceeds 201 columns, 24,999 data rows or 500,000 cells. Select fewer fields or rows.");
    const rows=dataset.rows.map(row=>{
      const values:CellScalar[]=options.includeSourceRow?[row.sourceRow]:[];
      for(const c of dataset.columns){const cell=row.cells[c.id]!;values.push(cell.status==="value"?cell.value:null);if(options.includeStatus)values.push(cell.status);}
      return values;
    });
    return success({name:"Data",headers,rows});
  }
}
