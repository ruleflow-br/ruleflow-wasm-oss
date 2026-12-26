// All engine work happens here. Only the static WASM package is fetched;
// models and inputs are exchanged with this worker via postMessage.
let engine, debugSession=null;
const stringify = JSON.stringify;
const parse = JSON.parse;
const message = (err) => typeof err === "string" ? err : err instanceof Error ? err.message : String(err);

try {
  engine = await import("../pkg/ruleflow_wasm.js");
  await engine.default();
  self.postMessage({ type: "ready", modelVersion: engine.model_version() });
} catch (error) {
  self.postMessage({ type: "init-error", error: message(error) });
}

const checkpointKey=(scope,step)=>JSON.stringify([scope.map(p=>[p.parallel_step,p.branch_index]),step]);
const waitTurn=()=>new Promise(resolve=>setTimeout(resolve,0));
async function runDebug(id,workflow,project,inputs,mocks,breakpoints,start){
  const session={id,breakpoints:new Set(breakpoints||[]),mode:"step",resume:null,pausedMs:0,snapshotBytes:0};
  debugSession=session;
  try{
    const trace=await engine.simulate_workflow_debug(
      stringify(workflow),stringify(project.decisions||[]),stringify(inputs),stringify(mocks||{}),
      async raw=>{
        const checkpoint=parse(raw),event=checkpoint.event,isStart=event.event==="step_started";
        // Yield before entry so live breakpoint updates and pause requests can
        // be processed. A paused Promise suspends the Rust future itself.
        if(isStart)await waitTurn();
        const hit=isStart&&session.breakpoints.has(checkpointKey(event.scope,event.step_id));
        const paused=isStart&&(session.mode==="step"||hit);
        const bytes=new TextEncoder().encode(raw).length;
        const include=bytes<=262144&&session.snapshotBytes+bytes<=8388608;
        if(include)session.snapshotBytes+=bytes;
        const elapsed=performance.now()-start-session.pausedMs;
        const packet={type:"workflow-event",id,event,elapsed,paused,pauseReason:hit?"breakpoint":paused?"step":null,snapshotOmitted:!include};
        if(include)packet.snapshot=checkpoint.state;
        if(paused){
          const before=performance.now();
          await new Promise(resolve=>{session.resume=resolve;self.postMessage(packet);});
          session.pausedMs+=performance.now()-before;session.resume=null;
        }else self.postMessage(packet);
      }
    );
    return {result:parse(trace),elapsed:performance.now()-start-session.pausedMs};
  }finally{debugSession=null;}
}

self.addEventListener("message", async ({ data }) => {
  if(data.type==="debug-control"){
    const session=debugSession;
    if(!session||data.id!==session.id)return;
    if(data.command==="breakpoints"){session.breakpoints=new Set(data.breakpoints||[]);return;}
    if(data.command==="pause"){session.mode="step";return;}
    if((data.command==="step"||data.command==="continue")&&session.resume){
      session.mode=data.command;session.resume();
    }
    return;
  }
  if(debugSession)return;
  const { id, action, project, decisionIndex, workflowIndex, inputs, mocks, debug, breakpoints } = data;
  let validation;
  let phase = "validation";
  try {
    if (!engine) throw new Error("WebAssembly is not initialized.");
    validation = parse(engine.validate_project(stringify(project)));
    if (action === "validate" || validation.errors.length) {
      self.postMessage({ type: "result", id, validation, blocked: validation.errors.length > 0 });
      return;
    }
    if (action === "workflow" || action === "compile") {
      const workflow = project.workflows?.[workflowIndex];
      if (!workflow) throw new Error("Select an existing workflow.");
      const start = performance.now();
      phase = action === "workflow" ? "workflow evaluation" : "ASL compilation";
      if(action==="workflow"&&debug){
        const outcome=await runDebug(id,workflow,project,inputs,mocks,breakpoints,start);
        self.postMessage({type:"result",id,validation,...outcome});
        return;
      }
      const result = action === "workflow"
        ? parse(engine.simulate_workflow_observed(stringify(workflow), stringify(project.decisions || []), stringify(inputs), stringify(mocks || {}), event => {
          self.postMessage({ type: "workflow-event", id, event: parse(event), elapsed: performance.now() - start });
        }))
        : parse(engine.compile_workflow(stringify(workflow)));
      self.postMessage({ type: "result", id, validation, result, elapsed: performance.now() - start });
      return;
    }
    const decision = project.decisions[decisionIndex];
    if (!decision) throw new Error("Select an existing decision.");
    const start = performance.now();
    if (action === "run") {
      phase = "evaluation";
      const result = parse(engine.simulate_decision(stringify(decision), stringify(inputs)));
      self.postMessage({ type: "result", id, validation, result, elapsed: performance.now() - start });
    } else if (action === "tests") {
      phase = "embedded tests";
      const tests = parse(engine.run_decision_tests(stringify(decision)));
      self.postMessage({ type: "result", id, validation, tests, elapsed: performance.now() - start });
    } else {
      throw new Error("Unknown engine action.");
    }
  } catch (error) {
    self.postMessage({ type: "error", id, validation, phase, error: message(error) });
  }
});
