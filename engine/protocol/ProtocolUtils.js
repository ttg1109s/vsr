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

// Stable fingerprint shared by Sprite replay creation and validation.
const stableFingerprintValue=value=>{if(value instanceof Map)return [...value].sort(([a],[b])=>String(a).localeCompare(String(b))).map(([k,v])=>[k,stableFingerprintValue(v)]);if(Array.isArray(value))return value.map(stableFingerprintValue);if(value&&typeof value==='object'){const out={};for(const k of Object.keys(value).sort())if(typeof value[k]!=='function')out[k]=stableFingerprintValue(value[k]);return out;}return value;};
export function deterministicFingerprint(value){const text=JSON.stringify(stableFingerprintValue(value));let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return(h>>>0).toString(16).padStart(8,'0');}
