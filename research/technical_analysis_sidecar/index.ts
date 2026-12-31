import {handler} from './sidecar.ts';
Deno.serve((req:Request)=>handler(req,Deno.env.get('FWIOS_TA_PROBE_TOKEN')));
