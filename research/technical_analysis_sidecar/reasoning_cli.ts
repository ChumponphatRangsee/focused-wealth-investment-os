// Run manually from the TA folder: deno run reasoning_cli.ts < response.json
// Stdin only; no filesystem, network or environment permissions and no automatic LLM invocation.
import {createAnalystHandoff} from './reasoning_layer.ts';
const maxBytes=1_000_000;
async function readInput(){
 let size=0;const decoder=new TextDecoder('utf-8',{fatal:true});let input='';
 for await(const chunk of Deno.stdin.readable){
   size+=chunk.byteLength;if(size>maxBytes)throw Error('INPUT_TOO_LARGE');
   input+=decoder.decode(chunk,{stream:true});
 }
 return JSON.parse(input+decoder.decode());
}
if(import.meta.main){
 try{const result=createAnalystHandoff(await readInput());console.log(JSON.stringify(result,null,2));
   if(result.packet.status!=='EVIDENCE_READY')Deno.exitCode=2;
 }catch{console.error('INVALID_OR_OVERSIZED_JSON_INPUT');Deno.exitCode=2;}
}
