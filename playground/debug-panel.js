// Timeline of real step occurrences and scoped state snapshots. No workflow
// semantics are evaluated here; data comes solely from interpreter checkpoints.
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
const svg=(tag,attrs)=>{const n=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const key=(e,id)=>JSON.stringify([e.scope,id]);
const scopeName=e=>(e.scope||[]).map(s=>s.parallel_step+" / Branch "+(s.branch_index+1)).join(" / ")||"Root";
const ms=v=>Number(v).toFixed(2)+" ms";
const json=v=>JSON.stringify(v,null,2);
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const composite=v=>v!==null&&typeof v==="object";
function differences(before,after){
  const changes=[];
  function walk(a,b,path,aHas=true,bHas=true){
    if(changes.length>=151)return;
    if(aHas&&bHas&&JSON.stringify(a)===JSON.stringify(b))return;
    if(aHas&&bHas&&composite(a)&&composite(b)&&Array.isArray(a)===Array.isArray(b)){
      for(const k of new Set([...Object.keys(a),...Object.keys(b)]))walk(a[k],b[k],path+"/"+k.replace(/~/g,"~0").replace(/\//g,"~1"),has(a,k),has(b,k));
    }else changes.push({path:path||"/",before:a,after:b,kind:!aHas?"added":!bHas?"removed":"changed"});
  }
  walk(before,after,"");return changes;
}
export function createDebugPanel(openStep){
  let rows=[],active=new Map(),selected=null,mode="changes",lastElapsed=0,debug=false,ended=false;
  const body=$("timeline-rows"),view=$("variable-content"),detail=$("variable-step"),tabs=[...document.querySelectorAll("[data-variable-view]")];
  function reset(debugging=false){
    rows=[];active=new Map();selected=null;mode="changes";lastElapsed=0;debug=debugging;ended=false;render();
  }
  function add(record,paused=false){
    const e=record.event,started=e.event==="step_started",id=started?e.step_id:e.trace.step_id,k=key(e,id);
    lastElapsed=Math.max(lastElapsed,record.elapsed);
    let row;
    if(started){
      row={index:rows.length,id,scope:e.scope,type:e.step_type,start:record.elapsed,finish:null,reason:paused?"Paused before step":"Running",before:record.snapshot,beforeOmitted:record.snapshotOmitted,after:undefined,afterOmitted:false,status:paused?"paused":"running"};
      rows.push(row);active.set(k,row);
    }else{
      row=active.get(k);
      if(!row)return;
      row.finish=record.elapsed;row.reason=e.trace.reason;row.after=record.snapshot;row.afterOmitted=record.snapshotOmitted;
      row.status=String(row.reason).includes("FAILED:")?"failed":String(row.reason).includes("CAUGHT:")?"caught":"executed";
      row.bindings=e.trace.bindings;
    }
    if(paused||selected===null)selected=row.index;
    return row;
  }
  function finish(interrupted=false){
    ended=true;
    if(interrupted)for(const row of rows)if(row.status==="running"||row.status==="paused"){row.status="failed";row.reason="Interrupted (no completed trace)";}
    render();
  }
  function resume(){for(const row of rows)if(row.status==="paused"){row.status="running";row.reason="Running";}render();}
  function showRow(i,focus=true){selected=i;if(focus)openStep(rows[i]);render();}
  function render(){
    $("timeline-count").textContent=rows.length+(rows.length===1?" step":" steps");
    $("timeline-time").textContent=rows.length?ms(lastElapsed)+" active elapsed":"—";
    body.replaceChildren();
    if(!rows.length){body.append(el("p","empty-state","Run or debug a workflow to inspect step timing."));}
    const from=Math.max(0,rows.length-500),visible=rows.slice(from);
    if(selected!==null&&selected<from)visible.unshift(rows[selected]);
    if(from)body.append(el("p","small muted","Showing the latest 500 step occurrences. Export events for the complete record."));
    for(const row of visible){
      const button=el("button","timeline-row");button.type="button";button.dataset.occurrence=String(row.index);button.dataset.state=row.status;button.setAttribute("aria-pressed",String(selected===row.index));
      button.setAttribute("aria-label","Inspect "+row.id+" occurrence "+(row.index+1)+" · "+scopeName(row));
      const label=el("span","timeline-label");label.append(el("strong","",row.id),el("span","small muted",scopeName(row)));
      const bar=svg("svg",{viewBox:"0 0 100 10",preserveAspectRatio:"none","aria-hidden":"true"});
      bar.append(svg("rect",{x:0,y:1,width:100,height:8,rx:2,class:"timeline-track"}));
      const end=row.finish??lastElapsed,total=Math.max(lastElapsed,0.001);
      const x=Math.min(99,row.start/total*100),width=Math.max(1,Math.min(100-x,(end-row.start)/total*100));
      bar.append(svg("rect",{x,y:1,width,height:8,rx:1,class:"timeline-bar"}));
      const time=el("span","timeline-timing");time.append(el("strong","mono",ms(row.start)),el("span","small muted",row.finish===null?(ended?"No finish":row.status==="paused"?"Paused":"In progress"):ms(Math.max(0,row.finish-row.start))));
      const status=el("span","timeline-status",row.reason);
      button.append(label,bar,time,status);button.addEventListener("click",()=>showRow(row.index));body.append(button);
    }
    renderVariables();
  }
  function renderVariables(){
    for(const tab of tabs){const on=tab.dataset.variableView===mode;tab.setAttribute("aria-pressed",String(on));}
    view.replaceChildren();const row=rows[selected];
    if(!row){detail.textContent="Select a timeline step.";view.append(el("p","empty-state","Debug a workflow to capture scoped variable snapshots."));return;}
    detail.textContent=row.id+" · "+scopeName(row)+" · occurrence "+(row.index+1);
    if(!debug){
      view.append(el("p","small muted","Run Debug workflow to inspect before/after state. This run captured trace bindings only."));
      if(row.bindings!==undefined)view.append(el("pre","raw-json",json(row.bindings)));
      return;
    }
    if(mode==="before"||mode==="after"){
      const value=row[mode],omitted=row[mode+"Omitted"];
      view.append(value!==undefined?el("pre","raw-json",json(value)):el("p","empty-state",omitted?"Snapshot exceeded the local capture budget.":"No "+mode+" snapshot yet."));return;
    }
    if(row.before===undefined||row.after===undefined){
      view.append(el("p","empty-state",row.beforeOmitted||row.afterOmitted?"A snapshot exceeded the local capture budget.":"Execute this step to compare its before and after state."));
      if(row.before!==undefined)view.append(el("pre","raw-json",json(row.before)));return;
    }
    const changes=differences(row.before,row.after);
    if(!changes.length){view.append(el("p","empty-state","No variables changed in this step."));return;}
    for(const item of changes.slice(0,150)){
      const div=el("div","variable-change");div.dataset.change=item.kind;
      div.append(el("strong","mono",item.path),el("span","small",item.kind.toUpperCase()));
      if(item.kind!=="added")div.append(el("pre","variable-old",json(item.before)));
      if(item.kind!=="removed")div.append(el("pre","variable-new",json(item.after)));
      view.append(div);
    }
    if(changes.length>150)view.append(el("small","muted","Showing the first 150 changes. Inspect Before or After for the full captured state."));
  }
  for(const tab of tabs)tab.addEventListener("click",()=>{mode=tab.dataset.variableView;renderVariables();});
  return {reset,add,render,finish,showRow,resume};
}
