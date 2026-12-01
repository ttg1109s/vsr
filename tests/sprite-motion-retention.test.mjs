import assert from 'node:assert/strict';
import { pruneCompletedSpriteMotionIdentities } from '../engine/core/ProtocolCommands.js';

const engine={completedSpriteMotions:new Set(),completedSpriteMotionIdentities:new Map(),pendingSpriteMotionEndHooks:new Map()};
for(let i=0;i<2050;i++){
 const id=`motion-${i}`;
 engine.completedSpriteMotions.add(id);
 engine.completedSpriteMotionIdentities.set(id,{spriteId:`sprite-${i}`,trajectoryId:`trajectory-${i}`});
}
engine.pendingSpriteMotionEndHooks.set('motion-0',{effects:[],context:{},completion:{},committedSprites:[]});
pruneCompletedSpriteMotionIdentities(engine);
assert.equal(engine.completedSpriteMotionIdentities.size,2048,'completed ACK identity cache is bounded');
assert.equal(engine.completedSpriteMotions.size,2048,'completed motion dedup set remains synchronized');
assert(engine.completedSpriteMotionIdentities.has('motion-0'),'pending end-hook identity remains pinned for retry');
assert(!engine.completedSpriteMotionIdentities.has('motion-1'),'old non-pending identity is evicted');
assert.equal(engine.completedSpriteMotionIdentities.get('motion-0').trajectoryId,'trajectory-0');
console.log('Sprite motion completed-identity retention tests passed.');
