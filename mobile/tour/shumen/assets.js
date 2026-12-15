// The build assigns each resource its own content digest. Re-rendering a
// single panorama must not evict the other views or the whole 3D building.
const digests=typeof WALK_ASSETS==='undefined'?{}:WALK_ASSETS;
export const asset=name=>name+'?v='+(digests[name]||'1');


// A dropped connection or a truncated cached response should not turn a
// continuous visit into a sequence of panoramas. Retry only the failed file,
// bypassing the first cache entry, and do not retry an abandoned visit.
export async function readAsset(path,read,active=()=>true){
  try{return await read(path)}
  catch(error){
    if(!active()||error?.name==='AbortError'||globalThis.navigator?.onLine===false)throw error;
    return read(path+(path.includes('?')?'&':'?')+'retry=1');
  }
}
async function bytes(file,signal,cache,priority){
  const response=await fetch(file,{signal,cache,priority});
  if(!response.ok)throw Error('3D '+file+' '+response.status);
  return response.arrayBuffer();
}

// Share the actual request with the decoder. WebKit can otherwise download
// an as=fetch preload twice. One controller owns one opening of the viewer.
const opening=new WeakMap();
export function startModels(names,signal){
  if(!('WebGL2RenderingContext' in window)||typeof WebAssembly==='undefined'||navigator.connection?.saveData)return;
  const pending=new Map();
  opening.set(signal,pending);
  for(const name of names){
    const path=asset('models/'+name+'.bin');
    const request=bytes(path,signal,'force-cache','low');
    // The engine may still be loading when a file fails. Leave rejection
    // handling and the single retry to readAsset when it takes the request.
    request.catch(()=>{});
    pending.set(path,request);
  }
}
export async function buffer(path,signal,decode=data=>data){
  const pending=opening.get(signal);
  const first=pending?.get(path);
  pending?.delete(path);
  return readAsset(path,async file=>{
    const data=file===path&&first?await first:
      await bytes(file,signal,file===path?'force-cache':'reload');
    return decode(data);
  },()=>!signal?.aborted);
}
