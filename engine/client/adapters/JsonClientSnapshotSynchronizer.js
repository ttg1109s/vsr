/** Snapshot synchronization and recovery orchestration. */
export class JsonClientSnapshotSynchronizer {
 constructor(client){this.client=client;return new Proxy(this,{get(target,key,receiver){if(key in target)return Reflect.get(target,key,receiver);const value=target.client[key];return typeof value==='function'?value.bind(target.client):value;},set(target,key,value,receiver){if(key in target)return Reflect.set(target,key,value,receiver);target.client[key]=value;return true;}});}
 async refreshSnapshot() {
    const acknowledgement = await this.dispatch('snapshot.get', {}, { includeRevision: false });
    const snapshot = acknowledgement.result;
    if (snapshot?.type !== 'snapshot' || !this.validateSnapshotEnvelope(snapshot)) {
      const error = new Error('Engine returned an invalid snapshot during synchronization.');
      error.code = 'SYNC_SNAPSHOT_INVALID';
      throw error;
    }
    const accepted = this.setSnapshot(snapshot, 'snapshot.refresh');
    if (!accepted) {
      const current = this.getSnapshot();
      const alreadyRecovered = current?.engineId === snapshot.engineId &&
        current?.protocolEpoch === snapshot.protocolEpoch &&
        current.stateRevision >= snapshot.stateRevision &&
        (this.eventCursor === null || this.eventCursor >= snapshot.eventSequence);
      if (alreadyRecovered) return current;
      const error = new Error('Synchronization snapshot was rejected as stale.');
      error.code = 'SYNC_SNAPSHOT_STALE';
      throw error;
    }
    this.processTimelineSnapshot(snapshot);
    return this.getSnapshot();
  }

  resynchronize(reason = 'manual') {
    if (this.resyncPromise) return this.resyncPromise;
    this.emit({ type: 'synchronization.started', reason });
    this.resyncPromise = this.refreshSnapshot()
      .then(snapshot => {
        this.emit({ type: 'synchronization.recovered', source: 'snapshot.get', reason, eventSequence: snapshot?.eventSequence });
        return snapshot;
      })
      .finally(() => { this.resyncPromise = null; });
    return this.resyncPromise;
  }
}
