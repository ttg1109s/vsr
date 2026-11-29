// Protocol exports. Engine API construction is implemented in engine/api.
export { JsonProtocol, cloneJsonValue, createProtocolSnapshot } from './JsonProtocol.js';
export { deterministicFingerprint, createSpriteReplay, validateSpriteReplay, compareSpriteReplayResults, SPRITE_REPLAY_FORMAT } from './JsonProtocol.js';
export { serializeMotionLUTEnvelope, serializeRigidBodyCheckpoint, validateRigidBodyCheckpoint, RIGID_BODY_CHECKPOINT_FORMAT, RIGID_BODY_CHECKPOINT_VERSION, RIGID_BODY_CHECKPOINT_PHYSICS_VERSION, serializeSpriteFailureSnapshot, serializeDurableOperationRecord, validateDurableOperationRecord } from './JsonProtocol.js';
export { SPRITE_PROTOCOL, normalizeSpriteProtocol, validateSpriteProtocol, validateMotionLifecycleProtocol, serializeMotionLifecycle, serializeSpriteSimulation, serializeMotionLUT, validateMotionLUTProtocol, adaptSpriteTrajectory } from './JsonProtocol.js';
export { normalizePhysicsWorldConfig, normalizeSpritePhysicsConfig, normalizeScenarioSpritePhysics } from '../modules/sprite/SpritePhysicsConfig.js';

// Temporary compatibility exports. Implementations live in engine/api.
export { createEngineAPI, API } from '../api/EngineAPI.js';
export { default } from '../api/EngineAPI.js';
