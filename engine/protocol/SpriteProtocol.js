import { validateMotionLUTProtocol } from './MotionLUTProtocol.js';
import { validateMotionLifecycleProtocol } from './MotionLifecycleProtocol.js';

// Unified Sprite protocol contract. Trajectory and simulation payloads share one
// protocol identity/version; "kind" distinguishes the payload shape, not a protocol version.
export const SPRITE_PROTOCOL = 'vsr.sprite';
const finiteVector = (value, size) => Array.isArray(value) && value.length === size && value.every(Number.isFinite);
export function normalizeSpriteProtocol(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('Invalid Sprite protocol payload.');
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 2 && ['trajectory','simulation'].includes(payload.kind)) return payload;
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 3 && payload.kind === 'motion-lut') return payload;
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 4 && payload.kind === 'motion-lifecycle') return payload;
  if (payload.protocolVersion === 2 && payload.trajectoryId && payload.trajectories && payload.presentation) return { ...payload, protocol: SPRITE_PROTOCOL, protocolVersion: 2, kind: 'trajectory' };
  if (payload.protocol === 'vsr.sprite.protocol.v3' && payload.protocolVersion === 3) return { ...payload, protocol: SPRITE_PROTOCOL, protocolVersion: 2, kind: 'simulation' };
  throw new TypeError('Unsupported Sprite protocol payload identity.');
}
export function validateSpriteProtocol(payload) {
  const p = normalizeSpriteProtocol(payload);
  if (p.kind === 'motion-lut') return validateMotionLUTProtocol(p);
  if (p.kind === 'motion-lifecycle') return validateMotionLifecycleProtocol(p);
  if (p.kind === 'trajectory') {
    if (!p.spriteId || !p.motionId || !p.trajectoryId || !Number.isFinite(p.startTime) || !Number.isFinite(p.endTime) || p.endTime <= 0 || !p.trajectories || typeof p.trajectories !== 'object' || Array.isArray(p.trajectories) || !p.finalPositions || typeof p.finalPositions !== 'object' || !Array.isArray(p.impacts) || !Array.isArray(p.presentation?.requiredSegments)) throw new TypeError('Invalid Sprite trajectory payload.');
    if(p.motionLUT)validateMotionLUTProtocol(p.motionLUT);
    if(p.finalStates!==undefined){if(!p.finalStates||typeof p.finalStates!=='object'||Array.isArray(p.finalStates))throw new TypeError('Sprite finalStates must be an object map.');for(const [bodyId,state] of Object.entries(p.finalStates)){if(!bodyId||!state||!Number.isFinite(state.simulationTime)||!finiteVector(state.position,3)||!finiteVector(state.velocity,3)||!finiteVector(state.orientation,4)||!finiteVector(state.angularVelocity,3)||!finiteVector(state.scale,3))throw new TypeError(`Invalid Sprite final motion state for ${bodyId}.`);}}
    if(p.motionLifecycle){validateMotionLifecycleProtocol(p.motionLifecycle);if(p.motionLifecycle.status!=='terminal'||p.motionLifecycle.interval.endTime!==p.endTime)throw new TypeError('Sprite trajectory and lifecycle terminal intervals differ.');if(p.motionLUT&&p.motionLifecycle.canonicalMotionLUT){if(p.motionLifecycle.canonicalMotionLUT.simulation.simulationId!==p.motionLUT.simulation.simulationId||p.motionLifecycle.canonicalMotionLUT.simulation.endTime!==p.motionLUT.simulation.endTime||JSON.stringify(p.motionLifecycle.canonicalMotionLUT)!==JSON.stringify(p.motionLUT))throw new TypeError('Sprite trajectory and lifecycle canonical LUTs differ.');}}
    return true;
  }
  if (!p.simulationId || !p.time || !Number.isFinite(p.time.tStart) || !Number.isFinite(p.time.tEnd) || !Number.isFinite(p.time.fixedDt) || p.time.tEnd < p.time.tStart || p.time.fixedDt <= 0 || !Array.isArray(p.bodies) || !Array.isArray(p.events) || !Array.isArray(p.trajectories) || !p.diagnostics || typeof p.diagnostics !== 'object' || !p.completion || !['completed','natural-rest','kinematic-complete','cancelled','failed'].includes(p.completion.status)) throw new TypeError('Invalid Sprite simulation payload.');
  if (p.bodies.some(b => !b?.id || !finiteVector(b.position,3) || !finiteVector(b.orientation,4) || !finiteVector(b.velocity,3) || !finiteVector(b.angularVelocity,3))) throw new TypeError('Invalid Sprite simulation body state.');
  return true;
}
export function serializeSpriteSimulation({simulationId,physicsVersion='1.0.0',dimension='3D',time,bodies=[],events=[],trajectories=[],diagnostics={},completion={status:'completed',reason:'simulation-completed'}}) {
  const payload={protocol:SPRITE_PROTOCOL,protocolVersion:2,kind:'simulation',simulationId:String(simulationId),physicsVersion,dimension,time:{tStart:time.tStart,tEnd:time.tEnd,fixedDt:time.fixedDt,ticks:time.ticks},bodies:bodies.map(b=>({id:String(b.id),type:b.type,position:[...(b.position||b.transform?.position||[0,0,0])],orientation:[...(b.orientation||b.transform?.orientation||[1,0,0,0])],velocity:[...(b.velocity||[0,0,0])],angularVelocity:[...(b.angularVelocity||[0,0,0])],awake:b.awake??false})),events:events.map(e=>({...e})),trajectories:trajectories.map(t=>({...t})),diagnostics:{...diagnostics},completion:{...completion}};
  validateSpriteProtocol(payload); return payload;
}

export function adaptSpriteTrajectory(payload) { const normalized=normalizeSpriteProtocol(payload); if(normalized.kind!=='trajectory')throw new TypeError('Expected Sprite trajectory payload.'); validateSpriteProtocol(normalized); return normalized; }
