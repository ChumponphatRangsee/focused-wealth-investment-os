// FWIOS E8.10 schedule preflight ONLY. Does not register Cron, invoke network,
// mutate a chart or enable a writer. UTC 4H close + 5m schedule contract.
export const SCHEDULE_VERSION='fwios-e810-utc-closed-bar-schedule-gate-v1';
const H4=4*3600*1000,D1=24*3600*1000;
const SKEW=5*60*1000,WINDOW=15*60*1000;
const fail=reason=>Object.freeze({
 version:SCHEDULE_VERSION,status:'BLOCKED',reason,should_invoke_writer:false,
 cron_created:false,scheduler_activated:false,auto_trade:false,
 chart_annotations_allowed:false,windows:[]
});
const validIso=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&
 Number.isSafeInteger(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
export function assessUtcClosedCandleSchedule({nowMs,preview,enabled=false}={}){
 if(enabled!==true)return fail('SCHEDULER_DISABLED_BY_DEFAULT');
 if(!Number.isSafeInteger(nowMs)||nowMs<0||!preview||preview.status!=='PREVIEW_READY'||
    preview.provider!=='bybit'||preview.market!=='BYBIT_SPOT:BTCUSDT'||
    !Array.isArray(preview.frames)||preview.frames.length!==2)
   return fail('REQUIRED_VERIFIED_CLOCK_OR_SOURCE_MISSING');
 const slot=Math.floor(nowMs/H4)*H4;
 if(nowMs<slot+SKEW||nowMs>slot+WINDOW)
   return fail('OUTSIDE_BOUNDED_UTC_CLOSE_WINDOW_NO_RETRY');
 const a=preview.frames.find(f=>f.tf==='4H');
 const b=preview.frames.find(f=>f.tf==='1D');
 if(!validIso(a?.last_close)||!validIso(b?.last_close)||
    Date.parse(a.last_close)!==slot||
    Date.parse(b.last_close)!==Math.floor(slot/D1)*D1||
    ![a,b].every(f=>f.status==='PREVIEW_READY'))
   return fail('LATEST_CLOSED_4H_OR_1D_MISSING_NO_BACKFILL');
 const name=new Date(slot).toISOString();
 return Object.freeze({version:SCHEDULE_VERSION,status:'SLOT_ELIGIBLE',reason:null,
  expected_close:name,slot_id:'BYBIT_SPOT:BTCUSDT:4H:'+name,
  includes_daily_close:slot%D1===0,
  should_invoke_writer:false,cron_created:false,scheduler_activated:false,
  auto_trade:false,chart_annotations_allowed:false,windows:['4H','1D'],
  note:'ADVISORY_ONLY_NO_LIVE_CLOUD_WRITER_AUTH'});
}
