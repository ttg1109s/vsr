/** Conservative deterministic broadphase for 3D rigid bodies.
 * Bounds use shape bounding spheres and swept center segments. Planes, unknown
 * geometry, and bodies whose geometry is sampled/animated route through fallback.
 */
const v3=(v)=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)?v:[0,0,0];
const add=(a,b)=>a.map((x,i)=>x+b[i]),length=v=>Math.hypot(...v);
function bodyBoundRadius(body){const c=body.collider,off=length(v3(c?.offset));if(!c)return null;
 if(c.type==='sphere'&&Number.isFinite(c.radius)&&c.radius>0)return c.radius+off;
 if(c.type==='ellipsoid'&&Array.isArray(c.radii)&&c.radii.every(x=>Number.isFinite(x)&&x>0))return length(c.radii)+off;
 if(c.type==='box'&&Array.isArray(c.halfExtents)&&c.halfExtents.every(x=>Number.isFinite(x)&&x>0))return length(c.halfExtents)+off;
 if(c.type==='plane'&&Array.isArray(c.normal)&&c.normal.every(Number.isFinite)&&Number.isFinite(c.offset))return Infinity;return null;}
function sweptBounds(body,dt){const r=bodyBoundRadius(body);if(r===null||body.physicalStateSampler)return null;const p=v3(body.position),moving=(body.type==='dynamic'&&body.awake)||body.type==='kinematic',end=moving?add(p,body.velocity.map(x=>x*dt)):p;return{min:p.map((x,i)=>Math.min(x,end[i])-r),max:p.map((x,i)=>Math.max(x,end[i])+r),plane:r===Infinity};}
function overlaps(a,b){return !!a&&!!b&&a.min.every((x,i)=>x<=b.max[i]&&a.max[i]>=b.min[i]);}
export function buildSweptBroadphasePairs(bodies,{dt=0,cellSize=4,maxCellsPerBody=2048,orderedBodies=null,orderedBodyIds=null,outPairs=null}={}){if(!Number.isFinite(dt)||dt<0||!Number.isFinite(cellSize)||cellSize<=0||!Number.isSafeInteger(maxCellsPerBody)||maxCellsPerBody<1)throw new TypeError('Invalid broadphase configuration');
 const list=orderedBodies||[...bodies.values()].sort((a,b)=>a.id.localeCompare(b.id)),bounds=new Map(),fallback=new Set(),planes=new Set(),buckets=new Map(),oversized=new Set();
 for(const b of list){const box=sweptBounds(b,dt);if(!box){fallback.add(b.id);continue;}if(box.plane){planes.add(b.id);continue;}bounds.set(b.id,box);const lo=box.min.map(x=>Math.floor(x/cellSize)),hi=box.max.map(x=>Math.floor(x/cellSize)),count=(hi[0]-lo[0]+1)*(hi[1]-lo[1]+1)*(hi[2]-lo[2]+1);if(!Number.isFinite(count)||count>maxCellsPerBody){oversized.add(b.id);continue;}for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++){const k=x+','+y+','+z;if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(b.id);}}
 const pairs=new Map(),addPair=(a,b)=>{if(a===b)return;const A=bodies.get(a),B=bodies.get(b);if(!A||!B||!A.collisionEnabled||!B.collisionEnabled||(A.type==='static'&&B.type==='static'))return;const lo=a<b?a:b,hi=a<b?b:a;let inner=pairs.get(lo);if(!inner){inner=new Map();pairs.set(lo,inner);}if(!inner.has(hi))inner.set(hi,[lo,hi]);};
 for(const bucket of buckets.values())for(let i=0;i<bucket.length;i++)for(let j=i+1;j<bucket.length;j++)addPair(bucket[i],bucket[j]);
 const ids=orderedBodyIds||list.map(b=>b.id);for(const id of [...fallback,...oversized,...planes])for(const other of ids)addPair(id,other);
 const output=outPairs||[];output.length=0;for(const inner of pairs.values())for(const pair of inner.values())output.push(pair);
 let write=0;for(let read=0;read<output.length;read++){const [a,b]=output[read];if(fallback.has(a)||fallback.has(b)||planes.has(a)||planes.has(b)||oversized.has(a)||oversized.has(b)||overlaps(bounds.get(a),bounds.get(b)))output[write++]=output[read];}output.length=write;
 return output.sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]));}

const EMPTY_SET=new Set();
const pairOrder=(a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]);
function cellRange(bounds,cellSize){
 const lo=bounds.min.map(x=>Math.floor(x/cellSize)),hi=bounds.max.map(x=>Math.floor(x/cellSize));
 return{lo,hi,count:(hi[0]-lo[0]+1)*(hi[1]-lo[1]+1)*(hi[2]-lo[2]+1)};
}
function pairMapAdd(pairs,bodies,a,b){
 if(a===b)return;
 const A=bodies.get(a),B=bodies.get(b);
 if(!A||!B||!A.collisionEnabled||!B.collisionEnabled||(A.type==='static'&&B.type==='static'))return;
 const lo=a<b?a:b,hi=a<b?b:a;
 let inner=pairs.get(lo);if(!inner){inner=new Map();pairs.set(lo,inner);}
 if(!inner.has(hi))inner.set(hi,[lo,hi]);
}
function pairMapDelete(pairs,a,b){
 const lo=a<b?a:b,hi=a<b?b:a,inner=pairs.get(lo);
 if(!inner)return;
 inner.delete(hi);if(!inner.size)pairs.delete(lo);
}
function pairMapValues(pairs,out){
 out.length=0;
 for(const inner of pairs.values())for(const pair of inner.values())out.push(pair);
 return out.sort(pairOrder);
}
function insertBucket(buckets,key,id){
 let bucket=buckets.get(key);if(!bucket)buckets.set(key,bucket=new Set());
 bucket.add(id);
}
function removeBucket(buckets,key,id){
 const bucket=buckets.get(key);if(!bucket)return;
 bucket.delete(id);if(!bucket.size)buckets.delete(key);
}
function addBodyPairsToIndex(state,id,options){
 const candidates=new Set();
 for(const key of state.bodyCells.get(id)||EMPTY_SET)
  for(const other of state.buckets.get(key)||EMPTY_SET)candidates.add(other);
 if(state.fallback.has(id)||state.oversized.has(id)||state.planes.has(id))
  for(const other of state.ids)candidates.add(other);
 for(const other of state.fallback)candidates.add(other);
 for(const other of state.oversized)candidates.add(other);
 for(const other of state.planes)candidates.add(other);
 for(const other of candidates){
  if(other===id)continue;
  if(state.fallback.has(id)||state.fallback.has(other)||state.planes.has(id)||state.planes.has(other)||
     state.oversized.has(id)||state.oversized.has(other)||overlaps(state.bounds.get(id),state.bounds.get(other)))
   pairMapAdd(state.pairs,state.bodies,id,other);
 }
}
function removeBodyPairs(state,id){
 const adjacent=state.neighbors.get(id)||EMPTY_SET;
 for(const neighbor of adjacent){
  const lo=neighbor<id?neighbor:id,hi=neighbor<id?id:neighbor;
  const inner=state.pairs.get(lo);
  if(inner){inner.delete(hi);if(!inner.size)state.pairs.delete(lo);}
  state.neighbors.get(neighbor)?.delete(id);
 }
 state.neighbors.set(id,new Set());
}
function sameBounds(a,b){
 if(a===b)return true;
 if(!a||!b||a.plane!==b.plane)return false;
 if(a.plane)return true;
 return a.min.every((v,i)=>v===b.min[i])&&a.max.every((v,i)=>v===b.max[i]);
}
function updateIncrementalBody(state,body,dt,options){
 const id=body.id,old=state.bounds.get(id),oldRange=state.ranges.get(id);
 if(!state.neighbors.has(id))state.neighbors.set(id,new Set());
 if(!state.collisionFlags.has(id)){state.collisionFlags.set(id,body.collisionEnabled);state.bodyTypes.set(id,body.type);}
 const oldFallback=state.fallback.has(id),oldOversized=state.oversized.has(id),oldPlane=state.planes.has(id);
 if(oldRange){
  for(let x=oldRange.lo[0];x<=oldRange.hi[0];x++)
   for(let y=oldRange.lo[1];y<=oldRange.hi[1];y++)
    for(let z=oldRange.lo[2];z<=oldRange.hi[2];z++)
     removeBucket(state.buckets,x+','+y+','+z,id);
 }
 state.bounds.delete(id);state.ranges.delete(id);
 state.fallback.delete(id);state.oversized.delete(id);state.planes.delete(id);state.bodyCells.delete(id);
 const next=sweptBounds(body,dt);
 if(!next)state.fallback.add(id);
 else if(next.plane){state.planes.add(id);state.bounds.set(id,next);}
 else{
  state.bounds.set(id,next);
  const range=cellRange(next,options.cellSize);
  if(!Number.isFinite(range.count)||range.count>options.maxCellsPerBody)state.oversized.add(id);
  else{
   state.ranges.set(id,range);
   const cells=new Set();
   for(let x=range.lo[0];x<=range.hi[0];x++)
    for(let y=range.lo[1];y<=range.hi[1];y++)
     for(let z=range.lo[2];z<=range.hi[2];z++){
      const key=x+','+y+','+z;cells.add(key);insertBucket(state.buckets,key,id);
     }
   state.bodyCells.set(id,cells);
  }
 }
 const changed=oldFallback!==state.fallback.has(id)||oldOversized!==state.oversized.has(id)||
  oldPlane!==state.planes.has(id)||!sameBounds(old,state.bounds.get(id))||
  state.collisionFlags.get(id)!==body.collisionEnabled||state.bodyTypes.get(id)!==body.type;
 state.collisionFlags.set(id,body.collisionEnabled);state.bodyTypes.set(id,body.type);
 if(changed){
  removeBodyPairs(state,id);
  addBodyPairsToIndex(state,id,options);
  // Neighbor pairs can disappear when this body's bound moves away. Revisit
  // former neighbors to drop stale entries without rebuilding unrelated pairs.
  const current=new Set();
  for(const inner of state.pairs.values())for(const pair of inner.values()){
   if(pair[0]===id||pair[1]===id)current.add(pair[0]===id?pair[1]:pair[0]);
  }
  state.neighbors.set(id,current);
  for(const neighbor of current){
   let adjacent=state.neighbors.get(neighbor);if(!adjacent)state.neighbors.set(neighbor,adjacent=new Set());
   adjacent.add(id);
  }
 }
}
function createIncrementalState(bodies,options){
 const ids=options.orderedBodyIds;
 const state={bodies,ids:[...ids],dt:options.dt,bounds:new Map(),ranges:new Map(),fallback:new Set(),
  planes:new Set(),oversized:new Set(),buckets:new Map(),bodyCells:new Map(),pairs:new Map(),neighbors:new Map(),
  collisionFlags:new Map(),bodyTypes:new Map()};
 for(const id of ids){const body=bodies.get(id);if(body)updateIncrementalBody(state,body,options.dt,options);}
 state.pairs.clear();
 state.neighbors.clear();
 for(const id of ids)state.neighbors.set(id,new Set());
 const initialPairs=buildSweptBroadphasePairs(bodies,{dt:options.dt,cellSize:options.cellSize,
  maxCellsPerBody:options.maxCellsPerBody,orderedBodyIds:ids});
 for(const [a,b] of initialPairs)pairMapAdd(state.pairs,bodies,a,b);
 for(const inner of state.pairs.values())for(const pair of inner.values()){
  state.neighbors.get(pair[0])?.add(pair[1]);
  state.neighbors.get(pair[1])?.add(pair[0]);
 }
 return state;
}
/**
 * Stateful broadphase index. Call update after body motion/solver changes, passing
 * affected IDs. A changed dt invalidates all swept bounds and triggers full rebuild.
 * Unsupported geometry and oversized bounds retain the all-pairs conservative path.
 */
export function createIncrementalBroadphase(bodies,options={}){
 if(!(bodies instanceof Map))throw new TypeError('Incremental broadphase requires a body Map');
 const config={dt:options.dt??0,cellSize:options.cellSize??4,maxCellsPerBody:options.maxCellsPerBody??2048,
  orderedBodies:options.orderedBodies??null,orderedBodyIds:options.orderedBodyIds??null};
 if(!Number.isFinite(config.dt)||config.dt<0||!Number.isFinite(config.cellSize)||config.cellSize<=0||
  !Number.isSafeInteger(config.maxCellsPerBody)||config.maxCellsPerBody<1)throw new TypeError('Invalid broadphase configuration');
 const ordered=config.orderedBodies||[...bodies.values()].sort((a,b)=>a.id.localeCompare(b.id));
 config.orderedBodies=ordered;
 config.orderedBodyIds=config.orderedBodyIds||ordered.map(body=>body.id);
 let state=createIncrementalState(bodies,config);const result=[];
 const rebuild=dt=>{
  config.dt=dt;
  config.orderedBodyIds=[...bodies.keys()].sort();
  state=createIncrementalState(bodies,{...config,orderedBodyIds:config.orderedBodyIds});
 };
 const api={
  update({dt=config.dt,changedBodyIds=null}={}){
   if(!Number.isFinite(dt)||dt<0)throw new TypeError('Invalid broadphase dt');
   if(dt!==config.dt){
    rebuild(dt);
    return buildSweptBroadphasePairs(bodies,{dt,cellSize:config.cellSize,maxCellsPerBody:config.maxCellsPerBody,
     orderedBodyIds:config.orderedBodyIds});
   }else{
    const changed=changedBodyIds===null?config.orderedBodyIds:[...new Set([...changedBodyIds].map(String))];
    for(const id of changed){
     const body=bodies.get(id);
     if(body)updateIncrementalBody(state,body,dt,config);
     else{
      const range=state.ranges.get(id);
      if(range)for(let x=range.lo[0];x<=range.hi[0];x++)
       for(let y=range.lo[1];y<=range.hi[1];y++)
        for(let z=range.lo[2];z<=range.hi[2];z++)removeBucket(state.buckets,x+','+y+','+z,id);
      state.bounds.delete(id);state.ranges.delete(id);state.fallback.delete(id);state.planes.delete(id);
      state.oversized.delete(id);state.bodyCells.delete(id);state.collisionFlags.delete(id);state.bodyTypes.delete(id);
      for(const neighbor of state.neighbors.get(id)||EMPTY_SET)state.neighbors.get(neighbor)?.delete(id);
      removeBodyPairs(state,id);state.neighbors.delete(id);
      state.ids=state.ids.filter(existing=>existing!==id);
     }
    }
   }
   return pairMapValues(state.pairs,result);
  },
  invalidate(bodyIds){return api.update({changedBodyIds:bodyIds});},
  addBody(body){
   if(!body||typeof body.id!=='string'||!body.id)throw new TypeError('Body id required');
   if(bodies.has(body.id))throw new Error('Body already exists');
   bodies.set(body.id,body);state.ids.push(body.id);state.ids.sort();state.neighbors.set(body.id,new Set());
   updateIncrementalBody(state,body,config.dt,config);return api.getPairs();
  },
  removeBody(id){
   const key=String(id);if(!bodies.has(key))return api.getPairs();
   removeBodyPairs(state,key);const range=state.ranges.get(key);
   if(range)for(let x=range.lo[0];x<=range.hi[0];x++)
    for(let y=range.lo[1];y<=range.hi[1];y++)
     for(let z=range.lo[2];z<=range.hi[2];z++)removeBucket(state.buckets,x+','+y+','+z,key);
   bodies.delete(key);state.ids=state.ids.filter(existing=>existing!==key);
   state.bounds.delete(key);state.ranges.delete(key);state.bodyCells.delete(key);state.fallback.delete(key);
   state.planes.delete(key);state.oversized.delete(key);state.neighbors.delete(key);
   state.collisionFlags.delete(key);state.bodyTypes.delete(key);return api.getPairs();
  },
  getPairs(){return pairMapValues(state.pairs,result);},
  getDiagnostics(){
   let candidatePairs=0;for(const inner of state.pairs.values())candidatePairs+=inner.size;
   return{bodyCount:state.ids.length,bucketCount:state.buckets.size,fallbackBodies:state.fallback.size,
    oversizedBodies:state.oversized.size,planeBodies:state.planes.size,candidatePairs};
  }
 };
 api.update({changedBodyIds:[]});return api;
}

export const SweptBroadphase3D={bodyBoundRadius,sweptBounds};
