import { cloneJsonValue } from './ProtocolUtils.js';
import { createProtocolSnapshot } from './SnapshotProjection.js';
import { normalizeSpriteProtocol, validateSpriteProtocol } from './SpriteProtocol.js';

export class JsonProtocol{
 constructor({engineId=`vsr-${Math.random().toString(36).slice(2,10)}`,protocolVersion=2,maxEvents=1000,maxRememberedCommands=500,idempotencyStore=null,authorizeCommand=null,requireAuthorization=false,onCommandSuccess=null,presentationAvailable=null,transactionProvider=null,requireTransactions=false,requireAtomicAck=false}={}){
  if(typeof requireAuthorization!=='boolean')throw new TypeError('requireAuthorization must be boolean.');
  if(typeof requireTransactions!=='boolean'||typeof requireAtomicAck!=='boolean')throw new TypeError('Transaction policy flags must be boolean.');
  if(requireAtomicAck&&(!requireTransactions||!transactionProvider||transactionProvider.atomicAck!==true||typeof transactionProvider.lookup!=='function'))throw new TypeError('requireAtomicAck needs requireTransactions and an atomicAck transactionProvider with lookup().');
  if(requireAuthorization&&typeof authorizeCommand!=='function')throw new TypeError('requireAuthorization needs an authorizeCommand function.');
  if(idempotencyStore!==null&&(!idempotencyStore||typeof idempotencyStore.get!=='function'||typeof idempotencyStore.set!=='function'))throw new TypeError('idempotencyStore must implement async-compatible get(key) and set(key, value).');
  Object.assign(this,{engineId,protocolVersion,maxEvents,maxRememberedCommands,idempotencyStore,authorizeCommand,requireAuthorization,onCommandSuccess,presentationAvailable,transactionProvider,requireTransactions,requireAtomicAck});
  this.stateRevision=0;this.revision=0;this.eventSequence=0;this.commandSequence=0;this.epoch=0;this.listeners=new Set();this.eventLog=[];this.commandHandlers=new Map();this.commandResults=new Map();this.dispatchQueue=Promise.resolve();this.presentationRequests=new Map();this.presentationRequestSequence=0;
 }
 subscribe(fn){if(typeof fn!=='function')throw new TypeError('Protocol listener must be a function.');this.listeners.add(fn);return()=>this.listeners.delete(fn);}
 registerCommand(name,fn){if(typeof name!=='string'||!name.trim()||typeof fn!=='function')throw new TypeError('Invalid command registration.');this.commandHandlers.set(name,fn);return()=>this.commandHandlers.delete(name);}
 createSnapshot(engine, options = {}) { return createProtocolSnapshot(engine, { ...options, protocol: this }); }
 requestPresentation(operation,payload={}, {timeoutMs=2500}={}){
  // No presentation subscriber means this Engine is running headless (HTTP API,
  // CLI, unit-test harness, or server-side execution). Presentation requests
  // must not stall Engine lifecycle waiting for a UI that cannot acknowledge.
  if(typeof this.presentationAvailable==='function'&&!this.presentationAvailable())return Promise.resolve({status:'headless',operation});
  if(typeof operation!=='string'||!operation.trim())throw new TypeError('Presentation operation must be a non-empty string.');
  if(!Number.isFinite(timeoutMs)||timeoutMs<0)throw new TypeError('Presentation timeout must be a non-negative number.');
  const requestId=id('pres',++this.presentationRequestSequence);
  return new Promise(resolve=>{
   let settled=false;
   const finish=(result)=>{if(settled)return;settled=true;clearTimeout(timer);this.presentationRequests.delete(requestId);resolve(result);};
   const timer=setTimeout(()=>finish({requestId,status:'timeout',operation}),timeoutMs);
   this.presentationRequests.set(requestId,{operation,finish});
   this.publish('presentation.request',{requestId,operation,payload:cloneJsonValue(payload),revision:this.stateRevision});
  });
 }
 acknowledge(requestId,response={}){
  if(typeof requestId!=='string')return false;
  const pending=this.presentationRequests.get(requestId);
  if(!pending)return false;
  const status=['committed','completed','cancelled','failed','error','timeout'].includes(response?.status)?response.status:'ignored';
  pending.finish({requestId,status,operation:pending.operation,result:cloneJsonValue(response)});
  return true;
 }
 cancelPresentationRequests(reason='cancelled'){
  for(const [requestId,pending] of [...this.presentationRequests])pending.finish({requestId,status:reason,operation:pending.operation});
 }
 publish(type,payload={}){
  if(typeof type!=='string'||!type.trim()||!payload||typeof payload!=='object'||Array.isArray(payload))throw new TypeError('Invalid event envelope.');
  if(type==='presentation.sprite.simulation'||type==='presentation.sprite.motion-playback'){payload=normalizeSpriteProtocol(payload);validateSpriteProtocol(payload);}
  const sequence=++this.eventSequence,safe=cloneJsonValue(payload);
  const event={protocol:'vsr',protocolVersion:this.protocolVersion,type:'event',engineId:this.engineId,protocolEpoch:this.epoch,eventId:id('evt',sequence),sequence,revision:this.stateRevision,stateRevision:this.stateRevision,timestamp:new Date().toISOString(),event:type,payload:safe??{}};
  this.eventLog.push(event);if(this.eventLog.length>this.maxEvents)this.eventLog.shift();
  for(const listener of this.listeners){try{listener(cloneJsonValue(event));}catch(error){console.error('[VSR Protocol] Event listener failed:',error);}}
  return cloneJsonValue(event);
 }
 commitState(engine,reason='state.changed'){this.stateRevision++;this.revision=this.stateRevision;const snapshot=this.createSnapshot(engine);this.publish('state.snapshot',{reason,snapshot});return cloneJsonValue(snapshot);}
 publishSnapshot(engine,reason='state.changed'){return this.commitState(engine,reason);}
 getEventsSince(rev=0){if(!Number.isInteger(rev)||rev<0)throw new TypeError('stateRevision must be non-negative.');const first=this.eventLog[0],gap=!!first&&first.stateRevision>rev+1;return{gap,protocolEpoch:this.epoch,currentRevision:this.stateRevision,currentStateRevision:this.stateRevision,events:gap?[]:this.eventLog.filter(e=>e.stateRevision>rev).map(event => cloneJsonValue(event))};}
 getEventsAfter(seq=0){if(!Number.isInteger(seq)||seq<0)throw new TypeError('sequence must be non-negative.');const first=this.eventLog[0]?.sequence??this.eventSequence+1,gap=seq<first-1;return{gap,protocolEpoch:this.epoch,currentSequence:this.eventSequence,currentStateRevision:this.stateRevision,events:gap?[]:this.eventLog.filter(e=>e.sequence>seq).map(event => cloneJsonValue(event))};}
 async #remember(key, requestFingerprint, ack) {
  const record={ requestFingerprint, ack: cloneJsonValue(ack) };
  if(this.idempotencyStore) await this.idempotencyStore.set(key, cloneJsonValue(record));
  this.commandResults.set(key, record);
  if (this.commandResults.size > this.maxRememberedCommands) {
   this.commandResults.delete(this.commandResults.keys().next().value);
  }
  return cloneJsonValue(ack);
 }
 dispatch(command, context = {}) {
  const run = this.dispatchQueue.then(() => this.#dispatch(command, context));
  this.dispatchQueue = run.then(() => undefined, () => undefined);
  return run;
 }
  async #dispatch(command, context) {
    if (!command || typeof command !== 'object' || Array.isArray(command) ||
        command.protocol !== 'vsr' || command.protocolVersion !== this.protocolVersion ||
        command.type !== 'command' || typeof command.command !== 'string') {
      throw new TypeError('Invalid VSR command envelope.');
    }
    if (typeof command.commandId !== 'string' || !command.commandId.trim()) {
      throw new TypeError('commandId is required.');
    }
    const expected = command.expectedStateRevision ?? command.expectedRevision;
    if (expected !== undefined && (!Number.isInteger(expected) || expected < 0)) {
      throw new TypeError('expectedStateRevision must be non-negative.');
    }
    if (command.payload !== undefined && (!command.payload || typeof command.payload !== 'object' || Array.isArray(command.payload))) {
      throw new TypeError('Command payload must be an object.');
    }
    const payload = command.payload === undefined ? {} : cloneJsonValue(command.payload);

    // Authenticate/authorize before consulting idempotency state.
    let authorized = true;
    if (this.authorizeCommand) {
      try {
        authorized = !!(await this.authorizeCommand({ command: command.command, payload, context }));
      } catch {
        authorized = false;
      }
    }
    const principalId = context?.principal?.id ?? context?.principalId ?? null;
    if (this.requireAuthorization && (principalId === null || String(principalId).trim() === '')) authorized = false;
    if (!authorized) {
      return {
        protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'ack',
        commandId: command.commandId, ok: false, error: { code: 'FORBIDDEN' },
        revision: this.stateRevision, stateRevision: this.stateRevision
      };
    }

    // Principal isolation prevents one caller from replaying another caller's
    // result. A command ID reused with a different payload is rejected.
    const idempotencyKey = principalId === null ? command.commandId : `${String(principalId)}:${command.commandId}`;
    const requestFingerprint = JSON.stringify({ command: command.command, payload });
    let previous = this.commandResults.get(idempotencyKey);
    if(!previous&&this.idempotencyStore){previous=await this.idempotencyStore.get(idempotencyKey);if(previous)this.commandResults.set(idempotencyKey,cloneJsonValue(previous));}
    if(!previous&&this.requireAtomicAck){previous=await this.transactionProvider.lookup({idempotencyKey,requestFingerprint});if(previous)this.commandResults.set(idempotencyKey,cloneJsonValue(previous));}
    if (previous) {
      if (previous.requestFingerprint !== requestFingerprint) {
        return {
          protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'ack',
          commandId: command.commandId, ok: false,
          error: { code: 'IDEMPOTENCY_KEY_REUSED', message: 'commandId was already used for a different command payload.' },
          revision: this.stateRevision, stateRevision: this.stateRevision
        };
      }
      return cloneJsonValue(previous.ack);
    }

    // A stale revision is not an execution result. Do not cache it under the
    // command ID; callers must refresh and explicitly decide whether to issue
    // a new mutation with a new command ID.
    if (expected !== undefined && expected !== this.stateRevision) {
      return {
        protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'ack',
        commandId: command.commandId, ok: false,
        error: { code: 'REVISION_CONFLICT', expected, actual: this.stateRevision },
        revision: this.stateRevision, stateRevision: this.stateRevision
      };
    }

    if(this.requireTransactions&&!this.transactionProvider)return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code:'TRANSACTION_REQUIRED'},revision:this.stateRevision,stateRevision:this.stateRevision});

    const handler = this.commandHandlers.get(command.command);
    if (!handler) {
      return await this.#remember(idempotencyKey, requestFingerprint, {
        protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'ack',
        commandId: command.commandId, ok: false,
        error: { code: 'UNKNOWN_COMMAND', command: command.command },
        revision: this.stateRevision, stateRevision: this.stateRevision
      });
    }

    const revisionBefore = this.stateRevision;
    let transaction=null;
    try { transaction=this.transactionProvider ? await this.transactionProvider({command:command.command,payload,context,commandId:command.commandId,idempotencyKey,requestFingerprint}) : null; }
    catch(error) { return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code:error?.code||'TRANSACTION_SETUP_FAILED',message:error?.message||String(error)},revision:this.stateRevision,stateRevision:this.stateRevision}); }
    if(transaction!==null&&(!transaction||typeof transaction.commit!=='function'||typeof transaction.rollback!=='function')) throw new TypeError('transactionProvider must return commit() and rollback() methods.');
    if(this.requireTransactions&&!transaction)return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code:'TRANSACTION_REQUIRED'},revision:this.stateRevision,stateRevision:this.stateRevision});
    if(this.requireAtomicAck&&transaction?.atomicAck!==true)return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code:'ATOMIC_ACK_REQUIRED'},revision:this.stateRevision,stateRevision:this.stateRevision});
    this.publish('command.accepted', { commandId: command.commandId, command: command.command });
    let commitAttempted=false,committed=false,successAck=null;
    try {
      const result = await handler(payload, context);
      await this.onCommandSuccess?.({ command: command.command, payload, context, revisionBefore });
      successAck={protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:true,revision:this.stateRevision,stateRevision:this.stateRevision,result:result===undefined?null:cloneJsonValue(result)};
      commitAttempted=!!transaction;
      await transaction?.commit?.(result,{ack:successAck,idempotencyKey,requestFingerprint,commandId:command.commandId});
      committed=true;
      this.publish('command.completed', { commandId: command.commandId, command: command.command });
      try{return await this.#remember(idempotencyKey,requestFingerprint,successAck);}
      catch(storeError){
       // Never report a committed mutation as a failure. Atomic providers own the
       // durable ACK and can recover it through lookup(); legacy providers get an
       // explicit degraded-durability success ACK to prevent blind retries.
       this.commandResults.set(idempotencyKey,{requestFingerprint,ack:cloneJsonValue(successAck)});
       if(this.commandResults.size>this.maxRememberedCommands)this.commandResults.delete(this.commandResults.keys().next().value);
       if(this.requireAtomicAck)return cloneJsonValue(successAck);
       const degraded={...successAck,durability:{ackPersisted:false,warning:'ACK_PERSISTENCE_FAILED'}};
       this.commandResults.set(idempotencyKey,{requestFingerprint,ack:cloneJsonValue(degraded)});
       this.publish('command.ack.persistence.failed',{commandId:command.commandId,command:command.command,code:'ACK_PERSISTENCE_FAILED'});
       return cloneJsonValue(degraded);
      }
    } catch (error) {
      if(committed)return cloneJsonValue(successAck);
      let outcomeUnknown=commitAttempted;
      if(this.requireAtomicAck&&commitAttempted){
       try{const recovered=await this.transactionProvider.lookup({idempotencyKey,requestFingerprint});if(recovered&&recovered.requestFingerprint===requestFingerprint)return cloneJsonValue(recovered.ack);outcomeUnknown=false;}catch(lookupError){error.lookupError=lookupError;}
      }
      if(transaction&&!outcomeUnknown){try{await transaction.rollback(error);}catch(rollbackError){error.rollbackError=rollbackError;error.code='ROLLBACK_FAILED';}}
      const code=outcomeUnknown?'COMMAND_OUTCOME_UNKNOWN':error?.code||'COMMAND_FAILED';
      this.publish('command.failed', {commandId:command.commandId,command:command.command,code,message:error?.message||String(error)});
      return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code,message:error?.message||String(error)},revision:this.stateRevision,stateRevision:this.stateRevision});
    }
  }

 createCommand(command, payload = {}, { commandId, expectedRevision, expectedStateRevision } = {}) {
  if (typeof command !== 'string' || !command.trim() || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
   throw new TypeError('Invalid command name or payload.');
  }
  const expected = expectedStateRevision ?? expectedRevision;
  if (expected !== undefined && (!Number.isInteger(expected) || expected < 0)) {
   throw new TypeError('expectedStateRevision must be non-negative.');
  }
  const out = { protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'command',
   commandId: commandId || id('cmd', ++this.commandSequence), command, payload: cloneJsonValue(payload) };
  if (expected !== undefined) out.expectedStateRevision = expected;
  return out;
 }
}

