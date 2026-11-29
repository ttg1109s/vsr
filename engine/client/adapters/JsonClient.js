import { normalizeSpriteProtocol, validateSpriteProtocol } from '../../protocol/JsonProtocol.js';
/**
 * JSON-only client transport. It has no Engine import or Engine reference.
 * A host may be local, worker-backed, HTTP, or WebSocket as long as it
 * implements request(JSON) and subscribe(listener).
 */
import { JsonStateStore } from '../state/JsonStateStore.js';
import { JsonClientTimeline } from './JsonClientTimeline.js';
import { JsonClientCommandDispatcher } from './JsonClientCommandDispatcher.js';
import { JsonClientSnapshotSynchronizer } from './JsonClientSnapshotSynchronizer.js';
import { evaluateSpriteEasing, sampleSpriteTransformTrajectoryV2, sampleSpriteTrajectoryV2, getSpriteTrajectoryAck, createSpriteMotionLUTPlayer, sampleSpriteMotionLUT, validateSpriteMotionLifecycle, createSpriteMotionLifecyclePlayer, sampleSpriteMotionLifecycle } from './JsonClientMotion.js';
export { evaluateSpriteEasing, sampleSpriteTransformTrajectoryV2, sampleSpriteTrajectoryV2, getSpriteTrajectoryAck, createSpriteMotionLUTPlayer, sampleSpriteMotionLUT, validateSpriteMotionLifecycle, createSpriteMotionLifecyclePlayer, sampleSpriteMotionLifecycle } from './JsonClientMotion.js';


const deepEqualTimeline = (a, b) => {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ak = Object.keys(a), bk = Object.keys(b);
  return ak.length === bk.length && ak.every(key => Object.hasOwn(b, key) && deepEqualTimeline(a[key], b[key]));
};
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
    this.timelineManager = new JsonClientTimeline(this);
    this.commandDispatcher = new JsonClientCommandDispatcher(this);
    this.snapshotSynchronizer = new JsonClientSnapshotSynchronizer(this);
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

  resetTimelineForEngineChange(){return this.timelineManager.resetTimelineForEngineChange();}
  appendTimeline(event,timestamp){return this.timelineManager.appendTimeline(event,timestamp);}
  getTimeline(){return this.timelineManager.getTimeline();}
  clearTimeline(){return this.timelineManager.clearTimeline();}
  processProtocolTimelineEvent(message){return this.timelineManager.processProtocolTimelineEvent(message);}
  recordEnding(ending,timestamp){return this.timelineManager.recordEnding(ending,timestamp);}
  processTimelineSnapshot(snapshot){return this.timelineManager.processTimelineSnapshot(snapshot);}
  diffChat(previous,snapshot,timestamp){return this.timelineManager.diffChat(previous,snapshot,timestamp);}
  diffActions(previous,snapshot,timestamp){return this.timelineManager.diffActions(previous,snapshot,timestamp);}
  diffInventory(previous,snapshot,timestamp){return this.timelineManager.diffInventory(previous,snapshot,timestamp);}
  diffCharacters(previous,snapshot,timestamp){return this.timelineManager.diffCharacters(previous,snapshot,timestamp);}
  diffState(previous,snapshot,timestamp){return this.timelineManager.diffState(previous,snapshot,timestamp);}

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

  dispatch(name,payload={},options={}){return this.commandDispatcher.dispatch(name,payload,options);}
  refreshSnapshot(){return this.snapshotSynchronizer.refreshSnapshot();}
  resynchronize(reason='manual'){return this.snapshotSynchronizer.resynchronize(reason);}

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
