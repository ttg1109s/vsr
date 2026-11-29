import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkerJsonTransport } from '../../engine/client/adapters/WorkerJsonTransport.js';

class FakeWorker {
  constructor(){this.listeners=new Map();this.posts=[];this.terminated=false;}
  addEventListener(type,fn){const set=this.listeners.get(type)||new Set();set.add(fn);this.listeners.set(type,set);}
  removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
  postMessage(message){this.posts.push(message);if(this.throwPost)throw new Error('post failed');}
  emit(type,data){for(const fn of this.listeners.get(type)||[])fn(data);}
  terminate(){this.terminated=true;}
}

test('Worker transport response errors preserve not-sent vs unknown outcome',async()=>{
  const worker=new FakeWorker();const transport=new WorkerJsonTransport({worker,requestTimeoutMs:1000});
  const notSent=transport.request({type:'command'});
  const request1=worker.posts.at(-1);
  worker.emit('message',{data:{type:'response',requestId:request1.requestId,ok:false,error:'not sent',code:'PRE_DISPATCH',outcome:'not-sent'}});
  await assert.rejects(notSent,e=>e.code==='PRE_DISPATCH'&&e.outcome==='not-sent');
  const unknown=transport.request({type:'command'});
  const request2=worker.posts.at(-1);
  worker.emit('message',{data:{type:'response',requestId:request2.requestId,ok:false,error:'failed after dispatch',code:'DISPATCH_FAILED',outcome:'unknown'}});
  await assert.rejects(unknown,e=>e.code==='DISPATCH_FAILED'&&e.outcome==='unknown');
  transport.close();
});

test('Worker postMessage failure is classified not-sent',async()=>{
  const worker=new FakeWorker();worker.throwPost=true;const transport=new WorkerJsonTransport({worker});
  await assert.rejects(transport.request({type:'command'}),e=>e.code==='POST_MESSAGE_FAILED'&&e.outcome==='not-sent');
  transport.close();
});
