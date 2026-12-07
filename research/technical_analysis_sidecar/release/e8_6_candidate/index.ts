import {handler} from './sidecar.ts';
import {runIntegrityDiagnostic} from './integrity_diagnostic.ts';
Deno.serve((req:Request)=>handler(req,Deno.env.get('FWIOS_TA_PROBE_TOKEN'),undefined,undefined,undefined,runIntegrityDiagnostic,true,false));
