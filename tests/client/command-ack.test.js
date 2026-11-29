import test from 'node:test';
import assert from 'node:assert/strict';
import { JsonClient } from '../../engine/client/adapters/JsonClient.js';

function transportWith(response) {
  return { request: async commandJson => {
    const command=JSON.parse(commandJson);
    if(typeof response==='function') return response(command);
    return JSON.stringify({...response,commandId:response.commandId??command.commandId});
  }, subscribe:()=>()=>{} };
}

test('JsonClient accepts canonical command ACK with matching command ID', async () => {
  const client=new JsonClient(transportWith({protocol:'vsr',protocolVersion:2,type:'ack',ok:true,revision:0,stateRevision:0,result:null}));
  const ack=await client.dispatch('test.command',{});
  assert.equal(ack.type,'ack');
  assert.equal(ack.ok,true);
  client.dispose();
});

test('JsonClient rejects ACK with mismatched command ID and classifies outcome unknown', async () => {
  const transport={request:async commandJson=>JSON.stringify({protocol:'vsr',protocolVersion:2,type:'ack',commandId:'wrong',ok:true,revision:0,stateRevision:0}),subscribe:()=>()=>{}};
  const client=new JsonClient(transport);
  await assert.rejects(client.dispatch('test.command'),error=>error.code==='ACK_PROTOCOL_INVALID'&&error.outcome==='unknown');
  client.dispose();
});

test('JsonClient rejects malformed ACK JSON as unknown outcome', async () => {
  const transport={request:async()=>'{bad json',subscribe:()=>()=>{}};
  const client=new JsonClient(transport);
  await assert.rejects(client.dispatch('test.command'),error=>error.code==='ACK_JSON_INVALID'&&error.outcome==='unknown');
  client.dispose();
});

test('JsonClient rejects ACK missing canonical revision fields', async () => {
  const transport={request:async commandJson=>JSON.stringify({protocol:'vsr',protocolVersion:2,type:'ack',commandId:JSON.parse(commandJson).commandId,ok:true}),subscribe:()=>()=>{}};
  const client=new JsonClient(transport);
  await assert.rejects(client.dispatch('test.command'),error=>error.code==='ACK_PROTOCOL_INVALID'&&error.outcome==='unknown');
  client.dispose();
});
