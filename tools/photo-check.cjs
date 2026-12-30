"use strict";
const privacy=require("../api/_photo-privacy");
const {rest,rows,pics,exclusive}=require("./photo-inventory.cjs");
function pathURL(p){
  if(!/^properties\/[-\w.]+\/photos\/[-\w.]+$/.test(p)||p.split("/").some(part=>/^\.+$/.test(part)))throw Error("path");
  return "/storage/v1/object/nd-files/"+p;
}
async function source(p){
  const res=await rest(pathURL(p));
  if(+res.headers.get("content-length")>16000000)throw Error("size");
  return Buffer.from(await res.arrayBuffer());
}
module.exports={source,pathURL};
