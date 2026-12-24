// Conservative YAML subset for OpenAPI configurations. No tags/anchors/aliases/network.
// Unsupported YAML features are rejected rather than silently interpreted.
export function parseOpenApiYaml(source){
 if(typeof source!=='string'||Buffer.byteLength(source,'utf8')>512_000)throw Error('YAML vượt quá 500 KB.');
 const raw=source.replace(/\r\n?/g,'\n').split('\n');
 const rows=[];
 for(let index=0;index<raw.length;index++){
  const line=raw[index];
  if(/\t/.test(line.match(/^\s*/)?.[0]??''))throw Error('YAML không hỗ trợ thụt đầu dòng bằng tab.');
  let quote=null;let clipped='';
  for(let j=0;j<line.length;j++){
   const c=line[j];
   if(quote){clipped+=c;if(c===quote&&line[j-1]!=='\\'){if(line[j+1]===quote&&quote==="'"){clipped+=line[++j];}else quote=null;}continue;}
   if(c==='"'||c==="'"){quote=c;clipped+=c;continue;}
   if(c==='#'&&(j===0||/\s/.test(line[j-1])))break;
   clipped+=c;
  }
  if(!clipped.trim()||/^\s*(---|\.\.\.)\s*$/.test(clipped))continue;
  if(/[&*!][A-Za-z_]/.test(clipped.trim().slice(0,5)))throw Error('Không hỗ trợ YAML tags, anchors hoặc aliases.');
  rows.push({indent:(clipped.match(/^ */)?.[0]??'').length,text:clipped.trimEnd().trimStart(),line:index+1});
 }
 function sep(t){let q=null;for(let j=0;j<t.length;j++){let c=t[j];if(q){if(c===q&&t[j-1]!=='\\')q=null;}else if(c==='"'||c==="'")q=c;else if(c===':'&&(!t[j+1]||/\s/.test(t[j+1])))return j;}return-1;}
 function scalar(s){s=s.trim();if(!s)return '';
  if(s.startsWith('"')){try{return JSON.parse(s)}catch{throw Error('Chuỗi YAML dấu kép không hợp lệ.')}}
  if(s.startsWith("'")){if(!s.endsWith("'"))throw Error('Chuỗi YAML dấu đơn không hợp lệ.');return s.slice(1,-1).replace(/''/g,"'");}
  if(s==='null'||s==='~')return null;
  if(s==='true')return true;if(s==='false')return false;
  if(/^-?(0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s))return Number(s);
  if(s.startsWith('[')||s.startsWith('{')){try{return JSON.parse(s)}catch{throw Error('Inline YAML phải dùng cú pháp JSON hợp lệ.')}}
  if(s.startsWith('!')||s.startsWith('*')||s.startsWith('&'))throw Error('Không hỗ trợ YAML tag/alias.');
  return s;
 }
 let cursor=0;
 function parseBlock(level,depth=0){
  if(depth>40)throw Error('YAML quá sâu.');
  if(cursor>=rows.length)return {};
  const isList=rows[cursor].text.startsWith('- ');
  const result=isList?[]:Object.create(null);
  while(cursor<rows.length){
   const row=rows[cursor];if(row.indent<level)break;
   if(row.indent!==level)throw Error(`YAML thụt dòng không hợp lệ tại dòng ${row.line}.`);
   if(isList){
    if(!row.text.startsWith('- '))throw Error(`YAML danh sách không hợp lệ tại dòng ${row.line}.`);
    const tail=row.text.slice(2).trim();cursor++;
    if(!tail){result.push(cursor<rows.length&&rows[cursor].indent>level?parseBlock(rows[cursor].indent,depth+1):null);continue;}
    const colon=sep(tail);
    if(colon>0){
     const key=scalar(tail.slice(0,colon));if(typeof key!=='string'||['__proto__','constructor','prototype'].includes(key))throw Error('YAML key không hợp lệ.');
     const item=Object.create(null);const rest=tail.slice(colon+1).trim();
     item[key]=rest?scalar(rest):cursor<rows.length&&rows[cursor].indent>level+1?parseBlock(rows[cursor].indent,depth+1):null;
     if(cursor<rows.length&&rows[cursor].indent>level){
      const child=parseBlock(rows[cursor].indent,depth+1);
      if(child&&typeof child==='object'&&!Array.isArray(child))Object.assign(item,child);
      else throw Error('YAML list object không hợp lệ.');
     }
     result.push(item);
    }else result.push(scalar(tail));
   }else{
    const colon=sep(row.text);if(colon<1)throw Error(`YAML mapping không hợp lệ tại dòng ${row.line}.`);
    const key=scalar(row.text.slice(0,colon));if(typeof key!=='string'||!key||key.length>300||['__proto__','constructor','prototype'].includes(key))throw Error('YAML key không hợp lệ.');
    if(Object.hasOwn(result,key))throw Error('YAML không cho phép trùng key: '+key);
    const tail=row.text.slice(colon+1).trim();cursor++;
    if(tail==='|'||tail==='>'){
     const text=[];while(cursor<rows.length&&rows[cursor].indent>level)text.push(rows[cursor++].text);
     result[key]=tail==='|'?text.join('\n'):text.join(' ');
    }else if(!tail)result[key]=cursor<rows.length&&rows[cursor].indent>level?parseBlock(rows[cursor].indent,depth+1):null;
    else result[key]=scalar(tail);
   }
  }
  return result;
 }
 if(!rows.length)throw Error('YAML trống.');
 if(rows[0].indent!==0)throw Error('YAML phải bắt đầu ở cấp gốc.');
 const result=parseBlock(0);
 if(cursor!==rows.length)throw Error('Có đoạn YAML không thể phân tích.');
 return result;
}
export function readOpenApiDocument(input,format='auto'){
 if(typeof input!=='string'||Buffer.byteLength(input,'utf8')>512_000)throw Error('Tài liệu phải là chuỗi tối đa 500 KB.');
 if(format==='json'||format==='auto'&&/^[\s\ufeff]*[\[{]/.test(input))return JSON.parse(input);
 if(format==='yaml'||format==='auto')return parseOpenApiYaml(input);
 throw Error('Định dạng không hỗ trợ.');
}
