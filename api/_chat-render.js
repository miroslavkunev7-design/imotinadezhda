"use strict";
const wine="711632", gold="CB9E57", ink="322630", paper="FFF9F1";
function requireValid(value){ if(!value) throw Error("invalid_content"); }
function label(value,n=250){
  requireValid(typeof value==="string" && value.trim() && value.length<=n && !/[\u0000-\u0008\u000b-\u001f]/.test(value));
  return value.trim();
}
// Evaluate only simple scalar formulas, never arbitrary expressions from the model.
// Cache the value as well, so previews and non-calculating readers see the same sum.
function scalar(rows,value) {
  const match=/^=([A-Z])([1-9]\d{0,3})([*\/+-])(-?\d+(?:\.\d+)?)(%?)$/.exec(value.replace(/[\s$]/g,"").toUpperCase().replace(",","."));
  requireValid(match);
  const a=rows[Number(match[2])-1]?.[match[1].charCodeAt(0)-65];
  requireValid(typeof a==="number");
  const b=Number(match[4])/(match[5]?100:1);
  const result=({"*":a*b,"/":a/b,"+":a+b,"-":a-b})[match[3]];
  requireValid(Number.isFinite(result));
  return {formula:match.slice(1).join(""),result:parseFloat(result.toPrecision(14))};
}
function normalized(raw,ext){
  const title=label(raw.title||"Документ",120);
  if(ext==="csv"||ext==="xlsx"){
    requireValid(Array.isArray(raw.rows)&&raw.rows.length>=2&&raw.rows.length<=500);
    const rows=raw.rows.map((r,y)=>{
      requireValid(Array.isArray(r)&&r.length>0&&r.length<=26&&r.length===raw.rows[0].length);
      return r.map(v=>{
        if(v===""||v===null)return "";
        if(typeof v==="number"&&Number.isFinite(v))return v;
        const text=label(v,1000);
        return y&&/^-?(?:0|[1-9]\d{0,13})(?:[.,]\d{1,8})?$/.test(text)?Number(text.replace(",",".")):text;
      });
    });
    for(const row of rows)for(const v of row)if(typeof v==="string"&&v.startsWith("="))scalar(rows,v);
    return {title,rows};
  }
  const ppt=ext==="pptx";
  requireValid(Array.isArray(raw.sections)&&raw.sections.length&&raw.sections.length<=(ppt?24:60));
  const sections=raw.sections.map(s=>{
    requireValid(Array.isArray(s.lines)&&s.lines.length&&s.lines.length<=(ppt?8:150));
    const lines=s.lines.map(l=>label(l,ppt?160:4500));
    if(ppt)requireValid(lines.reduce((acc,l)=>acc+l.split("\n").reduce((k,v)=>k+Math.ceil(v.length/55),0),0)<=10);
    return {title:s.title?label(s.title,ppt?72:200):"",lines};
  });
  return {title,sections};
}
function csvCell(rows,v){
  if(typeof v==="number")return String(v);
  if(v.startsWith("="))return String(scalar(rows,v).result);
  return '"'+(/^[\s]*[=+@-]/.test(v)?"'":"")+v.replace(/"/g,'""')+'"';
}
async function spreadsheet({rows,title}) {
  const Excel=require("exceljs");
  const book=new Excel.Workbook();
  book.title=title;book.calcProperties.fullCalcOnLoad=true;
  const sheet=book.addWorksheet("Данни",{views:[{state:"frozen",ySplit:1}],pageSetup:{orientation:"landscape",paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0}});
  rows.forEach((r,y)=>{
    const row=sheet.addRow(r.map(v=>typeof v==="string"&&v.startsWith("=")?scalar(rows,v):v));
    row.height=y?24:30;
    row.eachCell(cell=>{
      cell.font={name:"Calibri",size:12,bold:!y,color:{argb:"FF"+(y?ink:"FFFFFF")}};
      cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF"+(y?(y%2?paper:"FFFFFF"):wine)}};
      cell.alignment={horizontal:"center",vertical:"middle",wrapText:true};
      if(cell.formula)cell.numFmt="#,##0.00";
    });
  });
  sheet.columns.forEach((col,x)=>{col.width=Math.min(60,Math.max(16,...rows.map(r=>String(r[x]).length+6)));});
  sheet.eachRow((row,idx)=>{row.height=Math.max(row.height,...rows[idx-1].map((v,x)=>20*Math.ceil(String(v).length/(sheet.columns[x].width-3))));});
  return Buffer.from(await book.xlsx.writeBuffer());
}
async function word({title,sections}){
  const {Document,Packer,Paragraph,TextRun}=require("docx");
  function para(text,size,bold,color,space){
    return new Paragraph({spacing:{before:space,after:130,line:330},keepNext:bold,children:text.split("\n").map((t,i)=>new TextRun({text:t,font:"Calibri",size,bold,color,break:i?1:0}))});
  }
  const children=[para(title,44,true,wine,100)];
  for(const s of sections){
    if(s.title&&s.title!==title)children.push(para(s.title,30,true,wine,220));
    for(const line of s.lines)children.push(para(line,25,false,ink,70));
  }
  return Packer.toBuffer(new Document({title,creator:"Имоти Надежда",sections:[{children}]}));
}
async function slides({title,sections}){
  const Pptx=require("pptxgenjs");
  const p=new Pptx();p.layout="LAYOUT_WIDE";p.title=title;p.author="Имоти Надежда";
  sections.forEach((s,i)=>{
    const slide=p.addSlide();
    slide.background={color:paper};
    const text=(str,x,y,w,h,size,color,bold=false)=>slide.addText(str,{x,y,w,h,fontFace:"Calibri",fontSize:size,bold,color,margin:0,fit:"shrink",valign:"middle",lang:"bg-BG"});
    slide.addShape(p.ShapeType.rect,{x:0,y:0,w:.19,h:7.5,line:{transparency:100},fill:{color:wine}});
    text(s.title&&s.title!==title?title:"Имоти Надежда",.85,.49,10.6,.44,16,wine,true);
    text((i+1)+" / "+sections.length,11.65,.49,1.2,.44,16,wine,true);
    text(s.title||title,.85,1.15,11.6,1.35,36,wine,true);
    slide.addShape(p.ShapeType.line,{x:.85,y:2.7,w:11.5,h:0,line:{color:gold,width:2}});
    text(s.lines.join("\n"),.85,3,11.5,3.8,s.lines.length>5?20:26,ink);
  });
  return Buffer.from(await p.write({outputType:"nodebuffer",compression:true}));
}
async function render(doc,ext){
  if(ext==="xlsx")return spreadsheet(doc);
  if(ext==="csv")return Buffer.from("\ufeff"+doc.rows.map(r=>r.map(v=>csvCell(doc.rows,v)).join(",")).join("\r\n")+"\r\n");
  if(ext==="docx")return word(doc);
  if(ext==="pptx")return slides(doc);
  const {title,sections}=doc;
  if(ext==="pdf"){
    const blocks=[{h1:title},{hr:true}];
    for(const s of sections){
      if(s.title&&s.title!==title)blocks.push({h2:s.title});
      blocks.push(...s.lines.map(p=>({p})));
    }
    return Buffer.from(await require("./_ted-skills").textPdf(blocks,{footer:"Имоти Надежда"}));
  }
  requireValid(ext==="md"||ext==="txt");
  const md=ext==="md",out=[(md?"# ":"")+title];
  for(const s of sections){
    out.push("");
    if(s.title&&s.title!==title)out.push((md?"## ":"")+s.title,"");
    out.push(...s.lines.map(l=>(md?"- ":"")+l));
  }
  return Buffer.from(out.join("\n")+"\n");
}
module.exports={normalized,render,scalar};
