export type SourceSummary={status:string,asset:string,provider:string,analysis_id:string,source:string,frames:unknown[]};
export type PreviewResult={
 version:string;mode:string;status:'PREVIEW_READY'|'BLOCKED';reason:string|null;
 auto_trade:false;portfolio_mutation:false;chart_annotations_allowed:false;production_activation:false;
 write_authorized:false;automatic_retry:false;automatic_rollback:false;
 shadow_automation:'OFF';capital_lineage_production_activation:'BLOCKED';
 asset:'BTC';provider:'bybit';frames:unknown[];analysis_id?:string;
 [key:string]:unknown
};
export declare const E86_VERSION:string;
export declare function summarizeVerifiedStructure(input:{
 analysis:unknown;
 validatedInputs:readonly unknown[];
 validatedSummary:unknown
}):PreviewResult;
