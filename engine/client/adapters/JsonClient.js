import { normalizeSpriteProtocol, validateSpriteProtocol } from '../../protocol/JsonProtocol.js';
/**
 * JSON-only client transport. It has no Engine import or Engine reference.
 * A host may be local, worker-backed, HTTP, or WebSocket as long as it
 * implements request(JSON) and subscribe(listener).
 */
import { JsonStateStore } from '../state/JsonStateStore.js';
import { validateMotionLUTProtocol, validateMotionLifecycleProtocol } from '../../protocol/JsonProtocol.js';

const finiteMotion=n=>Number.isFinite(n);
const motionVec=(v,n,label)=>{if(!Array.isArray(v)||v.length!==n||!v.every(finiteMotion))throw new TypeError(label+' must be a finite vector');return v.slice();};
const motionNormQ=q=>{const a=motionVec(q,4,'quaternion'),m=Math.hypot(...a);if(m<1e-12)throw new TypeError('Quaternion must be non-zero');return a.map(x=>x/m);};
const motionLerp=(a,b,u)=>a.map((x,i)=>x+(b[i]-x)*u);
function motionHermite(p0,v0,p1,v1,dt,u){const u2=u*u,u3=u2*u,h00=2*u3-3*u2+1,h10=u3-2*u2+u,h01=-2*u3+3*u2,h11=u3-u2;return p0.map((x,i)=>h00*x+h10*dt*v0[i]+h01*p1[i]+h11*dt*v1[i]);}
function motionHermiteDerivative(p0,v0,p1,v1,dt,u){const u2=u*u,h00=(6*u2-6*u)/dt,h10=3*u2-4*u+1,h01=(-6*u2+6*u)/dt,h11=3*u2-2*u;return p0.map((x,i)=>h00*x+h10*v0[i]+h01*p1[i]+h11*v1[i]);}
function sampleClientMotionTrack(track,time,{interpolation='linear'}={}){if(!track?.samples?.length||!finiteMotion(time))throw new TypeError('Track and finite time required');const a=track.samples;if(time<=a[0].t)return structuredClone(a[0]);if(time>=a.at(-1).t)return structuredClone(a.at(-1));let lo=0,hi=a.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(a[m].t<=time)lo=m;else hi=m;}const A=a[lo],B=a[hi],dt=B.t-A.t,u=(time-A.t)/dt;const p=interpolation==='hermite'&&A.v&&B.v?motionHermite(A.p,A.v,B.p,B.v,dt,u):motionLerp(A.p,B.p,u);const v=interpolation==='hermite'&&A.v&&B.v?motionHermiteDerivative(A.p,A.v,B.p,B.v,dt,u):A.v&&B.v?motionLerp(A.v,B.v,u):undefined;let q=B.q.slice(),qa=A.q.slice();if(qa.reduce((sum,x,i)=>sum+x*q[i],0)<0)q=q.map(x=>-x);const dot=qa.reduce((sum,x,i)=>sum+x*q[i],0);let rot;if(dot>.9995)rot=motionNormQ(motionLerp(qa,q,u));else{const theta=Math.acos(Math.max(-1,Math.min(1,dot))),sin=Math.sin(theta);rot=motionNormQ(qa.map((x,i)=>x*Math.sin((1-u)*theta)/sin+q[i]*Math.sin(u*theta)/sin));}return{t:time,p,v,q:rot,w:motionLerp(A.w,B.w,u),s:motionLerp(A.s,B.s,u),...(A.origin===B.origin&&A.origin!==undefined?{origin:A.origin}:{}),...(u<1?A.state!==undefined?{state:A.state}:{}:B.state!==undefined?{state:B.state}:{})};}
class ClientMotionLUTPlayer{constructor(lut){if(lut?.kind!=='motion-lut'||!Array.isArray(lut.tracks))throw new TypeError('Client motion player requires a motion-lut payload');this.lut=lut;this.time=lut.simulation.startTime;this.paused=false;}seek(t){const {startTime,endTime}=this.lut.simulation;if(!finiteMotion(t))throw new TypeError('Seek time must be finite');this.time=Math.max(startTime,Math.min(endTime,t));return this.sample(this.time);}sample(t=this.time){return Object.fromEntries(this.lut.tracks.map(track=>[track.bodyId,sampleClientMotionTrack(track,t,{interpolation:this.lut.sampling.interpolation})]));}pause(){this.paused=true;}resume(){this.paused=false;}reset(){this.time=this.lut.simulation.startTime;this.paused=false;return this.sample(this.time);}advance(delta){if(!finiteMotion(delta)||delta<0)throw new TypeError('advance delta must be non-negative');if(!this.paused)this.time=Math.min(this.lut.simulation.endTime,this.time+delta);return this.sample(this.time);}eventsAt(t,{epsilon=1e-6}={}){return this.lut.events.filter(e=>Math.abs((e.time??e.t)-t)<=epsilon);}}
\nconst deepEqualTimeline = (a, b) => {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ak = Object.keys(a), bk = Object.keys(b);
  return ak.length === bk.length && ak.every(key => Object.hasOwn(b, key) && deepEqualTimeline(a[key], b[key]));
};
export function evaluateSpriteEasing(easing, progress) {
  const t = Math.max(0, Math.min(1, Number(progress) || 0));
  switch (easing) {
    case 'linear': return t;
    case 'ease_in': return t * t;
    case 'ease_out': return 1 - (1 - t) * (1 - t);
    case 'ease_in_out': return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case 'sin_in': return 1 - Math.cos((t * Math.PI) / 2);
    case 'sin_out': return Math.sin((t * Math.PI) / 2);
    case 'sin_in_out': return -(Math.cos(Math.PI * t) - 1) / 2;
    case 'step': return t >= 1 ? 1 : 0;
    default: throw new TypeError(`Unsupported Sprite easing: ${String(easing)}`);
  }
}

export function sampleSpriteTransformTrajectoryV2(trajectory, simulationTime, fallback={rotate:0,scale:1,origin:'center'}) {
  const keys=trajectory?.transformTrajectory;
  const includeOrigin=Array.isArray(keys)&&keys.some(key=>Object.hasOwn(key,'origin'));
  const make=(rotate,scale,origin)=>includeOrigin?{rotate,scale,origin:origin||fallback.origin||'center'}:{rotate,scale};
  if(!Array.isArray(keys)||!keys.length)return make(Number(fallback.rotate||0),Number(fallback.scale||1),fallback.origin);
  const time=Math.max(0,Math.min(Number(simulationTime),trajectory.endTime));
  const right=keys.findIndex(key=>key.time>=time);
  if(right<=0)return make(keys[0].rotate,keys[0].scale,keys[0].origin);
  if(right<0)return make(keys.at(-1).rotate,keys.at(-1).scale,keys.at(-1).origin);
  const a=keys[right-1],b=keys[right],span=Math.max(1e-9,b.time-a.time),t=Math.max(0,Math.min(1,(time-a.time)/span));
  return make(a.rotate+(b.rotate-a.rotate)*t,a.scale+(b.scale-a.scale)*t,b.origin||a.origin);
}
export function sampleSpriteTrajectoryV2(trajectory, spriteId, simulationTime) {
  if (trajectory?.protocolVersion !== 2 || typeof trajectory.trajectoryId !== 'string' || !Array.isArray(trajectory.trajectories?.[spriteId])) throw new TypeError('Invalid authoritative Sprite trajectory v2.');
  const segments = trajectory.trajectories[spriteId];
  const time = Math.max(trajectory.startTime, Math.min(trajectory.endTime, Number(simulationTime)));
  const segment = [...segments].reverse().find(item => time >= item.startTime - 1e-9) || segments[0];
  if (!segment) throw new TypeError(`Trajectory ${spriteId} has no segments.`);
  const duration = Math.max(1e-9, segment.endTime - segment.startTime);
  const t = Math.max(0, Math.min(1, (time - segment.startTime) / duration));
  if (segment.type === 'bezier') {
    const u = evaluateSpriteEasing(segment.easing || 'linear', t), v=1-u;
    const p=segment.controlPoints;
    return [0,1,2].map(axis=>v*v*v*p[0][axis]+3*v*v*u*p[1][axis]+3*v*u*u*p[2][axis]+u*u*u*p[3][axis]);
  }
  if (segment.type === 'physics') {
    const dt=Math.max(0,Math.min(duration,time-segment.startTime));
    if(Number(segment.linearDamping)>0&&segment.acceleration.every(value=>Math.abs(value)<1e-12)){if(time>=segment.endTime-1e-9&&Array.isArray(segment.finalPosition))return [...segment.finalPosition];const k=Number(segment.linearDamping),factor=(1-Math.exp(-k*dt))/k;return segment.initialPosition.map((value,axis)=>value+segment.initialVelocity[axis]*factor);}
    if(time>=segment.endTime-1e-9&&Array.isArray(segment.finalPosition))return [...segment.finalPosition];
    return segment.initialPosition.map((value,axis)=>value+segment.initialVelocity[axis]*dt+0.5*segment.acceleration[axis]*dt*dt);
  }
  throw new TypeError(`Unsupported authoritative trajectory segment type: ${String(segment.type)}`);
}
export function getSpriteTrajectoryAck(trajectory, spriteId, presentedThroughTime, presentedSegmentIds) {
  if (trajectory?.protocolVersion !== 2 || !Array.isArray(trajectory.trajectories?.[spriteId])) throw new TypeError('Invalid authoritative Sprite trajectory v2.');
  const required=trajectory.presentation.requiredSegments;
  if(!Array.isArray(required)||required.some(id=>typeof id!=='string')||!Array.isArray(presentedSegmentIds)||presentedSegmentIds.some(id=>typeof id!=='string'))throw new TypeError('Trajectory segment presentation identities are invalid.');
  const lastSegmentId=trajectory.trajectories[spriteId].at(-1)?.segmentId;
  if(!lastSegmentId)throw new TypeError('Sprite trajectory has no terminal segment.');
  if(!required.every(id=>presentedSegmentIds.includes(id))||!presentedSegmentIds.includes(lastSegmentId))throw new TypeError('Cannot ACK a trajectory before all required segments are actually presented.');
  if(!Number.isFinite(presentedThroughTime)||presentedThroughTime<trajectory.endTime)throw new TypeError('Cannot ACK before terminal presentation time.');
  return {spriteId,motionId:trajectory.motionId,trajectoryId:trajectory.trajectoryId,status:'completed',lastSegmentId,presentedThroughTime,presentedSegmentIds:[...presentedSegmentIds]};
}
const timestampFromSnapshot = snapshot => {
  const parsed = Date.parse(snapshot?.createdAt || '');
  return Number.isFinite(parsed) ? parsed : Date.now();
};



/** Host/client-side playback helper for canonical authoritative motion LUTs. */
export function createSpriteMotionLUTPlayer(payload) {
  validateMotionLUTProtocol(payload);
  return new ClientMotionLUTPlayer(payload);
}
export function sampleSpriteMotionLUT(payload, time) {
  return createSpriteMotionLUTPlayer(payload).seek(time);
}

/** Validate the authoritative lifecycle envelope delivered to JSON-only clients. */
export function validateSpriteMotionLifecycle(payload){validateMotionLifecycleProtocol(payload);return true;}
/** Lifecycle playback is only available after terminal finalization supplied a canonical LUT. */
export function createSpriteMotionLifecyclePlayer(payload){validateMotionLifecycleProtocol(payload);if(payload.status!=='terminal'||!payload.canonicalMotionLUT)throw new TypeError('Motion lifecycle has no terminal canonical LUT yet.');return new ClientMotionLUTPlayer(payload.canonicalMotionLUT);}
export function sampleSpriteMotionLifecycle(payload,time){return createSpriteMotionLifecyclePlayer(payload).seek(time);}

export class JsonClient {
  constructor(transport) {
    if (!transport || typeof transport.request !== 'function' || typeof transport.subscribe !== 'function') {
      throw new TypeError('JsonClient requires a JSON transport.');
    }
    this.transport = transport;
    this.listeners = new Set();
    this.store = new JsonStateStore();
    this.snapshot = null;
    this.commandSequence = 0;
    this.eventCursor = null;
    this.protocolEpoch = null;
    this.resyncPromise = null;
    this.disposed = false;
    this.stackTimeLine = [];
    this.timelineSnapshot = null;
    this.timelineInitialized = false;
    this.timelineCommandIds = new Set();
    this.pendingActionCommands = new Map();
    this.timelineActionOutcomeCommandIds = new Set();
    this.timelineEndingKeys = new Set();
    this.pendingItemTransfers = new Map();
    this.timelineTransferCommandIds = new Set();
    this.transferredItemIds = new Set();
    this.unsubscribeTransport = transport.subscribe(raw => this.receive(raw));
  }

  receive(raw) {
    let message;
    try { message = typeof raw === 'string' ? JSON.parse(raw) : structuredClone(raw); }
    catch (error) { this.emit({ type: 'protocol.invalid', reason: 'json', error }); return; }
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      this.emit({ type: 'protocol.invalid', reason: 'message-object' }); return;
    }
    if (message.type === 'event') {
      const required = message.protocol === 'vsr' && Number.isSafeInteger(message.protocolVersion) && message.protocolVersion > 0 &&
        typeof message.engineId === 'string' && message.engineId.length > 0 &&
        Number.isSafeInteger(message.protocolEpoch) && message.protocolEpoch >= 0 &&
        typeof message.eventId === 'string' && message.eventId.length > 0 &&
        Number.isSafeInteger(message.sequence) && message.sequence > 0 &&
        Number.isSafeInteger(message.stateRevision) && message.stateRevision >= 0 &&
        typeof message.event === 'string' && message.event.length > 0 &&
        message.payload && typeof message.payload === 'object' && !Array.isArray(message.payload);
      if (!required) { this.emit({ type: 'protocol.invalid', reason: 'event-envelope', message }); return; }
      const engineChanged = !!(message.engineId && this.snapshot?.engineId && message.engineId !== this.snapshot.engineId);
      const epochChanged = this.protocolEpoch !== null && message.protocolEpoch !== this.protocolEpoch;
      if (engineChanged || epochChanged) {
        if (engineChanged) this.resetTimelineForEngineChange();
        this.eventCursor = null;
        this.protocolEpoch = message.protocolEpoch;
        this.emit({ type: 'synchronization.generationChanged', engineId: message.engineId, protocolEpoch: message.protocolEpoch, reason: engineChanged ? 'engine' : 'epoch' });
      }
      const sequence = message.sequence;
      if (!engineChanged && !epochChanged && this.eventCursor !== null && sequence <= this.eventCursor) {
        this.emit({ type: 'event.duplicate', eventId: message.eventId, sequence }); return;
      }
      const gap = !engineChanged && !epochChanged && this.eventCursor !== null && sequence > this.eventCursor + 1;
      const snapshotEvent = message.event === 'state.snapshot' && message.payload.snapshot && this.validateSnapshotEnvelope(message.payload.snapshot) && message.payload.snapshot.protocolEpoch === message.protocolEpoch && message.payload.snapshot.protocolVersion === message.protocolVersion;
      if (gap) {
        this.emit({ type: 'synchronization.gap', expected: this.eventCursor + 1, received: sequence });
        if (snapshotEvent) {
          const accepted = this.setSnapshot(message.payload.snapshot, message.payload.reason || 'state.changed');
          if (accepted) {
            this.eventCursor = Math.max(sequence, Number.isSafeInteger(message.payload.snapshot.eventSequence) ? message.payload.snapshot.eventSequence : sequence);
            this.processTimelineSnapshot(message.payload.snapshot);
            this.emit({ type: 'synchronization.recovered', source: 'event.snapshot', eventSequence: sequence });
            this.emit({ type: 'event', event: message });
          }
        } else {
          this.resynchronize('event-gap').catch(error => this.emit({ type: 'synchronization.error', error }));
        }
        return;
      }
      if ((engineChanged || epochChanged) && !snapshotEvent) {
        this.resynchronize(engineChanged ? 'engine-changed' : 'protocol-epoch-changed').catch(error => this.emit({ type: 'synchronization.error', error }));
        return;
      }
      if (snapshotEvent) {
        const accepted = this.setSnapshot(message.payload.snapshot, message.payload.reason || 'state.changed');
        if (!accepted) { this.emit({ type: 'synchronization.snapshotRejected', eventSequence: sequence }); return; }
        this.processTimelineSnapshot(message.payload.snapshot);
      }
      this.eventCursor = snapshotEvent ? Math.max(sequence, message.payload.snapshot.eventSequence) : sequence;
      this.protocolEpoch = message.protocolEpoch;
      this.processProtocolTimelineEvent(message);
      if (message.event === 'sprite.motion.lifecycle') {
        try { validateMotionLifecycleProtocol(message.payload); this.emit({ type: 'sprite.motion.lifecycle', lifecycle: structuredClone(message.payload), eventId: message.eventId, sequence }); }
        catch (error) { this.emit({ type: 'sprite.motion.lifecycle.invalid', payload: structuredClone(message.payload), error, eventId: message.eventId, sequence }); }
      }
      if (['presentation.sprite.simulation','presentation.sprite.simulation.v3','presentation.sprite.trajectory.v3','presentation.sprite.trajectory.v2'].includes(message.event)) {
        try { const normalized = normalizeSpriteProtocol(message.payload); validateSpriteProtocol(normalized); this.emit({ type: 'sprite.protocol', sprite: structuredClone(normalized), eventId: message.eventId, sequence }); }
        catch (error) { this.emit({ type: 'sprite.protocol.invalid', payload: structuredClone(message.payload), error, eventId: message.eventId, sequence }); }
      }
      if (message.event === 'presentation.sprite.trajectory.cancelled' && typeof message.payload.spriteId === 'string' && typeof message.payload.motionId === 'string') {
        this.emit({ type: 'sprite.trajectory.cancelled', cancellation: structuredClone(message.payload), eventId: message.eventId, sequence });
      }
      this.emit({ type: 'event', event: message });
    } else if (message.type === 'snapshot') {
      if (!this.validateSnapshotEnvelope(message)) { this.emit({ type: 'protocol.invalid', reason: 'snapshot-envelope', message }); return; }
      if (this.snapshot?.engineId && this.snapshot.engineId !== message.engineId) this.resetTimelineForEngineChange();
      const accepted = this.setSnapshot(message, 'snapshot');
      if (accepted) this.processTimelineSnapshot(message);
    } else if (message.type === 'transport.error') {
      const error = new Error(message.message || 'JSON transport failed.');
      if (message.code) error.code = message.code;
      if (message.outcome) error.outcome = message.outcome;
      this.emit({ type: 'transport.error', error });
    }
  }

  validateSnapshotEnvelope(snapshot) {
    return !!snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) &&
      snapshot.protocol === 'vsr' && Number.isSafeInteger(snapshot.protocolVersion) && snapshot.protocolVersion > 0 &&
      typeof snapshot.engineId === 'string' && snapshot.engineId.length > 0 &&
      Number.isSafeInteger(snapshot.protocolEpoch) && snapshot.protocolEpoch >= 0 &&
      Number.isSafeInteger(snapshot.stateRevision) && snapshot.stateRevision >= 0 &&
      Number.isSafeInteger(snapshot.eventSequence) && snapshot.eventSequence >= 0;
  }

  resetTimelineForEngineChange() {
    if (!this.timelineInitialized && this.stackTimeLine.length === 0) return;
    this.stackTimeLine.length = 0;
    this.timelineSnapshot = null;
    this.timelineInitialized = false;
    this.timelineCommandIds.clear();
    this.pendingActionCommands.clear();
    this.timelineActionOutcomeCommandIds.clear();
    this.timelineEndingKeys.clear();
    this.pendingItemTransfers.clear();
    this.timelineTransferCommandIds.clear();
    this.transferredItemIds.clear();
    this.emit({ type: 'timeline.reset', reason: 'engine.changed' });
  }

  appendTimeline(event, timestamp = Date.now()) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw new TypeError('Timeline event must be an object.');
    if (!Number.isFinite(timestamp)) throw new TypeError('Timeline timestamp must be finite.');
    const previousTimestamp = this.stackTimeLine.at(-1)?.[0];
    const monotonicTimestamp = Number.isFinite(previousTimestamp) ? Math.max(timestamp, previousTimestamp) : timestamp;
    const entry = [monotonicTimestamp, structuredClone(event)];
    this.stackTimeLine.push(entry);
    this.emit({ type: 'timeline.append', entry: structuredClone(entry), index: this.stackTimeLine.length - 1 });
    return entry;
  }

  getTimeline() { return structuredClone(this.stackTimeLine); }

  clearTimeline() {
    this.stackTimeLine.length = 0;
    this.timelineSnapshot = null;
    this.timelineInitialized = false;
    this.timelineCommandIds.clear();
    this.pendingActionCommands.clear();
    this.timelineActionOutcomeCommandIds.clear();
    this.timelineEndingKeys.clear();
    this.pendingItemTransfers.clear();
    this.timelineTransferCommandIds.clear();
    this.transferredItemIds.clear();
    this.emit({ type: 'timeline.cleared' });
  }

  processProtocolTimelineEvent(message) {
    if (message.event === 'scenario.ended') {
      const ending = message.payload?.ending;
      if (ending) this.recordEnding(ending, message.timestamp);
    }
  }

  recordEnding(ending, timestamp) {
    const endingId = ending?.id || ending?.endingId || null;
    const key = endingId || `unknown:${ending?.activatedAt || ending?.timestamp || ''}`;
    if (this.timelineEndingKeys.has(key)) return;
    this.timelineEndingKeys.add(key);
    const parsedTimestamp = typeof timestamp === 'number' ? timestamp : (timestamp ? Date.parse(timestamp) : NaN);
    this.appendTimeline({ type: 'ending_activated', endingId, ending: ending ? structuredClone(ending) : null }, Number.isFinite(parsedTimestamp) ? parsedTimestamp : Date.now());
  }

  processTimelineSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    const previous = this.timelineSnapshot;
    if (previous?.engineId && snapshot.engineId === previous.engineId && Number.isInteger(previous.stateRevision) && Number.isInteger(snapshot.stateRevision) && snapshot.stateRevision < previous.stateRevision) return;
    if (!this.timelineInitialized || !previous || previous.engineId !== snapshot.engineId) {
      this.timelineInitialized = true;
      this.timelineSnapshot = structuredClone(snapshot);
      const sceneId = snapshot.game?.sceneId;
      const routerId = snapshot.game?.routerId;
      if (sceneId) this.appendTimeline({ type: 'scene_changed', sceneId, initial: true }, timestampFromSnapshot(snapshot));
      if (routerId) this.appendTimeline({ type: 'router_changed', sceneId: sceneId || null, routerId, initial: true }, timestampFromSnapshot(snapshot));
      if (snapshot.session?.chat?.active) this.appendTimeline({ type: 'chat_started', chatId: snapshot.session.chat.id || null, contactId: snapshot.session.chat.contactId || null, blockId: snapshot.session.chat.blockId || null, initial: true }, timestampFromSnapshot(snapshot));
      if (snapshot.presentation?.ending) this.recordEnding(snapshot.presentation.ending, snapshot.createdAt);
      return;
    }

    const timestamp = timestampFromSnapshot(snapshot);
    const oldGame = previous.game || {};
    const newGame = snapshot.game || {};
    if (oldGame.sceneId !== newGame.sceneId && newGame.sceneId) {
      this.appendTimeline({ type: 'scene_changed', sceneId: newGame.sceneId, previousSceneId: oldGame.sceneId || null }, timestamp);
    }
    if (oldGame.routerId !== newGame.routerId && newGame.routerId) {
      this.appendTimeline({ type: 'router_changed', sceneId: newGame.sceneId || null, routerId: newGame.routerId, previousRouterId: oldGame.routerId || null }, timestamp);
    }

    const oldEnding = previous.presentation?.ending || null;
    const newEnding = snapshot.presentation?.ending || null;
    if (!oldEnding && newEnding) this.recordEnding(newEnding, snapshot.createdAt);

    this.diffChat(previous, snapshot, timestamp);
    this.diffActions(previous, snapshot, timestamp);
    this.diffInventory(previous, snapshot, timestamp);
    this.diffCharacters(previous, snapshot, timestamp);
    const oldFaker = previous.state?.faker || {};
    const newFaker = snapshot.state?.faker || {};
    if (!oldFaker.active && newFaker.active) this.appendTimeline({ type: 'faker_entered', mode: newFaker.mode || null, targetId: newFaker.targetId || null }, timestamp);
    if (oldFaker.active && !newFaker.active) this.appendTimeline({ type: 'faker_exited', mode: oldFaker.mode || null, targetId: oldFaker.targetId || null }, timestamp);
    this.diffState(previous, snapshot, timestamp);
    this.timelineSnapshot = structuredClone(snapshot);
  }

  diffChat(previous, snapshot, timestamp) {
    const oldChat = previous.session?.chat || {};
    const newChat = snapshot.session?.chat || {};
    if (!oldChat.active && newChat.active) {
      this.appendTimeline({ type: 'chat_started', chatId: newChat.id || null, contactId: newChat.contactId || null, blockId: newChat.blockId || null }, timestamp);
    }
    const oldHistory = oldChat.history || {};
    const newHistory = newChat.history || {};
    const ids = new Set([...Object.keys(oldHistory), ...Object.keys(newHistory)]);
    for (const chatId of ids) {
      const oldLines = Array.isArray(oldHistory[chatId]) ? oldHistory[chatId] : [];
      const newLines = Array.isArray(newHistory[chatId]) ? newHistory[chatId] : [];
      if (newLines.length < oldLines.length) continue; // history reset/loop; don't invent replay events
      const appended = newLines.slice(oldLines.length);
      for (const line of appended) {
        const wasWaitingChoice = oldChat.waitingChoice === true && oldChat.id === chatId;
        if (wasWaitingChoice) {
          this.appendTimeline({ type: 'chat_choice_selected', chatId, text: line?.text || '', line: structuredClone(line) }, timestamp);
        } else {
          this.appendTimeline({ type: 'chat_dialogue', chatId, speakerId: line?.nameID || line?.char_id || null, text: line?.text || '', line: structuredClone(line) }, timestamp);
        }
      }
    }
    if (oldChat.active && !newChat.active) {
      this.appendTimeline({ type: 'chat_ended', chatId: oldChat.id || null, contactId: oldChat.contactId || null }, timestamp);
    }
  }

  diffActions(previous, snapshot, timestamp) {
    const oldActions = previous.presentation?.actions || [];
    const newActions = snapshot.presentation?.actions || [];
    const oldMap = new Map(oldActions.map(action => [action.id, action]));
    for (const action of newActions) {
      const old = oldMap.get(action.id);
      if (!old) continue;
      for (const phase of ['pass', 'fail', 'pwFailed']) {
        const delta = (action.count?.[phase] || 0) - (old.count?.[phase] || 0);
        if (delta <= 0) continue;
        for (let i = 0; i < delta; i++) {
          const type = phase === 'pass' ? 'action_passed' : phase === 'fail' ? 'action_failed' : 'action_password_failed';
          const pending = phase !== 'pwFailed' ? [...this.pendingActionCommands.entries()].find(([, pendingActionId]) => pendingActionId === action.id) : null;
          const commandId = pending?.[0] || null;
          if (commandId) this.timelineActionOutcomeCommandIds.add(commandId);
          this.appendTimeline({ type, actionId: action.id, actionTitle: action.title || action.name || action.id, ...(commandId ? { commandId } : {}) }, timestamp);
        }
      }
    }
  }

  diffInventory(previous, snapshot, timestamp) {
    const oldInventory = previous.presentation?.inventory || {};
    const newInventory = snapshot.presentation?.inventory || {};
    const oldItems = new Map((oldInventory.items || []).map(item => [item.id, item]));
    const newItems = new Map((newInventory.items || []).map(item => [item.id, item]));
    for (const [itemId, item] of newItems) {
      const old = oldItems.get(itemId);
      if (!old) {
        this.appendTimeline({ type: 'item_received', itemId, ownerId: newInventory.ownerId || null }, timestamp);
        continue;
      }
      if (old.equipped !== item.equipped) this.appendTimeline({ type: item.equipped ? 'item_equipped' : 'item_unequipped', itemId }, timestamp);
      if (old.usage && item.usage && old.usage.current !== item.usage.current) this.appendTimeline({ type: 'item_usage_changed', itemId, previous: old.usage.current, current: item.usage.current, max: item.usage.max }, timestamp);
      const oldStats = old.stats || [], newStats = item.stats || [];
      const oldStatMap = new Map(oldStats.map(stat => [stat.id, stat]));
      const newStatMap = new Map(newStats.map(stat => [stat.id, stat]));
      for (const [statId, stat] of newStatMap) {
        const prevStat = oldStatMap.get(statId);
        if (!prevStat) this.appendTimeline({ type: 'item_stat_added', itemId, statId, stat: structuredClone(stat) }, timestamp);
        else if (prevStat.current !== stat.current || prevStat.max !== stat.max) {
          if (prevStat.max !== stat.max) this.appendTimeline({ type: 'item_stat_max_changed', itemId, statId, previousMax: prevStat.max, max: stat.max }, timestamp);
          if (prevStat.current !== stat.current) this.appendTimeline({ type: stat.current > prevStat.current && stat.current >= stat.max ? 'item_stat_refilled' : 'item_stat_changed', itemId, statId, previous: prevStat.current, current: stat.current, max: stat.max }, timestamp);
        }
      }
      for (const statId of oldStatMap.keys()) if (!newStatMap.has(statId)) this.appendTimeline({ type: 'item_stat_removed', itemId, statId }, timestamp);
    }
    const transferItemIds = new Set([...this.pendingItemTransfers.values()].map(transfer => transfer.itemId));
    for (const itemId of oldItems.keys()) if (!newItems.has(itemId) && !transferItemIds.has(itemId) && !this.transferredItemIds.has(itemId)) this.appendTimeline({ type: 'item_removed', itemId, previousOwnerId: oldInventory.ownerId || null }, timestamp);
    for (const itemId of this.transferredItemIds) if (!newItems.has(itemId)) this.transferredItemIds.delete(itemId);
  }

  diffCharacters(previous, snapshot, timestamp) {
    const oldChars = previous.state?.characters || {};
    const newChars = snapshot.state?.characters || {};
    const ids = new Set([...Object.keys(oldChars), ...Object.keys(newChars)]);
    for (const characterId of ids) {
      const oldChar = oldChars[characterId] || {};
      const newChar = newChars[characterId] || {};
      const oldStats = oldChar.stats || {};
      const newStats = newChar.stats || {};
      const statIds = new Set([...Object.keys(oldStats), ...Object.keys(newStats)]);
      const changedStatIds = [...statIds].filter(statId => oldStats[statId] && newStats[statId] && !deepEqualTimeline(oldStats[statId], newStats[statId]));
      // Operation-level stat events are inferred from the resulting state. They are
      // marked inferred because snapshots cannot prove which effect operation ran.
      for (let i = 0; i < changedStatIds.length; i++) {
        for (let j = i + 1; j < changedStatIds.length; j++) {
          const aId = changedStatIds[i], bId = changedStatIds[j];
          const aOld = oldStats[aId], bOld = oldStats[bId], aNew = newStats[aId], bNew = newStats[bId];
          if (aOld.current === bNew.current && bOld.current === aNew.current && aOld.max === aNew.max && bOld.max === bNew.max) {
            this.appendTimeline({ type: 'character_stats_swapped', characterId, statA: aId, statB: bId, inferred: true }, timestamp);
          }
        }
      }
      for (const targetStatId of changedStatIds) {
        const targetNew = newStats[targetStatId];
        for (const sourceStatId of statIds) {
          if (sourceStatId === targetStatId || changedStatIds.includes(sourceStatId)) continue;
          if (deepEqualTimeline(targetNew, newStats[sourceStatId]) && !deepEqualTimeline(oldStats[targetStatId], oldStats[sourceStatId])) {
            this.appendTimeline({ type: 'character_stat_copied', characterId, sourceStatId, targetStatId, inferred: true }, timestamp);
            break;
          }
        }
      }
      for (const statId of statIds) {
        const oldStat = oldStats[statId];
        const newStat = newStats[statId];
        if (oldStat === undefined && newStat !== undefined) this.appendTimeline({ type: 'character_stat_added', characterId, statId, stat: structuredClone(newStat) }, timestamp);
        else if (newStat === undefined && oldStat !== undefined) this.appendTimeline({ type: 'character_stat_removed', characterId, statId, previous: structuredClone(oldStat) }, timestamp);
        else if (oldStat && newStat && (oldStat.current !== newStat.current || oldStat.max !== newStat.max)) {
          if (oldStat.max !== newStat.max) this.appendTimeline({ type: 'character_max_stat_changed', characterId, statId, previousMax: oldStat.max, max: newStat.max }, timestamp);
          if (oldStat.current !== newStat.current) this.appendTimeline({ type: newStat.current > oldStat.current && newStat.current >= newStat.max ? 'character_stat_refilled' : 'character_stat_changed', characterId, statId, previous: oldStat.current, current: newStat.current, max: newStat.max }, timestamp);
        }
      }
      const oldMet = Array.isArray(oldChar.met) ? oldChar.met : [];
      const newMet = Array.isArray(newChar.met) ? newChar.met : [];
      const metCounts = entries => {
        const counts = new Map();
        for (const entry of entries) {
          const [id, rawCount] = String(entry).split(':');
          const parsed = Number(rawCount);
          counts.set(id, Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 1);
        }
        return counts;
      };
      const oldMetCounts = metCounts(oldMet), newMetCounts = metCounts(newMet);
      for (const metId of new Set([...oldMetCounts.keys(), ...newMetCounts.keys()])) {
        const oldCount = oldMetCounts.get(metId) || 0, newCount = newMetCounts.get(metId) || 0;
        if (newCount > oldCount) this.appendTimeline({ type: 'character_met', characterId, metCharacterId: metId, count: newCount - oldCount }, timestamp);
        else if (newCount < oldCount) this.appendTimeline({ type: 'character_unmet', characterId, metCharacterId: metId, count: oldCount - newCount }, timestamp);
      }
      const oldRelationships = Array.isArray(oldChar.relationship) ? oldChar.relationship : [];
      const newRelationships = Array.isArray(newChar.relationship) ? newChar.relationship : [];
      const relKey = rel => Array.isArray(rel) ? `${rel[0] || ''}:${rel[1] || ''}` : `${rel?.tag || ''}:${rel?.characterId || ''}`;
      const oldRel = new Set(oldRelationships.map(relKey));
      const newRel = new Set(newRelationships.map(relKey));
      if (oldRel.size && !newRel.size) this.appendTimeline({ type: 'relationships_cleared', characterId }, timestamp);
      else {
        for (const rel of newRelationships) if (!oldRel.has(relKey(rel))) this.appendTimeline({ type: 'relationship_added', characterId, relationship: structuredClone(rel) }, timestamp);
        for (const rel of oldRelationships) if (!newRel.has(relKey(rel))) this.appendTimeline({ type: 'relationship_removed', characterId, relationship: structuredClone(rel) }, timestamp);
      }
      const oldPlace = oldChar.place || {};
      const newPlace = newChar.place || {};
      if (!deepEqualTimeline(oldPlace, newPlace)) this.appendTimeline({ type: 'character_movement_state_changed', characterId, previous: structuredClone(oldPlace), current: structuredClone(newPlace) }, timestamp);
      const oldMoving = oldChar.moving;
      const newMoving = newChar.moving;
      if (!deepEqualTimeline(oldMoving, newMoving)) {
        const type = !oldMoving && newMoving ? 'character_movement_started' : oldMoving && !newMoving ? 'character_movement_stopped' : 'character_movement_state_changed';
        this.appendTimeline({ type, characterId, previous: structuredClone(oldMoving ?? null), current: structuredClone(newMoving ?? null) }, timestamp);
      }
      // Generic character property changes, excluding fields represented by dedicated events.
      const excluded = new Set(['stats', 'met', 'relationship', 'place', 'moving']);
      const changed = [...new Set([...Object.keys(oldChar), ...Object.keys(newChar)])].filter(key => !excluded.has(key) && !deepEqualTimeline(oldChar[key], newChar[key]));
      for (const property of changed) this.appendTimeline({ type: 'character_property_changed', characterId, property, previous: structuredClone(oldChar[property] ?? null), current: structuredClone(newChar[property] ?? null) }, timestamp);
    }
    // Detect likely cut/transfer operations when one Character loses exactly the
    // amount another gains for the same stat in one committed snapshot.
    for (const sourceId of ids) for (const targetId of ids) {
      if (sourceId === targetId) continue;
      const sourceOld = oldChars[sourceId]?.stats || {}, sourceNew = newChars[sourceId]?.stats || {};
      const targetOld = oldChars[targetId]?.stats || {}, targetNew = newChars[targetId]?.stats || {};
      for (const statId of new Set([...Object.keys(sourceOld), ...Object.keys(sourceNew)])) {
        const so = sourceOld[statId], sn = sourceNew[statId], to = targetOld[statId], tn = targetNew[statId];
        if (!so || !sn || !to || !tn || so.max !== sn.max || to.max !== tn.max) continue;
        const lost = Number(so.current) - Number(sn.current), gained = Number(tn.current) - Number(to.current);
        if (lost > 0 && lost === gained) this.appendTimeline({ type: 'character_stat_transferred', sourceCharacterId: sourceId, targetCharacterId: targetId, statId, amount: lost, inferred: true }, timestamp);
      }
    }
  }

  diffState(previous, snapshot, timestamp) {
    const oldState = previous.state || {};
    const newState = snapshot.state || {};
    const excluded = new Set(['characters', 'sceneId', 'scenes', 'routers', 'actions', 'chatHistory', 'itemInfo']);
    for (const key of new Set([...Object.keys(oldState), ...Object.keys(newState)])) {
      if (excluded.has(key) || deepEqualTimeline(oldState[key], newState[key])) continue;
      this.appendTimeline({ type: 'game_state_changed', key, previous: structuredClone(oldState[key] ?? null), current: structuredClone(newState[key] ?? null) }, timestamp);
    }
    const oldScenes = oldState.scenes || {};
    const newScenes = newState.scenes || {};
    for (const sceneId of new Set([...Object.keys(oldScenes), ...Object.keys(newScenes)])) {
      const oldScene = oldScenes[sceneId] || {};
      const newScene = newScenes[sceneId] || {};
      for (const property of new Set([...Object.keys(oldScene), ...Object.keys(newScene)])) {
        if (property === 'activeRouterId' || deepEqualTimeline(oldScene[property], newScene[property])) continue;
        this.appendTimeline({ type: 'scene_property_changed', sceneId, property, previous: structuredClone(oldScene[property] ?? null), current: structuredClone(newScene[property] ?? null) }, timestamp);
      }
      const oldRouter = oldScene.activeRouterId || null;
      const newRouter = newScene.activeRouterId || null;
      if (oldRouter === newRouter && deepEqualTimeline(oldScene.router, newScene.router)) continue;
      if (oldRouter !== newRouter) continue; // emitted as router_changed above
      if (!deepEqualTimeline(oldScene.router, newScene.router)) this.appendTimeline({ type: 'router_property_changed', sceneId, routerId: newRouter, previous: structuredClone(oldScene.router ?? null), current: structuredClone(newScene.router ?? null) }, timestamp);
    }
    const oldRouters = oldState.routers || {};
    const newRouters = newState.routers || {};
    for (const routerKey of new Set([...Object.keys(oldRouters), ...Object.keys(newRouters)])) {
      const oldRouterState = oldRouters[routerKey] || {};
      const newRouterState = newRouters[routerKey] || {};
      for (const property of new Set([...Object.keys(oldRouterState), ...Object.keys(newRouterState)])) {
        if (deepEqualTimeline(oldRouterState[property], newRouterState[property])) continue;
        this.appendTimeline({ type: 'router_property_changed', routerKey, property, previous: structuredClone(oldRouterState[property] ?? null), current: structuredClone(newRouterState[property] ?? null) }, timestamp);
      }
    }
  }

  emit(message) {
    for (const listener of [...this.listeners]) {
      try {
        listener(message);
      } catch (error) {
        if (message?.type === 'client.listener.error') continue;
        const listenerError = { type: 'client.listener.error', sourceEvent: message?.type || null, error };
        for (const observer of [...this.listeners]) {
          if (observer === listener) continue;
          try { observer(listenerError); } catch {}
        }
      }
    }
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('Listener must be a function.');
    if (this.disposed) throw new Error('JsonClient is disposed.');
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setSnapshot(snapshot, reason) {
    if (!this.validateSnapshotEnvelope(snapshot)) return false;
    const previous = this.snapshot;
    const trackedEpochBefore = this.protocolEpoch;
    const sameEngine = previous?.engineId && snapshot.engineId && previous.engineId === snapshot.engineId;
    const sameEpoch = sameEngine && previous.protocolEpoch === snapshot.protocolEpoch;
    const generationChanged = !!previous && (previous.engineId !== snapshot.engineId || previous.protocolEpoch !== snapshot.protocolEpoch);
    const incomingRevision = Number.isSafeInteger(snapshot.stateRevision) ? snapshot.stateRevision : null;
    const previousRevision = Number.isSafeInteger(previous?.stateRevision) ? previous.stateRevision : null;
    if (sameEpoch && incomingRevision !== null && previousRevision !== null && incomingRevision < previousRevision) {
      this.emit({ type: 'snapshot.stale', reason, engineId: snapshot.engineId, stateRevision: incomingRevision, currentStateRevision: previousRevision });
      return false;
    }
    if (previous?.engineId && snapshot.engineId && previous.engineId !== snapshot.engineId) {
      this.eventCursor = null;
      this.protocolEpoch = snapshot.protocolEpoch;
      this.emit({ type: 'synchronization.engineChanged', previousEngineId: previous.engineId, engineId: snapshot.engineId });
    }
    if (generationChanged) {
      this.eventCursor = null;
      if (previous?.engineId === snapshot.engineId && previous.protocolEpoch !== snapshot.protocolEpoch) {
        this.resetTimelineForEngineChange();
        if (trackedEpochBefore === previous.protocolEpoch) this.emit({ type: 'synchronization.generationChanged', engineId: snapshot.engineId, protocolEpoch: snapshot.protocolEpoch, reason: 'epoch' });
      }
    }
    this.protocolEpoch = snapshot.protocolEpoch;
    this.store.update(snapshot, reason);
    this.snapshot = this.store.getSnapshot();
    if (Number.isSafeInteger(snapshot.eventSequence) &&
        (this.eventCursor === null || snapshot.eventSequence > this.eventCursor)) {
      this.eventCursor = snapshot.eventSequence;
    }
    const changedKeys = this.store.lastUpdate?.changedKeys || [];
    this.emit({ type: 'state', reason, snapshot: this.snapshot, changedKeys });
    return true;
  }

  getSnapshot() { return this.store.getSnapshot(); }

  /** Return the active Sprite presentation projection, independent of Engine internals. */
  getSprites() {
    const sprites = this.getSnapshot()?.presentation?.sprites;
    return Array.isArray(sprites) ? structuredClone(sprites) : [];
  }

  /** Return one Sprite presentation projection by ID, or null when absent. */
  getSprite(spriteId) {
    if (typeof spriteId !== 'string' || !spriteId) return null;
    return this.getSprites().find(sprite => sprite?.id === spriteId) || null;
  }

  select(selector) { return this.store.select(selector); }

  subscribeSelector(selector, listener, equalityFn = Object.is) {
    return this.store.subscribeSelector(selector, listener, equalityFn);
  }

  inspectScenario(scenario) {
    return this.dispatch('scenario.inspect', { scenario });
  }

  async initialize(scenario, { enterScene = true } = {}) {
    this.clearTimeline();
    const acknowledgement = await this.dispatch('engine.init', { script: scenario, enterScene });
    const snapshot = this.getSnapshot();
    if (!snapshot?.game?.initialized) {
      throw new Error(acknowledgement.result?.message || 'Engine did not publish an initialized JSON snapshot.');
    }
    return snapshot;
  }

  async dispatch(name, payload = {}, { includeRevision = true, commandId } = {}) {
    if (this.disposed) throw new Error('JsonClient is disposed.');
    const command = {
      protocol: 'vsr',
      protocolVersion: this.snapshot?.protocolVersion || 2,
      type: 'command',
      commandId: commandId || `client_${Date.now().toString(36)}_${(++this.commandSequence).toString(36)}`,
      command: name,
      payload: structuredClone(payload)
    };
    if (includeRevision && Number.isInteger(this.snapshot?.stateRevision)) command.expectedStateRevision = this.snapshot.stateRevision;
    if (name === 'inventory.transfer' && typeof payload.itemId === 'string' && !this.timelineTransferCommandIds.has(command.commandId)) {
      this.timelineTransferCommandIds.add(command.commandId);
      this.pendingItemTransfers.set(command.commandId, { itemId: payload.itemId, targetCharacterId: payload.targetCharacterId || null });
    }
    if (name === 'action.trigger' && !this.timelineCommandIds.has(command.commandId)) {
      this.timelineCommandIds.add(command.commandId);
      this.pendingActionCommands.set(command.commandId, payload.actionId || null);
      this.appendTimeline({ type: 'action_attempted', actionId: payload.actionId || null, uniqueId: payload.uniqueId || null, commandId: command.commandId });
    }
    let ack;
    try {
      const rawAck = await this.transport.request(JSON.stringify(command));
      try { ack = JSON.parse(rawAck); }
      catch (cause) {
        const error = new Error('Transport returned malformed command acknowledgment JSON.');
        error.code = 'ACK_JSON_INVALID';
        error.outcome = 'unknown';
        error.commandId = command.commandId;
        error.cause = cause;
        throw error;
      }
      const validAck = ack && typeof ack === 'object' && !Array.isArray(ack) &&
        ack.protocol === 'vsr' && ack.type === 'ack' &&
        Number.isSafeInteger(ack.protocolVersion) && ack.protocolVersion > 0 &&
        ack.commandId === command.commandId && typeof ack.ok === 'boolean' &&
        Number.isSafeInteger(ack.revision) && ack.revision >= 0 &&
        Number.isSafeInteger(ack.stateRevision) && ack.stateRevision >= 0 &&
        (ack.ok === true || (ack.error && typeof ack.error === 'object' && typeof ack.error.code === 'string'));
      if (!validAck) {
        const error = new Error('Transport returned an invalid or mismatched command acknowledgment.');
        error.code = 'ACK_PROTOCOL_INVALID';
        error.outcome = 'unknown';
        error.commandId = command.commandId;
        error.acknowledgment = ack;
        throw error;
      }
      if (name === 'inventory.transfer') {
        const transfer = this.pendingItemTransfers.get(command.commandId);
        if (transfer && ack?.ok === true && ack.result?.success !== false) {
          this.transferredItemIds.add(transfer.itemId);
          this.appendTimeline({ type: 'item_transferred', itemId: transfer.itemId, targetCharacterId: transfer.targetCharacterId, result: structuredClone(ack.result || null) });
        }
        this.pendingItemTransfers.delete(command.commandId);
      }
      if (name === 'password.submit' && ack?.ok === true && ack.result?.success === false && ack.result?.retry === true) {
        const actionId = this.snapshot?.session?.passwordChallenge?.actionId || null;
        const latest = this.stackTimeLine.at(-1)?.[1];
        if (!(latest?.type === 'action_password_failed' && latest.actionId === actionId)) {
          this.appendTimeline({ type: 'action_password_failed', actionId, challengeId: payload.challengeId || null, remainingAttempts: ack.result.remainingAttempts ?? null, result: structuredClone(ack.result) });
        }
      }
      if (name === 'action.trigger' && ack?.ok === false) {
        const reason = ack.error?.code || ack.error?.message || 'command_failed';
        if (!this.timelineActionOutcomeCommandIds.has(command.commandId)) {
          const type = reason === 'FORBIDDEN' ? 'action_permission_denied' : 'action_failed';
          this.appendTimeline({ type, actionId: payload.actionId || null, reason, commandId: command.commandId });
          this.timelineActionOutcomeCommandIds.add(command.commandId);
        }
      } else if (name === 'action.trigger' && ack?.ok === true) {
        const result = ack.result || {};
        const reason = result.reason || null;
        if (result.success === true && !this.timelineActionOutcomeCommandIds.has(command.commandId)) {
          this.appendTimeline({ type: 'action_passed', actionId: payload.actionId || null, commandId: command.commandId, result: structuredClone(result) });
          this.timelineActionOutcomeCommandIds.add(command.commandId);
        } else if (result.success === false && !this.timelineActionOutcomeCommandIds.has(command.commandId)) {
          const type = reason === 'permission_denied' ? 'action_permission_denied' : ['expired', 'exhausted', 'password_failed'].includes(reason) ? 'action_password_failed' : reason === 'requirement_failed' ? 'action_failed' : 'action_execution_rejected';
          this.appendTimeline({ type, actionId: payload.actionId || null, reason, commandId: command.commandId, result: structuredClone(result) });
          this.timelineActionOutcomeCommandIds.add(command.commandId);
        }
      }
      if (name === 'action.trigger') this.pendingActionCommands.delete(command.commandId);

    } catch (error) {
      this.pendingItemTransfers.delete(command.commandId);
      if (error.outcome === 'not-sent') this.pendingActionCommands.delete(command.commandId);
      error.commandId = command.commandId;
      error.command = name;
      // A transport error after send is an unknown outcome. Never auto-replay.
      if (error.outcome !== 'not-sent') {
        error.outcome = error.outcome || 'unknown';
        error.message = `${error.message || 'Command transport failed.'} The command outcome is unknown; the Engine may have applied it. Do not retry with a new command ID. Refresh runtime state before deciding whether to retry.`;
      }
      throw error;
    }
    if (!ack.ok) throw Object.assign(new Error(ack.error?.message || ack.error?.code || 'Command failed.'), { code: ack.error?.code, acknowledgement: ack });
    return ack;
  }

  async refreshSnapshot() {
    const acknowledgement = await this.dispatch('snapshot.get', {}, { includeRevision: false });
    const snapshot = acknowledgement.result;
    if (snapshot?.type !== 'snapshot' || !this.validateSnapshotEnvelope(snapshot)) {
      const error = new Error('Engine returned an invalid snapshot during synchronization.');
      error.code = 'SYNC_SNAPSHOT_INVALID';
      throw error;
    }
    const accepted = this.setSnapshot(snapshot, 'snapshot.refresh');
    if (!accepted) {
      const current = this.getSnapshot();
      const alreadyRecovered = current?.engineId === snapshot.engineId &&
        current?.protocolEpoch === snapshot.protocolEpoch &&
        current.stateRevision >= snapshot.stateRevision &&
        (this.eventCursor === null || this.eventCursor >= snapshot.eventSequence);
      if (alreadyRecovered) return current;
      const error = new Error('Synchronization snapshot was rejected as stale.');
      error.code = 'SYNC_SNAPSHOT_STALE';
      throw error;
    }
    this.processTimelineSnapshot(snapshot);
    return this.getSnapshot();
  }

  resynchronize(reason = 'manual') {
    if (this.resyncPromise) return this.resyncPromise;
    this.emit({ type: 'synchronization.started', reason });
    this.resyncPromise = this.refreshSnapshot()
      .then(snapshot => {
        this.emit({ type: 'synchronization.recovered', source: 'snapshot.get', reason, eventSequence: snapshot?.eventSequence });
        return snapshot;
      })
      .finally(() => { this.resyncPromise = null; });
    return this.resyncPromise;
  }

  acknowledge(requestId, response = {}) {
    if (typeof this.transport.acknowledge !== 'function') return false;
    return this.transport.acknowledge(requestId, response);
  }

  triggerAction(actionId, uniqueId) { return this.dispatch('action.trigger', { actionId, uniqueId }); }
  triggerSprite(spriteId, uniqueId) { return this.dispatch('sprite.trigger', { spriteId, uniqueId }); }
  validateSpriteMotionLifecycle(payload) { return validateSpriteMotionLifecycle(payload); }
  createSpriteMotionLifecyclePlayer(payload) { return createSpriteMotionLifecyclePlayer(payload); }
  sampleSpriteMotionLifecycle(payload, time) { return sampleSpriteMotionLifecycle(payload, time); }
  acknowledgeSpriteTrajectory(payload) { return this.dispatch('sprite.motion.presentation.ack', payload); }
  markActionRead(uniqueId) { return this.dispatch('action.markAsRead', { uniqueId }); }
  openChatThread(contactId, chatId) { return this.dispatch('chat.open', { contactId, chatId }); }
  nextChat() { return this.dispatch('chat.next'); }
  selectChatChoice(index) { return this.dispatch('chat.selectChoice', { index }); }
  toggleHand(itemId) { return this.dispatch('inventory.toggleHand', { itemId }); }
  removeInventoryItem(itemId) { return this.dispatch('inventory.remove', { itemId }); }
  transferInventoryItem(itemId, targetCharacterId) { return this.dispatch('inventory.transfer', { itemId, targetCharacterId }); }
  useItem(itemId) { return this.dispatch('item.use', { itemId }); }
  enterScene(sceneId, skipTransition = false) { return this.dispatch('scene.enter', { sceneId, skipTransition }); }
  backParent() { return this.dispatch('scene.backParent'); }
  submitPassword(challengeId, input, cancel = false) { return this.dispatch('password.submit', { challengeId, input, cancel }); }
  pause() { return this.dispatch('engine.pause'); }
  resume() { return this.dispatch('engine.resume'); }
  exportSave() { return this.dispatch('save.export'); }
  restoreSave(save) { return this.dispatch('save.restore', { save }); }
  markNotificationRead(notificationId) { return this.dispatch('notification.read', { notificationId }); }
  markAllNotificationsRead(source) { return this.dispatch('notification.readAll', source ? { source } : {}); }
  dismissNotification(notificationId) { return this.dispatch('notification.dismiss', { notificationId }); }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeTransport?.();
    this.listeners.clear();
  }
}
