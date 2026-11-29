import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpJsonTransport } from '../../engine/client/adapters/HttpJsonTransport.js';
import { JsonClient } from '../../engine/client/adapters/JsonClient.js';

class FakeEventSource {
  static CONNECTING = 0; static OPEN = 1; static CLOSED = 2;
  constructor() { this.readyState = FakeEventSource.CONNECTING; this.closed = false; }
  open() { this.readyState = FakeEventSource.OPEN; this.onopen?.(); }
  failClosed() { this.readyState = FakeEventSource.CLOSED; this.onerror?.(); }
  close() { this.closed = true; this.readyState = FakeEventSource.CLOSED; }
}

test('HTTP SSE transport clears a failed pre-open stream so reconnect can occur', async () => {
  const sources=[];
  const transport=new HttpJsonTransport({eventSourceFactory:()=>{const s=new FakeEventSource();sources.push(s);return s;}});
  const first=transport.connect();
  sources[0].failClosed();
  await assert.rejects(first, error=>error.outcome==='not-sent');
  assert.equal(transport.eventSource,null);
  const second=transport.connect();
  assert.equal(sources.length,2);
  sources[1].open();
  await second;
  transport.close();
});

test('HTTP SSE transport invalidates a stream that closes after opening', async () => {
  const sources=[];
  const transport=new HttpJsonTransport({eventSourceFactory:()=>{const s=new FakeEventSource();sources.push(s);return s;}});
  const first=transport.connect();
  sources[0].open();
  await first;
  sources[0].failClosed();
  assert.equal(transport.eventSource,null);
  const second=transport.connect();
  assert.equal(sources.length,2);
  sources[1].open();
  await second;
  transport.close();
});

test('JsonClient rejects malformed event envelopes instead of applying them', () => {
  const transport={request:async()=>'',subscribe:listener=>{transport.listener=listener;}};
  const client=new JsonClient(transport);
  let invalid=0; client.subscribe(message=>{if(message.type==='protocol.invalid')invalid++;});
  client.receive({type:'event',protocol:'vsr',protocolVersion:2,engineId:'e',protocolEpoch:0,eventId:'x',event:'chat.changed',payload:{}});
  assert.equal(invalid,1);
  assert.equal(client.eventCursor,null);
  client.dispose();
});
