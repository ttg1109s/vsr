import { cloneJsonValue } from './ProtocolUtils.js';
import { SPRITE_PROTOCOL } from './SpriteProtocolConstants.js';
const finiteVector = (value, size) => Array.isArray(value) && value.length === size && value.every(Number.isFinite);

/** Authoritative lifecycle protocol v5; LUT is transported only by Motion Playback v5. Phase results are authoritative simulation data; the LUT is terminal-only. */
export function serializeMotionLifecycle({lifecycleId,status='terminal',terminalReason,interval,stateAtStart,stateAtEnd,phases=[],participants=[],metadata={}}={}){
 const payload={protocol:SPRITE_PROTOCOL,protocolVersion:5,kind:'motion-lifecycle',lifecycleId:String(lifecycleId||'motion-lifecycle'),status,terminalReason,interval:{...interval},stateAtStart:cloneJsonValue(stateAtStart),stateAtEnd:cloneJsonValue(stateAtEnd),phases:phases.map(p=>cloneJsonValue(p)),participants:cloneJsonValue(participants),metadata:cloneJsonValue(metadata)};
 validateMotionLifecycleProtocol(payload);return payload;
}
export function validateMotionLifecycleProtocol(payload){
 if(!payload||payload.protocol!==SPRITE_PROTOCOL||payload.protocolVersion!==5||payload.kind!=='motion-lifecycle'||typeof payload.lifecycleId!=='string'||!payload.lifecycleId||!['terminal','running','interrupted','cancelled','failed'].includes(payload.status)||typeof payload.terminalReason!=='string'||!payload.interval||!Number.isFinite(payload.interval.startTime)||!Number.isFinite(payload.interval.endTime)||payload.interval.endTime<payload.interval.startTime||!Array.isArray(payload.phases)||!payload.stateAtStart||!payload.stateAtEnd)throw new TypeError('Invalid motion-lifecycle protocol payload.');
 const stateValid=s=>s&&Number.isFinite(s.simulationTime)&&s.state&&finiteVector(s.state.position,3)&&finiteVector(s.state.velocity,3)&&finiteVector(s.state.orientation,4)&&finiteVector(s.state.angularVelocity,3)&&finiteVector(s.state.scale,3);
 if(!stateValid(payload.stateAtStart)||!stateValid(payload.stateAtEnd))throw new TypeError('Invalid lifecycle authoritative state.');
 for(const phase of payload.phases){if(phase&&('trajectory' in phase||'segments' in phase))throw new TypeError('Lifecycle phase must not carry source trajectory samples; Motion LUT owns presentation samples.');if(!phase||typeof phase.phaseId!=='string'||typeof phase.phaseType!=='string'||!['completed','interrupted','cancelled','failed','superseded'].includes(phase.status)||!phase.interval||!Number.isFinite(phase.interval.startTime)||!Number.isFinite(phase.interval.endTime)||phase.interval.endTime<phase.interval.startTime||!stateValid(phase.stateAtStart)||!stateValid(phase.stateAtEnd)||!Array.isArray(phase.events)||!phase.terminal||typeof phase.terminal.reason!=='string')throw new TypeError('Invalid lifecycle phase result.');}
 if(payload.participants!==undefined){if(!Array.isArray(payload.participants))throw new TypeError('Lifecycle participants must be an array.');for(const participant of payload.participants){if(!participant||typeof participant.bodyId!=='string'||typeof participant.lifecycleId!=='string'||!['primary','affected'].includes(participant.role)||!stateValid(participant.stateAtStart)||!stateValid(participant.stateAtEnd)||!Array.isArray(participant.phaseIds)||participant.phaseIds.some(id=>typeof id!=='string')||typeof participant.terminalReason!=='string')throw new TypeError('Invalid lifecycle participant state.');}}
 if(Object.hasOwn(payload,'canonicalMotionLUT'))throw new TypeError('Lifecycle protocol must not embed Motion LUT data; playback owns the canonical LUT.');
 return true;
}


