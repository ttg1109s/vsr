import { getFakerActingIds, getFakerRelationshipIdentityId } from '../modules/entity/Identity.js';
import { createStateAccess } from '../state/StateAccess.js';
import { COMMUNICATION_SENDER_ID, UNKNOWN_SENDER_ID } from '../modules/chat/systemSenders.js';
const RUNTIME_ONLY_STATE_KEYS=new Set(['effectQueue','isSyncQueueRunning','isAsyncQueueRunning','pausedBackgroundTasks']);
export function cloneJsonValue(value,seen=new WeakSet()){
 if(value===null||typeof value==='string'||typeof value==='boolean')return value;
 if(typeof value==='number'){if(!Number.isFinite(value))throw new TypeError('Protocol JSON cannot contain non-finite numbers.');return value;}
 if(value===undefined||typeof value==='function'||typeof value==='symbol')return undefined;
 if(typeof value!=='object')throw new TypeError(`Unsupported protocol value: ${typeof value}`);
 if(seen.has(value))throw new TypeError('Protocol JSON cannot contain circular references.');seen.add(value);
 let out;if(Array.isArray(value))out=value.map(v=>{const c=cloneJsonValue(v,seen);return c===undefined?null:c;});
 else if(value instanceof Date)out=value.toISOString();
 else{out=Object.create(null);for(const k of Object.keys(value)){const c=cloneJsonValue(value[k],seen);if(c!==undefined)Object.defineProperty(out,k,{value:c,enumerable:true,writable:true,configurable:true});}}
 seen.delete(value);return out;
}
const poseLocationForProtocol=(runtimePosition,definitionPosition)=>Array.isArray(runtimePosition)?runtimePosition:(Array.isArray(runtimePosition?.location)?runtimePosition.location:definitionPosition?.location||[0,0,0]);
const id=(p,n)=>`${p}_${Date.now().toString(36)}_${n.toString(36)}`;
// Snapshot projections must be deterministic. Random resolver expressions are
// intentionally left unevaluated here; they belong to action execution, not projection.
const hasSnapshotUnsafeExpression=value=>{
 if(typeof value==='string')return /\$rdnumber\s*\(/i.test(value);
 if(Array.isArray(value))return value.some(hasSnapshotUnsafeExpression);
 if(value&&typeof value==='object')return Object.values(value).some(hasSnapshotUnsafeExpression);
 return false;
};
export class JsonProtocol{
 constructor({engineId=`vsr-${Math.random().toString(36).slice(2,10)}`,protocolVersion=2,maxEvents=1000,maxRememberedCommands=500,idempotencyStore=null,authorizeCommand=null,requireAuthorization=false,onCommandSuccess=null,presentationAvailable=null,transactionProvider=null,requireTransactions=false,requireAtomicAck=false}={}){
  if(typeof requireAuthorization!=='boolean')throw new TypeError('requireAuthorization must be boolean.');
  if(typeof requireTransactions!=='boolean'||typeof requireAtomicAck!=='boolean')throw new TypeError('Transaction policy flags must be boolean.');
  if(requireAtomicAck&&(!requireTransactions||!transactionProvider||transactionProvider.atomicAck!==true||typeof transactionProvider.lookup!=='function'))throw new TypeError('requireAtomicAck needs requireTransactions and an atomicAck transactionProvider with lookup().');
  if(requireAuthorization&&typeof authorizeCommand!=='function')throw new TypeError('requireAuthorization needs an authorizeCommand function.');
  if(idempotencyStore!==null&&(!idempotencyStore||typeof idempotencyStore.get!=='function'||typeof idempotencyStore.set!=='function'))throw new TypeError('idempotencyStore must implement async-compatible get(key) and set(key, value).');
  Object.assign(this,{engineId,protocolVersion,maxEvents,maxRememberedCommands,idempotencyStore,authorizeCommand,requireAuthorization,onCommandSuccess,presentationAvailable,transactionProvider,requireTransactions,requireAtomicAck});
  this.stateRevision=0;this.revision=0;this.eventSequence=0;this.commandSequence=0;this.epoch=0;this.listeners=new Set();this.eventLog=[];this.commandHandlers=new Map();this.commandResults=new Map();this.dispatchQueue=Promise.resolve();this.presentationRequests=new Map();this.presentationRequestSequence=0;
 }
 subscribe(fn){if(typeof fn!=='function')throw new TypeError('Protocol listener must be a function.');this.listeners.add(fn);return()=>this.listeners.delete(fn);}
 registerCommand(name,fn){if(typeof name!=='string'||!name.trim()||typeof fn!=='function')throw new TypeError('Invalid command registration.');this.commandHandlers.set(name,fn);return()=>this.commandHandlers.delete(name);}
 createSnapshot(engine){
  const apiStateAccess = engine?.api?.engine?.state;
  const stateAccess = typeof apiStateAccess?.getRuntimeRoot === 'function'
   ? apiStateAccess
   : createStateAccess(engine);
  const runtimeSnapshot = stateAccess?.getRuntimeRoot?.();
  const detachedRuntimeSnapshot = cloneJsonValue(runtimeSnapshot);
  if (!runtimeSnapshot || typeof runtimeSnapshot !== 'object') throw new Error('Engine state is not initialized.');
  const state = {};
  const faker = detachedRuntimeSnapshot.faker || {};
  const currentIdentityId = detachedRuntimeSnapshot.entryCharacter || 'player';
  const characters = detachedRuntimeSnapshot.characters || {};
  const currentCharacter = characters[currentIdentityId] || null;
  const fakerTarget = faker.active && faker.targetId ? characters[faker.targetId] || null : null;
  for (const k of Object.keys(detachedRuntimeSnapshot)) {
   if(RUNTIME_ONLY_STATE_KEYS.has(k))continue;
   const v=cloneJsonValue(detachedRuntimeSnapshot[k]);if(v!==undefined)state[k]=v;
  }
  // Item templates contain executable effects and requirement expressions. Keep them
  // inside the Engine; clients receive only the explicit inventory projection below.
  delete state.itemInfo;
  if(state.session)delete state.session.passwordChallenge;
  const sceneId = state.sceneId || null;
  const routerId = sceneId ? (state.scenes?.[sceneId]?.activeRouterId || null) : null;
  const sourceScene=sceneId?engine.src?.scenes?.[sceneId]||null:null;
  const sourceRouter=sourceScene&&routerId?sourceScene.routers?.[routerId]||null:null;
  const resolveCover=value=>{
   if(!value)return null;
   if(typeof value==='object')return cloneJsonValue(value);
   if(typeof value!=='string')return null;
   const match=value.match(/^(photo|video):(.*)$/i);
   const mediaId=match?match[2]:value;
   // Scene and router covers use direct URLs, not media-registry IDs.
   if(/^(https?:|\/)/i.test(mediaId))return{url:mediaId,type:match?match[1].toLowerCase():'photo'};
   return null;
  };
  const safeMeta=meta=>({
   title:meta?.title,desc:meta?.desc??meta?.description,description:meta?.desc??meta?.description,
   subTitleStatus:meta?.subTitleStatus,thumb:meta?.thumb,
   cover:resolveCover(meta?.cover),thumbnail:resolveCover(meta?.thumb)||(typeof meta?.thumb==='string'?{url:meta.thumb,type:'photo'}:null),
   buttonLabel:typeof meta?.buttonLabel==='string'?meta.buttonLabel:undefined,
   buttonIcon:typeof meta?.buttonIcon==='string'?meta.buttonIcon:undefined
  });
  const spriteMode=sourceRouter?.meta?.sprite===true;
  const actionProjections=sourceScene&&sourceRouter&&typeof engine.getEffectiveActions==='function'
   ?engine.getEffectiveActions(sceneId,routerId).map(action=>{
    const key=`${sceneId}_${routerId}_${action.id}`;
    const runtime=state.actions?.[action.id] || {};
    const display=runtime.display??action.set?.display??'show';
    const readRequired=!spriteMode&&!!((engine.getConfig?.('allDescRead')||action.set?.readDesc===true)&&(action.meta?.desc??action.meta?.description));
    const read=runtime.readDesc===true;
    const cooldownUntil=Number.isFinite(runtime.cooldownEnd)?runtime.cooldownEnd:null;
    const cooldownDuration=Number.isFinite(runtime.cooldownDuration)&&runtime.cooldownDuration>0?runtime.cooldownDuration:(Number.isFinite(action.set?.cooldown)&&action.set.cooldown>0?action.set.cooldown:null);
    const cooldownStartedAt=cooldownUntil!==null&&cooldownDuration!==null?cooldownUntil-cooldownDuration*1000:null;
    let reason='available';
    const set=action.set||{};
    const entryCharacter = state.entryCharacter || 'player';
    const faker = state.faker || {};
    const fakerMode=faker.mode||engine.getConfig?.('fakerMode')||'soul';
    const actingIds=getFakerActingIds(entryCharacter,faker,fakerMode);
    const permissionAllowed=!Array.isArray(set.charAllow)||set.charAllow.length===0||actingIds.some(id=>set.charAllow.includes(id));
    let requirementPass=null;
    if(set.requirement===true){
     const requirement=action.requirement;
     const template=typeof requirement?.ref==='string'?engine.src?.templates?.requirements?.[requirement.ref]:null;
     const evaluationInput=template||requirement;
     if(!hasSnapshotUnsafeExpression(evaluationInput)){
      try{requirementPass=!!(requirement&&engine.checkReq?.(requirement)?.pass);}catch(_){requirementPass=null;}
     }
    }
    const checks={
     permission:permissionAllowed?'passed':'failed',
     requirement:set.requirement===true?(requirementPass===null?'not_evaluated':requirementPass?'passed':'failed'):'not_required'
    };
    if(engine.isTransitioning||engine.isActionProcessing)reason='busy';
    else if(engine.pendingPasswordAction && engine.pendingPasswordAction.actionId !== action.id)reason='challenge_active';
    else if(display==='locked')reason='locked';
    else if(readRequired&&!read)reason='not_read';
    else if(set.cooldown>0&&cooldownUntil!==null&&cooldownUntil>Date.now())reason='cooldown';
    else if(set.password)reason='password_required';
    // An unevaluated random expression is not a denial. Let the Engine evaluate
    // it exactly once at execution time; the projection must remain deterministic.
    const title=action.meta?.title??action.title??action.name??action.id;
    const meta=safeMeta(action.meta||{});
    return{id:action.id,key,title,name:action.name,meta:{...meta,title,description:meta.desc??meta.description??''},
     presentation:{display:display==='locked'?'locked':'show',readRequired,read},
     availability:{canTrigger:reason==='available'||reason==='password_required',reason,cooldownUntil,cooldownStartedAt,cooldownDuration,checks},
     count:{
      normal:Number.isSafeInteger(runtime.count?.normal)&&runtime.count.normal>=0?runtime.count.normal:0,
      pass:Number.isSafeInteger(runtime.count?.pass)&&runtime.count.pass>=0?runtime.count.pass:0,
      fail:Number.isSafeInteger(runtime.count?.fail)&&runtime.count.fail>=0?runtime.count.fail:0,
      pwFailed:Number.isSafeInteger(runtime.count?.pwFailed)&&runtime.count.pwFailed>=0?runtime.count.pwFailed:0
     },
     runtimeState:{display,readDesc:read}};
   }).filter(action=>action.runtimeState.display!=='hide')
   :[];
  const actionProjectionById=new Map(actionProjections.map(action=>[action.id,action]));
  const sprites=spriteMode&&sourceRouter&&Array.isArray(sourceRouter.sprites)
   ?sourceRouter.sprites.map(spriteId=>{
    const definition=engine.src?.sprite?.[spriteId];
    const runtime=state.sprites?.[spriteId]||{};
    const action=definition?actionProjectionById.get(definition.action):null;
    if(!definition||!action)return null;
    return{id:spriteId,actionId:definition.action,layer:Number.isFinite(runtime.layer)?runtime.layer:definition.layer,position:{location:cloneJsonValue(poseLocationForProtocol(runtime.position,definition.position)),transform:[Number((runtime.transform||{rotate:definition.position?.transform?.[0]??0}).rotate),Number((runtime.transform||{scale:definition.position?.transform?.[1]??1}).scale),String((runtime.transform||{origin:definition.position?.transform?.[2]??'center'}).origin||'center')]},motion:cloneJsonValue(definition.motion||{enable:false,duration:0,path:null,easing:'linear',impact:{enable:false,physics:false},effect:{start:[],end:[]}}),state:runtime.state??Object.keys(definition.state||{})[0]??null,states:cloneJsonValue(definition.state||{}),action};
   }).filter(Boolean)
   :[];
  const actions=spriteMode?[]:actionProjections;
  const challenge=engine.pendingPasswordAction;
  const passwordConfig=challenge?engine.src?.passwords?.[challenge.type]?.[challenge.passwordId]||null:null;
  const puzzleMedia=challenge?.type==='puzzle'?resolveCover(passwordConfig?.url):null;
  const activeChatBlock=engine.chatState?.active&&engine.chatState?.id
   ?engine.resolveBlock?.(engine.chatState.id,engine.chatState.blockId)
   :null;
  const activeChatMeta=engine.src?.chat?.[engine.chatState?.id]?.meta||{};
  const activeIdentityId = faker.active && faker.targetId ? faker.targetId : currentIdentityId;
  const chatContactId=engine.chatState?.id
   ?(engine.getChatOwner?.(engine.chatState.id)??(
     typeof activeChatMeta.sender==='string'&&activeChatMeta.sender!==activeIdentityId
      ?activeChatMeta.sender
      :(Array.isArray(activeChatMeta.to)?activeChatMeta.to.find(id=>typeof id==='string'&&id!==activeIdentityId):null)
    ))
   :null;
  const chatChoices=engine.chatState?.waitingChoice===true&&Array.isArray(activeChatBlock?.choices)
   ?activeChatBlock.choices.map((choice,index)=>{
    let requirementPass=true;
    if(choice?.req){
     try{
      const check = engine.checkReq?.(choice.req);
      if(check&&check.pass===false)requirementPass=false;
     }catch(_){requirementPass=true;}
    }
    return{
     index,
     text:typeof choice?.text==='string'?choice.text:'',
     locked:choice?.set?.locked===true,
     active:choice?.set?.active!==false,
     requirementPass
    };
   }).filter(choice=>choice.text&&choice.active&&choice.requirementPass)
   :[];
  const session={
   chat:{
    active:!!engine.chatState?.active,
    mode:engine.chatState?.isReview===true?'review':(engine.chatState?.active?'active':'idle'),
    isReview:engine.chatState?.isReview===true,
    blocking:!!engine.chatState?.blocking,
    waitingChoice:engine.chatState?.isReview===true?false:engine.chatState?.waitingChoice===true,
    transitionPending:engine.chatState?.transitionPending===true,
    id:engine.chatState?.id??null,contactId:chatContactId,blockId:engine.chatState?.blockId??null,
    index:Number(engine.chatState?.index)||0,
    choices:chatChoices,
    prompt:typeof activeChatBlock?.text==='string'?activeChatBlock.text:'',
    history:cloneJsonValue(state.chatHistory || {})
   },
   passwordChallenge:challenge?{
    challengeId:challenge.challengeId,type:challenge.type,actionId:challenge.actionId,
    uniqueId:challenge.uniqueId,sceneId:challenge.sceneId,routerId:challenge.routerId,
    ...(challenge.type==='number'?{display:['keyboard','combination','rotary_dial'].includes(passwordConfig?.display)?passwordConfig.display:'keyboard',codeLength:typeof passwordConfig?.value==='string'?Math.max(1,passwordConfig.value.length):undefined}:{}),
    status:challenge.status,countTest:challenge.countTest,retryMax:challenge.retryMax,
    remainingAttempts:challenge.retryMax===0?null:Math.max(0,challenge.retryMax-challenge.countTest),
    deadlineAt:challenge.deadlineAt,description:typeof passwordConfig?.desc==='string'?passwordConfig.desc:'',
    ...(challenge.type==='puzzle'?{puzzle:{url:puzzleMedia?.url||(typeof passwordConfig?.url==='string'?passwordConfig.url:null),ratio:passwordConfig?.ratio??[3,3],level:passwordConfig?.level??null}}:{}),
    ...(challenge.type==='find_way'?{findWay:{area:passwordConfig?.area??null,start:passwordConfig?.start??null,target:passwordConfig?.target??null}}:{}),
    ...(challenge.type==='switch'?{switchPanel:{count:typeof passwordConfig?.value==='string'?Math.max(1,Math.min(100,passwordConfig.value.length)):3}}:{})
   }:null,
   timer:engine.timerState?cloneJsonValue(engine.timerState):null,
   notifications:{
    pending:engine.notifications?.getPending?.()||[],
    history:engine.notifications?.getHistory?.({limit:200})||[],
    unreadCount:(engine.notifications?.getHistory?.({limit:200})||[]).filter(item=>!item.read).length
   }
  };
  const projectRelationships=(character)=>{
   const relationships=Array.isArray(character?.relationship)?character.relationship:[];
   return relationships.map(item=>{
    const characterId=Array.isArray(item)?item[1]??null:item?.characterId??null;
    return{
     tag:Array.isArray(item)?item[0]??null:item?.tag??null,
     characterId,
     characterName:typeof characterId==='string'?(characters[characterId]?.meta?.name||characterId):null
    };
   });
  };
  const fakerMode=faker.mode||engine.getConfig?.('fakerMode')||null;
  const projectCharacter=(characterId,character,{isPlayer=false}={})=>({
   id:characterId,
   name:(isPlayer&&faker.active&&fakerMode==='mask'?character.set?.name:null)||character.meta?.name||characterId,
   description:(isPlayer&&faker.active&&fakerMode==='mask'?character.set?.desc:null)??character.meta?.desc??null,
   avatar:character.meta?.avatar??null,
   stats:cloneJsonValue(character.stats||{}),
   relationship:projectRelationships(character),
   ...(isPlayer?{identityMode:faker.active?fakerMode:null}:{})
  });
  const playerRelationshipIdentityId=getFakerRelationshipIdentityId(
   currentIdentityId,currentIdentityId,{...faker,mode:fakerMode}
  );
  const playerRelationshipCharacter=characters[playerRelationshipIdentityId]||currentCharacter;
  const fakerBackupCharacterId=faker.backupPlayer?.characterId||faker.backupPlayer?.entryCharacter||null;
  const originalIdentityId=faker.active&&fakerMode==='swap'&&fakerBackupCharacterId
   ?fakerBackupCharacterId:currentIdentityId;
  const currentBodyId=faker.active&&fakerMode==='soul'&&faker.targetId
   ?faker.targetId:currentIdentityId;
  const activePersonaId=faker.active&&fakerMode==='mask'&&faker.targetId
   ?faker.targetId:currentIdentityId;
  const describeIdentity=(characterId,{useSetName=false}={})=>{
   const character=characters[characterId];
   if(!character)return null;
   return{
    id:characterId,
    name:(useSetName?character.set?.name:null)||character.meta?.name||characterId,
    avatar:character.meta?.avatar??null
   };
  };
  const playerIdentityContext={
   mode:faker.active?fakerMode:null,
   originalIdentity:describeIdentity(originalIdentityId),
   currentBody:describeIdentity(currentBodyId),
   activePersona:describeIdentity(activePersonaId,{useSetName:faker.active&&fakerMode==='mask'}),
   statsOwner:describeIdentity(currentIdentityId),
   relationshipOwner:describeIdentity(playerRelationshipIdentityId,{useSetName:faker.active&&fakerMode==='mask'})
  };
  const playerProjection=currentCharacter?{
   ...projectCharacter(currentIdentityId,currentCharacter,{isPlayer:true}),
   identityContext:playerIdentityContext,
   relationship:projectRelationships(playerRelationshipCharacter),
   name:faker.active&&fakerMode==='mask'
    ?(currentCharacter.set?.name||fakerTarget?.set?.name||fakerTarget?.meta?.name||currentCharacter.meta?.name||currentIdentityId)
    :(currentCharacter.meta?.name||currentIdentityId),
   description:faker.active&&fakerMode==='mask'
    ?(fakerTarget?.set?.desc??fakerTarget?.meta?.desc??currentCharacter.meta?.desc??null)
    :(currentCharacter.meta?.desc??null),
   avatar:faker.active&&fakerMode==='mask'
    ?(fakerTarget?.meta?.avatar??currentCharacter.meta?.avatar??null)
    :(currentCharacter.meta?.avatar??null),
   identityMode:faker.active?fakerMode:null,
   identityTarget:fakerTarget&&fakerMode!=='swap'?{
    id:faker.targetId,
    name:fakerTarget.set?.name||fakerTarget.meta?.name||faker.targetId,
    avatar:fakerTarget.meta?.avatar??null,
    description:fakerTarget.set?.desc??fakerTarget.meta?.desc??null
   }:null
  }:null;
  const getRelationshipWithEntryCharacter=(character)=>{
   const relationship=(Array.isArray(character?.relationship)?character.relationship:[])
    .find(item=>{
     const relatedCharacterId=Array.isArray(item)?item[1]??null:item?.characterId??null;
     return relatedCharacterId===currentIdentityId;
    });
   if(!relationship)return{hasRelationship:false,tag:null};
   return{
    hasRelationship:true,
    tag:Array.isArray(relationship)?relationship[0]??null:relationship?.tag??null
   };
  };
  const getMetCount=(characterId)=>{
   return (Array.isArray(currentCharacter?.met)?currentCharacter.met:[])
    .reduce((count,entry)=>{
     const [metCharacterId,countValue]=String(entry).split(':');
     if(metCharacterId!==characterId)return count;
     const parsed=Number(countValue);
     return Number.isSafeInteger(parsed)&&parsed>=0?count+parsed:count;
    },0);
  };
  const projectThreadList=(ownerId)=>typeof engine.getThreads==='function'
   ?engine.getThreads(ownerId).map(thread=>({
    id:thread.id,title:typeof thread.title==='string'?thread.title:thread.id,
    preview:typeof thread.preview==='string'?thread.preview:'',
    time:Number.isFinite(thread.time)?thread.time:0,
    isUnread:thread.isUnread===true,isFinished:thread.isFinished===true
   }))
   :[];
  const communicationThreads=projectThreadList(COMMUNICATION_SENDER_ID);
  const unknownThreads=projectThreadList(UNKNOWN_SENDER_ID);
  const systemContacts=[
   {
    id:COMMUNICATION_SENDER_ID,name:'Communication',description:'Notifications and content from system sources.',
    avatar:null,kind:'communication',threads:communicationThreads
   },
   {
    id:UNKNOWN_SENDER_ID,name:'Unknown / Spam',description:'Messages from an unknown or undeclared sender.',
    avatar:null,kind:'unknown',threads:unknownThreads
   }
  ];
  const contacts=Object.entries(characters)
   .map(([characterId,character])=>{
    const met=Array.isArray(character?.met)?character.met:[];
    const hasMet=met.some(entry=>String(entry).split(':')[0]===currentIdentityId);
    const threads=characterId!==currentIdentityId&&typeof engine.getThreads==='function'
     ?engine.getThreads(characterId)
     :[];
    return{characterId,character,hasMet,threads};
   })
   .filter(({characterId,hasMet,threads})=>
    characterId!==currentIdentityId&&(hasMet||threads.length>0)
   )
   .map(({characterId,character,threads})=>{
    const {relationship: _relationships,...contactProjection}=projectCharacter(characterId,character);
    return{
     ...contactProjection,
     relationshipWithPlayer:getRelationshipWithEntryCharacter(character),
     threads:threads.map(thread=>({
      id:thread.id,title:typeof thread.title==='string'?thread.title:thread.id,
      preview:typeof thread.preview==='string'?thread.preview:'',
      time:Number.isFinite(thread.time)?thread.time:0,
      isUnread:thread.isUnread===true,isFinished:thread.isFinished===true
     })),
     presence:sceneId&&character?.place?.scene_id===sceneId?'present':'away',
     metCount:getMetCount(characterId)
    };
   })
   .sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
  // Inventory is scoped to the scenario's single entry character. Do not
  // project other characters' inventories into the player-facing snapshot.
  const inventoryOwnerId = state.entryCharacter || null;
  const inventoryCharacter = inventoryOwnerId ? (characters[inventoryOwnerId] || null) : null;
  const inventoryIds=Array.isArray(inventoryCharacter?.inventory)?inventoryCharacter.inventory:[];
  const handIds=Array.isArray(inventoryCharacter?.hand)?inventoryCharacter.hand:[];
  const maxInventoryConfig=engine.getConfig?.('maxInventory')||[];
  const ownerLimit=Array.isArray(maxInventoryConfig)
   ?maxInventoryConfig.find(pair=>Array.isArray(pair)&&pair[1]===inventoryOwnerId)?.[0]||0:0;
  const maxHand=Number(engine.getConfig?.('maxHandOn'))||0;
  const inventoryItems=inventoryIds.map(itemId=>{
   const item = detachedRuntimeSnapshot.itemInfo?.[itemId];
   // Legacy/corrupt saves may retain an owned item ID after its definition is
   // removed. Keep the item visible in inventory instead of silently dropping it.
   if(!item)return{
    id:itemId,name:String(itemId),icon:null,description:'Item definition is missing.',
    category:'missing_definition',equipped:handIds.includes(itemId),
    requirements:{hasRequirements:false,passed:null},usage:null,broken:false,
    canEquip:false,canUse:false,hasUseEffect:false,stats:[],missingDefinition:true
   };
   let requirementsPass=null;
   if(item.requirements){
    if(!hasSnapshotUnsafeExpression(item.requirements)){
     try{requirementsPass=engine.checkReq?.(item.requirements)?.pass===true;}catch(_){requirementsPass=null;}
    }
   }else requirementsPass=true;
   const current=Number(item.usage?.current),max=Number(item.usage?.max);
   const hasUsage=Number.isFinite(current)&&Number.isFinite(max);
   const broken=hasUsage&&max>0&&current>=max;
   const stats=Object.entries(item.stats||{}).map(([id,stat])=>({
    id,label:typeof stat?.label==='string'?stat.label:id,
    current:Number.isFinite(stat?.current)?stat.current:null,
    max:Number.isFinite(stat?.max)?stat.max:null,
    color:typeof stat?.color==='string'?stat.color:null
   }));
   return{
    id:itemId,name:item.name||itemId,icon:item.icon||null,description:item.desc||'',
    category:typeof item.category==='string'&&item.category.trim()?item.category:'uncategorized',
    equipped:handIds.includes(itemId),
    requirements:{hasRequirements:!!item.requirements,passed:requirementsPass},
    usage:hasUsage?{current,max,autoInc:item.usage.autoInc!==false,status:Array.isArray(item.usage.status)?cloneJsonValue(item.usage.status):[]}:null,
    broken,canEquip:requirementsPass!==false&&(handIds.includes(itemId)||maxHand<=0||handIds.length<maxHand),
    canUse:requirementsPass!==false&&!(broken&&engine.getConfig?.('brokenDisable')===true),
    hasUseEffect:Array.isArray(item.effect?.use)&&item.effect.use.length>0,
    stats,missingDefinition:false
   };
  });
  const inventoryProjection={
   enabled:engine.getConfig?.('navInventory')!==false,ownerId:inventoryOwnerId,ownerName:inventoryCharacter?.meta?.name||inventoryOwnerId||'Unknown owner',items:inventoryItems,
   missingDefinitionCount:inventoryItems.filter(item=>item.missingDefinition).length,
   handCount:handIds.length,handLimit:maxHand>0?maxHand:null,
   itemCount:inventoryIds.length,inventoryLimit:ownerLimit>0?ownerLimit:null
  };
  const snapshot={
   protocol:'vsr',protocolVersion:this.protocolVersion,type:'snapshot',engineId:this.engineId,protocolEpoch:this.epoch,
   revision:this.stateRevision,stateRevision:this.stateRevision,eventSequence:this.eventSequence,
   createdAt:new Date().toISOString(),
   game:{initialized:!!engine.src,sceneId,routerId},
   presentation:{
    ending:engine.endingState?cloneJsonValue(engine.endingState):null,
    scenarioMeta:engine.src?.meta?{title:engine.src.meta.title,version:engine.src.meta.version,author:engine.src.meta.writer||engine.src.meta.author||null}:null,
    scenarioTitle:engine.src?.meta?.title||'VSR',
    scene:sourceScene?{id:sceneId,meta:safeMeta(sourceScene.meta||{}),title:sourceScene.title||null,hasParentScene:!!(sourceScene.meta?.parentScene&&engine.src?.scenes?.[sourceScene.meta.parentScene])}:null,
    router:sourceRouter?{id:routerId,meta:safeMeta(sourceRouter.meta||{}),sprite:spriteMode}:null,
    scenePath:sceneId?(state.sceneTree?.[sceneId]||[]).map(node=>({id:node.id,title:node.title})):[],
    player:playerProjection,
    contacts,
    systemContacts,
    inventory:inventoryProjection,
    sprites,
    actions
   },
   session,state
  };
  return snapshot;
 }

 checkpoint(){return cloneJsonValue({format:'vsr.protocol.checkpoint.v1',protocolVersion:this.protocolVersion,engineId:this.engineId,epoch:this.epoch,stateRevision:this.stateRevision,eventSequence:this.eventSequence,commandSequence:this.commandSequence,eventLog:this.eventLog,commandResults:[...this.commandResults.entries()]});}
 async restoreCheckpoint(checkpoint,{incrementEpoch=true,persistResults=true}={}){
  if(!checkpoint||typeof checkpoint!=='object'||checkpoint.format!=='vsr.protocol.checkpoint.v1'||checkpoint.protocolVersion!==this.protocolVersion||typeof checkpoint.engineId!=='string'||!checkpoint.engineId||!Number.isSafeInteger(checkpoint.epoch)||checkpoint.epoch<0||!Number.isSafeInteger(checkpoint.stateRevision)||checkpoint.stateRevision<0||!Number.isSafeInteger(checkpoint.eventSequence)||checkpoint.eventSequence<0||!Number.isSafeInteger(checkpoint.commandSequence)||checkpoint.commandSequence<0||!Array.isArray(checkpoint.eventLog)||!Array.isArray(checkpoint.commandResults))throw new TypeError('Invalid protocol checkpoint.');
  if(checkpoint.eventLog.length>this.maxEvents||checkpoint.commandResults.length>this.maxRememberedCommands)throw new TypeError('Protocol checkpoint exceeds configured bounds.');
  let previousSequence=0;for(const event of checkpoint.eventLog){if(!event||event.protocol!=='vsr'||event.protocolVersion!==this.protocolVersion||event.type!=='event'||typeof event.event!=='string'||!Number.isSafeInteger(event.sequence)||event.sequence<=previousSequence||event.sequence>checkpoint.eventSequence||!Number.isSafeInteger(event.stateRevision)||event.stateRevision<0||event.stateRevision>checkpoint.stateRevision)throw new TypeError('Protocol checkpoint contains invalid event continuity.');previousSequence=event.sequence;}
  const stagedResults=new Map();for(const entry of checkpoint.commandResults){if(!Array.isArray(entry)||entry.length!==2||typeof entry[0]!=='string'||!entry[0]||!entry[1]||typeof entry[1].requestFingerprint!=='string'||!entry[1].ack||typeof entry[1].ack!=='object'||entry[1].ack.type!=='ack'||typeof entry[1].ack.commandId!=='string')throw new TypeError('Protocol checkpoint contains invalid command result.');if(stagedResults.has(entry[0]))throw new TypeError('Protocol checkpoint contains duplicate command result key.');stagedResults.set(entry[0],cloneJsonValue(entry[1]));}
  if(previousSequence>checkpoint.eventSequence)throw new TypeError('Protocol checkpoint event sequence is inconsistent.');
  if(persistResults&&this.idempotencyStore)for(const [key,record] of stagedResults)await this.idempotencyStore.set(key,cloneJsonValue(record));
  this.cancelPresentationRequests('restored');this.engineId=checkpoint.engineId;this.epoch=checkpoint.epoch+(incrementEpoch?1:0);this.stateRevision=checkpoint.stateRevision;this.revision=this.stateRevision;this.eventSequence=checkpoint.eventSequence;this.commandSequence=checkpoint.commandSequence;this.eventLog=cloneJsonValue(checkpoint.eventLog);this.commandResults=stagedResults;this.presentationRequestSequence=0;return this.checkpoint();
 }
 requestPresentation(operation,payload={}, {timeoutMs=2500}={}){
  // No presentation subscriber means this Engine is running headless (HTTP API,
  // CLI, unit-test harness, or server-side execution). Presentation requests
  // must not stall Engine lifecycle waiting for a UI that cannot acknowledge.
  if(typeof this.presentationAvailable==='function'&&!this.presentationAvailable())return Promise.resolve({status:'headless',operation});
  if(typeof operation!=='string'||!operation.trim())throw new TypeError('Presentation operation must be a non-empty string.');
  if(!Number.isFinite(timeoutMs)||timeoutMs<0)throw new TypeError('Presentation timeout must be a non-negative number.');
  const requestId=id('pres',++this.presentationRequestSequence);
  return new Promise(resolve=>{
   let settled=false;
   const finish=(result)=>{if(settled)return;settled=true;clearTimeout(timer);this.presentationRequests.delete(requestId);resolve(result);};
   const timer=setTimeout(()=>finish({requestId,status:'timeout',operation}),timeoutMs);
   this.presentationRequests.set(requestId,{operation,finish});
   this.publish('presentation.request',{requestId,operation,payload:cloneJsonValue(payload),revision:this.stateRevision});
  });
 }
 acknowledge(requestId,response={}){
  if(typeof requestId!=='string')return false;
  const pending=this.presentationRequests.get(requestId);
  if(!pending)return false;
  const status=['committed','completed','cancelled','failed','error','timeout'].includes(response?.status)?response.status:'ignored';
  pending.finish({requestId,status,operation:pending.operation,result:cloneJsonValue(response)});
  return true;
 }
 cancelPresentationRequests(reason='cancelled'){
  for(const [requestId,pending] of [...this.presentationRequests])pending.finish({requestId,status:reason,operation:pending.operation});
 }

 publish(type,payload={}){
  if(typeof type!=='string'||!type.trim()||!payload||typeof payload!=='object'||Array.isArray(payload))throw new TypeError('Invalid event envelope.');
  if(type==='presentation.sprite.simulation'){payload=normalizeSpriteProtocol(payload);validateSpriteProtocol(payload);}
  const sequence=++this.eventSequence,safe=cloneJsonValue(payload);
  const event={protocol:'vsr',protocolVersion:this.protocolVersion,type:'event',engineId:this.engineId,protocolEpoch:this.epoch,eventId:id('evt',sequence),sequence,revision:this.stateRevision,stateRevision:this.stateRevision,timestamp:new Date().toISOString(),event:type,payload:safe??{}};
  this.eventLog.push(event);if(this.eventLog.length>this.maxEvents)this.eventLog.shift();
  for(const listener of this.listeners){try{listener(cloneJsonValue(event));}catch(error){console.error('[VSR Protocol] Event listener failed:',error);}}
  return cloneJsonValue(event);
 }
 commitState(engine,reason='state.changed'){this.stateRevision++;this.revision=this.stateRevision;const snapshot=this.createSnapshot(engine);this.publish('state.snapshot',{reason,snapshot});return cloneJsonValue(snapshot);}
 publishSnapshot(engine,reason='state.changed'){return this.commitState(engine,reason);}
 getEventsSince(rev=0){if(!Number.isInteger(rev)||rev<0)throw new TypeError('stateRevision must be non-negative.');const first=this.eventLog[0],gap=!!first&&first.stateRevision>rev+1;return{gap,protocolEpoch:this.epoch,currentRevision:this.stateRevision,currentStateRevision:this.stateRevision,events:gap?[]:this.eventLog.filter(e=>e.stateRevision>rev).map(event => cloneJsonValue(event))};}
 getEventsAfter(seq=0){if(!Number.isInteger(seq)||seq<0)throw new TypeError('sequence must be non-negative.');const first=this.eventLog[0]?.sequence??this.eventSequence+1,gap=seq<first-1;return{gap,protocolEpoch:this.epoch,currentSequence:this.eventSequence,currentStateRevision:this.stateRevision,events:gap?[]:this.eventLog.filter(e=>e.sequence>seq).map(event => cloneJsonValue(event))};}
 async #remember(key, requestFingerprint, ack) {
  const record={ requestFingerprint, ack: cloneJsonValue(ack) };
  if(this.idempotencyStore) await this.idempotencyStore.set(key, cloneJsonValue(record));
  this.commandResults.set(key, record);
  if (this.commandResults.size > this.maxRememberedCommands) {
   this.commandResults.delete(this.commandResults.keys().next().value);
  }
  return cloneJsonValue(ack);
 }
 dispatch(command, context = {}) {
  const run = this.dispatchQueue.then(() => this.#dispatch(command, context));
  this.dispatchQueue = run.then(() => undefined, () => undefined);
  return run;
 }
  async #dispatch(command, context) {
    if (!command || typeof command !== 'object' || Array.isArray(command) ||
        command.protocol !== 'vsr' || command.protocolVersion !== this.protocolVersion ||
        command.type !== 'command' || typeof command.command !== 'string') {
      throw new TypeError('Invalid VSR command envelope.');
    }
    if (typeof command.commandId !== 'string' || !command.commandId.trim()) {
      throw new TypeError('commandId is required.');
    }
    const expected = command.expectedStateRevision ?? command.expectedRevision;
    if (expected !== undefined && (!Number.isInteger(expected) || expected < 0)) {
      throw new TypeError('expectedStateRevision must be non-negative.');
    }
    if (command.payload !== undefined && (!command.payload || typeof command.payload !== 'object' || Array.isArray(command.payload))) {
      throw new TypeError('Command payload must be an object.');
    }
    const payload = command.payload === undefined ? {} : cloneJsonValue(command.payload);

    // Authenticate/authorize before consulting idempotency state.
    let authorized = true;
    if (this.authorizeCommand) {
      try {
        authorized = !!(await this.authorizeCommand({ command: command.command, payload, context }));
      } catch {
        authorized = false;
      }
    }
    const principalId = context?.principal?.id ?? context?.principalId ?? null;
    if (this.requireAuthorization && (principalId === null || String(principalId).trim() === '')) authorized = false;
    if (!authorized) {
      return {
        protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'ack',
        commandId: command.commandId, ok: false, error: { code: 'FORBIDDEN' },
        revision: this.stateRevision, stateRevision: this.stateRevision
      };
    }

    // Principal isolation prevents one caller from replaying another caller's
    // result. A command ID reused with a different payload is rejected.
    const idempotencyKey = principalId === null ? command.commandId : `${String(principalId)}:${command.commandId}`;
    const requestFingerprint = JSON.stringify({ command: command.command, payload });
    let previous = this.commandResults.get(idempotencyKey);
    if(!previous&&this.idempotencyStore){previous=await this.idempotencyStore.get(idempotencyKey);if(previous)this.commandResults.set(idempotencyKey,cloneJsonValue(previous));}
    if(!previous&&this.requireAtomicAck){previous=await this.transactionProvider.lookup({idempotencyKey,requestFingerprint});if(previous)this.commandResults.set(idempotencyKey,cloneJsonValue(previous));}
    if (previous) {
      if (previous.requestFingerprint !== requestFingerprint) {
        return {
          protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'ack',
          commandId: command.commandId, ok: false,
          error: { code: 'IDEMPOTENCY_KEY_REUSED', message: 'commandId was already used for a different command payload.' },
          revision: this.stateRevision, stateRevision: this.stateRevision
        };
      }
      return cloneJsonValue(previous.ack);
    }

    // A stale revision is not an execution result. Do not cache it under the
    // command ID; callers must refresh and explicitly decide whether to issue
    // a new mutation with a new command ID.
    if (expected !== undefined && expected !== this.stateRevision) {
      return {
        protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'ack',
        commandId: command.commandId, ok: false,
        error: { code: 'REVISION_CONFLICT', expected, actual: this.stateRevision },
        revision: this.stateRevision, stateRevision: this.stateRevision
      };
    }

    if(this.requireTransactions&&!this.transactionProvider)return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code:'TRANSACTION_REQUIRED'},revision:this.stateRevision,stateRevision:this.stateRevision});

    const handler = this.commandHandlers.get(command.command);
    if (!handler) {
      return await this.#remember(idempotencyKey, requestFingerprint, {
        protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'ack',
        commandId: command.commandId, ok: false,
        error: { code: 'UNKNOWN_COMMAND', command: command.command },
        revision: this.stateRevision, stateRevision: this.stateRevision
      });
    }

    const revisionBefore = this.stateRevision;
    let transaction=null;
    try { transaction=this.transactionProvider ? await this.transactionProvider({command:command.command,payload,context,commandId:command.commandId,idempotencyKey,requestFingerprint}) : null; }
    catch(error) { return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code:error?.code||'TRANSACTION_SETUP_FAILED',message:error?.message||String(error)},revision:this.stateRevision,stateRevision:this.stateRevision}); }
    if(transaction!==null&&(!transaction||typeof transaction.commit!=='function'||typeof transaction.rollback!=='function')) throw new TypeError('transactionProvider must return commit() and rollback() methods.');
    if(this.requireTransactions&&!transaction)return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code:'TRANSACTION_REQUIRED'},revision:this.stateRevision,stateRevision:this.stateRevision});
    if(this.requireAtomicAck&&transaction?.atomicAck!==true)return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code:'ATOMIC_ACK_REQUIRED'},revision:this.stateRevision,stateRevision:this.stateRevision});
    this.publish('command.accepted', { commandId: command.commandId, command: command.command });
    let commitAttempted=false,committed=false,successAck=null;
    try {
      const result = await handler(payload, context);
      await this.onCommandSuccess?.({ command: command.command, payload, context, revisionBefore });
      successAck={protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:true,revision:this.stateRevision,stateRevision:this.stateRevision,result:result===undefined?null:cloneJsonValue(result)};
      commitAttempted=!!transaction;
      await transaction?.commit?.(result,{ack:successAck,idempotencyKey,requestFingerprint,commandId:command.commandId});
      committed=true;
      this.publish('command.completed', { commandId: command.commandId, command: command.command });
      try{return await this.#remember(idempotencyKey,requestFingerprint,successAck);}
      catch(storeError){
       // Never report a committed mutation as a failure. Atomic providers own the
       // durable ACK and can recover it through lookup(); legacy providers get an
       // explicit degraded-durability success ACK to prevent blind retries.
       this.commandResults.set(idempotencyKey,{requestFingerprint,ack:cloneJsonValue(successAck)});
       if(this.commandResults.size>this.maxRememberedCommands)this.commandResults.delete(this.commandResults.keys().next().value);
       if(this.requireAtomicAck)return cloneJsonValue(successAck);
       const degraded={...successAck,durability:{ackPersisted:false,warning:'ACK_PERSISTENCE_FAILED'}};
       this.commandResults.set(idempotencyKey,{requestFingerprint,ack:cloneJsonValue(degraded)});
       this.publish('command.ack.persistence.failed',{commandId:command.commandId,command:command.command,code:'ACK_PERSISTENCE_FAILED'});
       return cloneJsonValue(degraded);
      }
    } catch (error) {
      if(committed)return cloneJsonValue(successAck);
      let outcomeUnknown=commitAttempted;
      if(this.requireAtomicAck&&commitAttempted){
       try{const recovered=await this.transactionProvider.lookup({idempotencyKey,requestFingerprint});if(recovered&&recovered.requestFingerprint===requestFingerprint)return cloneJsonValue(recovered.ack);outcomeUnknown=false;}catch(lookupError){error.lookupError=lookupError;}
      }
      if(transaction&&!outcomeUnknown){try{await transaction.rollback(error);}catch(rollbackError){error.rollbackError=rollbackError;error.code='ROLLBACK_FAILED';}}
      const code=outcomeUnknown?'COMMAND_OUTCOME_UNKNOWN':error?.code||'COMMAND_FAILED';
      this.publish('command.failed', {commandId:command.commandId,command:command.command,code,message:error?.message||String(error)});
      return this.#remember(idempotencyKey,requestFingerprint,{protocol:'vsr',protocolVersion:this.protocolVersion,type:'ack',commandId:command.commandId,ok:false,error:{code,message:error?.message||String(error)},revision:this.stateRevision,stateRevision:this.stateRevision});
    }
  }

 createCommand(command, payload = {}, { commandId, expectedRevision, expectedStateRevision } = {}) {
  if (typeof command !== 'string' || !command.trim() || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
   throw new TypeError('Invalid command name or payload.');
  }
  const expected = expectedStateRevision ?? expectedRevision;
  if (expected !== undefined && (!Number.isInteger(expected) || expected < 0)) {
   throw new TypeError('expectedStateRevision must be non-negative.');
  }
  const out = { protocol: 'vsr', protocolVersion: this.protocolVersion, type: 'command',
   commandId: commandId || id('cmd', ++this.commandSequence), command, payload: cloneJsonValue(payload) };
  if (expected !== undefined) out.expectedStateRevision = expected;
  return out;
 }
}

// Unified Sprite protocol contract. Trajectory and simulation payloads share one
// protocol identity/version; "kind" distinguishes the payload shape, not a protocol version.
export const SPRITE_PROTOCOL = 'vsr.sprite';
const finiteVector = (value, size) => Array.isArray(value) && value.length === size && value.every(Number.isFinite);
export function normalizeSpriteProtocol(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('Invalid Sprite protocol payload.');
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 2 && ['trajectory','simulation'].includes(payload.kind)) return payload;
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 3 && payload.kind === 'motion-lut') return payload;
  if (payload.protocol === SPRITE_PROTOCOL && payload.protocolVersion === 4 && payload.kind === 'motion-lifecycle') return payload;
  if (payload.protocolVersion === 2 && payload.trajectoryId && payload.trajectories && payload.presentation) return { ...payload, protocol: SPRITE_PROTOCOL, protocolVersion: 2, kind: 'trajectory' };
  if (payload.protocol === 'vsr.sprite.protocol.v3' && payload.protocolVersion === 3) return { ...payload, protocol: SPRITE_PROTOCOL, protocolVersion: 2, kind: 'simulation' };
  throw new TypeError('Unsupported Sprite protocol payload identity.');
}
export function validateSpriteProtocol(payload) {
  const p = normalizeSpriteProtocol(payload);
  if (p.kind === 'motion-lut') return validateMotionLUTProtocol(p);
  if (p.kind === 'motion-lifecycle') return validateMotionLifecycleProtocol(p);
  if (p.kind === 'trajectory') {
    if (!p.spriteId || !p.motionId || !p.trajectoryId || !Number.isFinite(p.startTime) || !Number.isFinite(p.endTime) || p.endTime <= 0 || !p.trajectories || typeof p.trajectories !== 'object' || Array.isArray(p.trajectories) || !p.finalPositions || typeof p.finalPositions !== 'object' || !Array.isArray(p.impacts) || !Array.isArray(p.presentation?.requiredSegments)) throw new TypeError('Invalid Sprite trajectory payload.');
    if(p.motionLUT)validateMotionLUTProtocol(p.motionLUT);
    if(p.finalStates!==undefined){if(!p.finalStates||typeof p.finalStates!=='object'||Array.isArray(p.finalStates))throw new TypeError('Sprite finalStates must be an object map.');for(const [bodyId,state] of Object.entries(p.finalStates)){if(!bodyId||!state||!Number.isFinite(state.simulationTime)||!finiteVector(state.position,3)||!finiteVector(state.velocity,3)||!finiteVector(state.orientation,4)||!finiteVector(state.angularVelocity,3)||!finiteVector(state.scale,3))throw new TypeError(`Invalid Sprite final motion state for ${bodyId}.`);}}
    if(p.motionLifecycle){validateMotionLifecycleProtocol(p.motionLifecycle);if(p.motionLifecycle.status!=='terminal'||p.motionLifecycle.interval.endTime!==p.endTime)throw new TypeError('Sprite trajectory and lifecycle terminal intervals differ.');if(p.motionLUT&&p.motionLifecycle.canonicalMotionLUT){if(p.motionLifecycle.canonicalMotionLUT.simulation.simulationId!==p.motionLUT.simulation.simulationId||p.motionLifecycle.canonicalMotionLUT.simulation.endTime!==p.motionLUT.simulation.endTime||JSON.stringify(p.motionLifecycle.canonicalMotionLUT)!==JSON.stringify(p.motionLUT))throw new TypeError('Sprite trajectory and lifecycle canonical LUTs differ.');}}
    return true;
  }
  if (!p.simulationId || !p.time || !Number.isFinite(p.time.tStart) || !Number.isFinite(p.time.tEnd) || !Number.isFinite(p.time.fixedDt) || p.time.tEnd < p.time.tStart || p.time.fixedDt <= 0 || !Array.isArray(p.bodies) || !Array.isArray(p.events) || !Array.isArray(p.trajectories) || !p.diagnostics || typeof p.diagnostics !== 'object' || !p.completion || !['completed','natural-rest','kinematic-complete','cancelled','failed'].includes(p.completion.status)) throw new TypeError('Invalid Sprite simulation payload.');
  if (p.bodies.some(b => !b?.id || !finiteVector(b.position,3) || !finiteVector(b.orientation,4) || !finiteVector(b.velocity,3) || !finiteVector(b.angularVelocity,3))) throw new TypeError('Invalid Sprite simulation body state.');
  return true;
}
export function serializeSpriteSimulation({simulationId,physicsVersion='1.0.0',dimension='3D',time,bodies=[],events=[],trajectories=[],diagnostics={},completion={status:'completed',reason:'simulation-completed'}}) {
  const payload={protocol:SPRITE_PROTOCOL,protocolVersion:2,kind:'simulation',simulationId:String(simulationId),physicsVersion,dimension,time:{tStart:time.tStart,tEnd:time.tEnd,fixedDt:time.fixedDt,ticks:time.ticks},bodies:bodies.map(b=>({id:String(b.id),type:b.type,position:[...(b.position||b.transform?.position||[0,0,0])],orientation:[...(b.orientation||b.transform?.orientation||[1,0,0,0])],velocity:[...(b.velocity||[0,0,0])],angularVelocity:[...(b.angularVelocity||[0,0,0])],awake:b.awake??false})),events:events.map(e=>({...e})),trajectories:trajectories.map(t=>({...t})),diagnostics:{...diagnostics},completion:{...completion}};
  validateSpriteProtocol(payload); return payload;
}
/** Protocol v3 canonical sampled motion payload. Legacy v2 trajectory/simulation envelopes remain unchanged. */
export function serializeMotionLUT({simulationId,startTime=0,endTime,sampling={},tracks=[],events=[],completion={status:'completed'},coordinateSystem={}}={}) {
 const payload={protocol:SPRITE_PROTOCOL,protocolVersion:3,kind:'motion-lut',simulation:{simulationId:String(simulationId||'motion'),startTime,endTime,completion:{...completion}},coordinateSystem:{space:'world',dimension:3,lengthUnit:'engine-unit',timeUnit:'second',rotationFormat:'quaternion-wxyz',...coordinateSystem},sampling:{mode:'fixed',interpolation:'linear',...sampling},tracks:tracks.map(t=>({bodyId:String(t.bodyId),samples:t.samples.map(s=>({...s,p:[...(s.p||s.position||[])],...(s.v||s.velocity?{v:[...(s.v||s.velocity)]}:{}),q:[...(s.q||s.orientation||[1,0,0,0])],w:[...(s.w||s.angularVelocity||[0,0,0])],s:[...(s.s||s.scale||[1,1,1])]}))})),events:events.map(e=>({...e})),integrity:{authoritative:true,complete:true}};
 validateMotionLUTProtocol(payload);return payload;
}
export function validateMotionLUTProtocol(payload){
 if(!payload||payload.protocol!==SPRITE_PROTOCOL||payload.protocolVersion!==3||payload.kind!=='motion-lut'||!payload.simulation||typeof payload.simulation.simulationId!=='string'||!Number.isFinite(payload.simulation.startTime)||!Number.isFinite(payload.simulation.endTime)||payload.simulation.endTime<payload.simulation.startTime||!Array.isArray(payload.tracks)||!Array.isArray(payload.events)||!payload.sampling||!payload.integrity)throw new TypeError('Invalid motion-LUT protocol payload.');
 for(const track of payload.tracks){if(!track.bodyId||!Array.isArray(track.samples)||!track.samples.length)throw new TypeError('Invalid motion-LUT track.');let prev=-Infinity;for(const s of track.samples){if(!Number.isFinite(s.t)||s.t<=prev||!finiteVector(s.p,3)||!finiteVector(s.q,4)||!finiteVector(s.w,3)||!finiteVector(s.s,3)||(s.v!==undefined&&!finiteVector(s.v,3)))throw new TypeError('Invalid motion-LUT sample.');prev=s.t;}}
 return true;
}

/** Canonical authoritative lifecycle protocol v4. Phase results are authoritative simulation data; the LUT is terminal-only. */
export function serializeMotionLifecycle({lifecycleId,status='terminal',terminalReason,interval,stateAtStart,stateAtEnd,phases=[],canonicalMotionLUT=null,participants=[],metadata={}}={}){
 const payload={protocol:SPRITE_PROTOCOL,protocolVersion:4,kind:'motion-lifecycle',lifecycleId:String(lifecycleId||'motion-lifecycle'),status,terminalReason,interval:{...interval},stateAtStart:cloneJsonValue(stateAtStart),stateAtEnd:cloneJsonValue(stateAtEnd),phases:phases.map(p=>cloneJsonValue(p)),canonicalMotionLUT:canonicalMotionLUT?cloneJsonValue(canonicalMotionLUT):null,participants:cloneJsonValue(participants),metadata:cloneJsonValue(metadata)};
 validateMotionLifecycleProtocol(payload);return payload;
}
export function validateMotionLifecycleProtocol(payload){
 if(!payload||payload.protocol!==SPRITE_PROTOCOL||payload.protocolVersion!==4||payload.kind!=='motion-lifecycle'||typeof payload.lifecycleId!=='string'||!payload.lifecycleId||!['terminal','running','interrupted','cancelled','failed'].includes(payload.status)||typeof payload.terminalReason!=='string'||!payload.interval||!Number.isFinite(payload.interval.startTime)||!Number.isFinite(payload.interval.endTime)||payload.interval.endTime<payload.interval.startTime||!Array.isArray(payload.phases)||!payload.stateAtStart||!payload.stateAtEnd)throw new TypeError('Invalid motion-lifecycle protocol payload.');
 const stateValid=s=>s&&Number.isFinite(s.simulationTime)&&s.state&&finiteVector(s.state.position,3)&&finiteVector(s.state.velocity,3)&&finiteVector(s.state.orientation,4)&&finiteVector(s.state.angularVelocity,3)&&finiteVector(s.state.scale,3);
 if(!stateValid(payload.stateAtStart)||!stateValid(payload.stateAtEnd))throw new TypeError('Invalid lifecycle authoritative state.');
 for(const phase of payload.phases){if(!phase||typeof phase.phaseId!=='string'||typeof phase.phaseType!=='string'||!['completed','interrupted','cancelled','failed','superseded'].includes(phase.status)||!phase.interval||!Number.isFinite(phase.interval.startTime)||!Number.isFinite(phase.interval.endTime)||phase.interval.endTime<phase.interval.startTime||!stateValid(phase.stateAtStart)||!stateValid(phase.stateAtEnd)||!Array.isArray(phase.events)||!phase.terminal||typeof phase.terminal.reason!=='string')throw new TypeError('Invalid lifecycle phase result.');}
 if(payload.participants!==undefined){if(!Array.isArray(payload.participants))throw new TypeError('Lifecycle participants must be an array.');for(const participant of payload.participants){if(!participant||typeof participant.bodyId!=='string'||typeof participant.lifecycleId!=='string'||!['primary','affected'].includes(participant.role)||!stateValid(participant.stateAtStart)||!stateValid(participant.stateAtEnd)||!Array.isArray(participant.phaseIds)||participant.phaseIds.some(id=>typeof id!=='string')||typeof participant.terminalReason!=='string')throw new TypeError('Invalid lifecycle participant state.');}}
 if(payload.canonicalMotionLUT!==null){validateMotionLUTProtocol(payload.canonicalMotionLUT);if(payload.status!=='terminal')throw new TypeError('Canonical Motion LUT may only be attached to a terminal lifecycle.');}
 return true;
}

export function adaptSpriteTrajectory(payload) { const normalized=normalizeSpriteProtocol(payload); if(normalized.kind!=='trajectory')throw new TypeError('Expected Sprite trajectory payload.'); validateSpriteProtocol(normalized); return normalized; }

// Sprite replay interchange contract belongs to the protocol boundary.
const stableSpriteReplay=value=>{if(value instanceof Map)return [...value].sort(([a],[b])=>String(a).localeCompare(String(b))).map(([k,v])=>[k,stableSpriteReplay(v)]);if(Array.isArray(value))return value.map(stableSpriteReplay);if(value&&typeof value==='object'){const out={};for(const k of Object.keys(value).sort())if(typeof value[k]!=='function')out[k]=stableSpriteReplay(value[k]);return out;}return value;};
export function deterministicFingerprint(value){const text=JSON.stringify(stableSpriteReplay(value));let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return(h>>>0).toString(16).padStart(8,'0');}
export const SPRITE_REPLAY_FORMAT='vsr.sprite.replay.v2';
export function createSpriteReplay({simulationOptions={},bodies,initialTrajectories,physicsByBody={},startTime=0,seed=null}={}){if(!(initialTrajectories instanceof Map))throw new TypeError('initialTrajectories must be a Map.');const describeSpriteReplayTrajectory=t=>{if(t.type==='physics')return{type:'physics',segmentId:t.segmentId,startTime:t.startTime,duration:t.duration,initialPosition:t.initialPosition,initialVelocity:t.initialVelocity,acceleration:t.acceleration};if(t.type==='bezier')return{type:'bezier',segmentId:t.segmentId,startTime:t.startTime,duration:t.duration,points:t.points,easing:t.easingName||'linear'};if(t.type==='bezier-chain')return{type:'bezier-chain',segmentId:t.segmentId,startTime:t.startTime,duration:t.duration,segments:t.segments.map(describeSpriteReplayTrajectory)};if(t.type==='linear')return{type:'linear',segmentId:t.segmentId,startTime:t.startTime,duration:t.duration,startPosition:t.startPosition,endPosition:t.endPosition};throw new TypeError('Unsupported replay trajectory type: '+t.type);};\nconst trajectories=[...initialTrajectories].sort(([a],[b])=>String(a).localeCompare(String(b))).map(([id,t])=>[id,describeSpriteReplayTrajectory(t)]);const candidate={seed,simulationOptions:stableSpriteReplay(simulationOptions),bodies:stableSpriteReplay(bodies),physicsByBody:stableSpriteReplay(physicsByBody),startTime,trajectories};return {...candidate,format:SPRITE_REPLAY_FORMAT,compatibility:{trajectorySchema:1,physicsModel:'authoritative-sprite-v1'},fingerprint:deterministicFingerprint(candidate)};}
export function validateSpriteReplay(replay,{allowLegacy=true}={}){if(!replay||typeof replay!=='object'||!['vsr.sprite.replay.v1',SPRITE_REPLAY_FORMAT].includes(replay.format))throw new TypeError('Unsupported Sprite replay format.');if(replay.format==='vsr.sprite.replay.v1'&&!allowLegacy)throw new TypeError('Legacy Sprite replay format is not allowed.');if(!Array.isArray(replay.trajectories)||!replay.bodies||typeof replay.bodies!=='object'||Array.isArray(replay.bodies)||!Number.isFinite(replay.startTime)||!replay.simulationOptions||typeof replay.simulationOptions!=='object'||!replay.physicsByBody||typeof replay.physicsByBody!=='object')throw new TypeError('Invalid Sprite replay envelope.');const ids=new Set();for(const [id,trajectory] of replay.trajectories){if(typeof id!=='string'||!id||ids.has(id))throw new TypeError('Replay trajectory IDs must be unique non-empty strings.');ids.add(id);if(!trajectory||typeof trajectory!=='object')throw new TypeError('Replay trajectory descriptor is invalid.');}const candidate={seed:replay.seed??null,simulationOptions:stableSpriteReplay(replay.simulationOptions||{}),bodies:stableSpriteReplay(replay.bodies),physicsByBody:stableSpriteReplay(replay.physicsByBody||{}),startTime:replay.startTime,trajectories:replay.trajectories.map(([id,t])=>[id,t]).sort(([a],[b])=>a.localeCompare(b))};const fingerprint=deterministicFingerprint(candidate);if(replay.fingerprint!==fingerprint)throw new Error('Sprite replay fingerprint mismatch; payload is corrupt or incompatible.');if(replay.format==='vsr.sprite.replay.v2'&&replay.compatibility?.physicsModel!=='authoritative-sprite-v1')throw new TypeError('Incompatible Sprite replay physics model.');if(replay.format===SPRITE_REPLAY_FORMAT&&replay.compatibility?.trajectorySchema!==1)throw new TypeError('Unsupported Sprite replay trajectory schema.');return {fingerprint,compatible:true,legacy:replay.format==='vsr.sprite.replay.v1'};}
export function compareSpriteReplayResults(a,b){const left=deterministicFingerprint(a),right=deterministicFingerprint(b);return {equivalent:left===right,leftFingerprint:left,rightFingerprint:right};}

export function serializeMotionLUTEnvelope({simulationId='motion',startTime,endTime,sampling={mode:'fixed',interpolation:'linear'},tracks=[],events=[],completion={status:'completed'},coordinateSystem={space:'world',dimension:3,lengthUnit:'engine-unit',timeUnit:'second',rotationFormat:'quaternion-wxyz'},protocolVersion=3}={}) {
 if(!Number.isFinite(startTime)||!Number.isFinite(endTime)||endTime<startTime)throw new TypeError('Invalid LUT time range');
 return {protocol:'vsr.sprite',protocolVersion,kind:'motion-lut',simulation:{simulationId:String(simulationId),startTime,endTime,completion:{...completion}},coordinateSystem:{...coordinateSystem},sampling:{mode:sampling.mode||'fixed',interpolation:sampling.interpolation||'linear',...sampling},tracks,events:events.map(e=>({...e})),integrity:{authoritative:true,complete:true}};
}

export const RIGID_BODY_CHECKPOINT_FORMAT='vsr.rigidbody-world.checkpoint';
export const RIGID_BODY_CHECKPOINT_VERSION=2;
export const RIGID_BODY_CHECKPOINT_PHYSICS_VERSION='3d-native-constrained-v2';
export function serializeRigidBodyCheckpoint(data={}) {
 return structuredClone({...data,format:RIGID_BODY_CHECKPOINT_FORMAT,version:RIGID_BODY_CHECKPOINT_VERSION,physicsVersion:RIGID_BODY_CHECKPOINT_PHYSICS_VERSION});
}
export function validateRigidBodyCheckpoint(cp) {
 if(!cp||typeof cp!=='object'||![1,2].includes(cp.version)||!Array.isArray(cp.bodies)||!Number.isFinite(cp.t)||!Number.isSafeInteger(cp.tick)||cp.tick<0||!Array.isArray(cp.pending||[])||!Number.isSafeInteger(cp.sequence??0)||(cp.sequence??0)<0)throw new TypeError('Invalid checkpoint');
 if(cp.format&&cp.format!==RIGID_BODY_CHECKPOINT_FORMAT)throw new TypeError('Unsupported checkpoint format');
 if(cp.physicsVersion&&cp.physicsVersion!==RIGID_BODY_CHECKPOINT_PHYSICS_VERSION)throw new TypeError('Incompatible physics checkpoint version');
 return true;
}
export function serializeSpriteFailureSnapshot(data={}) {
 return {format:'vsr.sprite.failure-snapshot.v1',...cloneJsonValue(data)};
}

export function serializeDurableOperationRecord({key,status,result,completedAt}={}) {
 if(typeof key!=='string'||!key||status!=='completed'||!Number.isFinite(completedAt))throw new TypeError('Invalid durable operation record.');
 return {key,status,result,completedAt};
}
export function validateDurableOperationRecord(record) {
 return !!record&&record.status==='completed'&&typeof record.key==='string'&&record.key.length>0&&Number.isFinite(record.completedAt);
}
