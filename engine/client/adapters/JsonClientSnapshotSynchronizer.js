/** Snapshot synchronization and recovery orchestration. */
export class JsonClientSnapshotSynchronizer {
 constructor(client){this.client=client;}
 async refreshSnapshot() {
    const acknowledgement = await this.client.dispatch('snapshot.get', {}, { includeRevision: false });
    const snapshot = acknowledgement.result;
    if (snapshot?.type !== 'snapshot' || !this.client.validateSnapshotEnvelope(snapshot)) {
      const error = new Error('Engine returned an invalid snapshot during synchronization.');
      error.code = 'SYNC_SNAPSHOT_INVALID';
      throw error;
    }
    const accepted = this.client.setSnapshot(snapshot, 'snapshot.refresh');
    if (!accepted) {
      const current = this.client.getSnapshot();
      const alreadyRecovered = current?.engineId === snapshot.engineId &&
        current?.protocolEpoch === snapshot.protocolEpoch &&
        current.stateRevision >= snapshot.stateRevision &&
        (this.client.eventCursor === null || this.client.eventCursor >= snapshot.eventSequence);
      if (alreadyRecovered) return current;
      const error = new Error('Synchronization snapshot was rejected as stale.');
      error.code = 'SYNC_SNAPSHOT_STALE';
      throw error;
    }
    this.client.processTimelineSnapshot(snapshot);
    return this.client.getSnapshot();
  }

  resynchronize(reason = 'manual') {
    if (this.client.resyncPromise) return this.client.resyncPromise;
    this.client.emit({ type: 'synchronization.started', reason });
    this.client.resyncPromise = this.client.refreshSnapshot()
      .then(snapshot => {
        this.client.emit({ type: 'synchronization.recovered', source: 'snapshot.get', reason, eventSequence: snapshot?.eventSequence });
        return snapshot;
      })
      .finally(() => { this.client.resyncPromise = null; });
    return this.client.resyncPromise;
  }
}
