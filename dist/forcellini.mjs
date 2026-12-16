// Forcellini, kept on this device only. The text is never on the public site: the owner imports a
// private file (scripts/build-forcellini.py) from Settings, and it is stored in its own IndexedDB
// database, apart from saved words and reading positions.
const DB='lectio-forcellini';let dbPromise,aliasPromise;
function open(){return dbPromise??=new Promise((ok,no)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore('entries');r.result.createObjectStore('meta');};r.onsuccess=()=>ok(r.result);r.onerror=()=>{dbPromise=null;no(r.error);};});}
const done=t=>new Promise((ok,no)=>{t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error||Error('Storage failed'));});
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
export const forcelliniKey=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/æ/gi,'ae').replace(/œ/gi,'oe').toLowerCase().replace(/v/g,'u').replace(/j/g,'i').replace(/[^a-z]/g,'');

export async function forcelliniStatus(){try{const db=await open();return (await req(db.transaction('meta').objectStore('meta').get('header')))||null;}catch{return null;}}

export async function removeForcellini(){const db=await open();const t=db.transaction(['entries','meta'],'readwrite');t.objectStore('entries').clear();t.objectStore('meta').clear();await done(t);aliasPromise=null;}

// Reads the file as a stream (gzip, or already unpacked by the phone), so the 67 MB of text is never
// held in memory at once. Replaces any earlier copy only once the new one has been read completely.
export async function importForcellini(file,progress=()=>{}){
 const head=new Uint8Array(await file.slice(0,2).arrayBuffer());let stream=file.stream();
 if(head[0]===0x1f&&head[1]===0x8b){if(typeof DecompressionStream==='undefined')throw Error('This browser cannot unpack the file. Unzip it first (tap it in Files), then add the unzipped file.');stream=stream.pipeThrough(new DecompressionStream('gzip'));}
 const reader=stream.pipeThrough(new TextDecoderStream()).getReader();
 const db=await open();let header=null,count=0,batch=[],rest='',last=null,tag='';
 // Entries are stored under this file's version; the previous copy stays in use until the new one is complete.
 const flush=async()=>{if(!batch.length)return;const t=db.transaction('entries','readwrite'),s=t.objectStore('entries');for(const [k,h,html,p] of batch)s.put({h,html,p},tag+k);batch=[];await done(t);progress(count,header.entries);};
 const line=async raw=>{if(!raw)return;let v;try{v=JSON.parse(raw);}catch{throw Error(header?'The file is incomplete or damaged. Copy it again and retry.':'This is not a Lectio Forcellini file.');}if(!header){if(v?.format!=='lectio-forcellini'||!/^[0-9a-f]+$/.test(v.version))throw Error('This is not a Lectio Forcellini file.');header=v;tag=v.version+':';return;}if(last)batch.push(last),count++;last=v;if(batch.length>=400)await flush();};
 for(;;){const {value,done:end}=await reader.read();if(end)break;rest+=value;const parts=rest.split('\n');rest=parts.pop();for(const p of parts)await line(p);}
 await line(rest);
 if(!header||!last||Array.isArray(last))throw Error('The file is incomplete. Copy it again and retry.');
 await flush();
 if(count!==header.entries)throw Error(`The file is incomplete (${count} of ${header.entries} entries). Copy it again and retry.`);
 const t=db.transaction('meta','readwrite');t.objectStore('meta').put({...header,added:new Date().toISOString()},'header');t.objectStore('meta').put(last,'aliases');await done(t);aliasPromise=null;
 // Now the old copy (any other version) can go.
 const all=await req(db.transaction('entries').objectStore('entries').getAllKeys());const old=all.filter(k=>!k.startsWith(tag));
 for(let i=0;i<old.length;i+=2000){const t=db.transaction('entries','readwrite');const s=t.objectStore('entries');for(const k of old.slice(i,i+2000))s.delete(k);await done(t);}
 try{await navigator.storage?.persist?.();}catch{}
 return header;
}

// Entries for the given headwords, in the order given, each once.
export async function forcelliniEntries(heads,limit=3){
 const header=await forcelliniStatus();if(!header)return null;const db=await open();
 const aliases=await(aliasPromise??=req(db.transaction('meta').objectStore('meta').get('aliases')).then(a=>a||{}));
 const out=[],seen=new Set();
 for(const h of heads){let k=forcelliniKey(h);if(!k)continue;k=Object.hasOwn(aliases,k)?aliases[k]:k;if(seen.has(k))continue;seen.add(k);
  const e=await req(db.transaction('entries').objectStore('entries').get(header.version+':'+k));if(e)out.push({key:k,...e});if(out.length>=limit)break;}
 return out;
}

// The imported file is checked again here: only these tags and attributes are ever shown.
const TAGS=new Set(['DIV','SPAN','I','B','BR','HR']);
export function forcelliniHTML(html){
 const t=document.createElement('template');t.innerHTML=html;
 const walk=node=>{for(const c of [...node.children]){if(!TAGS.has(c.tagName)){c.replaceWith(document.createTextNode(c.textContent));continue;}for(const a of [...c.attributes])if(a.name!=='class'&&a.name!=='data-word')c.removeAttribute(a.name);walk(c);}};
 walk(t.content);return t.content;
}
