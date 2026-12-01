import {AuthoritativeSpriteSimulation,serializeSpriteSimulationInput,deserializeSpriteSimulationInput,reviveSpriteSimulationResult} from './SpriteSimulationWorkerEngine.js';
import {SPRITE_SIMULATION_PROTOCOL_VERSION} from './SpriteSimulationWorker.js';
export class SpriteSimulationWorkerBackend{
 constructor({workerFactory,forceSynchronous=false}={}){
  this.hasInjectedWorkerFactory=typeof workerFactory==='function';
  this.workerFactory=workerFactory||(()=>new Worker(new URL('./SpriteSimulationWorker.js',import.meta.url),{type:'module',name:'sprite-authoritative-simulation'}));this.forceSynchronous=forceSynchronous;this.worker=null;this.pending=new Map();this.requestId=0;this.frameId=0;this.simulationVersion=0;this.queue=Promise.resolve();this.failed=false;this.disposed=false;this.generation=0;
 }
 #fallback(input,options){let canonical=input;try{canonical=deserializeSpriteSimulationInput(serializeSpriteSimulationInput(input));}catch{}return new AuthoritativeSpriteSimulation(options).run(canonical);}
 #settle(e,method,value){if(e.settled)return;e.settled=true;e[method](value);}
 #terminate(){const w=this.worker;this.worker=null;try{w?.terminate?.();}catch{}}
 #fail(error){this.failed=true;this.#terminate();for(const e of this.pending.values())this.#settle(e,'reject',error);this.pending.clear();}
 #ensureWorker(){
  if(this.worker)return this.worker;if(this.forceSynchronous||this.failed||this.disposed||(!this.hasInjectedWorkerFactory&&typeof Worker==='undefined'))return null;
  try{const w=this.workerFactory();w.addEventListener('message',e=>this.#onMessage(e.data));w.addEventListener('error',e=>this.#fail(new Error(e.message||'Sprite Worker error')));w.addEventListener('messageerror',()=>this.#fail(new Error('Sprite Worker messageerror')));this.worker=w;return w;}catch{this.failed=true;return null;}
 }
 #onMessage(m){
  const e=this.pending.get(m?.requestId);if(!e)return;
  if(e.generation!==this.generation){this.pending.delete(m.requestId);this.#settle(e,'reject',new Error('Sprite simulation invalidated by reset'));return;}
  if(m.protocolVersion!==SPRITE_SIMULATION_PROTOCOL_VERSION||m.frameId!==e.frameId||m.simulationVersion!==e.simulationVersion){this.pending.delete(m.requestId);this.#settle(e,'reject',new Error('Invalid or stale Sprite simulation response'));return;}
  this.pending.delete(m.requestId);
  if(m.type==='error'){const error=new Error(m.error?.message||'Sprite Worker simulation failed');this.#settle(e,'reject',error);this.#fail(error);return;}
  if(m.type!=='result'){const error=new Error('Unexpected Sprite simulation response');this.#settle(e,'reject',error);this.#fail(error);return;}
  try{this.#settle(e,'resolve',reviveSpriteSimulationResult(m.result));}catch(error){const wrapped=new Error(`Malformed Sprite simulation result: ${error.message}`);this.#settle(e,'reject',wrapped);this.#fail(wrapped);}
 }
 run(input,options={}){
  const generation=this.generation;
  const execute=async()=>{
   if(this.disposed||generation!==this.generation)throw new Error('Sprite simulation invalidated by reset or disposal');
   const w=this.#ensureWorker();if(!w)return this.#fallback(input,options);
   let dto;try{dto=serializeSpriteSimulationInput(input);}catch{return this.#fallback(input,options);}
   const requestId=++this.requestId,frameId=++this.frameId,simulationVersion=++this.simulationVersion;
   return new Promise((resolve,reject)=>{
    const e={generation,frameId,simulationVersion,input,options,resolve,reject,settled:false};this.pending.set(requestId,e);
    try{w.postMessage({protocolVersion:SPRITE_SIMULATION_PROTOCOL_VERSION,type:'simulate',requestId,frameId,simulationVersion,options,input:dto});}
    catch(error){this.pending.delete(requestId);this.#fail(error);try{this.#settle(e,'resolve',this.#fallback(input,options));}catch(fallbackError){this.#settle(e,'reject',fallbackError);}}
   });
  };
  const p=this.queue.then(execute);this.queue=p.catch(()=>{});return p;
 }
 invalidate(reason='reset'){
  if(this.disposed)return;this.generation++;this.#terminate();const error=new Error(`Sprite simulation invalidated by ${reason}`);
  for(const e of this.pending.values())this.#settle(e,'reject',error);this.pending.clear();this.failed=false;
 }
 dispose(){if(this.disposed)return;this.invalidate('disposal');this.disposed=true;}
}
export function getSpriteSimulationWorkerBackend(engine){engine.spriteSimulationWorkerBackend??=new SpriteSimulationWorkerBackend();return engine.spriteSimulationWorkerBackend;}
export function disposeSpriteSimulationWorker(engine){engine.spriteSimulationWorkerBackend?.dispose();engine.spriteSimulationWorkerBackend=null;}
export function resetSpriteSimulationWorker(engine){engine.spriteSimulationWorkerBackend?.invalidate('engine reset');}
