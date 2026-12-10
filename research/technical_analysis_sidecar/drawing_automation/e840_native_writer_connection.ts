// E8.40 production native connection constructor; never invoked by E820.
// This code is not an Edge entrypoint. No secret values emitted.
import postgres from 'npm:postgres@3.4.3';
import {createNativeJournalTransport} from './e840_native_journal_transport.mjs';

export async function openNativeJournal(provenance:{agentId:string,engineSha:string,analysisId:string}){
 const dsn=Deno.env.get('FWIOS_E840_NATIVE_WRITER_DSN');
 if(!dsn)throw new Error('NATIVE_WRITER_DSN_UNPROVISIONED');
 let url:URL;
 try{url=new URL(dsn)}catch{throw new Error('NATIVE_WRITER_DSN_INVALID')}
 // Only the direct DB endpoint of this exact project; no caller host or role,
 // no arbitrary connection options or password logging.
 if(!['postgres:','postgresql:'].includes(url.protocol)||
    url.hostname!=='db.ysjbmeukwbfnxnwqchuq.supabase.co'||url.port!=='5432'||
    url.username!=='fwios_chart_writer'||url.pathname!=='/postgres'||
    !url.password||url.search||url.hash)
   throw new Error('NATIVE_WRITER_DSN_SCOPE_INVALID');
 const sql=postgres(dsn,{max:1,prepare:false,connect_timeout:5,idle_timeout:10,
   ssl:{rejectUnauthorized:true}});
 try{
   const identity=await sql.unsafe("select current_user::text as role,session_user::text as login,current_database() as db,(select ssl from pg_stat_ssl where pid=pg_backend_pid()) as tls,has_function_privilege(current_user,'fwios_chart_internal.e839_transition(text,text,text,bigint,bigint)','EXECUTE') as can_dispatch,has_function_privilege(current_user,'fwios_chart_internal.e841_commit_observed_receipt(text,bigint,text)','EXECUTE') as can_commit");
   if(identity.length!==1||identity[0].role!=='fwios_chart_writer'||identity[0].login!=='fwios_chart_writer'||identity[0].db!=='postgres'||identity[0].tls!==true||identity[0].can_dispatch!==true||identity[0].can_commit!==false)throw Error('NATIVE_WRITER_IDENTITY_OR_PRIVILEGE_MISMATCH');
   const journal=createNativeJournalTransport({sql,...provenance});
   const status=await journal.readStatus({scope:'Bff6ymmQ'});
   if(status.status!=='CLEAR'||status.lease_state!=='IDLE'||status.unresolved_count!==0)
     throw new Error('JOURNAL_NOT_CLEAR');
   return {journal,close:()=>sql.end({timeout:5})};
 }catch{
   await sql.end({timeout:5}).catch(()=>{});
   throw new Error('NATIVE_WRITER_PREFLIGHT_FAILED');
 }
}
