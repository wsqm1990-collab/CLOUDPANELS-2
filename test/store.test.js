import test from 'node:test';
import assert from 'node:assert/strict';
import {LibraryStore, createBrowserLibraryStore, clearLegacyBrowserLibrary, STORAGE_KEY, MAX_BACKUP_BYTES, parseMetadata} from '../src/store.js';
const memory = () => {const data = new Map(); return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),data};};
const comic = (id='mega:abc', issue='1') => ({id,name:`Night Watch #${issue}.cbz`,size:500000,path:'Publisher/Night Watch',source:'mega',format:'cbz',metadata:{title:`Night Watch #${issue}`,series:'Night Watch',volume:'2',issue,publisher:'Original',characters:['Nora'],year:'2026',tags:['Noir']}});
test('library, exact page/panel, collections and settings survive reopen',()=>{
 const storage=memory(), s=new LibraryStore({storage}); s.upsertComics([comic()]); s.setProgress('mega:abc',{page:12,panel:3,pageCount:24,status:'reading',updatedAt:'2026-10-24T00:00:00Z'});
 s.setPanels('mega:abc',12,[{x:0.1,y:0.2,width:0.7,height:0.3}]); s.setSettings({language:'pt-BR',cacheMiB:128,readingDirection:'rtl',readerFitMode:'fill',readerGuided:true});
 const collection=s.createCollection('My favourites'); s.setCollectionComics(collection.id,['mega:abc','unknown']);
 const next=new LibraryStore({storage}); next.load(); assert.equal(next.state.comics.length,1); assert.equal(next.state.progress['mega:abc'].page,12); assert.equal(next.state.progress['mega:abc'].panel,3); assert.equal(next.state.progress['mega:abc'].status,'reading'); assert.deepEqual(next.getPanels('mega:abc',12),[{x:0.1,y:0.2,width:0.7,height:0.3}]); assert.equal(next.state.settings.language,'pt-BR'); assert.equal(next.state.settings.readerFitMode,'fill'); assert.equal(next.state.settings.readerGuided,true); assert.deepEqual(next.state.collections[0].comicIds,['mega:abc']);
});
test('re-index preserves edited metadata; caller credentials and blob never persist',()=>{
 const storage=memory(),s=new LibraryStore({storage}); s.upsertComics([{...comic(),password:'secret-password',sid:'secret-sid',key:'secret-key',blob:new Blob(['secret-bytes'])}]); s.updateComic('mega:abc',{series:'Corrected',volume:'7',issue:'12',password:'do-not-save'});
 s.upsertComics([{id:'mega:abc',name:'Changed.cbz',source:'mega',size:123,path:'Folder',format:'cbz'}]);
 const text=storage.getItem(STORAGE_KEY); assert.equal(s.state.comics[0].metadata.series,'Corrected'); assert.equal(s.state.comics[0].metadata.volume,'7'); assert.equal(s.state.comics[0].metadata.issue,'12'); assert.doesNotMatch(text,/secret-|do-not-save|blob|password|sid/);
});
test('backup validates before merge and rejects prototype identifiers and invalid panels',()=>{
 const s=new LibraryStore({storage:memory()}); s.upsertComics([comic()]); const initial=s.exportBackup();
 assert.throws(()=>s.importBackup('{'),/valid JSON/); assert.equal(s.exportBackup(),initial);
 const bad=JSON.parse(initial); bad.comics[0].id='__proto__'; assert.throws(()=>s.importBackup(JSON.stringify(bad)),/invalid/i);
 const badRect=JSON.parse(initial); badRect.panels={'mega:abc':{'0':[{x:0,y:0,width:2,height:1}]}}; assert.throws(()=>s.importBackup(JSON.stringify(badRect)),/inside/); assert.equal(s.exportBackup(),initial); assert.equal({}.polluted,undefined);
});
test('import merges newer reading progress, keeps earlier existing books, drops unknown secret fields',()=>{
 const a=new LibraryStore({storage:memory()}); a.upsertComics([comic('a','1')]); a.setProgress('a',{page:4,panel:2,pageCount:20,status:'reading',updatedAt:'2026-10-24T10:00:00Z'});
 const b=new LibraryStore({storage:memory()}); b.upsertComics([comic('b','2'),comic('a','1')]); b.setProgress('a',{page:1,pageCount:20,status:'reading',updatedAt:'2026-10-23T10:00:00Z'});
 const data=JSON.parse(b.exportBackup()); data.password='secret'; data.comics[0].sessionId='secret-session'; a.importBackup(JSON.stringify(data));
 assert.equal(a.state.comics.length,2); assert.equal(a.state.progress.a.page,4); assert.doesNotMatch(a.exportBackup(),/secret/);
});
test('finished state explicit, progress clamped and storage failures do not throw',()=>{
 const s=new LibraryStore({storage:{getItem(){throw Error('denied')},setItem(){throw Error('quota')}}}); s.load(); assert.ok(s.lastError); s.upsertComics([comic('a')]); assert.ok(s.lastError);
 s.setProgress('a',{page:999,panel:-1,pageCount:20,status:'reading'}); assert.equal(s.state.progress.a.page,19); assert.equal(s.state.progress.a.panel,0); assert.equal(s.state.progress.a.status,'reading');
 s.setProgress('a',{status:'finished'}); assert.equal(s.state.progress.a.status,'finished'); assert.equal(s.save(),false);
});
test('metadata inference keeps volume separate from issue and year',()=>{
 const m=parseMetadata('Night_Watch v02 #012 (2026).cbz'); assert.equal(m.volume,'2'); assert.equal(m.issue,'12'); assert.equal(m.year,'2026'); assert.equal(m.series,'Night Watch');
 assert.equal(parseMetadata('Night Watch 003 (2026).cbz').issue,'3'); assert.equal(parseMetadata('Night Watch (2026).cbz').issue,'');
});
test('recommendations use existing next issue in same volume, and continue reading first',()=>{
 const s=new LibraryStore({storage:memory()}); s.upsertComics([comic('one','1'),comic('ten','10'),comic('two','2'),{...comic('other','2'),metadata:{...comic('other','2').metadata,volume:'1'}}]);
 s.setProgress('one',{page:19,pageCount:20,status:'finished'}); assert.equal(s.recommendations()[0].id,'two');
 s.setProgress('ten',{page:3,pageCount:20,status:'reading'}); assert.equal(s.recommendations()[0].id,'ten'); assert.equal(s.related('one')[0].id,'two');
});
test('cache bounds and destructive library removal affect metadata only',()=>{
 const s=new LibraryStore({storage:memory()}); s.upsertComics([comic('a'),comic('b')]); s.setSettings({cacheMiB:99999,language:'xx',readingDirection:'evil',readerFitMode:'crop-unknown'}); assert.equal(s.state.settings.cacheMiB,256); assert.equal(s.state.settings.language,'en'); assert.equal(s.state.settings.readerFitMode,'whole');
 const c=s.createCollection('Set'); s.setCollectionComics(c.id,['a','b']); s.setProgress('a',{page:1,pageCount:20,status:'reading'}); s.removeComic('a'); assert.equal(s.state.progress.a,undefined); assert.deepEqual(s.state.collections[0].comicIds,['b']); assert.equal(s.state.comics.length,1);
});
test('IndexedDB bridge persists metadata beyond localStorage capacity and reopens it',async()=>{
 let persisted=null; const backend={async read(){return persisted},async write(text){persisted=text}};
 const s=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:{getItem(){return null},setItem(){throw Error('5 MB quota')}}});
 const entries=Array.from({length:6000},(_,i)=>({...comic(`mega:large-${i}`,String(i)),path:'Library/'+'Long comic folder '.repeat(55)}));
 s.upsertComics(entries); assert.equal(await s.flush(),true); assert.equal(s.persistence,'indexedDB'); assert.ok(persisted.length>5*1024*1024); assert.equal(MAX_BACKUP_BYTES,64*1024*1024);
 const reopened=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:memory()}); assert.equal(reopened.state.comics.length,6000); assert.equal(reopened.state.comics[5999].id,'mega:large-5999');
});
test('rapid updates commit the latest exact page after a slow earlier transaction',async()=>{
 let persisted=null,release,started; const gate=new Promise(resolve=>{release=resolve}); const firstStarted=new Promise(resolve=>{started=resolve}); let writes=0;
 const backend={async read(){return persisted},async write(text){writes++; if(writes===1){started(); await gate;} persisted=text}};
 const s=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:memory()}); s.upsertComics([comic('a')]); await firstStarted;
 s.setProgress('a',{page:2,panel:1,pageCount:50,status:'reading'}); s.setProgress('a',{page:12,panel:3,pageCount:50,status:'reading'}); const flushed=s.flush(); release(); assert.equal(await flushed,true);
 assert.equal(JSON.parse(persisted).progress.a.page,12); assert.equal(JSON.parse(persisted).progress.a.panel,3); assert.equal(writes,2);
});
test('asynchronous quota failure is reported and explicit flush can recover without lost progress',async()=>{
 let persisted=null,fail=true; const notices=[]; const backend={async read(){return persisted},async write(text){if(fail)throw Error('quota');persisted=text}};
 const s=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:memory(),onPersistenceError:message=>notices.push(message)}); s.upsertComics([comic('a')]); s.setProgress('a',{page:9,panel:2,pageCount:24,status:'reading'});
 assert.equal(await s.flush(),false); assert.match(s.lastError,/could not be saved/); assert.ok(notices.length>=1); assert.equal(s.state.progress.a.page,9);
 fail=false; assert.equal(await s.flush(),true); assert.equal(JSON.parse(persisted).progress.a.page,9); assert.equal(s.lastError,null);
});
test('browser storage fallback is explicit and legacy metadata migrates once into IndexedDB',async()=>{
 const local=memory(),old=new LibraryStore({storage:local});old.upsertComics([comic('migrated')]);old.setProgress('migrated',{page:5,pageCount:20,status:'reading'});
 let persisted=null; const backend={async read(){return persisted},async write(text){persisted=text}};
 const migrated=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:local}); assert.equal(migrated.persistence,'indexedDB'); assert.equal(JSON.parse(persisted).progress.migrated.page,5);
 const notices=[]; const fallback=await createBrowserLibraryStore({indexedDB:null,fallbackStorage:local,onPersistenceError:message=>notices.push(message)}); assert.equal(fallback.persistence,'localStorage'); assert.equal(fallback.state.comics[0].id,'migrated'); assert.match(notices[0],/limited browser storage/);
 fallback.setProgress('migrated',{page:6,pageCount:20,status:'reading'}); assert.equal(await fallback.flush(),true); assert.equal(JSON.parse(local.getItem(STORAGE_KEY)).progress.migrated.page,6);
});

test('saved shelves and annotated page/panel bookmarks survive reopen and re-index without credentials',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('a'),comic('b')]);
 s.setFavorite('a',true);s.setReadLater('b',true);s.setReadLater('a',true);s.setReadLater('b',true);
 assert.deepEqual(s.state.readLater,['b','a']);
 const first=s.setBookmark('a',{page:12,panel:3,pageCount:30,guided:true,label:'Important reveal',note:'First line\nSecond line',sid:'secret-session',password:'secret-password'});
 const updated=s.setBookmark('a',{page:12,panel:3,pageCount:30,guided:true,label:'Revisit',note:'My note'});
 assert.equal(updated.id,first.id);assert.equal(updated.createdAt,first.createdAt);assert.equal(s.getBookmarks('a').length,1);
 s.upsertComics([{id:'a',name:'Renamed.cbz',source:'mega',size:500000,path:'Other folder'}]);
 const reopened=new LibraryStore({storage});reopened.load();assert.deepEqual(reopened.state.favorites,['a']);assert.deepEqual(reopened.state.readLater,['b','a']);
 assert.equal(reopened.getBookmarks('a')[0].panel,3);assert.equal(reopened.getBookmarks('a')[0].guided,true);assert.equal(reopened.getBookmarks('a')[0].label,'Revisit');
 const copy=reopened.getBookmarks('a');copy[0].label='Changed outside';assert.equal(reopened.getBookmarks('a')[0].label,'Revisit');
 assert.doesNotMatch(reopened.exportBackup(),/secret-session|secret-password/);
 reopened.removeComic('a');assert.deepEqual(reopened.state.favorites,[]);assert.deepEqual(reopened.state.readLater,['b']);assert.deepEqual(reopened.getBookmarks('a'),[]);
});

test('appearance settings and bookmark coordinates stay bounded; old backups retain reading history',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('a')]);s.setProgress('a',{page:7,panel:2,pageCount:20,status:'reading'});
 s.setSettings({readerFitMode:'width',readerBackground:'sepia',readerBrightness:999,readerContrast:-12});
 assert.equal(s.state.settings.readerBrightness,1.2);assert.equal(s.state.settings.readerContrast,.6);assert.equal(s.state.settings.readerFitMode,'width');
 const entry=s.setBookmark('a',{page:999,panel:-4,pageCount:20,label:'x'.repeat(500),note:'first\nsecond\nhttps://mega.nz/folder/example#secretkey',guided:true});
 assert.equal(entry.page,19);assert.equal(entry.panel,0);assert.equal(entry.label.length,160);assert.match(entry.note,/first\nsecond/);assert.doesNotMatch(entry.note,/secretkey/);
 assert.throws(()=>s.setBookmark('missing',{page:0,pageCount:1}),/bookmark/);assert.throws(()=>s.setFavorite('missing',true),/library/);
 const legacy=JSON.parse(s.exportBackup());delete legacy.favorites;delete legacy.readLater;delete legacy.bookmarks;
 for(const key of ['readerBackground','readerBrightness','readerContrast'])delete legacy.settings[key];
 storage.setItem(STORAGE_KEY,JSON.stringify(legacy));const reopened=new LibraryStore({storage});reopened.load();
 assert.equal(reopened.state.progress.a.page,7);assert.equal(reopened.state.progress.a.panel,2);assert.deepEqual(reopened.state.bookmarks,[]);assert.equal(reopened.state.settings.readerBrightness,1);
});

test('backup merge retains saved shelves, resolves newer bookmark edits and explicit read-later suggestions',()=>{
 const a=new LibraryStore({storage:memory()}),b=new LibraryStore({storage:memory()});a.upsertComics([comic('a','1'),comic('b','2'),comic('c','3')]);b.upsertComics([comic('d','4')]);
 const marker=a.setBookmark('a',{page:1,panel:0,pageCount:20,note:'Old'});a.setFavorite('a',true);a.setReadLater('c',true);b.setFavorite('d',true);b.setReadLater('d',true);
 const imported=JSON.parse(b.exportBackup());imported.comics.push(comic('a','1'));imported.bookmarks=[{...marker,note:'New',updatedAt:'2099-01-01T00:00:00Z'}];
 a.importBackup(JSON.stringify(imported));assert.deepEqual(a.state.favorites,['a','d']);assert.deepEqual(a.state.readLater,['c','d']);assert.equal(a.getBookmarks('a')[0].note,'New');
 a.setProgress('b',{page:2,pageCount:20,status:'reading'});assert.equal(a.recommendations()[0].id,'b');assert.equal(a.recommendations()[1].id,'c');
 a.setProgress('c',{status:'finished',pageCount:20});assert.ok(!a.recommendations().some(value=>value.id==='c'));assert.ok(a.state.readLater.includes('c'));
 a.removeBookmark(marker.id);assert.equal(a.getBookmarks('a').length,0);
});

test('panel detection, reader settings and progress do not traverse the catalog before a coalesced flush',async()=>{
 let persisted=null,writes=0,visits=0;
 const backend={async read(){return persisted},async write(text){writes++;persisted=text}};
 const s=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:memory()});s.upsertComics([comic('a')]);await s.flush();writes=0;
 const title=s.state.comics[0].metadata.title;
 Object.defineProperty(s.state.comics[0].metadata,'title',{enumerable:true,configurable:true,get(){visits++;return title;}});
 s.setSettings({readerGuided:true});s.setPanels('a',4,[{x:0,y:0,width:.5,height:1},{x:.5,y:0,width:.5,height:1}]);
 s.setProgress('a',{page:4,panel:1,pageCount:20,status:'reading'});
 assert.equal(visits,0,'small reading mutations must not sanitize the whole catalog inline');
 assert.equal(s.state.progress.a.panel,1);assert.equal(s.getPanels('a',4).length,2);assert.equal(s.state.settings.readerGuided,true);
 assert.equal(await s.flush(),true);assert.ok(visits>0);assert.equal(writes,1);
 const saved=JSON.parse(persisted);assert.equal(saved.progress.a.panel,1);assert.equal(saved.panels.a['4'].length,2);assert.equal(saved.settings.readerGuided,true);
});


test('navigation timing is optional, persists and migrates without losing a reading position',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('timed')]);
 s.setProgress('timed',{page:12,panel:4,pageCount:34,status:'reading'});
 assert.equal(s.state.settings.readerNavigationSeconds,3);
 s.setSettings({readerNavigationSeconds:0});
 const reopened=new LibraryStore({storage});reopened.load();assert.equal(reopened.state.settings.readerNavigationSeconds,0);
 for(const invalid of [-1,1,4,999,Infinity,'5',false,null]){
  reopened.setSettings({readerNavigationSeconds:invalid});assert.equal(reopened.state.settings.readerNavigationSeconds,0);
 }
 reopened.setSettings({readerNavigationSeconds:8});
 const backup=JSON.parse(reopened.exportBackup());assert.equal(backup.settings.readerNavigationSeconds,8);
 const restored=new LibraryStore({storage:memory()});restored.importBackup(JSON.stringify(backup));
 assert.equal(restored.state.settings.readerNavigationSeconds,8);assert.equal(restored.state.progress.timed.page,12);assert.equal(restored.state.progress.timed.panel,4);
 delete backup.settings.readerNavigationSeconds;storage.setItem(STORAGE_KEY,JSON.stringify(backup));
 const legacy=new LibraryStore({storage});legacy.load();assert.equal(legacy.state.settings.readerNavigationSeconds,3);
 assert.equal(legacy.state.progress.timed.page,12);assert.equal(legacy.state.progress.timed.panel,4);
});


test('marking an opened comic unread clears its reading position while keeping the library and saved shelves',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('accidental'),comic('other')]);
 s.setProgress('accidental',{page:12,panel:4,pageCount:34,status:'reading'});s.setProgress('other',{page:5,panel:1,pageCount:20,status:'reading'});
 s.setFavorite('accidental',true);s.setReadLater('accidental',true);s.setPanels('accidental',12,[{x:0,y:0,width:1,height:1}]);
 const bookmark=s.setBookmark('accidental',{page:12,panel:4,pageCount:34,note:'Keep this note'});
 s.markUnread('accidental');
 const reopened=new LibraryStore({storage});reopened.load();
 assert.equal(reopened.state.progress.accidental.status,'unread');assert.equal(reopened.state.progress.accidental.page,0);assert.equal(reopened.state.progress.accidental.panel,0);assert.equal(reopened.state.progress.accidental.pageCount,34);
 assert.equal(reopened.state.comics.length,2);assert.equal(reopened.state.progress.other.status,'reading');assert.equal(reopened.state.progress.other.page,5);
 assert.ok(reopened.state.favorites.includes('accidental'));assert.ok(reopened.state.readLater.includes('accidental'));assert.equal(reopened.getBookmarks('accidental')[0].id,bookmark.id);assert.equal(reopened.getPanels('accidental',12).length,1);
 assert.throws(()=>reopened.markUnread('missing'),/library/);
});

test('five swipe resistance levels persist and older libraries default to balanced without changing progress',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('a')]);s.setProgress('a',{page:8,panel:2,pageCount:20,status:'reading'});
 assert.equal(s.state.settings.readerSwipeResistance,3);
 for(const level of [1,2,3,4,5]){s.setSettings({readerSwipeResistance:level});const reopened=new LibraryStore({storage});reopened.load();assert.equal(reopened.state.settings.readerSwipeResistance,level);}
 for(const invalid of [0,6,-1,'2',true,NaN]){s.setSettings({readerSwipeResistance:invalid});assert.equal(s.state.settings.readerSwipeResistance,5);}
 const backup=JSON.parse(s.exportBackup());delete backup.settings.readerSwipeResistance;storage.setItem(STORAGE_KEY,JSON.stringify(backup));
 const old=new LibraryStore({storage});old.load();assert.equal(old.state.settings.readerSwipeResistance,3);assert.equal(old.state.progress.a.page,8);assert.equal(old.state.progress.a.panel,2);
});


test('bulk reading status saves one snapshot, deduplicates and retains metadata, bookmarks and precise read positions',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('a'),comic('b'),comic('untouched')]);
 s.setProgress('a',{page:8,panel:3,pageCount:34,status:'reading'});s.setProgress('untouched',{page:2,panel:1,pageCount:10,status:'reading'});
 s.setFavorite('a',true);s.setReadLater('a',true);const bookmark=s.setBookmark('a',{page:8,panel:3,pageCount:34,note:'Retain'});
 let writes=0;const save=storage.setItem;storage.setItem=(...args)=>{writes++;save(...args);};
 assert.equal(s.setReadStatusBatch(['a','a','b','stale-but-valid'],'finished'),2);assert.equal(writes,1);
 assert.equal(s.state.progress.a.page,8);assert.equal(s.state.progress.a.panel,3);assert.equal(s.state.progress.a.pageCount,34);
 assert.equal(s.state.progress.b.status,'finished');assert.equal(s.state.progress.untouched.status,'reading');
 assert.equal(s.setReadStatusBatch(['a','b'],'finished'),0);assert.equal(writes,1);
 assert.equal(s.setReadStatusBatch(['a','b'],'unread'),2);assert.equal(writes,2);
 const reopened=new LibraryStore({storage});reopened.load();
 assert.equal(reopened.state.progress.a.status,'unread');assert.equal(reopened.state.progress.a.page,0);assert.equal(reopened.state.progress.a.panel,0);assert.equal(reopened.state.progress.a.pageCount,34);
 assert.equal(reopened.state.comics.length,3);assert.equal(reopened.state.progress.untouched.page,2);assert.ok(reopened.state.favorites.includes('a'));assert.ok(reopened.state.readLater.includes('a'));assert.equal(reopened.getBookmarks('a')[0].id,bookmark.id);
});

test('invalid bulk selections are atomic, while empty or stale selections perform no storage writes',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('a'),comic('not-opened')]);s.setProgress('a',{page:3,panel:2,pageCount:9,status:'reading'});
 const before=s.exportBackup();let writes=0;const save=storage.setItem;storage.setItem=(...args)=>{writes++;save(...args);};
 for(const ids of [['a','__proto__'],['a',null],['a','https://mega.nz/x'],['a',''],new Array(50001).fill('a'),'a'])assert.throws(()=>s.setReadStatusBatch(ids,'finished'),/selection|identifier/);
 assert.throws(()=>s.setReadStatusBatch(['a'],'reading'),/selection/);
 assert.equal(s.exportBackup(),before);assert.equal(writes,0);
 assert.equal(s.setReadStatusBatch([],'finished'),0);assert.equal(s.setReadStatusBatch(['removed-id'],'unread'),0);assert.equal(s.setReadStatusBatch(['not-opened'],'unread'),0);assert.equal(s.state.progress['not-opened'],undefined);assert.equal(writes,0);
});

test('page transition preferences persist, reject malformed choices and migrate old libraries',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('a')]);
 assert.equal(s.state.settings.readerPageAnimation,'slide');assert.equal(s.state.settings.readerPageDuration,420);
 s.setSettings({readerPageAnimation:'fade',readerPageDuration:650});
 for(const readerPageAnimation of ['curl','',true,null,{},['slide']])s.setSettings({readerPageAnimation});
 for(const readerPageDuration of [-1,0,421,Infinity,'240',true,null])s.setSettings({readerPageDuration});
 assert.equal(s.state.settings.readerPageAnimation,'fade');assert.equal(s.state.settings.readerPageDuration,650);
 const reopened=new LibraryStore({storage});reopened.load();
 assert.equal(reopened.state.settings.readerPageAnimation,'fade');assert.equal(reopened.state.settings.readerPageDuration,650);
 reopened.setSettings({readerPageAnimation:'none',readerPageDuration:240});
 const restored=new LibraryStore({storage:memory()});restored.importBackup(reopened.exportBackup());
 assert.equal(restored.state.settings.readerPageAnimation,'none');assert.equal(restored.state.settings.readerPageDuration,240);
 const old=JSON.parse(restored.exportBackup());delete old.settings.readerPageAnimation;delete old.settings.readerPageDuration;
 const migrated=new LibraryStore({storage:memory()});migrated.importBackup(JSON.stringify(old));
 assert.equal(migrated.state.settings.readerPageAnimation,'slide');assert.equal(migrated.state.settings.readerPageDuration,420);
});

test('guided overview resumes at its saved page and panel through reopen and a newer backup merge',()=>{
 const storage=memory(),s=new LibraryStore({storage});s.upsertComics([comic('a')]);
 s.setProgress('a',{page:8,panel:5,pageCount:20,overview:true,status:'reading',updatedAt:'2026-10-25T12:00:00Z'});
 const reopened=new LibraryStore({storage});reopened.load();
 assert.equal(reopened.state.progress.a.overview,true);assert.equal(reopened.state.progress.a.page,8);assert.equal(reopened.state.progress.a.panel,5);
 const restored=new LibraryStore({storage:memory()});restored.upsertComics([comic('a'),comic('retained')]);
 restored.setProgress('a',{page:2,panel:1,pageCount:20,status:'reading',updatedAt:'2026-10-24T12:00:00Z'});
 restored.importBackup(reopened.exportBackup());assert.equal(restored.state.comics.length,2);
 assert.equal(restored.state.progress.a.overview,true);assert.equal(restored.state.progress.a.page,8);assert.equal(restored.state.progress.a.panel,5);
 restored.setProgress('a',{status:'finished'});assert.equal(restored.state.progress.a.overview,true);
 restored.setProgress('a',{page:9,panel:0});assert.equal(restored.state.progress.a.overview,false);
 restored.setProgress('a',{overview:'true'});assert.equal(restored.state.progress.a.overview,false);
 const legacy=JSON.parse(restored.exportBackup());delete legacy.progress.a.overview;
 const old=new LibraryStore({storage:memory()});old.importBackup(JSON.stringify(legacy));assert.equal(old.state.progress.a.overview,false);
});

test('single and batch unread reset guided overview while finished retains the current overview',()=>{
 const s=new LibraryStore({storage:memory()});s.upsertComics([comic('single'),comic('batch')]);
 for(const id of ['single','batch'])s.setProgress(id,{page:3,panel:5,pageCount:20,overview:true,status:'reading'});
 s.setReadStatusBatch(['batch'],'finished');assert.equal(s.state.progress.batch.overview,true);
 s.markUnread('single');s.setReadStatusBatch(['batch'],'unread');
 for(const id of ['single','batch']){assert.equal(s.state.progress[id].overview,false);assert.equal(s.state.progress[id].page,0);assert.equal(s.state.progress[id].panel,0);assert.equal(s.state.progress[id].pageCount,20);}
 s.setProgress('single',{overview:true,status:'unread'});assert.equal(s.state.progress.single.overview,false);
});

test('old balloon preferences are ignored without changing the library, guided progress or panel layouts',()=>{
 const source=new LibraryStore({storage:memory()});source.upsertComics([comic('a')]);
 source.setSettings({readerGuided:true,readerSwipeResistance:4,readerPageAnimation:'fade'});
 source.setProgress('a',{page:8,panel:5,pageCount:20,status:'reading'});
 source.setPanels('a',9,[{x:.1,y:.1,width:.8,height:.3},{x:.1,y:.5,width:.8,height:.4}]);
 const old=JSON.parse(source.exportBackup());old.settings.readerBalloonSize=5;
 const storage=memory(),restored=new LibraryStore({storage});restored.importBackup(JSON.stringify(old));
 assert.equal(restored.state.settings.readerBalloonSize,undefined);
 assert.equal(restored.state.settings.readerGuided,true);assert.equal(restored.state.settings.readerSwipeResistance,4);assert.equal(restored.state.settings.readerPageAnimation,'fade');
 assert.equal(restored.state.comics.length,1);assert.equal(restored.state.progress.a.page,8);assert.equal(restored.state.progress.a.panel,5);
 assert.equal(restored.getPanels('a',9).length,2);
 const reopened=new LibraryStore({storage});reopened.load();
 assert.equal(reopened.state.settings.readerBalloonSize,undefined);assert.equal(reopened.state.progress.a.page,8);assert.equal(reopened.getPanels('a',9).length,2);
 reopened.setSettings({readerBalloonSize:3});assert.equal(reopened.state.settings.readerBalloonSize,undefined);
});

test('strict encrypted metadata read failure never reads or writes a browser fallback',async()=>{
 let reads=0,writes=0,closes=0;
 const fallback={getItem(){reads++;throw Error('must not read')},setItem(){writes++;throw Error('must not write')}};
 const backend={async read(){throw Error('decrypt key secret-value failed')},async write(){writes++},close(){closes++}};
 await assert.rejects(()=>createBrowserLibraryStore({metadataStore:backend,strictPersistence:true,fallbackStorage:fallback}),error=>error.message==='Your saved library could not be loaded.');
 assert.equal(reads,0);assert.equal(writes,0);assert.equal(closes,1);
});

test('an empty strict native profile does not inspect global legacy library storage',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');let legacyReads=0,persisted=null,closed=0;
 Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){legacyReads++;throw Error('legacy must be isolated')}});
 try {
  const s=await createBrowserLibraryStore({strictPersistence:true,metadataStore:{async read(){return null},async write(text){persisted=text},close(){closed++}}});
  assert.equal(legacyReads,0);assert.equal(s.state.comics.length,0);assert.equal(persisted,null);
  s.upsertComics([comic('private')]);assert.equal(await s.flush(),true);assert.equal(JSON.parse(persisted).comics[0].id,'private');
  s.close();s.close();assert.equal(closed,1);assert.equal(legacyReads,0);
 } finally {if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;}
});

test('strict malformed encrypted libraries fail closed without overwriting the original',async()=>{
 for(const initial of ['', '{', JSON.stringify({version:1,comics:[{id:'bad'}]})]){
  let writes=0,closes=0,legacyReads=0;
  await assert.rejects(()=>createBrowserLibraryStore({strictPersistence:true,metadataStore:{async read(){return initial},async write(){writes++},close(){closes++}},fallbackStorage:{getItem(){legacyReads++;return null},setItem(){writes++}}}),/saved library could not be loaded/);
  assert.equal(writes,0);assert.equal(legacyReads,0);assert.equal(closes,1);
 }
});

test('closing a metadata store releases it without flushing deferred reading changes',async()=>{
 let persisted=null,writes=0,closes=0;
 const s=await createBrowserLibraryStore({metadataStore:{async read(){return persisted},async write(text){writes++;persisted=text},close(){closes++}},strictPersistence:true});
 s.upsertComics([comic('a')]);await s.flush();assert.equal(writes,1);
 s.setProgress('a',{page:5,panel:1,pageCount:20});s.close();s.close();
 await new Promise(resolve=>setTimeout(resolve,380));
 assert.equal(writes,1);assert.equal(closes,1);assert.equal(JSON.parse(persisted).progress.a,undefined);assert.equal(await s.flush(),false);
});

test('legacy cleanup removes only metadata and clears local storage only after database deletion succeeds',async()=>{
 const deleted=[],removed=[];
 const indexedDB={deleteDatabase(name){deleted.push(name);const request={};queueMicrotask(()=>request.onsuccess());return request;}};
 const storage={removeItem(key){removed.push(key)}};
 assert.equal(await clearLegacyBrowserLibrary({indexedDB,storage}),true);assert.deepEqual(deleted,['cloudpanels-metadata']);assert.deepEqual(removed,[STORAGE_KEY]);
 assert.equal(await clearLegacyBrowserLibrary({indexedDB,storage:null}),false);
 for(const outcome of ['onerror','onblocked']){
  let removedOnFailure=false;
  const failing={deleteDatabase(){const request={};queueMicrotask(()=>request[outcome]());return request;}};
  assert.equal(await clearLegacyBrowserLibrary({indexedDB:failing,storage:{removeItem(){removedOnFailure=true}}}),false);assert.equal(removedOnFailure,false);
 }
});

test('replacing a converted comic keeps progress, panels, bookmarks, shelves and edits', async () => {
  const { createBrowserLibraryStore } = await import('../src/store.js');
  const store = await createBrowserLibraryStore({ indexedDB: null, fallbackStorage: { getItem: () => null, setItem() {} } });
  store.upsertComics([{ id: 'mega:old1', name: 'Saga 01.cbr', size: 10, source: 'mega', path: 'Saga/Saga 01.cbr' }]);
  store.updateComic('mega:old1', { title: 'My title' });
  store.setProgress('mega:old1', { page: 5, panel: 1, pageCount: 20, status: 'reading' });
  store.setFavorite('mega:old1', true);
  const replaced = store.replaceComic('mega:old1', { id: 'mega:new1', name: 'Saga 01.cbz', size: 11, source: 'mega', path: 'Saga/Saga 01.cbz', format: 'cbz' });
  assert.equal(replaced.metadata.title, 'My title');
  assert.equal(store.state.comics.length, 1); assert.equal(store.state.comics[0].id, 'mega:new1');
  assert.equal(store.state.progress['mega:new1'].page, 5); assert.equal(store.state.progress['mega:old1'], undefined);
  assert.deepEqual(store.state.favorites, ['mega:new1']);
});

test('reconciling a MEGA folder adds, moves, keeps replaced files and removes vanished ones', () => {
  const store = new LibraryStore({ storage: memory() }); store.load();
  const mk = (id, path, size = 100) => ({ id, name: path.split('/').pop(), size, path, source: 'mega', format: 'cbr' });
  store.upsertComics([mk('mega:a', 'HQs/DC/Batman 1.cbr'), mk('mega:b', 'HQs/DC/Batman 2.cbr'), mk('mega:c', 'HQs/Old/Gone.cbr'), mk('mega:d', 'HQs/X/Replaced.cbr', 777), mk('mega:z', 'Other/Keep.cbr')]);
  store.setProgress('mega:a', { page: 3, pageCount: 20, status: 'reading' });
  store.setProgress('mega:d', { page: 9, pageCount: 20, status: 'reading' });
  store.state.favorites = ['mega:d']; store.save();
  const result = store.reconcileFolder('HQs', [
    mk('mega:a', 'HQs/Batman/Batman 1.cbr'),       // moved to another folder
    mk('mega:b', 'HQs/DC/Batman 2.cbr'),           // unchanged
    mk('mega:n', 'HQs/New/Fresh 1.cbr'),           // new
    mk('mega:d2', 'HQs/Y/Replaced.cbr', 777),       // same file, new MEGA id
  ]);
  assert.deepEqual(result, { added: 1, moved: 2, removed: 1 });
  const byId = Object.fromEntries(store.state.comics.map(c => [c.id, c]));
  assert.equal(byId['mega:a'].path, 'HQs/Batman/Batman 1.cbr');
  assert.equal(store.state.progress['mega:a'].page, 3, 'moved comic keeps its place');
  assert.ok(!byId['mega:c'], 'vanished comic leaves the library');
  assert.ok(byId['mega:n']);
  assert.ok(!byId['mega:d'] && byId['mega:d2']);
  assert.equal(store.state.progress['mega:d2'].page, 9, 'replaced file keeps its place');
  assert.deepEqual(store.state.favorites, ['mega:d2']);
  assert.ok(byId['mega:z'], 'other indexed folders are untouched');
  assert.deepEqual(store.reconcileFolder('HQs', store.state.comics.filter(c => c.path.startsWith('HQs/'))), { added: 0, moved: 0, removed: 0 });
});

test('reconciling all indexed folders together keeps history across folders and when comics come back', () => {
  const store = new LibraryStore({ storage: memory() }); store.load();
  const mk = (id, path, size = 100) => ({ id, name: path.split('/').pop(), size, path, source: 'mega', format: 'cbr' });
  store.upsertComics([mk('mega:x1', 'Marvel/X-Men/X-Men 1.cbr'), mk('mega:x2', 'Marvel/X-Men/X-Men 2.cbr'), mk('mega:b1', 'DC/Batman/Batman 1.cbr')]);
  store.setProgress('mega:x1', { page: 7, pageCount: 20, status: 'reading' });
  // X-Men moves from the Marvel folder into the DC folder (both indexed).
  let result = store.reconcileLibrary([
    { prefix: 'Marvel', comics: [] },
    { prefix: 'DC', comics: [mk('mega:b1', 'DC/Batman/Batman 1.cbr'), mk('mega:x1', 'DC/X-Men/X-Men 1.cbr'), mk('mega:x2', 'DC/X-Men/X-Men 2.cbr')] },
  ]);
  assert.deepEqual(result, { added: 0, moved: 2, removed: 0 });
  assert.equal(store.state.progress['mega:x1'].page, 7);
  // Overlapping indexed folders do not bounce comics between them.
  store.upsertComics([mk('mega:s1', 'Spider/Spider 1.cbr')]);
  result = store.reconcileLibrary([{ prefix: 'DC', comics: [mk('mega:b1', 'DC/Batman/Batman 1.cbr'), mk('mega:x1', 'DC/X-Men/X-Men 1.cbr'), mk('mega:x2', 'DC/X-Men/X-Men 2.cbr'), mk('mega:s1', 'DC/Spider/Spider 1.cbr')] }, { prefix: 'Spider', comics: [mk('mega:s1', 'Spider/Spider 1.cbr')] }]);
  assert.deepEqual(result, { added: 0, moved: 0, removed: 0 });
  // Moved out of every indexed folder: it leaves, but its place is remembered.
  const spider = { prefix: 'Spider', comics: [mk('mega:s1', 'Spider/Spider 1.cbr')] };
  result = store.reconcileLibrary([{ prefix: 'DC', comics: [mk('mega:b1', 'DC/Batman/Batman 1.cbr'), mk('mega:x2', 'DC/X-Men/X-Men 2.cbr'), mk('mega:s1', 'DC/Spider/Spider 1.cbr')] }, spider]);
  assert.deepEqual(result, { added: 0, moved: 0, removed: 1 });
  assert.ok(!store.state.comics.some(c => c.id === 'mega:x1'));
  const reopened = new LibraryStore({ storage: store.storage }); reopened.load();
  assert.equal(reopened.state.retired['mega:x1'].progress.page, 7, 'the place survives a restart');
  // It comes back: the place returns.
  result = reopened.reconcileLibrary([{ prefix: 'DC', comics: [mk('mega:b1', 'DC/Batman/Batman 1.cbr'), mk('mega:x1', 'DC/Old/X-Men 1.cbr'), mk('mega:x2', 'DC/X-Men/X-Men 2.cbr'), mk('mega:s1', 'DC/Spider/Spider 1.cbr')] }, spider]);
  assert.deepEqual(result, { added: 1, moved: 0, removed: 0 });
  assert.equal(reopened.state.progress['mega:x1'].page, 7);
  assert.ok(!reopened.state.retired['mega:x1']);
});

test('the page-turn choice is kept, and anything unknown falls back to swiping and tapping', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerTurnMode ?? 'both', 'both');
  s.setSettings({readerTurnMode: 'tap'}); assert.equal(s.state.settings.readerTurnMode, 'tap');
  s.setSettings({language: 'pt-BR'}); assert.equal(s.state.settings.readerTurnMode, 'tap', 'other settings keep it');
  s.setSettings({readerTurnMode: 'swipe'}); assert.equal(s.state.settings.readerTurnMode, 'swipe');
  s.setSettings({readerTurnMode: 'curl'}); assert.equal(s.state.settings.readerTurnMode, 'swipe');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerTurnMode, 'swipe', 'backups carry it');
});
test('the enhanced guided view starts switched off and is kept once chosen', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerGuidedPlus, false);
  s.setSettings({readerGuidedPlus: true}); assert.equal(s.state.settings.readerGuidedPlus, true);
  s.setSettings({language: 'es'}); assert.equal(s.state.settings.readerGuidedPlus, true, 'other settings keep it');
  s.setSettings({readerGuidedPlus: 'yes'}); assert.equal(s.state.settings.readerGuidedPlus, true, 'anything but true or false is ignored');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerGuidedPlus, true, 'backups carry it');
  s.setSettings({readerGuidedPlus: false}); assert.equal(s.state.settings.readerGuidedPlus, false);
});
test('read aloud extras (natural voices, music, sound effects) start switched off and are kept once chosen', () => {
  const s = new LibraryStore({storage: memory()});
  for (const name of ['readerNaturalVoice', 'readerMusic', 'readerSoundEffects']) {
    assert.equal(s.state.settings[name], false, name);
    s.setSettings({[name]: true}); assert.equal(s.state.settings[name], true, name);
    s.setSettings({language: 'es'}); assert.equal(s.state.settings[name], true, 'other settings keep it');
    s.setSettings({[name]: 'yes'}); assert.equal(s.state.settings[name], true, 'anything but true or false is ignored');
  }
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  for (const name of ['readerNaturalVoice', 'readerMusic', 'readerSoundEffects']) assert.equal(restored.state.settings[name], true, 'backups carry ' + name);
  s.setSettings({readerMusic: false}); assert.equal(s.state.settings.readerMusic, false); assert.equal(s.state.settings.readerSoundEffects, true);
});
test('voice speed starts at normal, stays between 0.75x and 1.5x and is kept', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerVoiceSpeed, 1);
  s.setSettings({readerVoiceSpeed: 1.25}); assert.equal(s.state.settings.readerVoiceSpeed, 1.25);
  s.setSettings({readerVoiceSpeed: 1.23}); assert.equal(s.state.settings.readerVoiceSpeed, 1.25, 'rounded to a step of 0.05');
  s.setSettings({readerVoiceSpeed: 9}); assert.equal(s.state.settings.readerVoiceSpeed, 1.5);
  s.setSettings({readerVoiceSpeed: .1}); assert.equal(s.state.settings.readerVoiceSpeed, .75);
  s.setSettings({readerVoiceSpeed: 'fast'}); assert.equal(s.state.settings.readerVoiceSpeed, .75, 'anything else is ignored');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerVoiceSpeed, .75, 'backups carry it');
});
test('listening with the screen off and scene descriptions start off, and are kept', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerScreenOff, false); assert.equal(s.state.settings.readerDescribe, false);
  s.setSettings({readerScreenOff: true}); assert.equal(s.state.settings.readerScreenOff, true); assert.equal(s.state.settings.readerDescribe, false);
  s.setSettings({readerDescribe: 'yes'}); assert.equal(s.state.settings.readerDescribe, false, 'anything but true or false is ignored');
  s.setSettings({readerDescribe: true, language: 'es'}); assert.equal(s.state.settings.readerScreenOff, true);
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerScreenOff, true); assert.equal(restored.state.settings.readerDescribe, true);
});
test('crop borders starts off and is kept', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerCropBorders, false);
  s.setSettings({readerCropBorders: true}); assert.equal(s.state.settings.readerCropBorders, true);
  s.setSettings({readerCropBorders: 'yes', language: 'es'}); assert.equal(s.state.settings.readerCropBorders, true, 'anything but true or false is ignored');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerCropBorders, true);
});
test('readable balloons starts off, takes only the sizes offered, and is kept', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerReadableBalloons, 'off');
  s.setSettings({readerReadableBalloons: 'large'}); assert.equal(s.state.settings.readerReadableBalloons, 'large');
  s.setSettings({readerReadableBalloons: 'huge', language: 'es'}); assert.equal(s.state.settings.readerReadableBalloons, 'large', 'only the sizes offered');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerReadableBalloons, 'large');
  s.setSettings({readerReadableBalloons: 'off'}); assert.equal(s.state.settings.readerReadableBalloons, 'off');
});
test('the balloon translator starts off, follows the device language until chosen, and is kept', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerTranslate, false); assert.equal(s.state.settings.readerTranslateTo, '');
  s.setSettings({readerTranslate: true, readerTranslateTo: 'es'}); assert.equal(s.state.settings.readerTranslate, true); assert.equal(s.state.settings.readerTranslateTo, 'es');
  s.setSettings({readerTranslateTo: 'klingon'}); assert.equal(s.state.settings.readerTranslateTo, 'es', 'only the offered languages');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerTranslate, true); assert.equal(restored.state.settings.readerTranslateTo, 'es');
});
test('Who is this? starts off; its card follows the app’s language until another is chosen, apart from the translator’s', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerWho, false); assert.equal(s.state.settings.readerWhoLanguage, '');
  s.setSettings({readerWho: true, readerWhoLanguage: 'pt-BR'}); s.setSettings({readerTranslateTo: 'es'}); assert.equal(s.state.settings.readerWhoLanguage, 'pt-BR'); assert.equal(s.state.settings.readerTranslateTo, 'es');
  s.setSettings({readerWhoLanguage: 'klingon'}); assert.equal(s.state.settings.readerWhoLanguage, 'pt-BR', 'only the offered languages');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerWho, true); assert.equal(restored.state.settings.readerWhoLanguage, 'pt-BR');
});
test('enlarging balloons starts off and is kept once switched on', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerEnlargeBalloons, false);
  s.setSettings({readerEnlargeBalloons: 'yes'}); assert.equal(s.state.settings.readerEnlargeBalloons, false, 'only on or off');
  s.setSettings({readerEnlargeBalloons: true}); assert.equal(s.state.settings.readerEnlargeBalloons, true);
  s.setSettings({language: 'pt-BR'}); assert.equal(s.state.settings.readerEnlargeBalloons, true, 'other settings leave it as it is');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerEnlargeBalloons, true);
});
test('reading changes are written quickly, exactly as a full save would write them',async()=>{
 let persisted=null,writes=0;
 const backend={async read(){return persisted},async write(text){writes++;persisted=text}};
 const s=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:memory()});
 s.upsertComics([comic('a'),comic('b')]);await s.flush();writes=0;
 s.setProgress('a',{page:4,panel:1,pageCount:20,status:'reading'});s.setPanels('b',2,[{x:0,y:0,width:1,height:.5}]);s.setSettings({readerTurnMode:'tap'});
 assert.equal(writes,0,'nothing is written while reading');
 assert.equal(await s.flush(),true);assert.equal(writes,1);
 assert.equal(persisted,s.exportBackup());
 const saved=JSON.parse(persisted);assert.equal(saved.progress.a.page,4);assert.equal(saved.panels.b['2'].length,1);assert.equal(saved.settings.readerTurnMode,'tap');
});
test('after a failed full check, reading changes are never written without it',async()=>{
 let persisted=null;
 const backend={async read(){return persisted},async write(text){persisted=text}};
 const s=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:memory()});
 s.upsertComics([comic('a')]);await s.flush();const good=persisted;
 s.state.comics.push({id:'broken'});assert.equal(s.save(),false);
 s.setProgress('a',{page:3,pageCount:20,status:'reading'});
 assert.equal(await s.flush(),false);assert.equal(persisted,good);
});

test('reading places from another device are kept without checking the whole library at once',async()=>{
 let persisted=null,writes=0,visits=0;
 const backend={async read(){return persisted},async write(text){writes++;persisted=text}};
 const s=await createBrowserLibraryStore({metadataStore:backend,fallbackStorage:memory()});s.upsertComics([comic('a'),comic('b')]);await s.flush();writes=0;
 const title=s.state.comics[0].metadata.title;
 Object.defineProperty(s.state.comics[0].metadata,'title',{enumerable:true,configurable:true,get(){visits++;return title;}});
 assert.equal(s.applySyncedProgress([['a',{page:3,panel:0,pageCount:20,status:'reading',updatedAt:'2026-11-03T10:00:00.000Z'}],['unknown',{page:1,pageCount:2,status:'reading',updatedAt:'2026-11-03T10:00:00.000Z'}]]),1);
 assert.equal(visits,0,'a synced place must not check every comic inline');
 assert.equal(s.state.progress.a.page,3);
 assert.equal(await s.flush(),true);assert.equal(writes,1);
 assert.equal(JSON.parse(persisted).progress.a.page,3);
});

test('balloon by balloon starts off; its choices are kept, anything else is ignored', () => {
  const s = new LibraryStore({storage: memory()});
  assert.equal(s.state.settings.readerBalloonSteps, 'off'); assert.equal(s.state.settings.readerBalloonPause, 'medium'); assert.equal(s.state.settings.readerBalloonSpeed, 'normal');
  s.setSettings({readerBalloonSteps: 'auto', readerBalloonPause: 'long', readerBalloonSpeed: 'fast'});
  s.setSettings({readerBalloonSteps: 'sometimes', readerBalloonPause: 9, readerBalloonSpeed: null});
  assert.equal(s.state.settings.readerBalloonSteps, 'auto'); assert.equal(s.state.settings.readerBalloonPause, 'long'); assert.equal(s.state.settings.readerBalloonSpeed, 'fast');
  const restored = new LibraryStore({storage: memory()}); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.settings.readerBalloonSteps, 'auto');
});
