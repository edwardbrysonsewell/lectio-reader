export const normalize=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/æ/g,'ae').replace(/œ/g,'oe').replace(/j/g,'i').replace(/v/g,'u');
export const lemmaKey=s=>normalize(s).replace(/\d+$/,'');
export const shardFor=s=>/^[a-z]/.test(s)?s[0]:'_';
// Table lookup that ignores built-in object properties (the Latin word 'constructor').
export const own=(table,key)=>Object.hasOwn(table,key)?table[key]:undefined;
export function candidates(word,index,morph={}) {
 const form=normalize(word), forms=[form];
 for(const suffix of ['que','ue','ne'])if(form.endsWith(suffix)&&form.length>suffix.length+1)forms.push(form.slice(0,-suffix.length));
 const result=new Map();
 for(const f of forms)for(const key of [f,...(own(morph,f)||[])])for(const row of own(index,lemmaKey(key))||[])result.set(row[1],row);
 return [...result.values()];
}
export function flatten(value){return Array.isArray(value)?value.flatMap(flatten):value&&typeof value==='object'?Object.entries(value).flatMap(([k,v])=>[k,...flatten(v)]):value==null?[]:[String(value)];}

// Supplied grammatical metadata can describe a later substantivized sense.
// Prefer the entry's explicit opening description; do not print unreliable raw fields.
export function entryLabel(entry){
 const opening=[entry.main_notes||'',...flatten(entry.senses).slice(0,1)].join(' ').trim();
 if(/^V\.\s*dep\./i.test(opening))return 'Deponent verb';
 if(/^V\.\s*a\./i.test(opening))return 'Transitive verb';
 if(/^V\.\s*n\./i.test(opening))return 'Intransitive verb';
 return '';
}

// One tappable word, kept whole across editors' brackets inside it:
// prae⟨si⟩dio, leg<a>nt, obl[itus], qui[20]dem.
export const WORD=/((?:[⟨<\[]*[\p{L}\p{M}]+[⟩>\]]*(?:\[\d+\](?=\p{L}))?)+)/u;
// Forms to look up for a tapped word, best first: brackets dropped with their
// letters kept (supplements, restorations), then square-bracket letters removed
// (an editor's deletion). Section numbers inside a word are always dropped.
export function lookupForms(text){
 const t=text.replace(/\[\d+\]/g,'');const keep=t.replace(/[⟨⟩<>\[\]]/g,'');
 const cut=t.replace(/\[[^\]]*\]/g,'').replace(/[⟨⟩<>\[\]]/g,'');
 return [...new Set([keep,cut])].filter(f=>/\p{L}/u.test(f));
}
