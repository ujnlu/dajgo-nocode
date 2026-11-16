import { escapeXmlText as escape } from './xml-text.ts';

// 数字列的一个格子。解析不了就退回它在页面上的写法。
//
// `xlsxNumericValue` 抛错是对的:一个数字格子里不该写进 `NaN`。错的是让那一次抛错穿过
// 整份导出 —— 实测一份号码生成产品的批次列表,一列 `autonumber`(值是 `GEN-0001`)让
// 「导出 Excel」按钮画着、点得动、一次也没成功过,页面只回一句「无法导出 Excel，请重试。」,
// 控制台干净,CSV 那条路同样的数据却是好的(它整列走 `formatFieldValue`)。
// 一个格子不该带走一整个功能。
export function xlsxNumericCell(value: unknown, fallback: string): number | string {
  try {
    return xlsxNumericValue(value);
  } catch {
    return fallback;
  }
}

export function xlsxNumericValue(value: unknown): number | '' {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return '';
  // Match repository validation: commas and whitespace are grouping characters.
  const normalized = typeof value === 'string' ? value.replace(/[,\s]/gu, '') : value;
  if (normalized === '' || !['number', 'string'].includes(typeof normalized)) {
    throw new Error('Spreadsheet numeric fields must contain a number');
  }
  const number = Number(normalized);
  if (!Number.isFinite(number)) throw new Error('Spreadsheet numbers must be finite');
  return number;
}

export function xlsxCellValue(value: unknown): string | number | boolean {
  if (value == null) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Spreadsheet numbers must be finite');
    return value;
  }
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  throw new Error('Spreadsheet cells must be scalar values');
}

/** A minimal OOXML workbook with typed cells and no executable formulas. */
const encoder=new TextEncoder();
function crc32(bytes:Uint8Array){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;}
function zip(entries:Record<string,string>):Uint8Array{
 const files:Uint8Array[]=[];const central:Uint8Array[]=[];let offset=0;
 for(const [name,text] of Object.entries(entries)){
  const filename=encoder.encode(name),data=encoder.encode(text),checksum=crc32(data);const header=new Uint8Array(30+filename.length);const view=new DataView(header.buffer);
  view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,0x0800,true);view.setUint16(12,33,true);view.setUint32(14,checksum,true);view.setUint32(18,data.length,true);view.setUint32(22,data.length,true);view.setUint16(26,filename.length,true);header.set(filename,30);files.push(header,data);
  const directory=new Uint8Array(46+filename.length),dv=new DataView(directory.buffer);dv.setUint32(0,0x02014b50,true);dv.setUint16(4,20,true);dv.setUint16(6,20,true);dv.setUint16(8,0x0800,true);dv.setUint16(14,33,true);dv.setUint32(16,checksum,true);dv.setUint32(20,data.length,true);dv.setUint32(24,data.length,true);dv.setUint16(28,filename.length,true);dv.setUint32(42,offset,true);directory.set(filename,46);central.push(directory);offset+=header.length+data.length;
 }
 const size=central.reduce((n,c)=>n+c.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,central.length,true);ev.setUint16(10,central.length,true);ev.setUint32(12,size,true);ev.setUint32(16,offset,true);
 const result=new Uint8Array(offset+size+22);let cursor=0;for(const chunk of [...files,...central,end]){result.set(chunk,cursor);cursor+=chunk.length;}return result;
}
function column(index:number){let result='';for(let n=index+1;n;n=Math.floor((n-1)/26))result=String.fromCharCode(65+(n-1)%26)+result;return result;}
export function buildXlsx(headers:readonly string[],rows:readonly (readonly unknown[])[]):Uint8Array{
 if(headers.length>16384||rows.length>1048575)throw new Error('Worksheet limit exceeded');
 const data=[headers,...rows].map(row=>row.map(xlsxCellValue));const sheet=data.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((value,c)=>{const ref=column(c)+(r+1);return typeof value==='number'?'<c r="'+ref+'"><v>'+value+'</v></c>':typeof value==='boolean'?'<c r="'+ref+'" t="b"><v>'+(value?1:0)+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+escape(value)+'</t></is></c>';}).join('')+'</row>').join('');
 return zip({
  '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':'<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Export" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':'<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+sheet+'</sheetData></worksheet>',
 });
}
export function downloadXlsx(filename:string,headers:readonly string[],rows:readonly (readonly unknown[])[]){
  downloadXlsxBytes(filename, buildXlsx(headers, rows));
}

export function downloadXlsxBytes(filename: string, bytes: Uint8Array): void {
  const data = new Uint8Array(bytes.length);
  data.set(bytes);
  const url = URL.createObjectURL(new Blob([data.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  let anchor: HTMLAnchorElement | undefined;
  try {
    anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename.replace(/[\\/:*?"<>|]/g, '-').replace(/\.xlsx$/i, '') + '.xlsx';
    anchor.style.display = 'none';
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor?.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
