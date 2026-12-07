// @ts-check
// Isolated BTC chart research. Pure functions only: no connector, network or write adapter.
export const STRUCTURE_VERSION = 'btc-structure-preview-v1';
const TARGET = 'Bff6ymmQ';
const STEPS = /** @type {const} */ ({'4H':14400000,'1D':86400000});
const SAFETY = Object.freeze({auto_trade:false,chart_annotations_allowed:false,production_activation:false,portfolio_mutation:false,database_mutation:false,cron_mutation:false,shadow_automation:'OFF',capital_lineage_production_activation:'BLOCKED'});
/** @typedef {'4H'|'1D'} Frame */
/** @typedef {{t:number,o:number,h:number,l:number,c:number,v:number}} Bar */
/** @typedef {{id:string,kind:'H'|'L',t:number,price:number,confirmed_at:number,ambiguous:boolean,label:string}} Pivot */
/** @typedef {{pivot:Pivot,role:'SUPPORT'|'RESISTANCE',state:'ACTIVE'|'BROKEN'|'ROLE_REVERSAL'|'INVALIDATED',touches:number,wick_breaches:number,broken_at:number|null,changed_at:number}} Level */
/** @typedef {{id:string,type:'BOS'|'CHOCH'|'STRUCTURE_BREAK',direction:'UP'|'DOWN',level_id:string,price:number,bar_open:number,confirmed_at:number,close:number,prior_structure:string,volume_ratio:number|null}} Event */
/** @param {unknown} x */
function utc(x){if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(x))return NaN;const t=Date.parse(x);return Number.isFinite(t)&&new Date(t).toISOString()===x.replace(/(?<!\.\d{3})Z$/,'.000Z')?t:NaN;}
/** @param {unknown} x */
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
/** @param {number} t @param {number} step */
const boundary=(t,step)=>Math.floor(t/step)*step;
/** @param {Pivot[]} p */
function structure(p){
 const h=p.filter(x=>x.kind==='H'),l=p.filter(x=>x.kind==='L');
 if(h.length<2||l.length<2)return 'INSUFFICIENT_SWINGS';
 const dh=h[h.length-1].price-h[h.length-2].price,dl=l[l.length-1].price-l[l.length-2].price;
 return dh>0&&dl>0?'BULLISH':dh<0&&dl<0?'BEARISH':'MIXED';
}
/** @param {Pivot[]} pivots @param {Pivot} p */
function appendPivot(pivots,p){
 const prev=pivots.at(-1);
 if(!prev||prev.kind!==p.kind){pivots.push(p);return;}
 if(p.kind==='H'?p.price>prev.price:p.price<prev.price)pivots[pivots.length-1]=p;
}
/** @param {Level} l @param {Bar} b @param {number} step */
function updateLevel(l,b,step){
 const now=b.t+step,p=l.pivot.price;
 if(now<=l.pivot.confirmed_at||l.state==='INVALIDATED')return;
 const crossed=l.role==='SUPPORT'?b.c<p:b.c>p;
 const touches=b.l<=p&&b.h>=p;
 if(l.state==='BROKEN'){
   // Require a later closed bar to retest from the opposite side; a close reclaim invalidates the broken setup.
   if(!crossed&&b.c!==p){l.state='INVALIDATED';l.changed_at=now;}
   else if(crossed&&touches){l.role=l.role==='SUPPORT'?'RESISTANCE':'SUPPORT';l.state='ROLE_REVERSAL';l.touches++;l.changed_at=now;}
   return;
 }
 if(crossed){l.state=l.state==='ROLE_REVERSAL'?'INVALIDATED':'BROKEN';l.broken_at=now;l.changed_at=now;return;}
 if(touches){l.touches++;if(l.role==='SUPPORT'?b.l<p:b.h>p)l.wick_breaches++;}
}
/** @param {any} raw @param {Frame} tf @param {number} asOf @param {number} [strength] */
export function analyzeStructure(raw,tf,asOf,strength=3){
 const base={version:STRUCTURE_VERSION,tf,market:'BYBIT_SPOT:BTCUSDT',strength,...SAFETY};
 const block=(/** @type {string} */ reason)=>({...base,status:'DATA_INCOMPLETE',reason,closed_bars:0,raw_pivots:[],structural_pivots:[],events:[],levels:[],selected:[],structure:'INSUFFICIENT_DATA',last_close:null,last_price:null,snapshot_at:null,volume_ratio:null});
 if(!Object.hasOwn(STEPS,tf)||!Number.isSafeInteger(asOf)||asOf<0||asOf>8.64e15||!Number.isInteger(strength)||strength<2||strength>5)return block('INVALID_CONFIG');
 const step=STEPS[tf],s=raw?.series?.[0],id=s?.id;
 if(raw?.series?.length!==1||id?.type!=='TRADE_SIDE_AGNOSTIC_AGG'||id?.rawSymbol!=='BTCUSDT'||id?.exchange!=='BYBIT_SPOT'||id?.category!=='SPOT'||id?.coin!=='BTC'||id?.normalizedSymbol!=='BTC-USDT'||id?.interval!==(tf==='4H'?'FOUR_HOURS':'DAY'))return block('WRONG_MARKET_OR_TIMEFRAME');
 if(raw?.page?.next_cursor||!Array.isArray(s.rows)||s.rows.length>4000||JSON.stringify(s.columns)!=='["t","open","high","low","close","volume"]')return block('INCOMPLETE_OR_MALFORMED_ROWS');
 const snap=utc(s.summary?.last_trade_at);
 if(!Number.isFinite(snap)||snap>asOf||asOf-snap>120000||boundary(snap,step)!==boundary(asOf,step))return block('STALE_OR_FUTURE_SNAPSHOT');
 /** @type {Bar[]} */ const bars=[];
 let prev=-1,forming=0;
 for(const r of s.rows){
  if(!Array.isArray(r)||r.length!==6)return block('BAD_ROW');
  const t=utc(r[0]),[o,h,l,c,v]=r.slice(1);
  if(!Number.isSafeInteger(t)||t<0||t%step!==0||t>boundary(snap,step)||!r.slice(1).every(Number.isFinite)||Math.min(o,h,l,c)<=0||v<0||h<Math.max(o,l,c)||l>Math.min(o,c))return block('BAD_OHLCV_OR_TIMESTAMP');
  if(prev!==-1&&t-prev!==step)return block('GAP_DUPLICATE_OR_ORDER');prev=t;
  if(t+step<=snap)bars.push({t,o,h,l,c,v});else forming++;
 }
 const n=bars.length,last=bars.at(-1);
 // Short-horizon structure minimum only; does NOT relax the sidecar's 200-bar indicator gate.
 if(!last||last.t!==boundary(asOf,step)-step||forming>1)return block('LATEST_CLOSED_MISSING');
 if(n<(tf==='4H'?25:20)||n<2*strength+1)return block('SHORT_STRUCTURE_HISTORY');
 /** @type {Pivot[]} */ const rawPivots=[];
 /** @type {Pivot[]} */ const structural=[];
 /** @type {Map<string,Level>} */ const levels=new Map();
 /** @type {Event[]} */ const events=[];
 /** @type {Set<string>} */ const consumed=new Set();
 let bias='INSUFFICIENT_SWINGS',priorShape=bias;
 /** @param {number} i */
 const volumeRatio=i=>{if(i<20)return null;const mean=bars.slice(i-20,i).reduce((a,b)=>a+b.v,0)/20;const ratio=bars[i].v/mean;return mean>0&&Number.isFinite(ratio)?ratio:null;};
 for(let i=0;i<n;i++){
   const b=bars[i],now=b.t+step;
   // Break and level transitions use only pivots confirmed BEFORE this candle.
   const hi=structural.filter(p=>p.kind==='H').at(-1),lo=structural.filter(p=>p.kind==='L').at(-1);
   const target=hi&&lo&&hi.price>lo.price?(b.c>hi.price?hi:b.c<lo.price?lo:null):null;
   if(target&&!consumed.has(target.id)&&now>target.confirmed_at){
     const dir=target.kind==='H'?'UP':'DOWN',trend=dir==='UP'?'BULLISH':'BEARISH';
     const type=bias===trend?'BOS':bias==='BULLISH'||bias==='BEARISH'?'CHOCH':'STRUCTURE_BREAK';
     events.push({id:target.id+':BREAK',type,direction:dir,level_id:target.id,price:target.price,bar_open:b.t,confirmed_at:now,close:b.c,prior_structure:bias,volume_ratio:volumeRatio(i)});
     consumed.add(target.id);
     // CHoCH is a transition, not a confirmed reversal. No repeated CHoCH on the same level.
     if(type==='CHOCH')bias='TRANSITION';
   }
   for(const l of levels.values())updateLevel(l,b,step);
   const j=i-strength;
   if(j<strength)continue;
   const p=bars[j],window=bars.slice(j-strength,j+strength+1);
   const isH=window.every((x,k)=>k===strength||p.h>x.h),isL=window.every((x,k)=>k===strength||p.l<x.l);
   /** @type {('H'|'L')[]} */ const kinds=isH&&isL?['H','L']:isH?['H']:isL?['L']:[];
   for(const kind of kinds){
     const price=kind==='H'?p.h:p.l,prevSame=rawPivots.filter(x=>x.kind===kind&&!x.ambiguous).at(-1);
     const label=!prevSame?'FIRST':price===prevSame.price?'EQUAL':kind==='H'?(price>prevSame.price?'HH':'LH'):(price>prevSame.price?'HL':'LL');
     const pivot=/** @type {Pivot} */ ({id:tf+':'+kind+':'+p.t,kind,t:p.t,price,confirmed_at:now,ambiguous:isH&&isL,label});
     rawPivots.push(pivot);
     if(pivot.ambiguous)continue; // outside bar: unknown intrabar order, no structural event/level.
     appendPivot(structural,pivot);
     levels.set(pivot.id,{pivot,role:kind==='H'?'RESISTANCE':'SUPPORT',state:'ACTIVE',touches:0,wick_breaches:0,broken_at:null,changed_at:now});
   }
   const shape=structure(structural);
   // Only newly changed structural shape can re-establish directional bias.
   if(shape!==priorShape){bias=shape;priorShape=shape;}
 }
 // Structure uses alternating extremes; price-level selection also keeps confirmed secondary swings.
 const eligible=[...levels.values()].filter(l=>['ACTIVE','ROLE_REVERSAL'].includes(l.state)&&((l.role==='SUPPORT'&&l.pivot.price<=last.c)||(l.role==='RESISTANCE'&&l.pivot.price>=last.c)));
 // Two nearest distinct levels per role, exact-price dedupe. No predictive score.
 /** @type {Level[]} */ const selected=[];
 for(const role of ['SUPPORT','RESISTANCE']){
   const seen=new Set();
   for(const l of eligible.filter(l=>l.role===role).sort((a,b)=>Math.abs(a.pivot.price-last.c)-Math.abs(b.pivot.price-last.c)||b.pivot.t-a.pivot.t)){
     if(seen.has(l.pivot.price))continue;seen.add(l.pivot.price);selected.push(l);if(seen.size===2)break;
   }
 }
 /** @type {{kind:'H'|'L',t:number,price:number,right_closed:number,right_required:number}[]} */ const pending_pivots=[];
 for(let j=Math.max(strength,n-strength);j<n;j++){
   const p=bars[j],w=bars.slice(j-strength,n);
   const isH=w.every((x,k)=>k===strength||p.h>x.h),isL=w.every((x,k)=>k===strength||p.l<x.l);
   if(isH!==isL)pending_pivots.push({kind:isH?'H':'L',t:p.t,price:isH?p.h:p.l,right_closed:n-j-1,right_required:strength});
 }
 return {...base,status:'PREVIEW_READY',reason:null,pending_pivots,closed_bars:n,forming_excluded:forming,history_limited:true,history_clamp:raw.history_clamp??null,first_open:bars[0].t,last_close:last.t+step,last_price:last.c,snapshot_at:snap,raw_pivots:rawPivots,structural_pivots:structural,events,levels:[...levels.values()],selected,structure:bias,structural_shape:structure(structural),volume_ratio:volumeRatio(n-1),predictive_validity:'NOT_BACKTESTED',source_authenticity:'NOT_INDEPENDENTLY_VERIFIED',display_parity:'NOT_VERIFIED'};
}
/** @param {ReturnType<typeof analyzeStructure>[]} frames @param {any} workspace @param {any} drawingList @param {any[]} [registry] */
export function planDrawings(frames,workspace,drawingList,registry=[]){
 const base={version:STRUCTURE_VERSION,mode:'PREVIEW_ONLY',...SAFETY};
 const block=(/** @type {string} */ reason)=>({...base,status:'BLOCKED',reason,proposals:[],protected:[],review:[]});
 if(!Array.isArray(frames)||frames.length!==2||frames.some(f=>f.status!=='PREVIEW_READY'||f.market!=='BYBIT_SPOT:BTCUSDT'||f.version!==STRUCTURE_VERSION)||new Set(frames.map(f=>f.tf)).size!==2||!frames.some(f=>f.tf==='4H')||!frames.some(f=>f.tf==='1D'))return block('FRAME_EVIDENCE_INCOMPLETE');
 if(Math.abs(Number(frames[0].snapshot_at)-Number(frames[1].snapshot_at))>120000)return block('FRAME_SNAPSHOT_MISMATCH');
 const expectedPanes=[{chartIndex:0,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'4h'},{chartIndex:1,symbol:'BTCUSDT',exchange:'BYBIT_SPOT',interval:'1d'}];
 if(workspace?.workspaceId!==TARGET||workspace.name!=='FWIOS AI Analyst — BTC'||workspace.scratch!==false||workspace.temporary!==false||!Number.isSafeInteger(workspace.version)||workspace.layout?.mode!=='2H'||workspace.panes?.length!==2||!expectedPanes.every((p,i)=>Object.entries(p).every(([k,v])=>workspace.panes[i][k]===v)))return block('WORKSPACE_MISMATCH');
 if(drawingList?.workspaceId!==TARGET||!Array.isArray(drawingList.marks)||!Array.isArray(workspace.drawings)||!Array.isArray(registry))return block('DRAWING_EVIDENCE_MISSING');
 const marks=drawingList.marks,ids=marks.map((/** @type {any} */ m)=>m.drawingId);
 if(ids.some((/** @type {any} */ id)=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length||workspace.drawings.length!==ids.length||!workspace.drawings.every((/** @type {any} */ d)=>ids.includes(d.drawingId)))return block('DRAWING_MEMBERSHIP_MISMATCH');
 if(registry.some(r=>!object(r)||r.workspace_id!==TARGET||typeof r.drawing_id!=='string'||typeof r.level_id!=='string'||typeof r.author_id!=='string')||new Set(registry.map(r=>r.drawing_id)).size!==registry.length||new Set(registry.map(r=>r.level_id)).size!==registry.length)return block('INVALID_REGISTRY');
 /** @type {any[]} */ const proposals=[],protectedIds=[],review=[];
 const used=new Set();
 /** @param {any} l */
 const label=l=>'FWIOS '+l.pivot.id+' '+l.role+' '+l.state;
 for(const f of frames){
  const pane=f.tf==='4H'?0:1;
  const chosen=new Set(f.selected.map((/** @type {Level} */ l)=>l.pivot.id));
  for(const l of f.levels){
    const reg=registry.find(r=>r.level_id===l.pivot.id);
    const candidates=marks.filter((/** @type {any} */ m)=>m.drawingId===reg?.drawing_id||m.chartIndex===pane&&m.tool==='HorizontalLine'&&(typeof m.text==='string'&&m.text.startsWith('FWIOS '+l.pivot.id+' ')||m.anchors?.[0]?.price===l.pivot.price));
    if(candidates.length>1){review.push({level_id:l.pivot.id,reason:'AMBIGUOUS_EXISTING_DRAWING'});continue;}
    const m=candidates[0];
    if(m){
      used.add(m.drawingId);
      // Registry binding AND verified agent ownership; unknown or human always protected.
      const owned=reg&&reg.drawing_id===m.drawingId&&reg.author_id===m.authorId&&['self','peer'].includes(m.authorKind)&&m.chartIndex===pane&&m.tool==='HorizontalLine'&&m.transformation==='BYBIT_SPOT|BTCUSDT'&&m.anchors?.length===1&&m.anchors[0].time===l.pivot.t&&m.anchors[0].price===l.pivot.price&&typeof m.text==='string'&&m.text.startsWith('FWIOS '+l.pivot.id+' ');
      if(!owned){protectedIds.push(m.drawingId);continue;}
      if(l.state==='BROKEN'||l.state==='INVALIDATED'||l.state==='ROLE_REVERSAL'){
        const style={lineStyle:l.state==='ROLE_REVERSAL'?'solid':'dashed',color:l.state==='ROLE_REVERSAL'?(l.role==='SUPPORT'?'#6489b5':'#d97706'):'#8993a0'};
        if(m.text!==label(l)||m.style?.lineStyle!==style.lineStyle||m.style?.color!==style.color)proposals.push({action:'UPDATE_PREVIEW',drawing_id:m.drawingId,level_id:l.pivot.id,pane,text:label(l),style,reason:l.state,evidence:l.pivot});
      }else if(!chosen.has(l.pivot.id))review.push({drawing_id:m.drawingId,reason:'OUTSIDE_SELECTED_LEVELS_KEEP'});
      continue;
    }
    if(reg){review.push({level_id:l.pivot.id,reason:'REGISTERED_DRAWING_MISSING_NO_RECREATE'});continue;}
    if(chosen.has(l.pivot.id))proposals.push({action:'ADD_PREVIEW',level_id:l.pivot.id,pane,tool:'HorizontalLine',anchors:[{role:'point',time:l.pivot.t,price:l.pivot.price}],text:label(l),style:{color:l.role==='SUPPORT'?'#6489b5':'#d97706',lineStyle:'solid'},evidence:l.pivot});
  }
 }
 for(const m of marks)if(!used.has(m.drawingId)){protectedIds.push(m.drawingId);review.push({drawing_id:m.drawingId,reason:'UNMATCHED_OR_OUT_OF_WINDOW_KEEP'});}
 // Existing marks consume capacity; do not silently remove them or exceed the 4-level cap.
 const bounded=proposals.filter(p=>p.action!=='ADD_PREVIEW');
 for(const pane of [0,1]){
   const existing=marks.filter((/** @type {any} */ m)=>m.chartIndex===pane&&m.tool==='HorizontalLine').length;
   const adds=proposals.filter(p=>p.action==='ADD_PREVIEW'&&p.pane===pane);
   const room=Math.max(0,4-existing);
   bounded.push(...adds.slice(0,room));for(const p of adds.slice(room))review.push({level_id:p.level_id,reason:'PANE_LEVEL_CAP'});
 }
 return {...base,status:'PREVIEW_READY',reason:null,workspace_id:TARGET,expected_version:workspace.version,proposals:bounded,protected:[...new Set(protectedIds)],review};
}
