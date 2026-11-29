/** JSON-safe protocol normalization. Not a general Engine deep-clone utility. */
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
