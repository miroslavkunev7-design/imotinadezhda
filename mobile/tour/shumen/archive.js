// All geometry archives share a gzip envelope. On phones let the browser
// decode it without blocking user input. Keep support for older engines and pre-decompressed responses.
import {gunzipSync} from 'fflate';

export async function unpack(data){
  const view=new Uint8Array(data);
  if(view[0]!==31||view[1]!==139)return view;
  if(typeof DecompressionStream!=='function')return gunzipSync(view);
  const source=new ReadableStream({
    start(controller){controller.enqueue(view);controller.close()}
  });
  const output=source.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(output).arrayBuffer());
}
