import { normalizeSpriteProtocol, validateSpriteProtocol } from '../../protocol/JsonProtocol.js';
import { validateSpriteMotionLifecycle } from './JsonClientMotion.js';

/** Protocol event validation, cursor tracking, and event routing. */
export class JsonClientProtocolEventProcessor {
  constructor(client){this.client=client;this.eventCursor=null;this.protocolEpoch=null;}
  receive(raw) {
    const client=this.client;
    let message;
    try { message = typeof raw === 'string' ? JSON.parse(raw) : structuredClone(raw); }
    catch (error) { client.emit({ type: 'protocol.invalid', reason: 'json', error }); return; }
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      client.emit({ type: 'protocol.invalid', reason: 'message-object' }); return;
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
      if (!required) { client.emit({ type: 'protocol.invalid', reason: 'event-envelope', message }); return; }
      const engineChanged = !!(message.engineId && client.snapshot?.engineId && message.engineId !== client.snapshot.engineId);
      const epochChanged = this.protocolEpoch !== null && message.protocolEpoch !== this.protocolEpoch;
      if (engineChanged || epochChanged) {
        if (engineChanged) client.resetTimelineForEngineChange();
        this.eventCursor = null;
        this.protocolEpoch = message.protocolEpoch;
        client.emit({ type: 'synchronization.generationChanged', engineId: message.engineId, protocolEpoch: message.protocolEpoch, reason: engineChanged ? 'engine' : 'epoch' });
      }
      const sequence = message.sequence;
      if (!engineChanged && !epochChanged && this.eventCursor !== null && sequence <= this.eventCursor) {
        client.emit({ type: 'event.duplicate', eventId: message.eventId, sequence }); return;
      }
      const gap = !engineChanged && !epochChanged && this.eventCursor !== null && sequence > this.eventCursor + 1;
      const snapshotEvent = message.event === 'state.snapshot' && message.payload.snapshot && client.validateSnapshotEnvelope(message.payload.snapshot) && message.payload.snapshot.protocolEpoch === message.protocolEpoch && message.payload.snapshot.protocolVersion === message.protocolVersion;
      if (gap) {
        client.emit({ type: 'synchronization.gap', expected: this.eventCursor + 1, received: sequence });
        if (snapshotEvent) {
          const accepted = client.setSnapshot(message.payload.snapshot, message.payload.reason || 'state.changed');
          if (accepted) {
            this.eventCursor = Math.max(sequence, Number.isSafeInteger(message.payload.snapshot.eventSequence) ? message.payload.snapshot.eventSequence : sequence);
            client.processTimelineSnapshot(message.payload.snapshot);
            client.emit({ type: 'synchronization.recovered', source: 'event.snapshot', eventSequence: sequence });
            client.emit({ type: 'event', event: message });
          }
        } else {
          client.resynchronize('event-gap').catch(error => client.emit({ type: 'synchronization.error', error }));
        }
        return;
      }
      if ((engineChanged || epochChanged) && !snapshotEvent) {
        client.resynchronize(engineChanged ? 'engine-changed' : 'protocol-epoch-changed').catch(error => client.emit({ type: 'synchronization.error', error }));
        return;
      }
      if (snapshotEvent) {
        const accepted = client.setSnapshot(message.payload.snapshot, message.payload.reason || 'state.changed');
        if (!accepted) { client.emit({ type: 'synchronization.snapshotRejected', eventSequence: sequence }); return; }
        client.processTimelineSnapshot(message.payload.snapshot);
      }
      this.eventCursor = snapshotEvent ? Math.max(sequence, message.payload.snapshot.eventSequence) : sequence;
      this.protocolEpoch = message.protocolEpoch;
      client.processProtocolTimelineEvent(message);
      if (message.event === 'sprite.motion.lifecycle') {
        try { validateSpriteMotionLifecycle(message.payload); client.emit({ type: 'sprite.motion.lifecycle', lifecycle: structuredClone(message.payload), eventId: message.eventId, sequence }); }
        catch (error) { client.emit({ type: 'sprite.motion.lifecycle.invalid', payload: structuredClone(message.payload), error, eventId: message.eventId, sequence }); }
      }
      if (['presentation.sprite.simulation','presentation.sprite.simulation.v3','presentation.sprite.trajectory.v3','presentation.sprite.trajectory.v2'].includes(message.event)) {
        try { const normalized = normalizeSpriteProtocol(message.payload); validateSpriteProtocol(normalized); client.emit({ type: 'sprite.protocol', sprite: structuredClone(normalized), eventId: message.eventId, sequence }); }
        catch (error) { client.emit({ type: 'sprite.protocol.invalid', payload: structuredClone(message.payload), error, eventId: message.eventId, sequence }); }
      }
      if (message.event === 'presentation.sprite.trajectory.cancelled' && typeof message.payload.spriteId === 'string' && typeof message.payload.motionId === 'string') {
        client.emit({ type: 'sprite.trajectory.cancelled', cancellation: structuredClone(message.payload), eventId: message.eventId, sequence });
      }
      client.emit({ type: 'event', event: message });
    } else if (message.type === 'snapshot') {
      if (!client.validateSnapshotEnvelope(message)) { client.emit({ type: 'protocol.invalid', reason: 'snapshot-envelope', message }); return; }
      if (client.snapshot?.engineId && client.snapshot.engineId !== message.engineId) client.resetTimelineForEngineChange();
      const accepted = client.setSnapshot(message, 'snapshot');
      if (accepted) client.processTimelineSnapshot(message);
    } else if (message.type === 'transport.error') {
      const error = new Error(message.message || 'JSON transport failed.');
      if (message.code) error.code = message.code;
      if (message.outcome) error.outcome = message.outcome;
      client.emit({ type: 'transport.error', error });
    }
  
  }
}
