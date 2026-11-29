/** Command construction, acknowledgment validation, and outcome bookkeeping. */
export class JsonClientCommandDispatcher {
 constructor(client){this.client=client;this.commandSequence=0;}
 async dispatch(name, payload = {}, { includeRevision = true, commandId } = {}) {
    if (this.client.disposed) throw new Error('JsonClient is disposed.');
    const command = {
      protocol: 'vsr',
      protocolVersion: this.client.snapshot?.protocolVersion || 2,
      type: 'command',
      commandId: commandId || `client_${Date.now().toString(36)}_${(++this.commandSequence).toString(36)}`,
      command: name,
      payload: structuredClone(payload)
    };
    if (includeRevision && Number.isInteger(this.client.snapshot?.stateRevision)) command.expectedStateRevision = this.client.snapshot.stateRevision;
    if (name === 'inventory.transfer' && typeof payload.itemId === 'string' && !this.client.timelineTransferCommandIds.has(command.commandId)) {
      this.client.timelineTransferCommandIds.add(command.commandId);
      this.client.pendingItemTransfers.set(command.commandId, { itemId: payload.itemId, targetCharacterId: payload.targetCharacterId || null });
    }
    if (name === 'action.trigger' && !this.client.timelineCommandIds.has(command.commandId)) {
      this.client.timelineCommandIds.add(command.commandId);
      this.client.pendingActionCommands.set(command.commandId, payload.actionId || null);
      this.client.appendTimeline({ type: 'action_attempted', actionId: payload.actionId || null, uniqueId: payload.uniqueId || null, commandId: command.commandId });
    }
    let ack;
    try {
      const rawAck = await this.client.transport.request(JSON.stringify(command));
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
        const transfer = this.client.pendingItemTransfers.get(command.commandId);
        if (transfer && ack?.ok === true && ack.result?.success !== false) {
          this.client.transferredItemIds.add(transfer.itemId);
          this.client.appendTimeline({ type: 'item_transferred', itemId: transfer.itemId, targetCharacterId: transfer.targetCharacterId, result: structuredClone(ack.result || null) });
        }
        this.client.pendingItemTransfers.delete(command.commandId);
      }
      if (name === 'password.submit' && ack?.ok === true && ack.result?.success === false && ack.result?.retry === true) {
        const actionId = this.client.snapshot?.session?.passwordChallenge?.actionId || null;
        const latest = this.client.stackTimeLine.at(-1)?.[1];
        if (!(latest?.type === 'action_password_failed' && latest.actionId === actionId)) {
          this.client.appendTimeline({ type: 'action_password_failed', actionId, challengeId: payload.challengeId || null, remainingAttempts: ack.result.remainingAttempts ?? null, result: structuredClone(ack.result) });
        }
      }
      if (name === 'action.trigger' && ack?.ok === false) {
        const reason = ack.error?.code || ack.error?.message || 'command_failed';
        if (!this.client.timelineActionOutcomeCommandIds.has(command.commandId)) {
          const type = reason === 'FORBIDDEN' ? 'action_permission_denied' : 'action_failed';
          this.client.appendTimeline({ type, actionId: payload.actionId || null, reason, commandId: command.commandId });
          this.client.timelineActionOutcomeCommandIds.add(command.commandId);
        }
      } else if (name === 'action.trigger' && ack?.ok === true) {
        const result = ack.result || {};
        const reason = result.reason || null;
        if (result.success === true && !this.client.timelineActionOutcomeCommandIds.has(command.commandId)) {
          this.client.appendTimeline({ type: 'action_passed', actionId: payload.actionId || null, commandId: command.commandId, result: structuredClone(result) });
          this.client.timelineActionOutcomeCommandIds.add(command.commandId);
        } else if (result.success === false && !this.client.timelineActionOutcomeCommandIds.has(command.commandId)) {
          const type = reason === 'permission_denied' ? 'action_permission_denied' : ['expired', 'exhausted', 'password_failed'].includes(reason) ? 'action_password_failed' : reason === 'requirement_failed' ? 'action_failed' : 'action_execution_rejected';
          this.client.appendTimeline({ type, actionId: payload.actionId || null, reason, commandId: command.commandId, result: structuredClone(result) });
          this.client.timelineActionOutcomeCommandIds.add(command.commandId);
        }
      }
      if (name === 'action.trigger') this.client.pendingActionCommands.delete(command.commandId);

    } catch (error) {
      this.client.pendingItemTransfers.delete(command.commandId);
      if (error.outcome === 'not-sent') this.client.pendingActionCommands.delete(command.commandId);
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
}
