// MCP V2: authenticated observations and local confinement, not provider scope attestation.
import {createCloudChartReadOnly} from './cloud_chart_reader.mjs';
export const MCP_V2_PROFILE='SIMPLIFIED_MVP_MCP_V2';
export const MCP_V2_POLICY='FWIOS_MCP_BTC_ADD_ONLY_V2';
export const MCP_V2_PEER='agent:e8b104a7-94d0-4370-9d2a-34e9da14b960';
export const MCP_V2_WORKSPACE='Bff6ymmQ';
export const MCP_V2_TOOLS=Object.freeze(['chart_status','chart_show','chart_drawing_list','chart_drawing_add']);
const pinPattern=/^[a-f0-9]{64}$/;
const idPattern=/^fwios-sha256:[a-f0-9]{64}$/;
export const isMcpV2=r=>r?.release_profile===MCP_V2_PROFILE;
export function authReleaseAllowed(r){
 if(!isMcpV2(r))return r?.provider_scope_binding_verified===true&&r?.cloud_agent_identity_verified===true&&r?.trade_scope_excluded_verified===true;
 return r?.mcp_policy_id===MCP_V2_POLICY&&r?.expected_agent_id===MCP_V2_PEER&&
  r?.runtime_trading_forbidden===true&&r?.provider_scope_binding_verified===false&&
  r?.trade_scope_excluded_verified===false&&r?.provider_scope_status==='NOT_VERIFIED'&&
  r?.provider_credential_id_status==='NOT_EXPOSED'&&r?.provider_expiry_status==='NOT_EXPOSED';
}
export function validMcpV2Evidence(e,now=Date.now()){
 return e?.kind===MCP_V2_POLICY&&e.agentId===MCP_V2_PEER&&e.workspaceId===MCP_V2_WORKSPACE&&
  idPattern.test(e.credentialId??'')&&e.provider_credential_id_status==='NOT_EXPOSED'&&
  e.provider_scope_status==='NOT_VERIFIED'&&e.provider_expiry_status==='NOT_EXPOSED'&&
  !Object.hasOwn(e,'scopes')&&!Object.hasOwn(e,'expiresAtMs')&&
  Array.isArray(e.tools)&&e.tools.length===MCP_V2_TOOLS.length&&
  MCP_V2_TOOLS.every(x=>e.tools.includes(x))&&
  Number.isSafeInteger(e.observedAtMs)&&e.observedAtMs<=now&&now-e.observedAtMs<=30000;
}
export function validBindingForRelease(e,r,now=Date.now()){
 if(isMcpV2(r))return authReleaseAllowed(r)&&validMcpV2Evidence(e,now);
 return typeof e?.agentId==='string'&&/^[A-Za-z0-9_.:@-]{8,128}$/.test(e.agentId)&&
  typeof e.credentialId==='string'&&/^[A-Za-z0-9_.:@-]{8,128}$/.test(e.credentialId)&&
  Array.isArray(e.scopes)&&e.scopes.includes('mcp:read')&&e.scopes.includes('mcp:chart')&&
  !e.scopes.includes('mcp:trade')&&Number.isSafeInteger(e.expiresAtMs)&&e.expiresAtMs>now+30000;
}
const sha256=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
// A trusted deployment pin is independent of the presented secret; never
// derive an expected value from the same input. This returns no raw token.
/** @param {{expectedFingerprint?:string,requestFetch?:typeof fetch}} [options] */
export function createMcpV2Resolver({expectedFingerprint,requestFetch=fetch}={}){
 if(typeof expectedFingerprint!=='string'||!pinPattern.test(expectedFingerprint))throw Error('MCP_V2_REVIEWED_PIN_UNAVAILABLE');
 return async function verifyBinding(token){
  if(typeof token!=='string'||token.length<20||token.length>8192||await sha256(token)!==expectedFingerprint)throw Error('MCP_V2_CREDENTIAL_CHANGED');
  const reader=createCloudChartReadOnly({token,requestFetch,mcpV2:true});
  const x=await reader.observeIdentity();
  const e=Object.freeze({kind:MCP_V2_POLICY,agentId:x.peerId,workspaceId:x.activeWorkspaceId,
   credentialId:'fwios-sha256:'+expectedFingerprint,observedAtMs:Date.now(),tools:MCP_V2_TOOLS,
   provider_credential_id_status:'NOT_EXPOSED',provider_scope_status:'NOT_VERIFIED',provider_expiry_status:'NOT_EXPOSED'});
  if(!validMcpV2Evidence(e))throw Error('MCP_V2_IDENTITY_UNVERIFIED');
  return e;
 };
}
