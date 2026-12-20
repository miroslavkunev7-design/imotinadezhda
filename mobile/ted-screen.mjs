// Access stays on the current authenticated POST. No tracking URL or replay.
export async function readScreen(response,update,active) {
  if(!response.headers.get('content-type')?.toLowerCase().startsWith('application/x-ndjson'))return response.json();
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let buffer='';
  try {
    while(active()){
      const {done,value}=await reader.read();
      if(done||!active())break;
      buffer+=decoder.decode(value,{stream:true});
      if(buffer.length>3000000)throw Error('Размерът на кадъра надхвърля лимита.');
      let end;
      while((end=buffer.indexOf('\n'))!==-1){
        const raw=buffer.slice(0,end);buffer=buffer.slice(end+1);
        if(!raw)continue;
        const line=JSON.parse(raw);
        if(!active())break;
        if(line.result)return line.result;
        if(typeof line.phase==='string'){
          const {phase,frame,pointer,address,control}=line;
          update({phase,frame,pointer,address,control});
        }
      }
    }
    throw Error('Връзката с екрана е прекъсната.');
  }finally{await reader.cancel().catch(()=>{});}
}
