// SVG workflow canvas. Geometry and pointer interactions are presentation only;
// connection changes modify the canonical model in the caller.
const svg = (tag,attrs={},text) => {
  const n=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
  if(text!==undefined)n.textContent=String(text);
  return n;
};
const arr=v=>Array.isArray(v)?v:[];
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const W=190,H=74,GX=54,GY=68,M=34;
const limit=(n,min,max)=>Math.max(min,Math.min(max,n));
const short=(v,n)=>String(v).length>n?String(v).slice(0,n-1)+"…":String(v);
export const labelType=t=>({decision_task:"Decision task",service_task:"Service task",human_task:"Human task",gateway:"Gateway",parallel:"Parallel",wait:"Wait",end:"End"})[t]||String(t||"Unknown");
const icon=t=>({decision_task:"D",service_task:"S",human_task:"H",gateway:"◇",parallel:"⑂",wait:"◷",end:"✓"})[t]||"?";

// One port for each independently editable outgoing transition.
export function connections(step){
  if(!obj(step))return [];
  const out=[];
  if(step.type==="gateway"){
    arr(step.branches).forEach((b,i)=>{if(obj(b))out.push({key:"branch:"+i,label:"Branch "+(i+1),short:"B"+(i+1),target:b.next,kind:"branch"});});
    out.push({key:"default",label:"Default",short:"D",target:step.default,kind:"default"});
  }else if(step.type!=="end")out.push({key:"next",label:"Next",short:"N",target:step.next,kind:"next"});
  arr(step.catch).forEach((c,i)=>{if(obj(c))out.push({key:"catch:"+i,label:"Catch "+(i+1),short:"C"+(i+1),target:c.next,kind:"catch"});});
  if(step.type==="human_task"&&(step.deadline_seconds!==undefined||step.on_deadline!==undefined))out.push({key:"deadline",label:"Deadline",short:"DL",target:step.on_deadline,kind:"catch"});
  return out;
}
export function setConnection(step,key,target){
  if(key==="next"&&step.type!=="gateway"&&step.type!=="end")step.next=target||null;
  else if(key==="default"&&step.type==="gateway")step.default=target||"";
  else if(key==="deadline"&&step.type==="human_task"){if(target)step.on_deadline=target;else delete step.on_deadline;}
  else if(key.startsWith("branch:")&&step.type==="gateway"&&obj(step.branches?.[Number(key.slice(7))]))step.branches[Number(key.slice(7))].next=target||"";
  else if(key.startsWith("catch:")&&obj(step.catch?.[Number(key.slice(6))]))step.catch[Number(key.slice(6))].next=target||"";
  else throw Error("This transition is no longer available.");
}
function automatic(steps,start){
  const byId=new Map(steps.map(s=>[s.id,s])),depth=new Map(),queue=[];
  if(byId.has(start)){depth.set(start,0);queue.push(start);}
  for(let i=0;i<queue.length;i++){
    const id=queue[i];for(const e of connections(byId.get(id)))if(e.kind!=="catch"&&byId.has(e.target)&&!depth.has(e.target)){depth.set(e.target,depth.get(id)+1);queue.push(e.target);}
  }
  let fallback=Math.max(0,...depth.values())+1;const groups=new Map();
  for(const s of steps){if(!depth.has(s.id))depth.set(s.id,fallback++);const d=depth.get(s.id);if(!groups.has(d))groups.set(d,[]);groups.get(d).push(s);}
  const width=Math.max(620,Math.max(1,...[...groups.values()].map(a=>a.length))*(W+GX)+M*2);
  const pos=new Map();
  for(const [d,items] of groups)items.forEach((s,i)=>pos.set(s.id,{x:(width-(items.length*W+(items.length-1)*GX))/2+i*(W+GX),y:M+d*(H+GY)}));
  return pos;
}

export function createCanvas(api){
  const graph=document.getElementById("workflow-graph"),scroll=document.getElementById("graph-scroll");
  let positions=new Map(),nodes=new Map(),edgeElements=[],active=null,gesture=null,preview=null,zoom=1,scopeKey="",last=null,baseWidth=620,baseHeight=445,deferred=false;
  function xy(e){const m=graph.getScreenCTM();if(!m)return {x:0,y:0};const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());return {x:p.x,y:p.y};}
  function portPoint(id,key){
    const p=positions.get(id),step=last?.steps.find(s=>s.id===id);if(!p||!step)return null;
    const ports=connections(step),i=ports.findIndex(x=>x.key===key);
    if(i<0)return null;
    return {x:p.x+(i+1)*W/(ports.length+1),y:p.y+H};
  }
  function geometry(e){
    const a=portPoint(e.from,e.key),b=positions.get(e.target),p=positions.get(e.from);
    if(!a||!b||!p)return null;
    const bx=b.x+W/2,by=b.y;
    if(by>a.y+15){const mid=(a.y+by)/2;return {d:`M ${a.x} ${a.y+7} V ${mid} H ${bx} V ${by-9}`,x:(a.x+bx)/2,y:mid-7};}
    // Backward, same-level, and self-loop transitions take a visible side route.
    const side=Math.max(p.x+W,b.x+W)+29,top=b.y-22;
    return {d:`M ${a.x} ${a.y+7} V ${a.y+24} H ${side} V ${top} H ${bx} V ${by-9}`,x:side-13,y:(a.y+top)/2};
  }
  function redrawLines(){
    for(const e of edgeElements){const geo=geometry(e);if(!geo)continue;e.path.setAttribute("d",geo.d);e.text.setAttribute("x",geo.x);e.text.setAttribute("y",geo.y);}
  }
  function size(){
    const a=[...positions.values()];
    baseWidth=Math.max(620,...a.map(p=>p.x+W+M+30));
    baseHeight=Math.max(375,...a.map(p=>p.y+H+M+20));
    graph.setAttribute("viewBox",`0 0 ${baseWidth} ${baseHeight}`);
    graph.setAttribute("width",Math.round(baseWidth*zoom));
    graph.setAttribute("height",Math.round(baseHeight*zoom));
    document.getElementById("zoom-label").textContent=Math.round(zoom*100)+"%";
  }
  function updateHint(){
    const label=document.getElementById("connection-hint");
    label.textContent=active?`Connect ${active.from} · ${active.label}: select a target node, or drag to it.`:"Drag a node to move it. Drag an output port to another node, or select the port and then the target.";
    document.getElementById("cancel-connection").hidden=!active;
    document.getElementById("disconnect-connection").hidden=!active||!active.target;
    graph.classList.toggle("connecting",!!active);
    for(const n of nodes.values())n.classList.toggle("connection-target",!!active);
  }
  function cancel(){active=null;gesture=null;preview?.remove();preview=null;updateHint();}
  function begin(id,port){
    if(!api.canEdit())return;
    active={from:id,...port};preview?.remove();
    preview=svg("path",{class:"edge-preview",fill:"none"});
    graph.insertBefore(preview,graph.querySelector(".flow-node"));updateHint();
  }
  function clearPreview(){preview?.remove();preview=null;}
  function connectTo(target){
    if(!active||!target)return;
    const {from,key}=active;cancel();api.connect(from,key,target);
  }
  function save(id,p){positions.set(id,{x:Math.round(p.x),y:Math.round(p.y)});api.save(id,positions.get(id));size();}
  function pointerDownNode(e,id){
    if(e.button!==0||e.target.closest?.(".output-port, .breakpoint-control"))return;
    if(active){e.preventDefault();connectTo(id);return;}
    if(!api.canEdit())return;
    const p=positions.get(id),start=xy(e);
    gesture={kind:"move",id,pointerId:e.pointerId,start,original:{...p},moved:false};
    graph.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function pointerDownPort(e,id,port){
    if(e.button!==0)return;e.stopPropagation();e.preventDefault();
    if(!api.canEdit())return;
    begin(id,port);gesture={kind:"connect",pointerId:e.pointerId,start:xy(e),moved:false};graph.setPointerCapture(e.pointerId);
  }
  graph.addEventListener("pointermove",e=>{
    if(!gesture&&active){
      const start=portPoint(active.from,active.key),p=xy(e);if(start&&preview)preview.setAttribute("d",`M ${start.x} ${start.y} C ${start.x} ${start.y+52} ${p.x} ${p.y-52} ${p.x} ${p.y}`);return;
    }
    if(!gesture||e.pointerId!==gesture.pointerId)return;
    const p=xy(e),dx=p.x-gesture.start.x,dy=p.y-gesture.start.y;
    if(Math.abs(dx)+Math.abs(dy)>3)gesture.moved=true;
    if(gesture.kind==="move"){
      if(!gesture.moved)return;
      const pos={x:limit(gesture.original.x+dx,12,Math.max(12,baseWidth-W-5)),y:limit(gesture.original.y+dy,12,Math.max(12,baseHeight-H-5))};
      positions.set(gesture.id,pos);nodes.get(gesture.id)?.setAttribute("transform",`translate(${pos.x},${pos.y})`);redrawLines();
      graph.classList.add("dragging");
    }else {
      const start=portPoint(active?.from,active?.key);
      if(start&&preview)preview.setAttribute("d",`M ${start.x} ${start.y} C ${start.x} ${start.y+52} ${p.x} ${p.y-52} ${p.x} ${p.y}`);
    }
  });
  graph.addEventListener("pointerup",e=>{
    if(!gesture||gesture.pointerId!==e.pointerId)return;
    const action=gesture;gesture=null;graph.classList.remove("dragging");
    if(graph.hasPointerCapture(e.pointerId))graph.releasePointerCapture(e.pointerId);
    if(action.kind==="move"){
      if(action.moved){save(action.id,positions.get(action.id));api.select(action.id);}
      else api.select(action.id);
    }else if(action.moved){
      const target=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-step]")?.getAttribute("data-step");
      if(target)connectTo(target);else cancel();
    }
    if(deferred){deferred=false;api.refresh();}
  });
  graph.addEventListener("pointercancel",()=>{
    if(gesture?.kind==="move"){positions.set(gesture.id,gesture.original);nodes.get(gesture.id)?.setAttribute("transform",`translate(${gesture.original.x},${gesture.original.y})`);redrawLines();}
    graph.classList.remove("dragging");cancel();if(deferred){deferred=false;api.refresh();}
  });
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&active)cancel();});
  document.getElementById("cancel-connection").addEventListener("click",cancel);
  document.getElementById("disconnect-connection").addEventListener("click",()=>{if(!active)return;const {from,key}=active;cancel();api.connect(from,key,null);});
  document.getElementById("auto-layout").addEventListener("click",()=>{if(!api.canEdit())return;cancel();api.reset();api.refresh();});
  function setZoom(v){zoom=limit(v,.4,2);size();}
  document.getElementById("zoom-in").addEventListener("click",()=>setZoom(zoom+.1));
  document.getElementById("zoom-out").addEventListener("click",()=>setZoom(zoom-.1));
  document.getElementById("fit-graph").addEventListener("click",()=>{setZoom(Math.min(1,(scroll.clientWidth-12)/baseWidth,(scroll.clientHeight-12)/baseHeight));scroll.scrollTop=0;scroll.scrollLeft=0;});
  function render(model){
    if(gesture){deferred=true;return;}
    if(scopeKey!==model.key){cancel();zoom=1;scopeKey=model.key;}
    last=model;graph.replaceChildren();nodes=new Map();edgeElements=[];preview=null;
    const steps=model.steps.filter(s=>obj(s)&&typeof s.id==="string").slice(0,100);
    last={...model,steps};
    document.getElementById("graph-empty").hidden=steps.length>0;graph.toggleAttribute("hidden",!steps.length);
    if(!steps.length){cancel();return;}
    positions=automatic(steps,model.start);
    for(const s of steps){const p=model.layout.get(s.id);if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))positions.set(s.id,{x:limit(p.x,12,16000),y:limit(p.y,12,16000)});}
    size();
    const defs=svg("defs"),marker=svg("marker",{id:"arrow",markerWidth:8,markerHeight:8,refX:7,refY:3.5,orient:"auto",markerUnits:"strokeWidth"});
    marker.append(svg("path",{d:"M0 0 L7 3.5 L0 7 z",class:"arrow"}));defs.append(marker);graph.append(defs);
    const ids=new Set(steps.map(s=>s.id));
    for(const s of steps)for(const p of connections(s)){
      if(!ids.has(p.target))continue;
      const e={from:s.id,...p,path:svg("path",{class:"edge "+(p.kind==="catch"?"catch ":"")+(model.liveEdges.has(s.id+"\u0000"+p.key)?"live-edge":"")}),text:svg("text",{class:"edge-label"},p.label)};
      edgeElements.push(e);graph.append(e.path,e.text);
    }
    redrawLines();
    if(active){preview=svg("path",{class:"edge-preview",fill:"none"});graph.append(preview);}
    for(const s of steps){
      const p=positions.get(s.id),status=model.status.get(s.id)||"",selected=model.selected===s.id,start=model.start===s.id;
      const run=status==="executed"||status==="caught",type=labelType(s.type);
      const n=svg("g",{transform:`translate(${p.x},${p.y})`,class:"flow-node"+(selected?" selected":"")+(status?" "+status:"")+(start?" start":""),"data-type":s.type,"data-step":s.id,role:"button",tabindex:0,"aria-label":"Step "+s.id+" ("+type+")"+(start?", start":"")+(run?", executed":status?", "+status:""),"aria-pressed":String(selected)});
      n.append(svg("title",{},s.id+" · "+type),svg("rect",{width:W,height:H,rx:9,class:"node-rect"}),svg("rect",{x:11,y:12,width:34,height:34,rx:8,class:"node-icon-bg"}),svg("text",{x:28,y:29,class:"node-icon"},icon(s.type)),svg("text",{x:54,y:23,class:"node-id"},short(s.id,18)),svg("text",{x:54,y:40,class:"node-type"},type+(s.type==="parallel"?" · "+arr(s.branches).length:"")),svg("text",{x:54,y:56,class:status?"node-status":"node-start"},status?status.toUpperCase():start?"START":""));
      n.append(svg("circle",{cx:W/2,cy:0,r:6,class:"input-port","aria-hidden":"true"}));
      const breakpoint=model.breakpoints?.has(s.id)||false;
      const breakpointButton=svg("g",{transform:`translate(${W-14},14)`,class:"breakpoint-control"+(breakpoint?" enabled":""),role:"button",tabindex:0,"aria-label":(breakpoint?"Remove":"Add")+" breakpoint "+s.id,"aria-pressed":String(breakpoint),"data-breakpoint":s.id});
      breakpointButton.append(svg("title",{},breakpoint?"Remove breakpoint":"Add breakpoint"),svg("circle",{r:7}));
      breakpointButton.addEventListener("pointerdown",e=>e.stopPropagation());
      breakpointButton.addEventListener("click",e=>{e.stopPropagation();api.toggleBreakpoint(s.id);});
      breakpointButton.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();e.stopPropagation();api.toggleBreakpoint(s.id);}});
      n.append(breakpointButton);
      const ports=connections(s);
      ports.forEach((port,i)=>{
        const px=(i+1)*W/(ports.length+1);
        const group=svg("g",{transform:`translate(${px},${H})`,class:"output-port",role:"button",tabindex:0,"aria-label":`Connect ${s.id} ${port.label}`,"data-port":port.key});
        group.append(svg("title",{},port.label+" → "+(port.target||"Not connected")),svg("circle",{r:7,class:port.target?"port-connected":"port-empty"}),svg("text",{y:-11,class:"port-label"},port.short));
        group.addEventListener("pointerdown",e=>pointerDownPort(e,s.id,port));group.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();e.stopPropagation();begin(s.id,port);}});
        n.append(group);
      });
      n.addEventListener("pointerdown",e=>pointerDownNode(e,s.id));
      // Keyboard operation and click-to-connect serve as non-drag alternatives.
      n.addEventListener("keydown",e=>{
        if(e.target.closest?.(".output-port, .breakpoint-control"))return;
        if(e.key==="Enter"||e.key===" "){e.preventDefault();if(active)connectTo(s.id);else api.select(s.id);}
        else if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)&&api.canEdit()){
          e.preventDefault();const q=positions.get(s.id),amount=e.shiftKey?30:8;
          save(s.id,{x:limit(q.x+(e.key==="ArrowLeft"?-amount:e.key==="ArrowRight"?amount:0),12,16000),y:limit(q.y+(e.key==="ArrowUp"?-amount:e.key==="ArrowDown"?amount:0),12,16000)});
          const p2=positions.get(s.id);n.setAttribute("transform",`translate(${p2.x},${p2.y})`);redrawLines();
        }
      });
      nodes.set(s.id,n);graph.append(n);
    }
    if(active&&!ids.has(active.from))cancel();else updateHint();
  }
  return {render,cancel};
}
