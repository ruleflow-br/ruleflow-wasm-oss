import { openProject, takeProject } from "./project-transfer.js";
import { createDebugPanel } from "./debug-panel.js";
import { examples } from "./workflow-examples.js";
import { createCanvas, setConnection, connections } from "./workflow-canvas.js";

const $ = id => document.getElementById(id);
const el = (tag, cls = "", text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = String(text); return n; };
const svg = (tag, attrs = {}, text) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,String(v)); if (text !== undefined) n.textContent = String(text); return n; };
const arr = v => Array.isArray(v) ? v : [];
const obj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const pretty = v => JSON.stringify(v,null,2);
const msg = e => e?.message || String(e);
const title = type => ({decision_task:"Decision task", service_task:"Service task", human_task:"Human task", gateway:"Gateway", parallel:"Parallel", wait:"Wait", end:"End"})[type] || String(type || "Unknown");
const icon = type => ({decision_task:"D", service_task:"S", human_task:"H", gateway:"◇", parallel:"⑂", wait:"◷", end:"✓"})[type] || "?";
const MAX_BYTES = 512 * 1024;
let scenarios=examples.order.scenarios;
const state = {project:null, workflowIndex:0, path:[], selected:null, rawDirty:false, dirty:false, revision:0, errors:new Set(), ready:false, worker:null, request:0, pending:null, initTimer:null, trace:null, asl:null, template:null, disabled:false, liveEvents:[], liveCursor:0, liveStatus:new Map(), liveEdges:new Map(), livePhase:"idle", liveFrame:0, replayTimer:null,breakpoints:new Map(),debugMode:false,exampleId:"order",exampleLoad:0};
function notify(text="",error=false) { $("notice").textContent=text; $("notice").hidden=!text; $("notice").dataset.kind=error?"error":"info"; }
function status(label,kind="",detail="") { $("result-state").textContent=label; $("result-state").dataset.state=kind; $("result-message").dataset.kind=kind==="error"?"error":""; $("result-message").textContent=detail; }
function json(raw,label) { if(new TextEncoder().encode(raw).length>MAX_BYTES) throw Error(label+" exceeds 512 KiB."); try{return JSON.parse(raw)}catch(e){throw Error(label+": "+msg(e));} }
function parseObject(raw,label) { const value=json(raw,label); if(!obj(value)) throw Error(label+" must be a JSON object."); return value; }
function checkProject(value) {
  if(!obj(value)) throw Error("Project must be a JSON object.");
  if("decisions" in value && !Array.isArray(value.decisions)) throw Error("decisions must be an array.");
  if("workflows" in value && !Array.isArray(value.workflows)) throw Error("workflows must be an array.");
  return {...value,decisions:value.decisions||[],workflows:value.workflows||[]};
}
function current() { return arr(state.project?.workflows)[state.workflowIndex]; }
function scope() {
  let s=current();
  for(const item of state.path) {
    const step=arr(s?.steps).find(n=>obj(n)&&n.id===item.id);
    s=arr(step?.branches)[item.branch];
    if(!obj(s)) return null;
  }
  return obj(s)?s:null;
}
function selected() { return arr(scope()?.steps).find(s=>obj(s)&&s.id===state.selected); }
function option(value,label) { const o=el("option","",label); o.value=String(value); return o; }
function selectValue(options,value,label,onChange) {
  const n=el("select"); n.setAttribute("aria-label",label); n.replaceChildren(...options.map(([v,l])=>option(v,l)));
  if(value!==null&&value!==undefined&&!options.some(([v])=>String(v)===String(value))) n.append(option(value,"Missing: "+value));
  n.value=value??""; n.addEventListener("change",()=>onChange(n.value)); return n;
}
function btn(label,action,cls="secondary compact") { const n=el("button","button "+cls,label); n.type="button"; n.addEventListener("click",action); return n; }
function field(label,node) { const l=el("label","",label); l.append(node); return l; }
function checkField(n,updater) {
  try { updater(); state.errors.delete(n); n.classList.remove("invalid"); n.removeAttribute("aria-invalid"); notify(); }
  catch(e){ state.errors.add(n); n.classList.add("invalid"); n.setAttribute("aria-invalid","true"); notify(msg(e),true); changed(); }
}
function fieldText(label,value,update,opts={}) {
  const n=el("input"); n.type=opts.type||"text"; n.value=value??""; if(opts.type==="number"){n.min="0";n.step="1";} n.setAttribute("aria-label",label); n.spellcheck=false;
  n.addEventListener("change",()=>checkField(n,()=>{update(n.value);changed();}));
  return field(label,n);
}
function fieldArea(label,value,update) {
  const n=el("textarea"); n.setAttribute("aria-label",label); n.spellcheck=false;n.value=pretty(value);
  n.addEventListener("change",()=>checkField(n,()=>{update(json(n.value,label));changed();}));
  return field(label,n);
}
function tab(group,target) { for(const b of group.querySelectorAll('[role="tab"]')){ const on=b===target; b.setAttribute("aria-selected",String(on)); b.tabIndex=on?0:-1; $(b.getAttribute("aria-controls")).hidden=!on; } }
function bindTabs(group,handler) { const buttons=[...group.querySelectorAll('[role="tab"]')]; buttons.forEach((b,i)=>{b.addEventListener("click",()=>handler(b));b.addEventListener("keydown",e=>{const k=e.key;let next=k==="ArrowRight"?(i+1)%buttons.length:k==="ArrowLeft"?(i+buttons.length-1)%buttons.length:k==="Home"?0:k==="End"?buttons.length-1:null;if(next===null)return;e.preventDefault();handler(buttons[next]);buttons[next].focus();})}); }
function resultTab(name){const b=$("tab-"+name);tab(b.parentElement,b);}
function replaceContent(id,node){const box=$(id);box.classList.remove("empty-state");box.replaceChildren(node);}
function empty(id,text){const box=$(id);box.className="empty-state";box.textContent=text;}
function controls(){const blocked=!state.ready||!!state.pending||!state.project; $("run-workflow").disabled=blocked||!current();$("debug-workflow").disabled=blocked||!current();const debugging=!!state.pending?.debug;const paused=debugging&&state.livePhase==="paused";$("debug-step").disabled=!paused;$("debug-continue").disabled=!paused;$("debug-pause").disabled=!debugging||paused;$("compile-workflow").disabled=blocked||!current();$("validate-model").disabled=blocked;$("add-step").disabled=!scope();$("stop-execution").disabled=!(state.pending?.action==="workflow"||state.replayTimer!==null);$("download-events").disabled=!state.liveEvents.length;$("replay-events").disabled=!!state.pending||state.replayTimer!==null||!state.liveEvents.length;}
function clearResults(){
  state.trace=null;state.asl=null;resetLive();
  $("trace-count").textContent="";$("error-count").textContent="";
  empty("trace-content","Run a workflow to inspect its ordered step trace.");
  empty("state-content","Run a workflow to inspect its final state.");
  empty("validation-content","Validate the complete RuleFlow project.");
  empty("asl-content","Compile the selected workflow to inspect ASL.");
  $("download-trace").hidden=true;$("download-asl").hidden=true;
}
function changed(model=true) {
  if(state.pending?.action==="workflow")abortRun("Model changed",false);
  state.revision++; if(model)state.dirty=true;
  clearResults();status("Outdated","stale","Model or simulation inputs changed. Run again to refresh.");renderGraph();controls();
}
function syncText(){ $("project-json").value=pretty(state.project);state.rawDirty=false; }
function syncRaw(){
  if(state.errors.size)throw Error("Fix the highlighted inspector fields before continuing.");
  if(!state.rawDirty)return;
  state.project=checkProject(json($("project-json").value,"Invalid project JSON"));
  state.rawDirty=false;
  if(state.workflowIndex>=arr(state.project.workflows).length)state.workflowIndex=0;
  state.path=[];state.selected=null;refresh();
}
function guarded(fn) { return (...args)=>{try{syncRaw();fn(...args);notify();}catch(e){notify(msg(e),true);}}; }
function setProject(model, imported=false) {
  canvas.cancel();state.breakpoints.clear();
  if(state.pending?.action==="workflow")abortRun("Project replaced",false);
  state.project=structuredClone(checkProject(model));state.workflowIndex=0;state.path=[];state.selected=null;
  state.errors.clear();state.rawDirty=false;state.dirty=false;state.revision++;clearResults();
  syncText();refresh();
  if(imported){$("example-select").value="";$("example-description").textContent="Imported or transferred project · no data leaves your browser.";$("scenario").replaceChildren(option("custom","Custom"));$("scenario").value="custom";$("scenario-description").textContent="Provide state fields and task mocks for this project.";$("input-json").value="{}";$("mocks-json").value="{}";}
  else{const example=examples[state.exampleId];$("example-select").value=state.exampleId;$("example-description").textContent=example.description;scenarios=example.scenarios;$("scenario").replaceChildren(...Object.entries(scenarios).map(([id,scenario])=>option(id,scenario.name)),option("custom","Custom"));applyScenario(example.initial,false);}
  status("Ready","","Select a step to edit, or run the workflow.");
}
function applyScenario(id,alter=true){
  $("scenario").value=id;
  if(scenarios[id]) {const s=scenarios[id];$("scenario-description").textContent=s.description;$("input-json").value=pretty(s.input);$("mocks-json").value=pretty(s.mocks);}
  else $("scenario-description").textContent="Custom initial state and deterministic task mocks.";
  if(alter)changed(false);
}
function refresh(){
  const workflows=arr(state.project?.workflows);
  $("workflow-select").replaceChildren(...workflows.map((w,i)=>option(i,obj(w)?w.name||w.id||"Workflow "+(i+1):"Invalid workflow "+(i+1))));
  if(!workflows.length)$("workflow-select").append(option("","No workflows"));
  $("workflow-select").disabled=!workflows.length;$("workflow-select").value=workflows.length?String(state.workflowIndex):"";
  const w=current(), sc=scope();
  $("workflow-summary").textContent=w ? (w.name||w.id||"Unnamed workflow")+" · "+arr(w.steps).length+" top-level steps · "+arr(state.project.decisions).length+" decisions" : "Create a workflow or import an existing RuleFlow project.";
  if(sc&&!arr(sc.steps).some(s=>obj(s)&&s.id===state.selected))state.selected=arr(sc.steps).find(s=>obj(s)&&s.id===sc.start)?.id??arr(sc.steps).find(obj)?.id??null;
  $("scope-label").textContent=state.path.length?state.path.map(p=>p.id+" / Branch "+(p.branch+1)).join(" / "):"Root workflow";
  $("up-scope").hidden=!state.path.length;
  renderGraph();renderInspector();controls();
}
function targetOptions(sc,required=false) { return [...(required?[]:[["","End workflow"]]),...arr(sc.steps).filter(s=>obj(s)&&typeof s.id==="string").map(s=>[s.id,s.id])]; }
function newId(items,base) { const ids=new Set(arr(items).map(i=>i?.id)); let id=base,i=2;while(ids.has(id))id=base+"_"+i++;return id; }
function setStart(sc,id){sc.start=id;changed();refresh();}
// Persist only visual metadata, as an optional namespaced project extension.
// The Rust model ignores this field. Positions travel with JSON exports and
// same-tab transfers, not to a server or persistent browser storage.
const pathKey=path=>JSON.stringify(path.map(p=>[p.id,p.branch]));
function layoutEntries(create=false){
  if(!state.project)return [];
  const value=state.project.playground_layout;
  if(obj(value)&&value.version===1&&Array.isArray(value.scopes))return value.scopes;
  if(!create)return [];
  state.project.playground_layout={version:1,scopes:[]};return state.project.playground_layout.scopes;
}
function layoutEntry(create=false){
  const entries=layoutEntries(create),wf=current(),key=pathKey(state.path);
  let entry=entries.find(e=>obj(e)&&e.workflow_id===wf?.id&&e.scope===key);
  if(!entry&&create&&wf){entry={workflow_id:wf.id,scope:key,positions:[]};entries.push(entry);}
  return entry;
}
function layoutMap(){
  const entry=layoutEntry();
  return new Map(arr(entry?.positions).filter(p=>obj(p)&&typeof p.id==="string"&&Number.isFinite(p.x)&&Number.isFinite(p.y)).map(p=>[p.id,{x:p.x,y:p.y}]));
}
function savePosition(id,position){
  const entry=layoutEntry(true);if(!entry)return;
  entry.positions=arr(entry.positions).filter(p=>p?.id!==id);
  entry.positions.push({id,x:position.x,y:position.y});
  state.dirty=true; // layout edits do not invalidate a just-completed execution
}
function renameLayout(sc,old,id){
  const key=pathKey(state.path),prefix=state.path,entries=layoutEntries();
  for(const e of entries){
    if(!obj(e)||e.workflow_id!==current()?.id)continue;
    if(e.scope===key){for(const p of arr(e.positions))if(p?.id===old)p.id=id;}
    try{const path=JSON.parse(e.scope);if(Array.isArray(path)&&path.length>prefix.length&&JSON.stringify(path.slice(0,prefix.length))===key&&path[prefix.length]?.[0]===old){path[prefix.length][0]=id;e.scope=JSON.stringify(path);}}catch{/* ignore invalid visual metadata */}
  }
}
function renameWorkflowLayout(old,id){for(const e of layoutEntries())if(obj(e)&&e.workflow_id===old)e.workflow_id=id;}
function dropLayoutTree(id,branchIndex=null){
  const key=pathKey(state.path),entries=layoutEntries(),wf=current();
  for(let i=entries.length-1;i>=0;i--){const e=entries[i];if(!obj(e)||e.workflow_id!==wf?.id)continue;
    if(branchIndex===null&&e.scope===key)e.positions=arr(e.positions).filter(p=>p?.id!==id);
    try{const path=JSON.parse(e.scope);if(!Array.isArray(path)||path.length<=state.path.length||JSON.stringify(path.slice(0,state.path.length))!==key||path[state.path.length]?.[0]!==id)continue;
      const branch=path[state.path.length][1];if(branchIndex===null||branch===branchIndex)entries.splice(i,1);
      else if(branch>branchIndex){path[state.path.length][1]=branch-1;e.scope=JSON.stringify(path);}
    }catch{/* invalid extension is ignored */}
  }
}
function eventPath(event){return arr(event.scope).map(s=>({id:s.parallel_step,branch:s.branch_index}));}
function getScopeByPath(path){let sc=current();for(const p of path){sc=arr(arr(sc?.steps).find(s=>s?.id===p.id)?.branches)[p.branch];}return sc;}
function getLiveMap(map,key){if(!map.has(key))map.set(key,new Map());return map.get(key);}
function resetLive(debugging=false){
  if(state.replayTimer!==null)clearInterval(state.replayTimer);
  if(state.liveFrame)cancelAnimationFrame(state.liveFrame);
  state.replayTimer=null;state.liveFrame=0;state.liveEvents=[];state.liveCursor=0;state.liveStatus=new Map();state.liveEdges=new Map();state.livePhase="idle";state.debugMode=debugging;debugPanel.reset(debugging);
  renderMonitor();
}
function applyLive(record){
  const event=record.event,key=pathKey(eventPath(event)),nodes=getLiveMap(state.liveStatus,key),edges=getLiveMap(state.liveEdges,key);
  if(event.event==="step_started")nodes.set(event.step_id,"running");
  else if(event.event==="step_trace"){
    const t=event.trace,reason=String(t.reason).replace(/^(PARALLEL\[\d+\]:)+/,"");
    const kind=reason.startsWith("FAILED:")?"failed":reason.startsWith("CAUGHT:")?"caught":"executed";
    nodes.set(t.step_id,kind);
    const step=arr(getScopeByPath(eventPath(event))?.steps).find(n=>n?.id===t.step_id);
    if(step&&kind!=="failed"){
      const match=reason.match(/^GATEWAY:branch\[(\d+)\]$/);
      let chosen=match?"branch:"+match[1]:reason==="GATEWAY:default"?"default":kind==="caught"?connections(step).find(c=>c.kind==="catch"&&c.target===t.bindings?.next)?.key:"next";
      if(chosen&&connections(step).some(c=>c.key===chosen&&c.target))edges.set(t.step_id+"\u0000"+chosen,true);
    }
  }
}
function renderMonitor(){
  const count=state.liveCursor,record=state.liveEvents[count-1],evt=record?.event,phase=state.livePhase;
  $("live-counter").textContent=count+(count===1?" event":" events");
  $("live-mode").textContent=phase==="replay"?"Replay of recorded interpreter events · no new execution":state.debugMode?"Debugger · actual Rust checkpoints and scoped variable state":"Live events are emitted by the Rust interpreter as steps execute.";
  const current=$("live-current");current.dataset.state=phase==="replay"?"running":phase;
  const scopeLabel=evt?.scope?.length?evt.scope.map(p=>p.parallel_step+" / branch "+(p.branch_index+1)).join(" / ")+" · ":"";
  const eventLabel=evt?scopeLabel+(evt.event==="step_started"?"Started "+evt.step_id:"Trace "+evt.trace.step_id+" · "+evt.trace.reason):"";
  current.textContent=phase==="complete"?"Completed · "+count+" actual interpreter events":phase==="error"?"Execution interrupted · "+count+" events captured":phase==="paused"?"Paused before "+(evt?.step_id||"step")+(record?.pauseReason==="breakpoint"?" · breakpoint":""):phase==="running"||phase==="replay"?(eventLabel||"Waiting for interpreter events…"):eventLabel||"Ready to execute";
  const box=$("live-events");box.replaceChildren();
  for(const r of state.liveEvents.slice(Math.max(0,count-6),count)){
    const e=r.event,t=e.trace,card=el("div","live-event");
    card.dataset.phase=e.event==="step_started"?"start":String(t?.reason).includes("FAILED:")?"error":"trace";
    const prefix=e.scope?.length?e.scope.map(p=>p.parallel_step+"["+p.branch_index+"]").join("/")+" · ":"";
    card.append(el("strong","",prefix+(t?.step_id||e.step_id)),el("span","",t?.reason||"STEP_STARTED"),el("div","event-time",Number(r.elapsed).toFixed(2)+" ms"));
    box.append(card);
  }
  controls();
}
function repaintLive(){
  if(state.liveFrame)return;
  state.liveFrame=requestAnimationFrame(()=>{state.liveFrame=0;renderMonitor();renderGraph();debugPanel.render();});
}
function markUnfinished(){
  for(const nodes of state.liveStatus.values())for(const [id,v] of nodes)if(v==="running"||v==="paused")nodes.set(id,"failed");
}
function observedTraces(){return state.liveEvents.filter(r=>r.event.event==="step_trace");}
function partialResult(error){
  const records=observedTraces();
  if(records.length||state.liveEvents.length){state.trace={steps:records.map(r=>r.event.trace),state:null,incomplete:true,error,events:state.liveEvents.map(r=>r.event)};renderTrace(state.trace,state.liveEvents.at(-1)?.elapsed||0);}
}
function stopReplay(restore=true){
  if(state.replayTimer!==null)clearInterval(state.replayTimer);state.replayTimer=null;
  if(restore){state.liveStatus=new Map();state.liveEdges=new Map();state.liveCursor=state.liveEvents.length;state.liveEvents.forEach(applyLive);state.livePhase=state.trace?.incomplete?"error":"complete";if(state.trace?.incomplete)markUnfinished();renderMonitor();renderGraph();}
}
function replay(){
  if(state.pending||!state.liveEvents.length||state.replayTimer!==null)return;
  state.liveCursor=0;state.liveStatus=new Map();state.liveEdges=new Map();state.livePhase="replay";renderMonitor();renderGraph();
  state.replayTimer=setInterval(()=>{if(state.liveCursor>=state.liveEvents.length){stopReplay();return;}applyLive(state.liveEvents[state.liveCursor++]);renderMonitor();renderGraph();},230);
  controls();
}
function abortRun(reason,show=true){
  const p=state.pending;if(!p)return;
  clearTimeout(p.timer);state.pending=null;state.worker?.terminate();
  if(show){debugPanel.finish(true);markUnfinished();state.livePhase="error";partialResult(reason);status("Stopped","error",reason+" · partial trace retained when available.");renderMonitor();renderGraph();}
  initWorker();
}
function breakpointKey(path,id){return JSON.stringify([path.map(p=>[p.id,p.branch]),id]);}
function breakpointSet(){
  const id=current()?.id;if(!state.breakpoints.has(id))state.breakpoints.set(id,new Set());
  return state.breakpoints.get(id);
}
function toggleBreakpoint(id){
  const set=breakpointSet(),key=breakpointKey(state.path,id);
  if(set.has(key))set.delete(key);else set.add(key);
  if(state.pending?.debug)state.worker.postMessage({type:"debug-control",id:state.pending.id,command:"breakpoints",breakpoints:[...set]});
  renderGraph();renderInspector();
}
function openDebugStep(row){
  if(!row)return;
  const path=eventPath({scope:row.scope});
  if(arr(getScopeByPath(path)?.steps).some(s=>s?.id===row.id)){state.path=path;state.selected=row.id;refresh();}
}
const debugPanel=createDebugPanel(openDebugStep);
function renderGraph(){
  const sc=scope(),key=pathKey(state.path);
  canvas.render({key:JSON.stringify([current()?.id,key]),steps:arr(sc?.steps),start:sc?.start,selected:state.selected,layout:layoutMap(),status:state.liveStatus.get(key)||new Map(),liveEdges:state.liveEdges.get(key)||new Map(),breakpoints:new Set(arr(sc?.steps).filter(s=>breakpointSet().has(breakpointKey(state.path,s?.id))).map(s=>s.id))});
}
const canvas=createCanvas({
  canEdit:()=>{if(state.errors.size){notify("Fix highlighted inspector fields before editing the graph.",true);return false;}return !!scope();},
  toggleBreakpoint,
  save:savePosition,
  reset:()=>{const e=layoutEntry();if(e){e.positions=[];state.dirty=true;}},
  refresh:renderGraph,
  select:id=>{if(state.errors.size)return;state.selected=id;renderGraph();renderInspector();},
  connect:guarded((from,key,to)=>{const sc=scope(),step=arr(sc?.steps).find(s=>s?.id===from);if(!step||(to&&!arr(sc.steps).some(s=>s?.id===to)))throw Error("Connection endpoints must be in this scope.");setConnection(step,key,to);state.selected=from;changed();refresh();})
});
function renameStep(sc,step,id) {
  id=id.trim();if(!id||arr(sc.steps).some(s=>s!==step&&s?.id===id))throw Error("Step ID must be non-empty and unique in this scope.");
  const old=step.id;if(old===id)return;
  if(sc.start===old)sc.start=id;
  for(const s of arr(sc.steps).filter(obj)){
    if(s.next===old)s.next=id;if(s.default===old)s.default=id;if(s.on_deadline===old)s.on_deadline=id;
    if(s.type==="gateway")for(const b of arr(s.branches).filter(obj))if(b.next===old)b.next=id;
    for(const c of arr(s.catch).filter(obj))if(c.next===old)c.next=id;
  }
  renameLayout(sc,old,id);step.id=id;state.selected=id;
  // Rename a matching mock if it is unambiguous in the current mock object.
  try{const mocks=parseObject($("mocks-json").value,"Task mocks");if(Object.hasOwn(mocks,old)&&!Object.hasOwn(mocks,id)){mocks[id]=mocks[old];delete mocks[old];$("mocks-json").value=pretty(mocks);}}catch{}
  refresh();
}
function renderInspector(){
  state.errors.clear();
  const wf=current(),sc=scope(),s=selected(),wbox=$("workflow-fields"),box=$("step-fields");
  wbox.replaceChildren();box.replaceChildren();$("selected-type").textContent=s?title(s.type):"";
  if(!wf||!sc){box.append(el("p","muted small","Create or import a workflow to begin."));return;}
  wbox.append(fieldText("Workflow name",wf.name,v=>{wf.name=v;$("workflow-summary").textContent=v+" · "+arr(wf.steps).length+" top-level steps";$("workflow-select").selectedOptions[0].textContent=v||wf.id;}),
    fieldText("Workflow ID",wf.id,v=>{if(!v.trim()||arr(state.project.workflows).some(w=>w!==wf&&w?.id===v.trim()))throw Error("Workflow ID must be unique and non-empty.");renameWorkflowLayout(wf.id,v.trim());wf.id=v.trim();}),
    field("Start step",selectValue(targetOptions(sc,true),sc.start,"Start step",v=>setStart(sc,v))));
  if(!s){box.append(el("p","muted small","Select a step in the graph, or add a new one."));return;}
  box.append(fieldText("Step ID",s.id,v=>renameStep(sc,s,v)),btn(breakpointSet().has(breakpointKey(state.path,s.id))?"Remove breakpoint":"Add breakpoint",()=>toggleBreakpoint(s.id)));
  if(s.type==="decision_task"){
    const ds=arr(state.project.decisions).filter(d=>obj(d)&&typeof d.id==="string").map(d=>[d.id,d.name||d.id]);
    box.append(field("Decision",selectValue([["","Select a decision"],...ds],s.decision,"Decision",v=>{s.decision=v;changed();})));
    if(!ds.length)box.append(el("p","small muted","Import a project with decisions, or edit the project JSON."));
  }
  if(s.type==="service_task")box.append(fieldText("Action",s.action,v=>{if(!v.trim())throw Error("Action is required.");s.action=v.trim();}),fieldText("Optional decision reference",s.decision,v=>{if(v.trim())s.decision=v.trim();else delete s.decision;}));
  if(s.type==="human_task")box.append(fieldText("Assignee",s.assignee,v=>{if(v.trim())s.assignee=v.trim();else delete s.assignee;}),fieldText("Form",s.form,v=>{if(v.trim())s.form=v.trim();else delete s.form;}),fieldText("Deadline (seconds, optional)",s.deadline_seconds,v=>{if(!v){delete s.deadline_seconds;return;}const n=Number(v);if(!Number.isSafeInteger(n)||n<1)throw Error("Deadline must be a positive integer.");s.deadline_seconds=n;},{type:"number"}),field("Deadline target",selectValue([["","No deadline target"],...targetOptions(sc,true)],s.on_deadline||"","Deadline target",v=>{if(v)s.on_deadline=v;else delete s.on_deadline;changed();})));
  if(s.type==="wait")box.append(fieldText("Wait seconds",s.seconds,v=>{const n=Number(v);if(!v||!Number.isInteger(n)||n<0||n>4294967295)throw Error("Wait requires an unsigned 32-bit integer.");s.seconds=n;},{type:"number"}));
  if(s.type!=="gateway"&&s.type!=="end")box.append(field("Next step",selectValue(targetOptions(sc),s.next||"","Next step",v=>{s.next=v||null;changed();})));
  if(s.type==="gateway"){
    box.append(el("p","small muted","Gateway branches are evaluated in order against top-level fields of the workflow state."));
    arr(s.branches).forEach((b,i)=>{if(!obj(b))return;
      const card=el("div","step-group"),head=el("div","step-group-head","Branch "+(i+1));
      head.append(btn("Remove",guarded(()=>{s.branches.splice(i,1);changed();refresh();}),"subtle compact danger-button"));card.append(head,
        fieldText("Branch "+(i+1)+" variable",b.variable,v=>{b.variable=v.trim();}),
        field("Comparison",selectValue([["eq","Equals"],["ne","Not equal"],["lt","Less than"],["le","Less or equal"],["gt","Greater than"],["ge","Greater or equal"]],b.op,"Branch "+(i+1)+" comparison",v=>{b.op=v;changed();})),
        fieldText("Branch "+(i+1)+" value (JSON)",JSON.stringify(b.value),v=>{b.value=json(v,"Branch value");}),
        field("Branch target",selectValue(targetOptions(sc,true),b.next,"Branch "+(i+1)+" target",v=>{b.next=v;changed();})));
      box.append(card);
    });
    box.append(btn("+ Add branch",guarded(()=>{if(!Array.isArray(s.branches))s.branches=[];s.branches.push({variable:"expedited",op:"eq",value:true,next:arr(sc.steps).find(t=>t.id!==s.id)?.id||s.id});changed();refresh();})),
      field("Default target",selectValue(targetOptions(sc,true),s.default,"Default target",v=>{s.default=v;changed();})));
  }
  if(s.type==="parallel"){
    box.append(el("p","small muted","Each branch is a separate visual scope. The interpreter merges all branch final states under tasks."+s.id+"."));
    arr(s.branches).forEach((branch,i)=>{const card=el("div","step-group");const h=el("div","step-group-head","Branch "+(i+1));h.append(el("span","muted",arr(branch?.steps).length+" steps"));card.append(h,btn("Edit branch "+(i+1),guarded(()=>{state.path.push({id:s.id,branch:i});state.selected=null;refresh();})),btn("Remove branch "+(i+1),guarded(()=>{if(!confirm("Remove this parallel branch and its steps?"))return;dropLayoutTree(s.id,i);s.branches.splice(i,1);changed();refresh();}),"subtle compact danger-button"));box.append(card);});
    box.append(btn("+ Add parallel branch",guarded(()=>{if(!Array.isArray(s.branches))s.branches=[];s.branches.push({start:"end",steps:[{type:"end",id:"end"}]});changed();refresh();})));
  }
  if(["decision_task","service_task","human_task"].includes(s.type)){
    const advanced=el("details","workflow-settings"),summary=el("summary","","Retry & catch");advanced.append(summary,fieldArea("Retry policy (JSON array)",arr(s.retry),v=>{if(!Array.isArray(v))throw Error("Retry must be an array.");s.retry=v;}),fieldArea("Catch handlers (JSON array)",arr(s.catch),v=>{if(!Array.isArray(v))throw Error("Catch must be an array.");s.catch=v;}));box.append(advanced);
  }
  const actions=el("div","inspector-actions");
  if(sc.start!==s.id)actions.append(btn("Set as start",guarded(()=>setStart(sc,s.id))));
  actions.append(btn("Delete step",guarded(()=>{
    if(!confirm("Delete step "+s.id+"? Incoming connections must be repaired if required."))return;
    dropLayoutTree(s.id);sc.steps=sc.steps.filter(x=>x!==s);if(sc.start===s.id)sc.start=sc.steps[0]?.id||"";
    for(const other of arr(sc.steps).filter(obj)){if(other.next===s.id)other.next=null;if(other.default===s.id)other.default="";if(other.on_deadline===s.id){delete other.on_deadline;delete other.deadline_seconds;}if(other.type==="gateway")for(const b of arr(other.branches).filter(obj))if(b.next===s.id)b.next="";other.catch=arr(other.catch).filter(c=>c?.next!==s.id);}
    state.selected=null;changed();refresh();
  }),"secondary compact danger-button"));box.append(actions);
}
function addStep(){
  const sc=scope();if(!sc)throw Error("Create a workflow first.");
  if(!Array.isArray(sc.steps))sc.steps=[];
  if(sc.steps.length>=100)throw Error("Visual editor supports up to 100 steps per scope. Use Project JSON for larger models.");
  const type=$("step-type").value,prev=selected(),id=newId(sc.steps,type.replace("_task","")),step={type,id};
  if(!["gateway","end"].includes(type))step.next=null;
  if(type==="decision_task")step.decision=arr(state.project.decisions).find(obj)?.id||"";
  if(type==="service_task")step.action="mock-action";
  if(type==="human_task")step.assignee="operations-team";
  if(type==="wait")step.seconds=1;
  if(type==="gateway"){const target=sc.steps.find(s=>s.type==="end")?.id||sc.steps[0]?.id||id;step.branches=[{variable:"expedited",op:"eq",value:true,next:target}];step.default=target;}
  if(type==="parallel")step.branches=[{start:"end",steps:[{type:"end",id:"end"}]},{start:"end",steps:[{type:"end",id:"end"}]}];
  sc.steps.push(step);if(!sc.start)sc.start=id;
  if(prev&&!["gateway","end"].includes(prev.type)&&!prev.next)prev.next=id;
  state.selected=id;changed();refresh();
}
function newWorkflow(){
  const list=state.project.workflows,id=newId(list,"workflow");
  list.push({id,name:"New workflow",start:"end",steps:[{type:"end",id:"end"}]});
  state.workflowIndex=list.length-1;state.path=[];state.selected="end";changed();refresh();
  $("workflow-settings").open=true;
}
function rawValue(v){return el("pre","raw-json",pretty(v));}
function validation(report){
  if(!report)return;
  const errors=arr(report.errors);$("error-count").textContent=String(errors.length);
  if(!errors.length){replaceContent("validation-content",el("div","validation-success","Project is valid. No errors reported by the Rust engine."));return;}
  const list=el("div","validation-list");errors.forEach(e=>{const item=el("article","validation-item");item.append(el("strong","",e.code||"ERROR"),el("p","",e.message||""),el("code","",e.path||e.pointer||""));list.append(item);});replaceContent("validation-content",list);
}
function renderTrace(result,elapsed){
  const steps=arr(result.steps),observed=observedTraces();$("trace-count").textContent=String(steps.length);
  const list=el("div","trace-list");
  list.append(el("div","small muted",steps.length+" trace entries · "+elapsed.toFixed(2)+" ms"+(result.incomplete?" · partial execution":" evaluation time")));
  for(const [i,t] of steps.slice(0,500).entries()){
    const card=el("details","trace-item"),sum=el("summary"),main=el("div","trace-main");
    card.dataset.result=String(t.reason).includes("FAILED:")?"failure":String(t.reason).includes("CAUGHT:")?"caught":"normal";
    main.append(el("div","trace-id",t.step_id),el("div","trace-type",title(t.step_type)),el("div","trace-reason",t.reason));
    sum.append(el("span","trace-step",i+1),main);card.append(sum,rawValue(t.bindings||{}));
    const event=observed[i]?.event,path=event?eventPath(event):null;
    if(path&&arr(getScopeByPath(path)?.steps).some(s=>s?.id===t.step_id))card.append(btn("Select step in graph",guarded(()=>{state.path=path;state.selected=t.step_id;refresh();$("workflow-graph").scrollIntoView({block:"nearest",behavior:"smooth"});}),"secondary compact trace-focus"));
    if(i===0)card.open=true;list.append(card);
  }
  if(steps.length>500)list.append(el("p","small muted","Showing the first 500 entries. Download the complete trace for all executions."));
  replaceContent("trace-content",list);if(result.incomplete)empty("state-content","No final state: execution did not complete.");else replaceContent("state-content",rawValue(result.state));$("download-trace").hidden=false;
}
function download(name,data){const url=URL.createObjectURL(new Blob([pretty(data)+"\n"],{type:"application/json"}));const a=el("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function initWorker(){
  state.worker?.terminate();clearTimeout(state.initTimer);state.ready=false;controls();$("engine-status").dataset.state="";$("engine-status-text").textContent="Loading WebAssembly";
  const worker=new Worker(new URL("./engine-worker.js",import.meta.url),{type:"module"});state.worker=worker;
  state.initTimer=setTimeout(()=>{if(state.worker===worker&&!state.ready){worker.terminate();$("engine-status").dataset.state="error";$("engine-status-text").textContent="WASM unavailable";status("Engine error","error","WebAssembly initialization timed out. Reload to retry.");}},30000);
  worker.onmessage=e=>{
    if(worker!==state.worker)return;
    const d=e.data;
    if(d.type==="ready"){clearTimeout(state.initTimer);state.ready=true;$("engine-status").dataset.state="ready";$("engine-status-text").textContent="WASM ready";controls();return;}
    if(d.type==="init-error"){engineError(d.error);return;}
    const p=state.pending;if(!p||p.id!==d.id)return;
    if(d.type==="workflow-event"){
      if(p.action==="workflow"&&p.revision===state.revision&&d.event){
        const record={event:d.event,elapsed:d.elapsed,snapshot:d.snapshot,snapshotOmitted:d.snapshotOmitted,pauseReason:d.pauseReason};
        state.liveEvents.push(record);state.liveCursor=state.liveEvents.length;applyLive(record);
        const row=debugPanel.add(record,!!d.paused);
        if(d.paused){
          clearTimeout(p.timer);p.timer=null;state.livePhase="paused";
          getLiveMap(state.liveStatus,pathKey(eventPath(d.event))).set(d.event.step_id,"paused");
          empty("trace-content","Execution paused. Inspect the checkpoints in the timeline.");empty("state-content","No final state yet: execution is paused.");
          status("Paused","busy",d.pauseReason==="breakpoint"?"Breakpoint hit. Continue or step into the next checkpoint.":"Paused before executing the step. Inspect variables, then continue or step.");
          openDebugStep(row);renderMonitor();debugPanel.render();
        }else repaintLive();
      }
      return;
    }
    clearTimeout(p.timer);state.pending=null;controls();
    if(p.revision!==state.revision){status("Outdated","stale","The model changed during execution. Run again.");return;}
    validation(d.validation);
    if(d.type==="error"){
      if(p.action==="workflow"){debugPanel.finish(true);state.livePhase="error";markUnfinished();partialResult(d.error);renderMonitor();renderGraph();}
      status("Execution error","error",(d.phase||"Engine")+": "+d.error+(state.liveEvents.length?" · partial trace retained.":""));
      if(d.phase==="validation")resultTab("validation");else if(p.action==="workflow")resultTab("trace");return;
    }
    if(d.blocked){if(p.action==="workflow"){debugPanel.finish(true);state.livePhase="error";renderMonitor();}status("Invalid model","error","Fix the validation errors before executing or compiling.");resultTab("validation");return;}
    if(p.action==="validate"){status("Valid","success","The Rust engine reported zero validation errors.");resultTab("validation");return;}
    if(p.action==="compile"){state.asl=d.result;replaceContent("asl-content",rawValue(d.result));$("download-asl").hidden=false;status("Compiled","success","ASL generated locally; no AWS deployment performed.");resultTab("asl");return;}
    state.trace=d.result;debugPanel.finish();state.livePhase="complete";renderMonitor();renderTrace(d.result,d.elapsed);renderGraph();status("Completed","success",arr(d.result.steps).length+" executed steps · "+d.elapsed.toFixed(2)+" ms · inspect the trace and final state.");resultTab("trace");
  };
  const engineError=error=>{clearTimeout(state.initTimer);clearTimeout(state.pending?.timer);state.pending=null;state.ready=false;if(state.livePhase==="running"||state.livePhase==="paused"){debugPanel.finish(true);state.livePhase="error";markUnfinished();partialResult(String(error));renderMonitor();renderGraph();}$("engine-status").dataset.state="error";$("engine-status-text").textContent="WASM unavailable";status("Engine error","error",String(error));controls();};
  worker.onerror=e=>engineError(e.message||"WebAssembly worker stopped.");
}
function startRunTimer(p){
  clearTimeout(p.timer);
  p.timer=setTimeout(()=>{
    if(state.pending?.id!==p.id)return;
    abortRun("Execution exceeded the browser time limit. Check for a cycle or oversized input.");
    status("Timed out","error","Execution exceeded the browser time limit. Partial trace retained when available.");
  },12000);
}
function debugCommand(command){
  const p=state.pending;if(!p?.debug)return;
  if(command==="pause"){state.worker.postMessage({type:"debug-control",id:p.id,command});return;}
  if(state.livePhase!=="paused")return;
  const e=state.liveEvents.at(-1)?.event;
  if(e?.event==="step_started")getLiveMap(state.liveStatus,pathKey(eventPath(e))).set(e.step_id,"running");
  state.livePhase="running";debugPanel.resume();startRunTimer(p);empty("trace-content","Running workflow…");empty("state-content","Running workflow…");status("Running","busy","Resuming the actual interpreter…");
  state.worker.postMessage({type:"debug-control",id:p.id,command});renderMonitor();renderGraph();
}
function dispatch(action,debug=false){
  if(!state.ready||state.pending)return;
  if(state.replayTimer!==null)stopReplay();
  try{
    syncRaw();
    if(action!=="validate"&&!current())throw Error("Create or select a workflow first.");
    const inputs=action==="workflow"?parseObject($("input-json").value,"Invalid input state"):{};
    const mocks=action==="workflow"?parseObject($("mocks-json").value,"Invalid task mocks"):{};
    const id=++state.request;
    if(action==="workflow"){resetLive(debug);state.livePhase="running";renderMonitor();state.trace=null;$("download-trace").hidden=true;$("trace-count").textContent="";empty("trace-content","Running workflow…");empty("state-content","Running workflow…");renderGraph();}
    if(action==="compile"){state.asl=null;$("download-asl").hidden=true;empty("asl-content","Compiling…");}
    const p={id,action,debug,revision:state.revision,timer:null};startRunTimer(p);
    state.pending=p;controls();status("Running","busy","Executing the actual Rust engine in WebAssembly…");notify();
    state.worker.postMessage({id,action,project:state.project,workflowIndex:state.workflowIndex,inputs,mocks,debug,breakpoints:[...breakpointSet()]});
  }catch(e){status("Input error","error",msg(e));notify(msg(e),true);}
}
async function loadExample(id){
  const example=examples[id];if(!example)return;
  const seq=++state.exampleLoad;
  const response=await fetch(new URL("./"+example.file,import.meta.url));
  if(!response.ok)throw Error("Unable to load example ("+response.status+").");
  const model=checkProject(json(await response.text(),"Example"));
  if(seq!==state.exampleLoad)return;
  state.exampleId=id;state.template=model;setProject(model);
}
async function start(){
  bindTabs($("editor-visual").parentElement,b=>{try{if(b.id==="editor-visual")syncRaw();else if(!state.rawDirty){if(state.errors.size)throw Error("Fix the highlighted inspector fields.");syncText();}tab(b.parentElement,b);notify();}catch(e){notify(msg(e),true);}});
  bindTabs($("tab-trace").parentElement,b=>tab(b.parentElement,b));
  $("project-json").addEventListener("input",()=>{state.rawDirty=true;changed();});
  $("apply-json").addEventListener("click",guarded(()=>{syncText();refresh();}));
  $("example-select").replaceChildren(option("","Imported / custom project"),...Object.entries(examples).map(([id,example])=>option(id,example.name)));$("example-select").options[0].disabled=true;$("example-select").value="order";
  $("example-select").addEventListener("change",async()=>{const id=$("example-select").value;if(state.dirty&&!confirm("Load another example? Export your changes first to keep them.")){$("example-select").value=state.exampleId;return;}try{await loadExample(id);notify("Example loaded locally.");}catch(e){$("example-select").value=state.exampleId;notify(msg(e),true);}});
  $("workflow-select").addEventListener("change",()=>{const i=Number($("workflow-select").value);try{syncRaw();state.workflowIndex=i;state.path=[];state.selected=null;changed();refresh();notify();}catch(e){$("workflow-select").value=String(state.workflowIndex);notify(msg(e),true);}});
  $("new-workflow").addEventListener("click",guarded(newWorkflow));$("add-step").addEventListener("click",guarded(addStep));
  $("up-scope").addEventListener("click",guarded(()=>{const p=state.path.pop();state.selected=p?.id??null;refresh();}));
  $("scenario").addEventListener("change",()=>applyScenario($("scenario").value));
  for(const id of ["input-json","mocks-json"])$(id).addEventListener("input",()=>{$("scenario").value="custom";$("scenario-description").textContent="Custom initial state and deterministic task mocks.";changed(false);});
  $("run-workflow").addEventListener("click",()=>dispatch("workflow"));$("debug-workflow").addEventListener("click",()=>dispatch("workflow",true));
  $("debug-step").addEventListener("click",()=>debugCommand("step"));$("debug-continue").addEventListener("click",()=>debugCommand("continue"));$("debug-pause").addEventListener("click",()=>debugCommand("pause"));$("validate-model").addEventListener("click",()=>dispatch("validate"));$("compile-workflow").addEventListener("click",()=>dispatch("compile"));
  $("replay-events").addEventListener("click",replay);$("stop-execution").addEventListener("click",()=>{if(state.replayTimer!==null)stopReplay();else abortRun("Execution stopped by user");});
  $("download-events").addEventListener("click",()=>download("ruleflow-workflow-events.json",{incomplete:!state.trace||!!state.trace.incomplete,events:state.liveEvents.map(r=>({...r.event,elapsed_ms:r.elapsed,...(state.debugMode?{snapshot:r.snapshot,snapshot_omitted:!!r.snapshotOmitted,pause_reason:r.pauseReason}:{} )}))}));
  $("download-trace").addEventListener("click",()=>{if(state.trace)download("ruleflow-workflow-trace.json",state.trace);});
  $("download-asl").addEventListener("click",()=>{if(state.asl)download("ruleflow-workflow.asl.json",state.asl);});
  $("export-project").addEventListener("click",guarded(()=>download("ruleflow-project.json",state.project)));
  $("edit-decisions").addEventListener("click",guarded(()=>openProject(state.project,"index.html")));
  $("import-project").addEventListener("click",()=>{if(!state.dirty||confirm("Replace the current project? Export it first to keep your changes."))$("file-input").click();});
  $("file-input").addEventListener("change",async()=>{const file=$("file-input").files[0];$("file-input").value="";if(!file)return;try{if(file.size>MAX_BYTES)throw Error("File exceeds 512 KiB.");setProject(json(await file.text(),"Invalid project JSON"),true);notify("Project imported locally.");}catch(e){notify(msg(e),true);}});
  $("reset-project").addEventListener("click",()=>{if(state.template&&(!state.dirty||confirm("Reset to the example project? Export edits first to keep them.")))setProject(state.template);});
  document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter"){e.preventDefault();dispatch("workflow");}});
  initWorker();
  await loadExample("order");
  const transferred=takeProject();if(transferred)setProject(transferred,true);
  if(transferred)notify("Project transferred locally from the decision editor. Choose a workflow or create a new one.");
}
start().catch(e=>notify(msg(e),true));
