// A single R8 texture serves all three furnished floors. Compressed with
// the same code as the geometry, so there is no additional image decoder.
const {readFileSync,writeFileSync}=require('node:fs');
const {join,resolve}=require('node:path');
const {gzipSync}=require('node:zlib');
const {execFileSync}=require('node:child_process');
const input=resolve(process.argv[2]);
const output=resolve(__dirname,'../../../mobile/tour/shumen/models/footprints.bin');
const temporary=join(input,'contact-floor.u8');
const size=1536;
if(!process.argv.includes('--pack')){
  execFileSync(join(process.env.TOUR_WORK,'web','contact'),
    ['furniture',input,temporary,'1'],{stdio:'inherit'});
}
const raw=readFileSync(temporary);
if(raw.length!==size*size)throw new Error('Missing floor contact data');
const texels=Buffer.alloc(raw.length);
for(let y=1;y<size-1;y++)for(let x=1;x<size-1;x++){
  const i=y*size+x;
  // Suppress noise in the outer penumbra while preserving tight contacts.
  const neighbours=(raw[i-1]+raw[i+1]+raw[i-size]+raw[i+size])*.25;
  const smooth=neighbours+(raw[i]-neighbours)*Math.min(1,.25+Math.abs(raw[i]-neighbours)/21);
  texels[i]=Math.min(255,5*Math.round(smooth/5));
}
const data=gzipSync(texels,{level:9});
writeFileSync(output,data);
console.log('Furnished floor contact',data.length,'bytes');
