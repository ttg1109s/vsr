/**
 * JSON-only client transport. It has no Engine import or Engine reference.
 * A host may be local, worker-backed, HTTP, or WebSocket as long as it
 * implements request(JSON) and subscribe(listener).
 */
import { JsonStateStore } from '../state/JsonStateStore.js';
import { JsonClientTimeline } from './JsonClientTimeline.js';
import { JsonClientCommandDispatcher } from './JsonClientCommandDispatcher.js';
import { JsonClientSnapshotSynchronizer } from './JsonClientSnapshotSynchronizer.js';
import { JsonClientProtocolEventProcessor } from './JsonClientProtocolEventProcessor.js';
import { evaluateSpriteEasing, sampleSpriteTransformTrajectoryV2, getSpriteMotionPlaybackAck, createSpriteMotionPlaybackPlayer, sampleSpriteMotionPlayback, createSpriteMotionLUTPlayer, sampleSpriteMotionLUT, validateSpriteMotionLifecycle } from './JsonClientMotion.js';
export { evaluateSpriteEasing, sampleSpriteTransformTrajectoryV2, getSpriteMotionPlaybackAck, createSpriteMotionPlaybackPlayer, sampleSpriteMotionPlayback, createSpriteMotionLUTPlayer, sampleSpriteMotionLUT, validateSpriteMotionLifecycle } from './JsonClientMotion.js';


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



export class JsonClient {
  constructor(transport) {
    if (!transport || typeof transport.request !== 'function' || typeof transport.subscribe !== 'function') {
      throw new TypeError('JsonClient requires a JSON transport.');
    }
    this.transport = transport;
    this.listeners = new Set();
    this.store = new JsonStateStore();
    this.snapshot = null;
    // Collaborator-owned protocol and command state is initialized by its manager.
    this.protocolProcessor = new JsonClientProtocolEventProcessor(this);
    // Recovery state is owned by SnapshotSynchronizer.
    this.disposed = false;
    this.timelineManager = new JsonClientTimeline(this);
    this.commandDispatcher = new JsonClientCommandDispatcher(this);
    this.snapshotSynchronizer = new JsonClientSnapshotSynchronizer(this);
    this.unsubscribeTransport = transport.subscribe(raw => this.receive(raw));
  }

  // Compatibility accessors: TimelineManager is now the state owner.
  get stackTimeLine(){return this.timelineManager.stackTimeLine;} set stackTimeLine(v){this.timelineManager.stackTimeLine=v;}
  get timelineSnapshot(){return this.timelineManager.timelineSnapshot;} set timelineSnapshot(v){this.timelineManager.timelineSnapshot=v;}
  get timelineInitialized(){return this.timelineManager.timelineInitialized;} set timelineInitialized(v){this.timelineManager.timelineInitialized=v;}
  get timelineCommandIds(){return this.timelineManager.timelineCommandIds;}
  get pendingActionCommands(){return this.timelineManager.pendingActionCommands;}
  get timelineActionOutcomeCommandIds(){return this.timelineManager.timelineActionOutcomeCommandIds;}
  get timelineEndingKeys(){return this.timelineManager.timelineEndingKeys;}
  get pendingItemTransfers(){return this.timelineManager.pendingItemTransfers;}
  get timelineTransferCommandIds(){return this.timelineManager.timelineTransferCommandIds;}
  get transferredItemIds(){return this.timelineManager.transferredItemIds;}

  receive(raw) { return this.protocolProcessor.receive(raw); }

  get eventCursor(){return this.protocolProcessor.eventCursor;} set eventCursor(v){this.protocolProcessor.eventCursor=v;}
  get commandSequence(){return this.commandDispatcher.commandSequence;} set commandSequence(v){this.commandDispatcher.commandSequence=v;}
  get protocolEpoch(){return this.protocolProcessor.protocolEpoch;} set protocolEpoch(v){this.protocolProcessor.protocolEpoch=v;}
  get resyncPromise(){return this.snapshotSynchronizer.resyncPromise;} set resyncPromise(v){this.snapshotSynchronizer.resyncPromise=v;}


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
  createSpriteMotionPlaybackPlayer(payload) { return createSpriteMotionPlaybackPlayer(payload); }
  sampleSpriteMotionPlayback(payload, time) { return sampleSpriteMotionPlayback(payload, time); }
  getSpriteMotionPlaybackAck(payload, presentedThroughTime, presentedTrackIds) { return getSpriteMotionPlaybackAck(payload, presentedThroughTime, presentedTrackIds); }
  acknowledgeSpriteMotionPlayback(payload) { return this.dispatch('sprite.motion.playback.ack', payload); }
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
