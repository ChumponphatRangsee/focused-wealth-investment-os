// Existing E820 slug entrypoint candidate. No production registration in this PR.
// The kill switch and explicit reviewed pin are server-only config; a missing
// release config must not break the existing authenticated read-only routes.
import {serveE841MvpRunner} from './e841_mvp_edge_entrypoint.ts';
import {MCP_V2_PROFILE,MCP_V2_POLICY,MCP_V2_PEER} from './mcp_v2_evidence.mjs';
// E8.11 source deployment commit: live bundle SHA f0dd07... and 11/11 surfaced files match.
const engineSha='c078f5e51e0e470e827c6286586499829cdad35b';
// Operator-approved chart-only MCP V2 release. Reviewed CI 9/9 and 41/41 tests;
// actual native login receipt 12235, cloud pin enrollment 12245, SQL body
// match and least-privilege grants verified. Provider scope/expiry unknown.
// Live ADD/COMMIT remains unverified until a genuine eligible event occurs.
// Activation still requires the independently controlled Vault kill switch.
const release=Object.freeze({
 release_profile:MCP_V2_PROFILE,mvp_release_adopted:true,writer_enabled:true,user_chart_write_approval:true,
 release_gate_passed:true,scope:'FWIOS_BTC_BOS_CHOCH_ADD_ONLY',workspace_id:'Bff6ymmQ',
 concurrency_status:'DEFERRED_NOT_VERIFIED',recovery_status:'DEFERRED_NOT_VERIFIED',extended_testing_status:'DEFERRED_NOT_VERIFIED',
 expected_agent_id:MCP_V2_PEER,mcp_policy_id:MCP_V2_POLICY,runtime_trading_forbidden:true,
 provider_scope_binding_verified:false,trade_scope_excluded_verified:false,
 provider_scope_status:'NOT_VERIFIED',provider_credential_id_status:'NOT_EXPOSED',provider_expiry_status:'NOT_EXPOSED',
 durable_dispatch_barrier_verified:true,single_writer_release_approved:true,
 auto_trade:false,portfolio_mutation:false
});
serveE841MvpRunner({engineSha,release,allowPinEnrollment:false});
