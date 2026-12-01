import { validateMotionLUTProtocol } from './MotionLUTProtocol.js';
import { validateMotionLifecycleProtocol } from './MotionLifecycleProtocol.js';
import { validateMotionPlaybackProtocol } from './MotionPlaybackProtocol.js';

// Sprite presentation is Motion-LUT-only protocol v5. Simulation DTO protocol v2 is separate.
export const SPRITE_PROTOCOL = 'vsr.sprite';
const finiteVector = (value, size) => Array.isArray(value) && value.length === size && value.every(Number.isFinite);
export function normalizeSpriteProtocol(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('Invalid Sprite protocol payload.');
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 2 && payload.kind === 'simulation') return payload;
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 3 && payload.kind === 'motion-lut') return payload;
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 5 && payload.kind === 'motion-lifecycle') return payload;
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 5 && payload.kind === 'motion-playback') return payload;
    throw new TypeError('Unsupported Sprite protocol payload identity.');
}
export function validateSpriteProtocol(payload) {
  const p = normalizeSpriteProtocol(payload);
  if (p.kind === 'motion-lut') return validateMotionLUTProtocol(p);
  if (p.kind === 'motion-lifecycle') return validateMotionLifecycleProtocol(p);
  if (p.kind === 'motion-playback') return validateMotionPlaybackProtocol(p);
  if (!p.simulationId || !p.time || !Number.isFinite(p.time.tStart) || !Number.isFinite(p.time.tEnd) || !Number.isFinite(p.time.fixedDt) || p.time.tEnd < p.time.tStart || p.time.fixedDt <= 0 || !Array.isArray(p.bodies) || !Array.isArray(p.events) || !Array.isArray(p.trajectories) || !p.diagnostics || typeof p.diagnostics !== 'object' || !p.completion || !['completed','natural-rest','kinematic-complete','cancelled','failed'].includes(p.completion.status)) throw new TypeError('Invalid Sprite simulation payload.');
  if (p.bodies.some(b => !b?.id || !finiteVector(b.position,3) || !finiteVector(b.orientation,4) || !finiteVector(b.velocity,3) || !finiteVector(b.angularVelocity,3))) throw new TypeError('Invalid Sprite simulation body state.');
  return true;
}
export function serializeSpriteSimulation({simulationId,physicsVersion='1.0.0',dimension='3D',time,bodies=[],events=[],trajectories=[],diagnostics={},completion={status:'completed',reason:'simulation-completed'}}) {
  const payload={protocol:SPRITE_PROTOCOL,protocolVersion:2,kind:'simulation',simulationId:String(simulationId),physicsVersion,dimension,time:{tStart:time.tStart,tEnd:time.tEnd,fixedDt:time.fixedDt,ticks:time.ticks},bodies:bodies.map(b=>({id:String(b.id),type:b.type,position:[...(b.position||b.transform?.position||[0,0,0])],orientation:[...(b.orientation||b.transform?.orientation||[1,0,0,0])],velocity:[...(b.velocity||[0,0,0])],angularVelocity:[...(b.angularVelocity||[0,0,0])],awake:b.awake??false})),events:events.map(e=>({...e})),trajectories:trajectories.map(t=>({...t})),diagnostics:{...diagnostics},completion:{...completion}};
  validateSpriteProtocol(payload); return payload;
}

export function adaptMotionPlayback(payload) { const normalized=normalizeSpriteProtocol(payload); if(normalized.kind!=='motion-playback')throw new TypeError('Expected Motion-LUT-only playback payload.'); validateSpriteProtocol(normalized); return normalized; }
