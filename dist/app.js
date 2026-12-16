import {renderLibrary as renderGroupedLibrary,describe} from './library.mjs';
import {setupReaderControls} from './reader-controls.js';
import {json,asset,manifest,inventory} from './assets.js';
import {forcelliniStatus,importForcellini,removeForcellini,forcelliniEntries,forcelliniHTML} from './forcellini.mjs';
import {normalize,candidates,flatten,shardFor,entryLabel,WORD,lookupForms,lemmaKey,own} from './engine.mjs';
const $=id=>document.getElementById(id),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const safeRead=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f;}catch{return f;}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch{toast('Reading place could not be saved. Storage is unavailable.');}};
let prefs={size:null,leading:'1.85',font:'serif',theme:'paper',width:'comfortable',paragraphGap:'1.2em',lookup:true,...safeRead('lectio.preferences',{})};
let catalogue=[],personal=[],book,data,page=0,openToken=0,lookupToken=0,downloadRunning=false,pause=false,observer,positionTimer,dbPromise,indexPromise;
const positions=safeRead('lectio.positions',{});let controls;
const navigate=async(id,target,anchor=0)=>{if(book?.id!==id)await openBook(id);if(book?.id!==id)throw Error('That saved text is unavailable.');page=Math.max(0,Math.min(target,data.pages.length-1));renderPage(anchor);};
function toast(s){$('toast').textContent=s;$('toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').style.display='none',6500);}
function halt(){}
function show(id){if(!$(id).open){if(id==='wordDialog'){$(id).show();document.body.classList.add('sheet-open');}else $(id).showModal();}}
const darkQuery=matchMedia('(prefers-color-scheme: dark)'),CHROME={paper:'#fbfaf7',sepia:'#f3ead6',night:'#121c1a'};
const effectiveTheme=()=>prefs.theme==='auto'?(darkQuery.matches?'night':'paper'):prefs.theme;
function applyPrefs(){const r=document.documentElement,mode=effectiveTheme();r.dataset.mode=mode;document.querySelector('meta[name=theme-color]')?.setAttribute('content',CHROME[mode]||CHROME.paper);$('themeButton').setAttribute('aria-pressed',String(mode==='night'));$('themeButton').title=mode==='night'?'Day mode (N)':'Night mode (N)';$('themeButton').setAttribute('aria-label',mode==='night'?'Switch to day mode':'Switch to night mode');r.dataset.font=prefs.font;r.style.setProperty('--size',prefs.size?prefs.size+'px':'clamp(21px,5.5vw,25px)');r.style.setProperty('--leading',prefs.leading);$('fontOutput').textContent=prefs.size?prefs.size+' px':'Auto';$('fontSize').value=prefs.size||23;$('lineHeight').value=prefs.leading;$('fontFamily').value=prefs.font;document.querySelectorAll('[data-theme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.theme===prefs.theme)));save('lectio.preferences',prefs);controls?.preferences();}
function db(){return dbPromise??=new Promise((resolve,reject)=>{const r=indexedDB.open('lectio-personal',1);r.onupgradeneeded=()=>r.result.createObjectStore('texts',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function personalOp(mode,action){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('texts',mode),r=action(t.objectStore('texts'));t.oncomplete=()=>resolve(r.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('Import was not saved.'));});}
const allBooks=()=>[...catalogue,...personal];
function renderLibrary(){renderGroupedLibrary({$,el,allBooks,positions,isFavorite:id=>controls.isFavorite(id),openBook,fail});}
// Phones: filters fold away behind one button so the books show first; the button counts the filters in use.
function filterLabel(){const n=['eraFilter','authorFilter','shelfFilter'].filter(id=>$(id).value!=='all').length;$('filterToggle').textContent=($('libraryDialog').classList.contains('filters-open')?'Hide filters':'Filters')+(n?` · ${n} on`:'');}
$('filterToggle').onclick=()=>{const d=$('libraryDialog');d.classList.toggle('filters-open');$('filterToggle').setAttribute('aria-expanded',String(d.classList.contains('filters-open')));filterLabel();};
new MutationObserver(filterLabel).observe($('bookList'),{childList:true});
function visibleParagraph(){return [...$('passage').children].findIndex(p=>p.getBoundingClientRect().bottom>Math.min(100,innerHeight/4));}
function remember(anchor=visibleParagraph()){if(book){positions[book.id]={page,anchor:Math.max(0,anchor),updated:Date.now()};save('lectio.positions',positions);save('lectio.last',book.id);const before=data.pages.slice(0,page).reduce((n,p)=>n+p.length,0),total=data.pages.reduce((n,p)=>n+p.length,0);const atEnd=page===data.pages.length-1&&scrollY+innerHeight>=document.documentElement.scrollHeight-12;const pct=atEnd?100:Math.round((before+Math.max(0,anchor))/total*100);$('progressText').textContent=pct+'%';$('bookProgress').value=pct;}}
function renderPage(anchor=0){
 observer?.disconnect();$('author').textContent=book.author;$('bookTitle').textContent=book.title;const label=data.labels?.[page]||'',count=`Passage ${page+1} of ${data.pages.length}`;$('sectionTitle').textContent=label?label+' · '+count:count;$('whereBook').textContent=book.title.replace(/\s*· Perseus edition$/,'');$('wherePassage').textContent=label||count;$('whereButton').setAttribute('aria-label','Choose a passage. Now reading '+(label?label+', ':'')+count.toLowerCase());$('chapterLabel').textContent=`${page+1} / ${data.pages.length}`;
 const pct=Math.round((page+1)/data.pages.length*100);$('progressText').textContent=pct+'%';$('bookProgress').value=pct;$('previous').disabled=page===0;$('next').disabled=page===data.pages.length-1;
 const frag=document.createDocumentFragment();data.pages[page].forEach((text,i)=>{const p=el('p');p.dataset.paragraph=i;
 // Verse lines become blocks with a hanging indent, so a wrapped line never looks like a new verse.
 const verse=text.includes('\n');for(const line of verse?text.split('\n'):[text]){const holder=verse?el('span',undefined,'verse-line'):p;
 for(const part of line.split(WORD)){if(/\p{L}/u.test(part)&&!SECTION_MARK.test(part)){const w=el('span',part,'word');w.tabIndex=-1;w.setAttribute('role','button');w.setAttribute('aria-label','Look up '+lookupForms(part)[0]);holder.append(w);}else if(part)holder.append(document.createTextNode(part));}if(verse)p.append(holder);}frag.append(p);});$('passage').replaceChildren(frag);
 $('sourceNote').replaceChildren();if(book.source){$('sourceNote').append('Source: ');const a=el('a',book.collection||'The Latin Library');a.href=book.source;a.target='_blank';a.rel='noopener';$('sourceNote').append(a);if(book.editionDescription)$('sourceNote').append(' · '+book.editionDescription);}else $('sourceNote').textContent='Personal text · stored on this device';
 requestAnimationFrame(()=>{if(anchor>0)$('passage').children[Math.min(anchor,$('passage').children.length-1)]?.scrollIntoView({block:'start'});else window.scrollTo(0,0);});
 $('passage').querySelector('.word')?.setAttribute('tabindex','0');$('barPrevious').disabled=page===0;$('barNext').disabled=page===data.pages.length-1;remember(anchor);document.dispatchEvent(new CustomEvent('lectio:page'));
}
async function openBook(id){
 const turn=++openToken;halt();remember();const next=allBooks().find(b=>b.id===id)||catalogue.find(b=>b.id==='caesar--gall1');if(!next)throw Error('No books available.');
 const loaded=next.era==='Personal'?{pages:next.content}:await json(next.file);if(turn!==openToken)return;
 if(!loaded.pages?.length)throw Error('This source has no passages.');book=next;data=loaded;page=Math.min(positions[book.id]?.page||0,data.pages.length-1);renderPage(positions[book.id]?.anchor||0);
}
const dictionaryCache=new Map();
// Whitaker's Words: short definitions and parses precomputed per word form (scripts/build-whitaker.py).
// Spellings Whitaker's table may hold instead: prefixes written assimilated or not (adl-/all-, inr-/irr-),
// m/n before -dam/-dem (quendam/quemdam), and full perfects for shortened ones (noram/noueram, norunt/nouerunt).
const PREFIX=[['adl','all'],['adr','arr'],['adf','aff'],['adg','agg'],['adp','app'],['adc','acc'],['adt','att'],['ads','ass'],['inl','ill'],['inr','irr'],['inm','imm'],['inp','imp'],['inb','imb'],['conl','coll'],['conr','corr'],['conm','comm'],['conp','comp'],['conb','comb'],['subf','suff'],['subp','supp'],['subc','succ'],['subg','sugg'],['obp','opp'],['obf','off'],['obc','occ']];
function spellings(f){const out=new Set();for(const [a,b] of PREFIX){if(f.startsWith(a))out.add(b+f.slice(a.length));if(f.startsWith(b))out.add(a+f.slice(b.length));}
 out.add(f.replace(/n(d[ae]m)$/,'m$1'));
 const m=f.match(/^(.+[aeo])(ram|ras|rat|ramus|ratis|rant|rim|ris|rit|rimus|ritis|rint|runt|ro|ris|rit)$/);if(m)out.add(m[1]+'ue'+m[2]);
 const n=f.match(/^(.+[aeo])(sse|ssem|sses|sset|ssemus|ssetis|ssent|sti|stis)$/);if(n)out.add(n[1]+'ui'+n[2]);
 out.delete(f);return [...out];}
// Chapter numbers printed in brackets ([I], [XIV]) are references, not words: tapping [I] used to show eo, ire.
const SECTION_MARK=/^\[[IVXLCDM]+\]$/;
// The value of a Roman numeral (XII → 12, xiiii → 14, uii → 7), or 0 if the word isn't one.
function romanValue(word){const w=word.toUpperCase().replace(/U/g,'V');if(!/^[IVXLCDM]+$/.test(w))return 0;const v={I:1,V:5,X:10,L:50,C:100,D:500,M:1000};let n=0;for(let i=0;i<w.length;i++){const a=v[w[i]],b=v[w[i+1]]||0;n+=a<b?-a:a;}return n>0?n:0;}
const SPELLED_OUT={memento:[['memini'],'imperative'],mementote:[['memini'],'imperative, plural'],huiusmodi:[['huius','modi']]};
async function whitaker(form,variant=false){
 try{const [forms,parses]=await Promise.all([dictionaryJSON('whitaker/forms/'+shardFor(form)+'.json'),dictionaryJSON('whitaker/parses.json')]);const rows=own(forms,form)||[];
  // A form the table lacks with -que/-ne/-ve on it (ultimosque): read the word without it.
  const bare=form.match(/^(.{2,}?)(que|ne|ue)$/);if(!rows.length&&bare)return whitaker(bare[1]);
  // Other spellings of the same word: quendam/quemdam, adlicere/allicere, noram/noueram.
  if(!rows.length&&!variant)for(const v of spellings(form)){const r=await whitaker(v,true);if(r.length)return r;}
  // Common words the table lacks: read them through their parts or their verb.
  if(!rows.length&&Object.hasOwn(SPELLED_OUT,form)){const [parts,parse]=SPELLED_OUT[form];return (await Promise.all(parts.map(whitaker))).flat().map(w=>parse?{...w,parses:[parse]}:w);}
  const found=await Promise.all(rows.map(async([id,...ps])=>{const e=(await dictionaryJSON('whitaker/entries-'+Math.floor(id/4000)+'.json'))[id];return e&&{head:e[0],pos:e[1],age:e[2],senses:e[3],rank:e[4],parses:ps.map(i=>parses[i]).filter(Boolean)};}));
  // Readings are stored most likely first for each form (scripts/rank-whitaker.py).
  return found.filter(Boolean);
 }catch{return [];}
}
// Up to three usual readings, one per headword, so near-duplicate entries (quis, quid ×3) never crowd out quam or quo.
// Whitaker's dictionary word (its first real word: '—, memini' gives memini).
const headKey=head=>lemmaKey(head.split(/[, ]+/).find(x=>/\p{L}/u.test(x))||head);
function commonReadings(found){if(!found.length)return [];const heads=new Set();return found.filter(w=>w.rank<=found[0].rank+2).filter(w=>!heads.has(w.head)&&heads.add(w.head)).slice(0,3);}
function whitakerBlock(found){
 const box=el('section',undefined,'whitaker');box.append(el('p',"Whitaker's Words",'whitaker-title'));
 const item=w=>{const d=el('div',undefined,'whitaker-entry');const h=el('p',undefined,'whitaker-head');h.append(el('strong',w.head),' ',el('span',[w.pos,w.age].filter(Boolean).join(' · '),'whitaker-pos'));d.append(h);
  if(w.parses.some(Boolean))d.append(el('p',w.parses.filter(Boolean).join('; '),'whitaker-parse'));d.append(el('p',w.senses,'whitaker-senses'));return d;};
 const common=commonReadings(found),rest=found.filter(w=>!common.includes(w));
 common.forEach(w=>box.append(item(w)));
 if(rest.length){const more=el('details');more.append(el('summary',`${rest.length} rarer reading${rest.length===1?'':'s'}`));rest.forEach(w=>more.append(item(w)));box.append(more);}
 return box;
}
function dictionaryJSON(path){if(!dictionaryCache.has(path))dictionaryCache.set(path,json(path).catch(e=>{dictionaryCache.delete(path);throw e;}));return dictionaryCache.get(path);}
const phoneSheet=()=>innerWidth<1000&&!matchMedia('(orientation:landscape) and (max-height:520px)').matches;
// The sentence around a tapped word, kept with saved words.
function sentenceAround(w){const p=w.closest('p');if(!p)return '';let offset=0;const walk=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);while(walk.nextNode()){if(w.contains(walk.currentNode))break;offset+=walk.currentNode.textContent.length;}
 const text=p.textContent,start=Math.max(...['.','!','?',';',':'].map(c=>text.lastIndexOf(c,offset-1)))+1;let end=text.length;for(const c of ['.','!','?',';',':']){const i=text.indexOf(c,offset+w.textContent.length);if(i>=0&&i<end)end=i+1;}
 let sentence=text.slice(start,end).replace(/\s+/g,' ').trim();if(sentence.length>320)sentence=text.slice(Math.max(0,offset-150),offset+170).replace(/\s+/g,' ').trim();return sentence;}
async function lookup(word,context=null,alternates=[]){
 const turn=++lookupToken;const dlg=$('wordDialog');dlg.dataset.mode=!word||(dlg.open&&dlg.dataset.mode==='search')?'search':'tap';$('lookupStatus').classList.remove('problem');$('selectedWord').textContent=word;$('lookupInput').value=word;$('definitions').replaceChildren();$('lookupStatus').textContent='Looking up…';show('wordDialog');$('wordDialog').scrollTop=0;document.dispatchEvent(new CustomEvent('lectio:lookup',{detail:{word,context}}));if(!word){$('lookupStatus').textContent='Enter a Latin word or headword. Macrons and u/v variants are accepted.';return;}
 try{indexPromise??=json('dictionary/index.json').catch(e=>{indexPromise=null;throw e;});const form=normalize(word);const [idx,morph,short]=await Promise.all([indexPromise,dictionaryJSON('morphology/'+shardFor(form)+'.json'),whitaker(form)]);const rows=candidates(word,idx,morph);
  // The word-form table misses or mislabels some common forms (omnes, multos, suum); Whitaker's usual headwords fill the gap.
  const seen=new Set(rows.map(r=>r[1]));for(const w of commonReadings(short))for(const key of [headKey(w.head),...spellings(headKey(w.head))])for(const row of own(idx,key)||[])if(!seen.has(row[1])){seen.add(row[1]);rows.push(row);}
  // Lewis & Short entries follow the order of Whitaker's readings (most likely first); the rest keep their order.
  const place=new Map();short.forEach((w,i)=>{const k=headKey(w.head);if(!place.has(k))place.set(k,i);});rows.sort((a,b)=>(place.get(lemmaKey(a[2]))??1e9)-(place.get(lemmaKey(b[2]))??1e9));
  const results=await Promise.all(rows.map(async([shard,id,head])=>({head,entry:(await dictionaryJSON('dictionary/'+shard+'.json'))[id]})));if(turn!==lookupToken)return;
  if(!results.length&&!short.length&&alternates.length)return lookup(alternates[0],context,alternates.slice(1));
  if(short.length)$('definitions').append(whitakerBlock(short));document.dispatchEvent(new CustomEvent('lectio:meaning',{detail:{word,meaning:short[0]?{head:short[0].head,pos:short[0].pos,senses:short[0].senses}:null}}));
  $('lookupStatus').textContent=results.length?`${results.length} possible headword${results.length===1?'':'s'}. These are candidates, not contextual parses.`:'No match in the supplied dictionary and word-form data. Try an edited headword.';const numeral=!results.length&&!short.length&&romanValue(word);if(numeral){$('lookupStatus').textContent='';$('definitions').append(el('p',`Roman numeral · ${numeral.toLocaleString()}`,'numeral-value'));}else if(!results.length&&!short.length)$('lookupStatus').classList.add('problem');
  for(const {head,entry} of results){
   if(!entry)continue;const d=el('section',undefined,'definition');
   const title=el('h3',entry.title_orthography||head);d.append(title);
   const direct=(own(idx,normalize(word))||[]).some(row=>row[2]===head);d.append(el('p',direct?'Headword match':'Possible inflected-form or enclitic match','match-label'));const label=entryLabel(entry);if(label)d.append(el('p',label,'entry-label'));
   const forms=[entry.title_genitive,entry.title_infinitive].filter(Boolean);if(forms.length)d.append(el('p',forms.join(' · '),'entry-forms'));
   if(entry.main_notes)d.append(el('p',entry.main_notes,'entry-notes'));
   for(const sense of flatten(entry.senses))d.append(el('p',sense));
   const note=el('p','Lewis & Short · supplied Perseus digitization','entry-source');d.append(note);
   $('definitions').append(d);
  }
  // Forcellini, if it has been added on this device: the same headwords, in the same order.
  const fo=await forcelliniEntries([...commonReadings(short).map(w=>headKey(w.head)),...results.map(r=>lemmaKey(r.head)),...(results.length||short.length?[]:[word])]).catch(()=>null);
  if(fo?.length&&turn===lookupToken){const box=el('section',undefined,'forcellini');box.id='forcelliniSection';box.append(el('p','FORCELLINI','eyebrow'));
   fo.forEach((e,i)=>{const d=el('details');const sum=el('summary');sum.append(el('span',e.h,'fo-head'));if(e.p)sum.append(el('span',e.p,'fo-page'));const body=el('div',undefined,'fo-article');body.append(forcelliniHTML(e.html));d.append(sum,body);
    if(i===0){d.open=true;if(e.html.length>1800){body.classList.add('fo-clamp');const more=el('button','Show whole article','quiet fo-more');more.onclick=()=>{body.classList.remove('fo-clamp');more.remove();};d.append(more);}}box.append(d);});
   $('definitions').append(box);
   // A link near the top, since Lewis & Short can be long.
   const jump=el('button',`Forcellini: ${fo.map(e=>e.h).join(', ')} ↓`,'quiet fo-jump');jump.onclick=()=>box.scrollIntoView({behavior:'smooth',block:'start'});$('definitions').prepend(jump);}
 }catch(e){if(turn===lookupToken){$('lookupStatus').textContent=e.message;$('lookupStatus').classList.add('problem');}}
}
function fail(e){console.error(e);toast(e.message||String(e));}
// Forcellini is added from a private file (never on the public site) and kept on this device.
async function showForcellini(){const h=await forcelliniStatus();$('forcelliniStatus').textContent=h?`On this device: ${h.entries.toLocaleString()} headwords. Shown under Lewis & Short when you tap a word.`:'Not on this device. Add the Forcellini file to see its articles when you tap a word.';$('forcelliniAdd').textContent=h?'Replace…':'Add Forcellini…';$('forcelliniRemove').hidden=!h;}
$('forcelliniAdd').onclick=()=>$('forcelliniFile').click();
$('forcelliniFile').onchange=async()=>{const f=$('forcelliniFile').files[0];$('forcelliniFile').value='';if(!f)return;const btn=$('forcelliniAdd');btn.disabled=true;
 try{const h=await importForcellini(f,(n,total)=>{$('forcelliniStatus').textContent=`Adding… ${Math.floor(n*100/total)}%`;});toast(`Forcellini added: ${h.entries.toLocaleString()} headwords.`);}
 catch(e){toast('Forcellini was not added. '+(e.message||e));}finally{btn.disabled=false;showForcellini();}};
$('forcelliniRemove').onclick=async()=>{await removeForcellini();toast('Forcellini removed from this device.');showForcellini();};
$('definitions').addEventListener('click',e=>{const x=e.target.closest('.fo-xref');if(x?.dataset.word){e.preventDefault();lookup(x.dataset.word.toLowerCase());}});
showForcellini();
async function stats(){const s=await inventory();$('offlineStats').textContent=`${s.count.toLocaleString()} / ${s.total.toLocaleString()} files saved · ${(s.bytes/1e6).toFixed(1)} / ${(s.totalBytes/1e6).toFixed(1)} MB`;$('downloadProgress').value=s.bytes/s.totalBytes*100;return s;}
async function download(core=false,verify=false){
 if(downloadRunning)return;downloadRunning=true;pause=false;$('cancelDownload').hidden=false;for(const id of ['downloadAll','downloadCore','verifyOffline'])$(id).disabled=true;
 let done=0,failed=0,firstError='';
 try{await navigator.storage?.persist?.();const m=await manifest();const files=m.files.filter(f=>!core||!f.path.startsWith('texts/')||f.path==='texts/caesar--gall1.json');let cursor=0;
 const runner=async()=>{while(!pause&&cursor<files.length){const f=files[cursor++];try{await asset(f.path,{verify});done++;}catch(e){failed++;firstError||=e.message;}$('downloadStatus').textContent=`${verify?'Verifying':'Saving'}: ${done} / ${files.length} · ${failed} errors`;$('connection').textContent='Saving library · '+Math.round((done+failed)/files.length*100)+'%';}};
 await Promise.all([runner(),runner(),runner()]);const saved=await stats();$('connection').textContent=saved.count===saved.total?'Full library saved offline':'Library partially saved';$('downloadStatus').textContent=pause?'Paused. Start again to resume.':failed?`${failed} files could not be saved. ${firstError} Retry when available.`:`${verify?'Verified':'Saved and SHA-256 checked'} ${done} files. ${core?'Other books save when opened.':'The collection is available offline.'}`;
 }catch(e){$('downloadStatus').textContent=e.message;}finally{downloadRunning=false;$('cancelDownload').hidden=true;for(const id of ['downloadAll','downloadCore','verifyOffline'])$(id).disabled=false;}
}
document.querySelectorAll('dialog').forEach(d=>{d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});d.querySelector('.close')?.addEventListener('click',()=>d.close());const h=d.querySelector('h2');if(h){h.id||=d.id+'Title';d.setAttribute('aria-labelledby',h.id);}});
$('libraryButton').onclick=()=>{renderLibrary();show('libraryDialog');};$('whereButton').onclick=()=>$('tocButton').click();$('settingsButton').onclick=()=>show('settingsDialog');$('offlineButton').onclick=()=>{show('offlineDialog');stats().then(()=>{if(!downloadRunning)$('downloadStatus').textContent='Choose what to save. Every saved file is checked against its SHA-256 hash.';}).catch(fail);};
$('bookSearch').oninput=renderLibrary;$('eraFilter').onchange=renderLibrary;for(const id of ['authorFilter','shelfFilter','librarySort'])$(id).onchange=renderLibrary;
$('previous').onclick=()=>{if(page>0){halt();page--;renderPage();}};$('next').onclick=()=>{if(page<data.pages.length-1){halt();page++;renderPage();}};
$('barPrevious').onclick=()=>$('previous').click();$('barNext').onclick=()=>$('next').click();
$('tocButton').onclick=()=>{if(!data)return;$('tocList').replaceChildren();for(let i=0;i<data.pages.length;i++){const b=el('button',String(i+1));b.setAttribute('aria-current',String(i===page));b.onclick=()=>{halt();page=i;renderPage();$('tocDialog').close();};const excerpt=data.pages[i].join(' ').replace(/\s+/g,' ').slice(0,95);const label=data.labels?.[i];b.textContent=label||'Passage '+(i+1);if(label)b.append(el('span',' · '+(i+1),'toc-number'));b.append(el('small',excerpt+'…'));$('tocList').append(b);}show('tocDialog');$('tocList').querySelector('[aria-current=true]')?.scrollIntoView({block:'center'});};
// A word split across two lines with a hyphen (ulti-/mosque, u-/xorius, Martial's printed hyphenation): the two halves.
function splitPair(w){const line=w.closest('.verse-line');if(!line)return null;const ws=line.querySelectorAll('.word');
 if(w===ws[ws.length-1]&&line.textContent.trimEnd().endsWith(w.textContent+'-')){const next=line.nextElementSibling,n=next?.querySelector('.word');if(n&&next.textContent.trimStart().startsWith(n.textContent)&&/^\p{Ll}/u.test(n.textContent))return [w,n];}
 if(w===ws[0]&&line.textContent.trimStart().startsWith(w.textContent)&&/^\p{Ll}/u.test(w.textContent)){const prev=line.previousElementSibling,pw=prev?.querySelectorAll('.word');const p=pw?.[pw.length-1];if(p&&prev.textContent.trimEnd().endsWith(p.textContent+'-'))return [p,w];}
 return null;}
// Join the halves when the whole is a known word; otherwise the hyphen was a dash.
async function lookupTapped(w,context){const [form,...alternates]=lookupForms(w.textContent);const pair=splitPair(w);
 if(pair){const [a,b]=pair.map(x=>lookupForms(x.textContent)[0]);const whole=normalize(a+b),stem=whole.replace(/(que|ne|ve|ue)$/,'');if((await whitaker(whole)).length||(stem!==whole&&(await whitaker(stem)).length)){pair.forEach(x=>x.classList.add('selected'));return lookup(a+b,context,[form,...alternates]);}}
 return lookup(form,context,alternates);}
// Side-panel layouts (landscape phone, iPad, desktop) narrow the text when the panel opens or closes;
// the tapped word is brought back into view once the text has re-flowed.
const afterReflow=f=>requestAnimationFrame(()=>requestAnimationFrame(f));
function keepInView(w){if(!w.isConnected)return;const r=w.getBoundingClientRect(),bar=$('topbar')?.getBoundingClientRect().bottom||70,foot=document.querySelector('footer')?.getBoundingClientRect().top||innerHeight;if(r.top<bar+8||r.bottom>foot-8)w.scrollIntoView({block:'center'});}
function selectWord(w){document.querySelectorAll('.word.selected').forEach(n=>n.classList.remove('selected'));w.classList.add('selected');lookupTapped(w,{sentence:sentenceAround(w),paragraph:+w.closest('p')?.dataset.paragraph||0});
 // Keep the tapped line visible above the half-height sheet on phones.
 if(!phoneSheet())afterReflow(()=>keepInView(w));
 if(phoneSheet())requestAnimationFrame(()=>{const top=$('wordDialog').getBoundingClientRect().top,r=w.getBoundingClientRect(),bar=$('topbar')?.getBoundingClientRect().bottom||70;const dy=r.bottom>top-16?r.bottom-(top-16-r.height):r.top<bar+8?r.top-(bar+24):0;if(dy){holdTaps(dy);scrollBy({top:dy,behavior:'smooth'});}});}
// While the page slides to clear the sheet, words move under the finger: a tap then would open the wrong word.
let tapsHeldUntil=0;function holdTaps(dy){tapsHeldUntil=Date.now()+Math.min(700,250+Math.abs(dy));addEventListener('scrollend',()=>{tapsHeldUntil=Date.now()+80;},{once:true});}
// Bottom sheet: drag the top edge up to expand, down to shrink or close; scrolling the entries also expands it.
{const d=$('wordDialog');let y0=null;const edge=e=>e.target.closest('.heading,.sheet-handle');
 d.addEventListener('touchstart',e=>{y0=edge(e)&&phoneSheet()?e.touches[0].clientY:null;},{passive:true});
 d.addEventListener('touchend',e=>{if(y0===null)return;const dy=e.changedTouches[0].clientY-y0;y0=null;if(dy<-30)d.classList.add('expanded');else if(dy>40){if(d.classList.contains('expanded'))d.classList.remove('expanded');else d.close();}},{passive:true});
 d.addEventListener('scroll',()=>{if(phoneSheet()&&d.scrollTop>40)d.classList.add('expanded');},{passive:true});
 const handle=el('button',undefined,'sheet-handle');handle.type='button';handle.setAttribute('aria-label','Expand or shrink definition');handle.onclick=()=>d.classList.toggle('expanded');d.querySelector('.heading').prepend(handle);
 d.addEventListener('close',()=>{const w=document.querySelector('.word.selected');d.classList.remove('expanded');document.body.classList.remove('sheet-open');if(w&&!phoneSheet())afterReflow(()=>keepInView(w));});}
// Swipe left or right across the text to change passage.
{let t0=null;$('passage').addEventListener('touchstart',e=>{t0=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY,t:Date.now()}:null;},{passive:true});
 $('passage').addEventListener('touchend',e=>{if(!t0)return;const dx=e.changedTouches[0].clientX-t0.x,dy=e.changedTouches[0].clientY-t0.y,dt=Date.now()-t0.t;t0=null;
  if(Math.abs(dx)>70&&Math.abs(dy)<Math.abs(dx)*0.45&&dt<700&&!getSelection().toString()){const b=$(dx<0?'barNext':'barPrevious');if(!b.disabled)b.click();}},{passive:true});}
$('passage').onclick=e=>{const w=e.target.closest('.word');if(Date.now()<tapsHeldUntil)return;if(prefs.lookup!==false&&w&&getSelection().toString().trim().length===0)selectWord(w);};
$('passage').onkeydown=e=>{const w=e.target.closest('.word');if(!w||prefs.lookup===false)return;if(['Enter',' '].includes(e.key)){e.preventDefault();selectWord(w);}else if(['ArrowLeft','ArrowRight'].includes(e.key)){const words=[...$('passage').querySelectorAll('.word')],i=words.indexOf(w),next=words[i+(e.key==='ArrowRight'?1:-1)];if(next){e.preventDefault();w.tabIndex=-1;next.tabIndex=0;next.focus();}}};
$('lookupForm').onsubmit=e=>{e.preventDefault();lookup($('lookupInput').value.trim());};$('wordDialog').addEventListener('close',()=>{lookupToken++;if($('wordDialog').contains(document.activeElement))document.activeElement.blur();document.querySelectorAll('.word.selected').forEach(n=>n.classList.remove('selected'));});
$('fontSize').oninput=()=>{prefs.size=Number($('fontSize').value);applyPrefs();};$('autoSize').onclick=()=>{prefs.size=null;applyPrefs();};
for(const [id,key] of [['lineHeight','leading'],['fontFamily','font']])$(id).onchange=()=>{halt();prefs[key]=$(id).value;applyPrefs();};
document.querySelectorAll('[data-theme]').forEach(b=>b.onclick=()=>{prefs.theme=b.dataset.theme;if(['paper','sepia'].includes(prefs.theme))prefs.dayTheme=prefs.theme;applyPrefs();});
$('themeButton').onclick=()=>{const mode=effectiveTheme();if(mode==='night')prefs.theme=prefs.dayTheme||'paper';else{prefs.dayTheme=mode;prefs.theme='night';}applyPrefs();toast(prefs.theme==='night'?'Night mode on.':'Night mode off.');};
darkQuery.addEventListener?.('change',()=>{if(prefs.theme==='auto')applyPrefs();});
$('menuButton').onclick=()=>{document.querySelectorAll('#menuDialog [data-proxy]').forEach(b=>{const t=$(b.dataset.proxy);const pressed=t.getAttribute('aria-pressed');if(pressed)b.setAttribute('aria-pressed',pressed);const label=t.querySelector('.label');if(label&&b.dataset.proxy!=='themeButton')b.querySelector('span').textContent=label.textContent;b.disabled=t.disabled;});show('menuDialog');};
document.querySelectorAll('#menuDialog [data-proxy]').forEach(b=>b.onclick=()=>{$('menuDialog').close();$(b.dataset.proxy).click();});
$('shortcutsButton').onclick=()=>{$('settingsDialog').close();show('shortcutsDialog');};
$('downloadAll').onclick=()=>download();$('downloadCore').onclick=()=>download(true);$('verifyOffline').onclick=()=>download(false,true);$('cancelDownload').onclick=()=>{pause=true;$('downloadStatus').textContent='Pausing after current files finish…';};
$('importButton').onclick=()=>show('importDialog');$('importForm').onsubmit=async e=>{e.preventDefault();try{const file=$('importFile').files[0];if(file&&file.size>5_000_000)throw Error('Import text files up to 5 MB.');const text=file?new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()):$('importText').value;if(!text.trim())throw Error('Add some Latin text first.');if(text.length>5_000_000)throw Error('Import text files up to 5 MB.');const paragraphs=text.trim().replace(/\r/g,'').split(/\n\s*\n/),pages=[];let group=[],size=0;for(let p of paragraphs){while(p.length>6000){const cut=Math.max(p.lastIndexOf(' ',5500),4000);const part=p.slice(0,cut);p=p.slice(cut);if(group.length){pages.push(group);group=[];size=0;}pages.push([part]);}if(group.length&&size+p.length>8000){pages.push(group);group=[];size=0;}group.push(p);size+=p.length;}if(group.length)pages.push(group);const b={id:'personal-'+crypto.randomUUID(),title:$('importTitle').value.trim(),author:$('importAuthor').value.trim()||'Personal text',era:'Personal',pages:pages.length,words:text.split(/\s+/).length,content:pages};if(!b.title)throw Error('Enter a title.');await personalOp('readwrite',s=>s.put(b));personal.push(b);$('importDialog').close();$('libraryDialog').close();$('importForm').reset();await openBook(b.id);toast('Text saved on this device.');}catch(e){fail(e);}};
window.addEventListener('scroll',()=>{clearTimeout(positionTimer);positionTimer=setTimeout(()=>remember(),350);},{passive:true});window.addEventListener('pagehide',()=>{remember();halt();});
for(const event of ['online','offline'])window.addEventListener(event,()=>$('connection').textContent=navigator.onLine?'Your personal library':'Offline · saved files');
let installEvent;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('installApp').hidden=false;});$('installApp').onclick=async()=>{await installEvent?.prompt();$('installApp').hidden=true;};
controls=setupReaderControls({state:()=>({book,data,page,prefs,positions}),anchor:visibleParagraph,navigate,lookup,whitaker:w=>whitaker(normalize(w)),show,toast,applyPrefs,personalTexts:()=>personalOp('readonly',s=>s.getAll())});
applyPrefs();
(async()=>{if(!isSecureContext)throw Error('Open Lectio through its local launcher or HTTPS; file:// and phone HTTP do not support offline installation.');
 if('serviceWorker'in navigator){let refreshing=false;const hadController=!!navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadController&&!refreshing){refreshing=true;remember();location.reload();}});}
 if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(e=>toast('Offline installation unavailable: '+e.message));
 [catalogue,personal]=await Promise.all([json('catalog.json'),personalOp('readonly',s=>s.getAll()).catch(e=>{toast('Personal storage unavailable: '+e.message);return [];})]);
 for(const author of [...new Set(catalogue.map(b=>describe(b).author))].sort((a,b)=>a.localeCompare(b))){const o=el('option',author);o.value=author;$('authorFilter').append(o);}$('collectionSummary').textContent=`${catalogue.length.toLocaleString()} texts and editions · ${catalogue.filter(b=>b.era==='Humanist').length} Humanist & Neo-Latin · 51,596 dictionary entries`;
 await openBook(safeRead('lectio.last','caesar--gall1'));$('credits').textContent=await(await asset('licenses/ATTRIBUTIONS.txt')).text();
 if(['localhost','127.0.0.1'].includes(location.hostname)){const saved=await stats();if(saved.count<saved.total)download();else $('connection').textContent='Full library saved offline';}
})().catch(e=>{$('sectionTitle').textContent=e.message;fail(e);});
