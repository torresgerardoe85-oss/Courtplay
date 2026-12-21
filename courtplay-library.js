(function(){
  'use strict';
  const button=document.getElementById('libraryBtn');
  const base='./plays/';
  const LOCAL_KEY='courtplay_my_library_v1';
  const SYSTEM_FOLDER_TYPE='systemFolder';
  let activeSystemFolderId=null;

  const clone=v=>JSON.parse(JSON.stringify(v));
  function withTimeout(promise,ms,fallback){
    return Promise.race([
      Promise.resolve(promise),
      new Promise(resolve=>setTimeout(()=>resolve(fallback),ms))
    ]);
  }
  async function fetchJsonWithTimeout(url,ms=7000){
    const controller=typeof AbortController!=='undefined'?new AbortController():null;
    const timer=controller?setTimeout(()=>controller.abort(),ms):null;
    try{
      const res=await fetch(url,{cache:'no-store',signal:controller?.signal});
      if(!res.ok)throw new Error('HTTP '+res.status);
      return await res.json();
    }finally{
      if(timer)clearTimeout(timer);
    }
  }

  const CATEGORY_DEFS=[
    {id:'transition',label:'Transición'},
    {id:'pnr',label:'Pick & Roll'},
    {id:'shooting',label:'Triple / Tiro'},
    {id:'slob',label:'SLOB'},
    {id:'blob',label:'BLOB'},
    {id:'flow',label:'Motion / Flow'},
    {id:'dho',label:'DHO / Handoff'},
    {id:'horns',label:'Horns'},
    {id:'pistol',label:'Pistol'},
    {id:'spain',label:'Spain PnR'},
    {id:'zoom',label:'Zoom'},
    {id:'stagger',label:'Stagger'},
    {id:'elevator',label:'Elevator'},
    {id:'iverson',label:'Iverson'},
    {id:'flare',label:'Flare'},
    {id:'chicago',label:'Chicago'},
    {id:'ram',label:'Ram'},
    {id:'ghost',label:'Ghost'},
    {id:'exit',label:'Exit'},
    {id:'ucla',label:'UCLA'},
    {id:'flex',label:'Flex'},
    {id:'post',label:'Post / Interior'},
    {id:'zone',label:'Vs Zona'},
    {id:'pressbreak',label:'Press Break'},
    {id:'ato',label:'ATO'},
    {id:'quick',label:'Quick Hitter'},
    {id:'other',label:'Otras'}
  ];
  let activeCategory='all';
  let libraryCloudSyncing=false;

  function validCategoryIds(){return new Set(CATEGORY_DEFS.map(x=>x.id))}
  function normalizeCategories(value){
    const valid=validCategoryIds();
    const raw=Array.isArray(value)?value:(value?[value]:[]);
    const out=[...new Set(raw.map(x=>String(x||'').trim().toLowerCase()).filter(x=>valid.has(x)))];
    return out.length?out:['other'];
  }
  function inferCategoriesFromText(text){
    const s=String(text||'').toLowerCase(),out=[];
    const add=id=>{if(!out.includes(id))out.push(id)};
    if(/transici|transition|early offense|advance|outlet|drag/.test(s))add('transition');
    if(/pick.?and.?roll|p&r|pnr|ball screen|drag/.test(s))add('pnr');
    if(/triple|3pt|3-point|shoot|tiro|flare|pin.?down/.test(s))add('shooting');
    if(/slob|sideline out/.test(s))add('slob');
    if(/blob|baseline out/.test(s))add('blob');
    if(/motion|flow|continuidad|continuity/.test(s))add('flow');
    if(/dho|handoff|hand.?off|chicago/.test(s))add('dho');
    if(/horns/.test(s))add('horns');
    if(/pistol|21 chase/.test(s))add('pistol');
    if(/spain/.test(s))add('spain');
    if(/zoom/.test(s))add('zoom');
    if(/stagger/.test(s))add('stagger');
    if(/elevator/.test(s))add('elevator');
    if(/iverson/.test(s))add('iverson');
    if(/flare/.test(s))add('flare');
    if(/chicago/.test(s))add('chicago');
    if(/\bram\b|ram screen/.test(s))add('ram');
    if(/ghost/.test(s))add('ghost');
    if(/\bexit\b|exit screen/.test(s))add('exit');
    if(/ucla/.test(s))add('ucla');
    if(/flex/.test(s))add('flex');
    if(/post|interior|low post|high post/.test(s))add('post');
    if(/zona|zone/.test(s))add('zone');
    if(/press break|pressbreak|prensa/.test(s))add('pressbreak');
    if(/ato|after timeout|timeout/.test(s))add('ato');
    if(/quick hitter|quick|set corto/.test(s))add('quick');
    return out.length?out:['other'];
  }
  function categoriesFor(item){
    const direct=item&&item.categories;
    const play=item&&item.play;
    const nested=play&&play.categories;
    const one=item&&item.category;
    if((Array.isArray(direct)&&direct.length)||(Array.isArray(nested)&&nested.length)||one){
      return normalizeCategories((Array.isArray(direct)&&direct.length)?direct:((Array.isArray(nested)&&nested.length)?nested:one));
    }
    const name=(item&&item.name)||(play&&play.name)||'';
    const desc=(item&&item.description)||(play&&play.description)||'';
    return inferCategoriesFromText(name+' '+desc);
  }
  function isPracticeItem(item){
    return !!(item&&((item.play&&item.play.practiceFolder===true)||item.practiceFolder===true));
  }
  function matchesCategory(item){
    if(isSystemFolderRecord(item))return false;
    if(activeCategory==='systems')return false;
    if(!showInLibrary(item))return false;
    if(activeCategory==='practice')return isPracticeItem(item);
    return activeCategory==='all'||categoriesFor(item).includes(activeCategory);
  }
  function categoryLabel(id){
    if(id==='practice')return 'Para practicar';
    return CATEGORY_DEFS.find(x=>x.id===id)?.label||'Otras';
  }
  function suggestCategoriesFromCurrentPlay(){
    const frames=Array.isArray(data?.frames)?data.frames:[];
    const captions=frames.map(f=>f?.caption||'').join(' ');
    const actionTypes=frames.flatMap(f=>(f?.lines||[]).map(l=>l?.type||''));
    const text=[data?.name||'',playNameEl?.value||'',captions].join(' ');
    const suggested=inferCategoriesFromText(text).filter(x=>x!=='other');
    const add=id=>{if(!suggested.includes(id))suggested.push(id)};
    if(actionTypes.includes('handoff'))add('dho');
    if(actionTypes.includes('shot'))add('shooting');
    return suggested.length?suggested:['other'];
  }

  function readLocal(){
    try{
      const parsed=JSON.parse(localStorage.getItem(LOCAL_KEY)||'[]');
      return Array.isArray(parsed)?parsed:[];
    }catch(e){return[]}
  }
  function writeLocal(items){
    localStorage.setItem(LOCAL_KEY,JSON.stringify(items.slice(0,500)));
  }
  function isSystemFolderRecord(item){
    return !!(item&&item.play&&item.play.courtplayRecordType===SYSTEM_FOLDER_TYPE);
  }
  function systemFolderIdFor(item){
    return (item&&item.systemFolderId)||(item&&item.play&&item.play.systemFolderId)||null;
  }
  function showInLibrary(item){
    const nested=item&&item.play&&item.play.showInLibrary;
    const direct=item&&item.showInLibrary;
    if(direct===true||nested===true)return true;
    return !systemFolderIdFor(item);
  }
  function systemFolders(){
    return readLocal()
      .filter(isSystemFolderRecord)
      .sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'es',{sensitivity:'base'}));
  }
  function systemFolderById(id){
    return systemFolders().find(x=>x.id===id)||null;
  }
  function systemPlays(folderId){
    return readLocal()
      .filter(item=>!isSystemFolderRecord(item)&&systemFolderIdFor(item)===folderId)
      .sort((a,b)=>(Date.parse(b.updatedAt||b.play?.savedAt||0)||0)-(Date.parse(a.updatedAt||a.play?.savedAt||0)||0));
  }
  function makeFolderId(){
    return 'sysfolder_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7);
  }
  function makeId(){
    return 'lib_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7);
  }
  function closeAny(id){
    document.getElementById(id)?.remove();
  }
  function notify(message,type='ok'){
    if(typeof showToast==='function')showToast(message,type,type==='error'?4200:2600);
    else setStatus(message);
  }

  function saveCurrentToMyLibrary({asNew=false,categories=null}={}){
    try{
      commit();CourtPlayEngine.reflow(data.frames,0);
      if(asNew||!data.libraryId)data.libraryId=makeId();
      if(categories)data.categories=normalizeCategories(categories);
      else if(!Array.isArray(data.categories)||!data.categories.length)data.categories=inferCategoriesFromText(data.name||playNameEl.value||'');
      data.showInLibrary=true;
      data.savedAt=new Date().toISOString();
      const item={
        id:data.libraryId,
        name:data.name||playNameEl.value||'Jugada sin nombre',
        categories:normalizeCategories(data.categories),
        practiceFolder:data.practiceFolder===true,
        systemFolderId:data.systemFolderId||null,
        showInLibrary:true,
        updatedAt:data.savedAt,
        play:clone(data)
      };
      const items=readLocal();
      const at=items.findIndex(x=>x.id===item.id);
      if(at>=0)items.splice(at,1);
      items.unshift(item);writeLocal(items);
      if(window.CourtPlayCloud){
        window.CourtPlayCloud.queueUpsert(item.id);
        Promise.resolve(window.CourtPlayCloud.ensureReady?.()).then(()=>{
          if(!window.CourtPlayCloud.isSignedIn()){
            notify('Jugada guardada en Mi Biblioteca local. Inicia sesión para sincronizarla entre dispositivos.');
            return;
          }
          if(navigator.onLine===false){
            notify('Jugada guardada en Mi Biblioteca. Quedó pendiente y se sincronizará automáticamente cuando vuelva el internet.');
            return;
          }
          return window.CourtPlayCloud.flushOutbox({reason:'save'}).then(result=>{
            if(result&&result.error){
              notify('Jugada guardada localmente. La sincronización se reintentará automáticamente.','error');
            }else{
              notify('Jugada guardada y sincronizada en Mi Biblioteca ☁.');
            }
          });
        }).catch(()=>notify('Jugada guardada localmente. La sincronización se reintentará automáticamente.','error'));
      }else{
        notify('Jugada guardada en este dispositivo.');
      }
      return item.id;
    }catch(e){
      notify('No se pudo guardar en Mi Biblioteca.','error');return null;
    }
  }

  function syncRecord(id,reason='system'){
    if(!window.CourtPlayCloud)return;
    window.CourtPlayCloud.queueUpsert(id);
    Promise.resolve(window.CourtPlayCloud.ensureReady?.()).then(()=>{
      if(window.CourtPlayCloud.isSignedIn?.()&&navigator.onLine!==false){
        return window.CourtPlayCloud.flushOutbox({reason});
      }
    }).catch(()=>{});
  }

  function createSystemFolder(name,{silent=false}={}){
    const clean=String(name||'').trim().replace(/\s+/g,' ');
    if(!clean){if(!silent)notify('Escribe un nombre para el folder.','error');return null;}
    const existing=systemFolders().find(x=>String(x.name||'').trim().toLowerCase()===clean.toLowerCase());
    if(existing){if(!silent)notify('Ya existe un folder con ese nombre.','error');return existing.id;}
    const id=makeFolderId(),stamp=new Date().toISOString();
    const record={
      id,
      name:clean,
      updatedAt:stamp,
      play:{
        courtplayRecordType:SYSTEM_FOLDER_TYPE,
        systemFolderId:id,
        libraryId:id,
        name:clean,
        savedAt:stamp
      }
    };
    const items=readLocal();items.unshift(record);writeLocal(items);
    syncRecord(id,'system-folder-create');
    if(!silent)notify(window.CourtPlayCloud?.isSignedIn?.()
      ?'Folder "'+clean+'" creado. Comprueba el estado de Cloud para confirmar sincronización.'
      :'Folder "'+clean+'" creado SOLO en este dispositivo. Inicia sesión y pulsa Sincronizar ahora.');
    return id;
  }

  function renameSystemFolder(id,newName){
    const clean=String(newName||'').trim().replace(/\s+/g,' ');
    if(!clean){notify('El folder necesita un nombre.','error');return false;}
    const items=readLocal(),at=items.findIndex(x=>x.id===id&&isSystemFolderRecord(x));
    if(at<0)return false;
    const duplicate=items.find(x=>x.id!==id&&isSystemFolderRecord(x)&&String(x.name||'').toLowerCase()===clean.toLowerCase());
    if(duplicate){notify('Ya existe otro folder con ese nombre.','error');return false;}
    const stamp=new Date().toISOString();
    items[at].name=clean;items[at].updatedAt=stamp;
    items[at].play.name=clean;items[at].play.savedAt=stamp;
    writeLocal(items);syncRecord(id,'system-folder-rename');
    notify('Folder renombrado.');
    renderLibraryContents();return true;
  }

  async function deleteSystemFolder(id){
    const folder=systemFolderById(id);if(!folder)return;
    const count=systemPlays(id).length;
    const message=count
      ?'¿Eliminar el folder "'+folder.name+'"?\n\nSus '+count+' jugada'+(count===1?'':'s')+' NO se borrarán: volverán a Mi Biblioteca general.'
      :'¿Eliminar el folder "'+folder.name+'"?';
    if(!confirm(message))return;
    const stamp=new Date().toISOString();
    const items=readLocal().filter(x=>x.id!==id);
    const changed=[];
    items.forEach(item=>{
      if(!isSystemFolderRecord(item)&&systemFolderIdFor(item)===id){
        delete item.systemFolderId;item.showInLibrary=true;item.updatedAt=stamp;
        if(item.play){
          delete item.play.systemFolderId;item.play.showInLibrary=true;item.play.savedAt=stamp;
        }
        changed.push(item.id);
      }
    });
    writeLocal(items);
    if(window.CourtPlayCloud){
      changed.forEach(x=>window.CourtPlayCloud.queueUpsert(x));
      window.CourtPlayCloud.queueDelete(id);
      if(window.CourtPlayCloud.isSignedIn?.()&&navigator.onLine!==false){
        try{await window.CourtPlayCloud.flushOutbox({reason:'system-folder-delete'});}catch(e){}
      }
    }
    if(data&&data.systemFolderId===id){
      delete data.systemFolderId;
      data.showInLibrary=true;
    }
    if(activeSystemFolderId===id)activeSystemFolderId=null;
    notify(count?'Folder eliminado. Sus jugadas volvieron a Mi Biblioteca.':'Folder eliminado.');
    renderLibraryContents();
  }

  function saveCurrentToSystemFolder(folderId,{asNew=false}={}){
    const folder=systemFolderById(folderId);
    if(!folder){notify('No encontré ese folder de Sistemas.','error');return null;}
    try{
      commit();CourtPlayEngine.reflow(data.frames,0);
      if(asNew||!data.libraryId)data.libraryId=makeId();
      if(!Array.isArray(data.categories)||!data.categories.length)data.categories=inferCategoriesFromText(data.name||playNameEl.value||'');
      data.systemFolderId=folderId;
      data.showInLibrary=false;
      data.savedAt=new Date().toISOString();
      const item={
        id:data.libraryId,
        name:data.name||playNameEl.value||'Jugada sin nombre',
        categories:normalizeCategories(data.categories),
        practiceFolder:data.practiceFolder===true,
        systemFolderId:folderId,
        showInLibrary:false,
        updatedAt:data.savedAt,
        play:clone(data)
      };
      const items=readLocal(),at=items.findIndex(x=>x.id===item.id);
      if(at>=0)items.splice(at,1);
      items.unshift(item);writeLocal(items);
      syncRecord(item.id,'system-play-save');
      notify('Jugada guardada en Sistemas → '+folder.name+'.');
      return item.id;
    }catch(e){
      notify('No se pudo guardar la jugada en ese sistema.','error');return null;
    }
  }

  function setSystemPlayLibraryVisibility(id,visible){
    const items=readLocal(),at=items.findIndex(x=>x.id===id&&!isSystemFolderRecord(x));
    if(at<0)return;
    const stamp=new Date().toISOString(),item=items[at];
    item.showInLibrary=!!visible;item.updatedAt=stamp;
    if(item.play){item.play.showInLibrary=!!visible;item.play.savedAt=stamp;}
    writeLocal(items);
    if(data&&data.libraryId===id)data.showInLibrary=!!visible;
    syncRecord(id,'system-play-visibility');
    notify(visible?'Esta jugada también aparecerá en Mi Biblioteca.':'Esta jugada queda solo dentro de Sistemas.');
    renderLibraryContents();
  }

  function openSystemFolderPicker({onSelect=null,title='Guardar en Sistemas'}={}){
    closeAny('courtplaySystemFolderPicker');
    const wrap=document.createElement('div');wrap.id='courtplaySystemFolderPicker';wrap.className='saveOverlay';
    const panel=document.createElement('div');panel.className='savePanel';
    const head=document.createElement('strong');head.textContent=title;
    const note=document.createElement('p');note.textContent='Escoge un folder. Las jugadas guardadas aquí no llenan Mi Biblioteca general.';
    panel.append(head,note);

    const renderFolders=()=>{
      panel.querySelectorAll('.systemPickerFolder,.systemPickerEmpty').forEach(x=>x.remove());
      const folders=systemFolders();
      if(!folders.length){
        const empty=document.createElement('p');empty.className='systemPickerEmpty libraryMessage';empty.textContent='Todavía no tienes folders en Sistemas.';panel.append(empty);
      }else{
        folders.forEach(folder=>{
          const b=document.createElement('button');b.type='button';b.className='saveChoice systemPickerFolder';
          const count=systemPlays(folder.id).length;
          b.innerHTML='<strong>📁 '+escapeHtml(folder.name)+'</strong><small>'+count+' jugada'+(count===1?'':'s')+'</small>';
          b.addEventListener('click',()=>{wrap.remove();if(onSelect)onSelect(folder.id);});
          panel.append(b);
        });
      }
      panel.append(createBox,cancel);
    };

    const createBox=document.createElement('div');createBox.className='systemFolderCreate';
    const input=document.createElement('input');input.type='text';input.maxLength=60;input.placeholder='Ej. Princeton, Flex, Euro Ball Screen';
    const create=document.createElement('button');create.type='button';create.textContent='＋ Crear folder';
    create.addEventListener('click',()=>{
      const id=createSystemFolder(input.value);
      if(id){
        input.value='';
        if(onSelect){wrap.remove();onSelect(id);}
        else renderFolders();
      }
    });
    input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();create.click();}});
    createBox.append(input,create);
    const cancel=document.createElement('button');cancel.type='button';cancel.className='saveCancel';cancel.textContent='Cancelar';cancel.addEventListener('click',()=>wrap.remove());
    wrap.addEventListener('click',e=>{if(e.target===wrap)wrap.remove();});
    renderFolders();
    wrap.append(panel);document.body.append(wrap);
  }

  function escapeHtml(value){
    return String(value||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  }

  function loadLocalPlay(id){
    const item=readLocal().find(x=>x.id===id);
    if(!item)return false;
    try{
      const raw=clone(item.play);
      const loaded=typeof migrate==='function'?(migrate(raw)||raw):raw;
      data=loaded;data.version=2;data.libraryId=id;
      if(systemFolderIdFor(item))data.systemFolderId=systemFolderIdFor(item);
      data.showInLibrary=showInLibrary(item);
      CourtPlayEngine.reflow(data.frames,0);
      current=0;selectedLine=-1;selectedPlayer=null;
      playNameEl.value=data.name||item.name||'Jugada';
      render();setStatus('Jugada abierta desde Mi Biblioteca.');
      closeAny('courtplayLibraryPanel');
      return true;
    }catch(e){
      notify('No pude abrir esa jugada.','error');return false;
    }
  }

  async function deleteLocalPlay(id){
    const items=readLocal(),item=items.find(x=>x.id===id);
    if(!item)return;
    if(!confirm('¿Eliminar "'+(item.name||'esta jugada')+'" de CourtPlay?'))return;
    writeLocal(items.filter(x=>x.id!==id));
    if(window.CourtPlayCloud){
      window.CourtPlayCloud.queueDelete(id);
      if(window.CourtPlayCloud.isSignedIn()){
        if(navigator.onLine===false){
          notify('Jugada eliminada de este dispositivo. La eliminación se sincronizará cuando vuelva el internet.');
        }else{
          try{
            const result=await window.CourtPlayCloud.flushOutbox({reason:'delete'});
            if(result&&result.error)notify('Jugada eliminada localmente. La eliminación en Cloud quedó pendiente.','error');
            else notify('Jugada eliminada de Mi Biblioteca.');
          }catch(e){
            notify('Jugada eliminada localmente. La eliminación en Cloud quedó pendiente.','error');
          }
        }
      }else{
        notify('Jugada eliminada de este dispositivo.');
      }
    }
    renderLibraryContents();
  }

  async function setPracticeFolder(id,enabled){
    const items=readLocal();
    const at=items.findIndex(x=>x.id===id);
    if(at<0)return;
    const item=items[at];
    const stamp=new Date().toISOString();
    item.practiceFolder=!!enabled;
    item.updatedAt=stamp;
    if(item.play){
      item.play.practiceFolder=!!enabled;
      item.play.savedAt=stamp;
    }
    writeLocal(items);
    if(data&&data.libraryId===id)data.practiceFolder=!!enabled;

    if(window.CourtPlayCloud){
      window.CourtPlayCloud.queueUpsert(id);
      if(window.CourtPlayCloud.isSignedIn?.()&&navigator.onLine!==false){
        try{
          const result=await window.CourtPlayCloud.flushOutbox({reason:'practice-folder'});
          if(result&&result.error)notify('Cambio guardado localmente. La carpeta se sincronizará automáticamente.','error');
          else notify(enabled?'Añadida a Para practicar.':'Quitada de Para practicar.');
        }catch(e){
          notify('Cambio guardado localmente. La carpeta se sincronizará automáticamente.','error');
        }
      }else{
        notify('Cambio guardado en este dispositivo; inicia sesión en CourtPlay Cloud y sincroniza para verlo en el otro.');
      }
    }else{
      notify('Cambio guardado localmente; Cloud no está disponible ahora mismo.');
    }
    renderLibraryContents();
  }

  function makeCategoryPicker(initial=[]){
    const wrap=document.createElement('div');wrap.className='categoryPicker';
    const head=document.createElement('div');head.className='categoryPickerHead';
    const title=document.createElement('div');
    const label=document.createElement('div');label.className='categoryPickerLabel';label.textContent='Patrones / categorías';
    const help=document.createElement('small');help.textContent='Tú decides. Puedes seleccionar varias.';
    title.append(label,help);
    const suggest=document.createElement('button');suggest.type='button';suggest.className='categorySuggestBtn';suggest.textContent='Sugerir';
    head.append(title,suggest);

    const grid=document.createElement('div');grid.className='categoryPickerGrid';
    const selected=new Set(normalizeCategories(initial).filter(x=>x!=='other'));
    const buttons=new Map();
    const syncAll=()=>buttons.forEach((btn,id)=>btn.classList.toggle('active',selected.has(id)));
    CATEGORY_DEFS.forEach(cat=>{
      const btn=document.createElement('button');btn.type='button';btn.className='categoryPickChip';btn.dataset.category=cat.id;btn.textContent=cat.label;
      btn.addEventListener('click',()=>{
        selected.has(cat.id)?selected.delete(cat.id):selected.add(cat.id);
        syncAll();
      });
      buttons.set(cat.id,btn);grid.append(btn);
    });
    suggest.addEventListener('click',()=>{
      selected.clear();
      suggestCategoriesFromCurrentPlay().filter(x=>x!=='other').forEach(id=>selected.add(id));
      syncAll();
      notify('CourtPlay sugirió categorías. Puedes cambiarlas antes de guardar.');
    });
    syncAll();
    wrap.append(head,grid);
    wrap.getValue=()=>selected.size?[...selected]:['other'];
    return wrap;
  }

  function openLibrarySaveChoices({onDone=null}={}){
    closeAny('courtplayLibrarySaveChoice');
    const wrap=document.createElement('div');wrap.id='courtplayLibrarySaveChoice';wrap.className='saveOverlay';
    const panel=document.createElement('div');panel.className='savePanel';
    const title=document.createElement('strong');title.textContent='Guardar en Mi Biblioteca';
    const desc=document.createElement('p');
    desc.textContent=data.libraryId?'Esta jugada ya existe. Tú eliges sus pestañas y cómo guardarla.':'Tú eliges en qué pestañas aparece. Puedes marcar varias o tocar Sugerir.';
    const picker=makeCategoryPicker(data.categories||inferCategoriesFromText(data.name||playNameEl.value||''));

    const cancel=document.createElement('button');cancel.type='button';cancel.className='saveCancel';cancel.textContent='Cancelar';
    cancel.addEventListener('click',()=>wrap.remove());
    wrap.addEventListener('click',e=>{if(e.target===wrap)wrap.remove();});

    panel.append(title,desc,picker);

    if(data.libraryId){
      const overwrite=document.createElement('button');overwrite.type='button';overwrite.className='saveChoice primary';
      overwrite.innerHTML='<strong>Guardar encima</strong><small>Actualiza esta misma jugada con las categorías seleccionadas.</small>';
      const saveAs=document.createElement('button');saveAs.type='button';saveAs.className='saveChoice';
      saveAs.innerHTML='<strong>Guardar como nueva</strong><small>Crea una copia independiente.</small>';
      overwrite.addEventListener('click',()=>{
        const id=saveCurrentToMyLibrary({asNew:false,categories:picker.getValue()});
        if(id){wrap.remove();if(onDone)onDone(id);}
      });
      saveAs.addEventListener('click',()=>{
        const id=saveCurrentToMyLibrary({asNew:true,categories:picker.getValue()});
        if(id){wrap.remove();if(onDone)onDone(id);}
      });
      panel.append(overwrite,saveAs,cancel);
    }else{
      const saveNew=document.createElement('button');saveNew.type='button';saveNew.className='saveChoice primary';
      saveNew.innerHTML='<strong>Guardar en Mi Biblioteca</strong><small>La jugada quedará clasificada en estas pestañas.</small>';
      saveNew.addEventListener('click',()=>{
        const id=saveCurrentToMyLibrary({asNew:true,categories:picker.getValue()});
        if(id){wrap.remove();if(onDone)onDone(id);}
      });
      panel.append(saveNew,cancel);
    }

    wrap.append(panel);document.body.append(wrap);
  }

  function openSaveMenu(){
    closeAny('courtplaySaveMenu');
    const wrap=document.createElement('div');wrap.id='courtplaySaveMenu';wrap.className='saveOverlay';
    const panel=document.createElement('div');panel.className='savePanel';
    const title=document.createElement('strong');title.textContent='Guardar jugada';
    const desc=document.createElement('p');desc.textContent='Elige dónde quieres guardar esta jugada.';
    const library=document.createElement('button');library.type='button';library.className='saveChoice primary';
    library.innerHTML=data.libraryId
      ?'<strong>Mi Biblioteca · sincroniza</strong><small>Actualiza esta jugada, conserva copia offline y la sincroniza entre tus dispositivos.</small>'
      :'<strong>Mi Biblioteca · sincroniza</strong><small>Guarda copia offline y la sincroniza entre iPad, teléfono y computadora.</small>';
    const systems=document.createElement('button');systems.type='button';systems.className='saveChoice';
    systems.innerHTML='<strong>📚 Sistemas</strong><small>Guarda esta jugada dentro de uno de tus folders sin llenar Mi Biblioteca general.</small>';
    const device=document.createElement('button');device.type='button';device.className='saveChoice';
    device.innerHTML='<strong>Solo este dispositivo</strong><small>No se sincroniza con tus otros dispositivos.</small>';
    const exportPlay=document.createElement('button');exportPlay.type='button';exportPlay.className='saveChoice';
    exportPlay.innerHTML='<strong>Exportar jugada (.json)</strong><small>Descarga los datos exactos de esta jugada para compartirlos, respaldarlos o diagnosticar errores.</small>';
    const cancel=document.createElement('button');cancel.type='button';cancel.className='saveCancel';cancel.textContent='Cancelar';

    device.addEventListener('click',()=>{wrap.remove();window.CourtPlaySaveToDevice?.();});
    systems.addEventListener('click',()=>{
      wrap.remove();
      openSystemFolderPicker({onSelect:folderId=>saveCurrentToSystemFolder(folderId,{asNew:false})});
    });
    library.addEventListener('click',()=>{
      wrap.remove();
      openLibrarySaveChoices();
    });
    exportPlay.addEventListener('click',async()=>{
      try{
        commit();
        const payload=clone(data);
        payload.exportedAt=new Date().toISOString();
        payload.courtPlayExportVersion=1;
        const text=JSON.stringify(payload,null,2);
        const blob=new Blob([text],{type:'application/json'});
        const clean=(payload.name||'CourtPlay').trim().replace(/[^a-zA-Z0-9_-]+/g,'_').replace(/^_+|_+$/g,'')||'CourtPlay';
        const filename=clean+'.courtplay.json';
        wrap.remove();
        if(typeof shareFileIfPossible==='function'&&await shareFileIfPossible(blob,filename,'CourtPlay — '+(payload.name||'Jugada'))){
          notify('Archivo de jugada listo para compartir.');
        }else if(typeof showReadyFile==='function'){
          showReadyFile(blob,filename,'Jugada CourtPlay');
        }else{
          const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
          notify('Archivo de jugada exportado.');
        }
      }catch(e){notify('No pude exportar la jugada.','error');}
    });
    cancel.addEventListener('click',()=>wrap.remove());
    wrap.addEventListener('click',e=>{if(e.target===wrap)wrap.remove();});
    panel.append(title,desc,library,systems,device,exportPlay,cancel);wrap.append(panel);document.body.append(wrap);
  }

  function ensurePanel(){
    let wrap=document.getElementById('courtplayLibraryPanel');
    if(wrap)return wrap;
    wrap=document.createElement('div');wrap.id='courtplayLibraryPanel';wrap.className='libraryOverlay';
    const panel=document.createElement('div');panel.className='libraryPanel';

    const head=document.createElement('div');head.className='libraryHead';
    const title=document.createElement('div');
    title.innerHTML='<strong>Biblioteca</strong><small>Mi Biblioteca + 📚 Sistemas + Para practicar + jugadas publicadas para ti.</small>';
    const close=document.createElement('button');close.type='button';close.textContent='×';close.className='libraryClose';
    close.addEventListener('click',()=>wrap.remove());
    head.append(title,close);

    const cloudAuth=document.createElement('div');cloudAuth.id='courtplayCloudAuth';cloudAuth.className='cloudAuthHost';

    const actions=document.createElement('div');actions.className='libraryTopActions';
    const saveNow=document.createElement('button');saveNow.type='button';saveNow.textContent='＋ Guardar jugada actual';
    saveNow.addEventListener('click',()=>openLibrarySaveChoices({onDone:()=>renderLibraryContents()}));
    const syncNow=document.createElement('button');syncNow.type='button';syncNow.id='courtplaySyncNowBtn';syncNow.textContent='☁ Sincronizar ahora';
    syncNow.addEventListener('click',async()=>{
      if(!window.CourtPlayCloud){notify('Cloud no está disponible ahora mismo.','error');return;}
      syncNow.disabled=true;syncNow.textContent='☁ Sincronizando…';
      try{
        await window.CourtPlayCloud.ensureReady();
        if(!window.CourtPlayCloud.isSignedIn()){
          notify('Inicia sesión en CourtPlay Cloud para sincronizar tus jugadas.','error');
        }else if(navigator.onLine===false){
          notify('Sin internet. Tus cambios quedan guardados y se sincronizarán cuando vuelva la conexión.');
        }else{
          const queued=await window.CourtPlayCloud.flushOutbox({reason:'manual'});
          if(queued?.error)throw queued.error;
          if(queued?.busy){
            notify('La sincronización ya está en curso. Comprueba el estado de Cloud nuevamente.');
            return;
          }
          if(queued?.pending>0||window.CourtPlayCloud.pendingCount()>0){
            notify('Todavía hay cambios pendientes. No se confirmó la sincronización.','error');
            return;
          }
          const merged=await window.CourtPlayCloud.syncLocalToCloud();
          const changed=(queued?.uploaded||0)+(queued?.pulled||0)+(merged?.uploaded||0)+(merged?.pulled||0);
          notify(changed?'Sincronización verificada con Cloud.':'Nube consultada correctamente; no hubo cambios nuevos.');
        }
      }catch(e){
        notify('Falló la sincronización: '+(window.CourtPlayCloud?.friendlyError?.(e)||'error desconocido')+'. Tus jugadas locales permanecen guardadas.','error');
      }finally{
        syncNow.disabled=false;syncNow.textContent='☁ Sincronizar ahora';
        renderLibraryContents();
      }
    });
    const ask=document.createElement('button');ask.type='button';ask.textContent='Cómo pedirme una jugada';
    ask.addEventListener('click',toggleAskHelp);
    actions.append(saveNow,syncNow,ask);

    const backup=document.createElement('div');backup.className='libraryBackupNote';
    backup.textContent='📱 Mi Biblioteca guarda copia offline. ☁ Con sesión iniciada, también se sincroniza entre tus dispositivos.';

    const help=document.createElement('div');help.id='courtplayAskHelp';help.className='libraryAskHelp';
    help.hidden=true;
    const h=document.createElement('strong');h.textContent='Pídemela en nuestro chat de CourtPlay';
    const p1=document.createElement('p');p1.textContent='Ejemplo: “Crea en CourtPlay un Spain PnR con opción al roll y al skip para triple.”';
    const p2=document.createElement('p');p2.textContent='También puedes decir: “Haz este patrón en CourtPlay, con 4 fases, explicación por fase y las opciones en colores diferentes.”';
    const p3=document.createElement('p');p3.textContent='Yo la construyo, la clasifico por patrón y la publico en Biblioteca CourtPlay. Luego la abres aquí y puedes editarla.';
    help.append(h,p1,p2,p3);

    const tabs=document.createElement('div');tabs.id='courtplayCategoryTabs';tabs.className='libraryCategoryTabs';tabs.setAttribute('role','tablist');
    const content=document.createElement('div');content.id='courtplayLibraryContents';
    panel.append(head,cloudAuth,actions,backup,help,tabs,content);wrap.append(panel);document.body.append(wrap);
    wrap.addEventListener('click',e=>{if(e.target===wrap)wrap.remove();});
    return wrap;
  }

  function toggleAskHelp(){
    const help=document.getElementById('courtplayAskHelp');
    if(help)help.hidden=!help.hidden;
  }

  function sectionTitle(text,subtext){
    const box=document.createElement('div');box.className='librarySectionTitle';
    const s=document.createElement('strong');s.textContent=text;box.append(s);
    if(subtext){const small=document.createElement('small');small.textContent=subtext;box.append(small);}
    return box;
  }

  function renderCategoryTabs(host){
    if(!host)return;
    host.innerHTML='';
    const defs=[{id:'all',label:'Todas'},{id:'systems',label:'📚 Sistemas'},{id:'practice',label:'📁 Para practicar'},...CATEGORY_DEFS];
    defs.forEach(cat=>{
      const b=document.createElement('button');b.type='button';b.className='libraryCategoryTab';b.dataset.category=cat.id;b.textContent=cat.label;
      b.setAttribute('role','tab');b.setAttribute('aria-selected',String(activeCategory===cat.id));
      b.classList.toggle('active',activeCategory===cat.id);
      b.addEventListener('click',()=>{
        activeCategory=cat.id;
        if(cat.id!=='systems')activeSystemFolderId=null;
        renderLibraryContents();
      });
      host.append(b);
    });
  }

  function appendCategoryBadges(info,item){
    const cats=categoriesFor(item).filter(x=>x!=='other').slice(0,4);
    if(!cats.length)return;
    const row=document.createElement('div');row.className='libraryCategoryBadges';
    cats.forEach(id=>{
      const badge=document.createElement('span');badge.textContent=categoryLabel(id);row.append(badge);
    });
    info.append(row);
  }

  function appendPracticeBadge(info,item){
    if(!isPracticeItem(item))return;
    const badge=document.createElement('div');
    badge.className='libraryPracticeBadge';
    badge.textContent='📁 Para practicar';
    info.append(badge);
  }

  function renderSystems(container){
    const folder=activeSystemFolderId&&systemFolderById(activeSystemFolderId);
    if(folder){
      const nav=document.createElement('div');nav.className='systemFolderNav';
      const back=document.createElement('button');back.type='button';back.textContent='← Sistemas';
      back.addEventListener('click',()=>{activeSystemFolderId=null;renderLibraryContents();});
      const heading=document.createElement('div');
      heading.innerHTML='<strong>📁 '+escapeHtml(folder.name)+'</strong><small>'+systemPlays(folder.id).length+' jugada'+(systemPlays(folder.id).length===1?'':'s')+' en este sistema</small>';
      nav.append(back,heading);container.append(nav);

      const tools=document.createElement('div');tools.className='systemFolderTools';
      const save=document.createElement('button');save.type='button';save.textContent='＋ Guardar jugada actual aquí';
      save.addEventListener('click',()=>{const id=saveCurrentToSystemFolder(folder.id,{asNew:false});if(id)renderLibraryContents();});
      const rename=document.createElement('button');rename.type='button';rename.textContent='Renombrar';
      rename.addEventListener('click',()=>{
        const name=prompt('Nuevo nombre del folder:',folder.name);
        if(name!==null)renameSystemFolder(folder.id,name);
      });
      const delFolder=document.createElement('button');delFolder.type='button';delFolder.className='danger';delFolder.textContent='Eliminar folder';
      delFolder.addEventListener('click',()=>deleteSystemFolder(folder.id));
      tools.append(save,rename,delFolder);container.append(tools);

      const plays=systemPlays(folder.id);
      if(!plays.length){
        const p=document.createElement('p');p.className='libraryMessage';p.textContent='Este folder está vacío. Abre o crea una jugada y toca “Guardar jugada actual aquí”.';container.append(p);return;
      }
      const list=document.createElement('div');list.className='libraryList';
      plays.forEach(item=>{
        const row=document.createElement('div');row.className='libraryRow systemPlayRow';
        const info=document.createElement('div');
        const strong=document.createElement('strong');strong.textContent=item.name||'Jugada';
        const small=document.createElement('small');
        small.textContent=(showInLibrary(item)?'📚 Sistema + Mi Biblioteca':'📚 Solo en este sistema')+(item.updatedAt?' · '+new Date(item.updatedAt).toLocaleString():'');
        info.append(strong,small);appendCategoryBadges(info,item);appendPracticeBadge(info,item);
        const actions=document.createElement('div');actions.className='libraryRowActions';
        const open=document.createElement('button');open.type='button';open.textContent='Abrir';open.addEventListener('click',()=>loadLocalPlay(item.id));
        const visibility=document.createElement('button');visibility.type='button';visibility.className='systemVisibilityBtn';
        visibility.textContent=showInLibrary(item)?'✓ Biblioteca':'＋ Biblioteca';
        visibility.addEventListener('click',()=>setSystemPlayLibraryVisibility(item.id,!showInLibrary(item)));
        const del=document.createElement('button');del.type='button';del.className='danger';del.textContent='Eliminar';del.addEventListener('click',()=>deleteLocalPlay(item.id));
        actions.append(open,visibility,del);row.append(info,actions);list.append(row);
      });
      container.append(list);return;
    }

    container.append(sectionTitle('📚 Sistemas','Crea folders como Princeton, Flex o Euro Ball Screen y guarda dentro todas sus capas.'));
    const top=document.createElement('div');top.className='systemsTopActions';
    const create=document.createElement('button');create.type='button';create.textContent='＋ Nuevo folder';
    create.addEventListener('click',()=>openSystemFolderPicker({title:'Crear / escoger folder',onSelect:id=>{activeSystemFolderId=id;renderLibraryContents();}}));
    const saveCurrent=document.createElement('button');saveCurrent.type='button';saveCurrent.textContent='Guardar jugada actual en…';
    saveCurrent.addEventListener('click',()=>openSystemFolderPicker({onSelect:id=>{saveCurrentToSystemFolder(id,{asNew:false});activeSystemFolderId=id;renderLibraryContents();}}));
    top.append(create,saveCurrent);container.append(top);

    const folders=systemFolders();
    if(!folders.length){
      const p=document.createElement('p');p.className='libraryMessage';p.textContent='Todavía no tienes sistemas. Crea tu primer folder y luego ve guardando ahí las capas que le corresponden.';container.append(p);return;
    }
    const grid=document.createElement('div');grid.className='systemFolderGrid';
    folders.forEach(folder=>{
      const count=systemPlays(folder.id).length;
      const card=document.createElement('button');card.type='button';card.className='systemFolderCard';
      card.innerHTML='<span class="systemFolderIcon">📁</span><strong>'+escapeHtml(folder.name)+'</strong><small>'+count+' jugada'+(count===1?'':'s')+'</small>';
      card.addEventListener('click',()=>{activeSystemFolderId=folder.id;renderLibraryContents();});
      grid.append(card);
    });
    container.append(grid);
  }

  function localRows(container){
    const signedIn=!!window.CourtPlayCloud?.isSignedIn?.();
    container.append(sectionTitle(
      'Mi Biblioteca',
      signedIn
        ?'Una sola lista. Tus jugadas quedan disponibles offline en este dispositivo y se sincronizan con Cloud.'
        :'Tus jugadas quedan disponibles offline en este dispositivo. Inicia sesión para sincronizarlas entre dispositivos.'
    ));
    const items=readLocal().filter(matchesCategory);
    if(!items.length){
      const p=document.createElement('p');p.className='libraryMessage';
      p.textContent=activeCategory==='all'
        ?(signedIn?'Sincronizando Mi Biblioteca… si tienes jugadas en Cloud aparecerán aquí.':'Aún no has guardado jugadas en Mi Biblioteca.')
        :(activeCategory==='practice'
          ?'Tu carpeta Para practicar está vacía. En Mi Biblioteca toca “Practicar” en las jugadas que quieras trabajar.'
          :'No hay jugadas de '+categoryLabel(activeCategory)+' en Mi Biblioteca.');
      container.append(p);return;
    }
    items.forEach(item=>{
      const row=document.createElement('div');row.className='libraryRow';
      const info=document.createElement('div');
      const strong=document.createElement('strong');strong.textContent=item.name||'Jugada';
      const small=document.createElement('small');
      const updated=item.updatedAt?' · '+new Date(item.updatedAt).toLocaleString():'';
      small.textContent=(signedIn?'📱 Disponible offline · ☁ sincronización automática':'📱 Disponible offline')+updated;
      info.append(strong,small);
      appendCategoryBadges(info,item);
      appendPracticeBadge(info,item);
      const actions=document.createElement('div');actions.className='libraryRowActions';
      const open=document.createElement('button');open.type='button';open.textContent='Abrir';open.addEventListener('click',()=>loadLocalPlay(item.id));
      const practice=document.createElement('button');practice.type='button';practice.className='practiceFolderBtn';
      const inPractice=isPracticeItem(item);
      practice.textContent=inPractice?'✓ Practicar':'＋ Practicar';
      practice.setAttribute('aria-pressed',String(inPractice));
      practice.addEventListener('click',()=>setPracticeFolder(item.id,!inPractice));
      const del=document.createElement('button');del.type='button';del.className='danger';del.textContent='Eliminar';del.addEventListener('click',()=>deleteLocalPlay(item.id));
      actions.append(open,practice,del);row.append(info,actions);container.append(row);
    });
  }

  function loadCloudPlay(item){
    if(!item||!item.play)return false;
    try{
      const raw=clone(item.play);
      const loaded=typeof migrate==='function'?(migrate(raw)||raw):raw;
      data=loaded;data.version=2;data.libraryId=item.library_id||data.libraryId;
      CourtPlayEngine.reflow(data.frames,0);
      current=0;selectedLine=-1;selectedPlayer=null;
      playNameEl.value=data.name||item.name||'Jugada';
      const cached={
        id:data.libraryId,
        name:data.name||item.name||'Jugada',
        categories:normalizeCategories(data.categories||categoriesFor(item)),
        practiceFolder:data.practiceFolder===true,
        systemFolderId:data.systemFolderId||null,
        showInLibrary:data.showInLibrary===true||!data.systemFolderId,
        updatedAt:item.updated_at||data.savedAt||new Date().toISOString(),
        play:clone(data)
      };
      const locals=readLocal(),at=locals.findIndex(x=>x.id===cached.id);
      if(at>=0)locals.splice(at,1);
      locals.unshift(cached);writeLocal(locals);
      render();setStatus('Jugada abierta desde Mi Biblioteca Cloud y disponible como respaldo local.');
      closeAny('courtplayLibraryPanel');
      return true;
    }catch(e){
      notify('No pude abrir esa jugada de la nube.','error');return false;
    }
  }

  async function deleteCloudPlay(item){
    if(!item||!item.library_id)return;
    if(!confirm('¿Eliminar "'+(item.name||'esta jugada')+'" de Mi Biblioteca en todos tus dispositivos?'))return;
    try{
      const locals=readLocal().filter(x=>x.id!==item.library_id);writeLocal(locals);
      window.CourtPlayCloud.queueDelete(item.library_id);
      if(navigator.onLine===false){
        notify('Eliminación guardada. Se aplicará en la nube cuando vuelva el internet.');
      }else{
        const result=await window.CourtPlayCloud.flushOutbox({reason:'delete'});
        if(result&&result.error)notify('Eliminación pendiente. CourtPlay la reintentará automáticamente.','error');
        else notify('Jugada eliminada de Mi Biblioteca Cloud.');
      }
      renderLibraryContents();
    }catch(e){
      notify('Eliminación pendiente. CourtPlay la reintentará automáticamente.','error');
      renderLibraryContents();
    }
  }

  async function cloudRows(container){
    if(!window.CourtPlayCloud?.isSignedIn())return;
    container.append(sectionTitle('Mi Biblioteca Cloud','Sincronizada entre tus dispositivos.'));
    const loading=document.createElement('p');loading.className='libraryMessage';loading.textContent='Sincronizando jugadas…';container.append(loading);
    try{
      const allItems=await window.CourtPlayCloud.listPlays();
      const items=allItems.filter(item=>!isSystemFolderRecord(item)).filter(matchesCategory);
      loading.remove();
      if(!items.length){
        const p=document.createElement('p');p.className='libraryMessage';p.textContent=activeCategory==='all'?'Tu biblioteca cloud está vacía. Guarda una jugada y aparecerá aquí en todos tus dispositivos.':'No hay jugadas de '+categoryLabel(activeCategory)+' en Mi Biblioteca Cloud.';container.append(p);return;
      }
      items.forEach(item=>{
        const row=document.createElement('div');row.className='libraryRow';
        const info=document.createElement('div');
        const strong=document.createElement('strong');strong.textContent=item.name||'Jugada';
        const small=document.createElement('small');small.textContent=item.updated_at?'Sincronizada '+new Date(item.updated_at).toLocaleString():'Guardada en la nube';
        info.append(strong,small);
        appendCategoryBadges(info,item);
        const actions=document.createElement('div');actions.className='libraryRowActions';
        const open=document.createElement('button');open.type='button';open.textContent='Abrir';open.addEventListener('click',()=>loadCloudPlay(item));
        const del=document.createElement('button');del.type='button';del.className='danger';del.textContent='Eliminar';del.addEventListener('click',()=>deleteCloudPlay(item));
        actions.append(open,del);row.append(info,actions);container.append(row);
      });
    }catch(e){
      loading.textContent='No pude sincronizar Mi Biblioteca Cloud. Tus copias locales siguen disponibles.';
    }
  }

  async function deleteRemotePublishedPlay(item){
    if(!item||!item.slug)return;
    if(!confirm('¿Eliminar "'+(item.name||item.slug)+'" de Biblioteca CourtPlay?\n\nEsto no borra una copia que hayas guardado en Mi Biblioteca.'))return;
    try{
      if(window.CourtPlayCloud){
        const result=await window.CourtPlayCloud.hideRemotePlay(item.slug);
        if(result&&result.queued){
          notify('Jugada eliminada de este dispositivo. El cambio se sincronizará con tus otros dispositivos cuando CourtPlay Cloud esté conectado.');
        }else{
          notify('Jugada eliminada de Biblioteca CourtPlay en tus dispositivos.');
        }
      }else{
        const key='courtplay_hidden_remote_v1';
        let hidden=[];
        try{hidden=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(hidden))hidden=[];}catch(e){}
        if(!hidden.includes(item.slug))hidden.push(item.slug);
        localStorage.setItem(key,JSON.stringify(hidden));
        notify('Jugada eliminada de Biblioteca CourtPlay en este dispositivo.');
      }
      renderLibraryContents();
    }catch(e){
      notify('No pude eliminar esa jugada ahora mismo.','error');
    }
  }

  function publishedNameKey(value){
    return String(value||'').trim().toLowerCase().replace(/\s+/g,' ');
  }
  function savedPublishedIdentity(){
    const slugs=new Set(),names=new Set();
    readLocal().forEach(item=>{
      if(isSystemFolderRecord(item))return;
      const play=item&&item.play;
      const slug=play&&play.sourcePublishedSlug;
      if(slug)slugs.add(String(slug));
      const name=publishedNameKey((item&&item.name)||(play&&play.name));
      if(name)names.add(name);
    });
    return{slugs,names};
  }

  async function remoteRows(container){
    if(activeCategory==='practice'||activeCategory==='systems')return;
    container.append(sectionTitle('Publicadas para mí','Jugadas nuevas que yo publique para ti desde nuestro chat. Si las guardas en Mi Biblioteca, dejan de repetirse aquí.'));
    const loading=document.createElement('p');loading.className='libraryMessage';loading.textContent='Buscando jugadas publicadas…';container.append(loading);
    try{
      const payload=await fetchJsonWithTimeout(base+'index.json?ts='+Date.now(),7000);
      const plays=Array.isArray(payload)?payload:(payload.plays||[]);

      // Las jugadas publicadas NO deben depender de Supabase ni del login.
      // Primero usamos el estado local; si Cloud responde rápido, lo combinamos.
      let hidden=[];
      try{
        hidden=JSON.parse(localStorage.getItem('courtplay_hidden_remote_v1')||'[]');
        if(!Array.isArray(hidden))hidden=[];
      }catch(e){hidden=[];}

      if(window.CourtPlayCloud?.isSignedIn?.()){
        try{
          const cloudHidden=await withTimeout(window.CourtPlayCloud.listHiddenRemoteSlugs(),2500,hidden);
          if(Array.isArray(cloudHidden))hidden=[...new Set([...hidden,...cloudHidden])];
        }catch(e){}
      }

      const hiddenSet=new Set(hidden);
      const saved=savedPublishedIdentity();
      const visible=plays.filter(item=>{
        if(!item||!item.slug||hiddenSet.has(item.slug)||!matchesCategory(item))return false;
        if(saved.slugs.has(String(item.slug)))return false;
        const name=publishedNameKey(item.name||item.slug);
        return !name||!saved.names.has(name);
      });
      loading.remove();
      if(!visible.length){
        const p=document.createElement('p');p.className='libraryMessage';
        p.textContent=activeCategory==='all'
          ?(plays.length?'No tienes jugadas publicadas pendientes en Biblioteca CourtPlay.':'Todavía no te he publicado jugadas. Cuando me pidas una en el chat, aparecerá aquí.')
          :'No hay jugadas publicadas de '+categoryLabel(activeCategory)+' en esta sección.';
        container.append(p);return;
      }
      visible.forEach(item=>{
        const row=document.createElement('div');row.className='libraryRow';
        const info=document.createElement('div');
        const strong=document.createElement('strong');strong.textContent=item.name||item.slug;
        const small=document.createElement('small');small.textContent=item.description||'Creada para CourtPlay';
        info.append(strong,small);
        appendCategoryBadges(info,item);
        const actions=document.createElement('div');actions.className='libraryRowActions';
        const open=document.createElement('button');open.type='button';open.textContent='Abrir';
        open.addEventListener('click',()=>loadPlay(item.slug));
        const del=document.createElement('button');del.type='button';del.className='danger';del.textContent='Eliminar';
        del.addEventListener('click',()=>deleteRemotePublishedPlay(item));
        actions.append(open,del);row.append(info,actions);container.append(row);
      });
    }catch(e){
      loading.textContent='No pude consultar las jugadas publicadas ahora mismo. Verifica internet y vuelve a abrir Biblioteca.';
    }
  }

  function renderLibraryContents(){
    const wrap=ensurePanel(),content=wrap.querySelector('#courtplayLibraryContents'),auth=wrap.querySelector('#courtplayCloudAuth'),tabs=wrap.querySelector('#courtplayCategoryTabs');
    renderCategoryTabs(tabs);
    content.innerHTML='';

    // Cada fuente carga de forma independiente. Un CDN/Supabase lento no puede
    // bloquear "Biblioteca CourtPlay" ni las copias locales.
    const localHost=document.createElement('div');
    const remoteHost=document.createElement('div');
    content.append(localHost,remoteHost);

    if(activeCategory==='systems')renderSystems(localHost);
    else{
      localRows(localHost);
      remoteRows(remoteHost);
    }

    if(window.CourtPlayCloud){
      withTimeout(window.CourtPlayCloud.renderAuth(auth,()=>renderLibraryContents()),5000,null).catch(()=>{});
      if(window.CourtPlayCloud.isSignedIn?.()&&navigator.onLine!==false&&!libraryCloudSyncing){
        libraryCloudSyncing=true;
        withTimeout(window.CourtPlayCloud.syncLocalToCloud(),6500,null)
          .then(result=>{
            libraryCloudSyncing=false;
            if(result&&(result.uploaded||result.pulled)&&document.getElementById('courtplayLibraryPanel')){
              renderLibraryContents();
            }
          })
          .catch(e=>{
            libraryCloudSyncing=false;
            setStatus('CourtPlay Cloud no pudo actualizar la biblioteca: '+(window.CourtPlayCloud?.friendlyError?.(e)||'error de conexión')+'. Las copias locales están intactas.');
          });
      }
    }else{
      if(auth)auth.innerHTML='<div class="libraryMessage">Cloud no disponible; usando almacenamiento local.</div>';
    }
  }

  async function loadPlay(slug,{closePanel=true}={}){
    try{
      setStatus('Cargando jugada de CourtPlay…');
      const res=await fetch(base+encodeURIComponent(slug)+'.json?ts='+Date.now(),{cache:'no-store'});
      if(!res.ok)throw new Error('play not found');
      const raw=await res.json();
      const loaded=typeof migrate==='function'?(migrate(raw)||raw):raw;
      if(!loaded||!Array.isArray(loaded.frames)||!loaded.frames.length)throw new Error('invalid play');
      data=loaded;data.version=2;
      delete data.libraryId;
      data.sourcePublishedSlug=slug;
      data.sourcePublishedName=data.name||slug;
      CourtPlayEngine.reflow(data.frames,0);
      current=0;selectedLine=-1;selectedPlayer=null;
      playNameEl.value=data.name||slug;
      render();
      setStatus('Jugada cargada. Puedes editarla y guardarla en Mi Biblioteca.');
      if(closePanel)closeAny('courtplayLibraryPanel');
      return true;
    }catch(e){
      notify('No pude cargar esa jugada de CourtPlay.','error');return false;
    }
  }

  function openLibrary(){ensurePanel();renderLibraryContents();}

  document.addEventListener('courtplay:cloud-ready',()=>{if(document.getElementById('courtplayLibraryPanel'))renderLibraryContents();});
  document.addEventListener('courtplay:cloud-auth-changed',()=>{if(document.getElementById('courtplayLibraryPanel'))renderLibraryContents();});
  document.addEventListener('courtplay:cloud-queue-changed',()=>{if(document.getElementById('courtplayLibraryPanel'))renderLibraryContents();});
  document.addEventListener('courtplay:cloud-sync-end',e=>{
    if(document.getElementById('courtplayLibraryPanel'))renderLibraryContents();
    const d=e.detail||{};
    if(!d.error&&d.pending===0&&(d.uploaded||d.deleted||d.pulled)){
      setStatus('Mi Biblioteca Cloud está sincronizada.');
    }
  });

  button?.addEventListener('click',openLibrary);
  const slug=new URLSearchParams(location.search).get('play');
  if(slug)loadPlay(slug,{closePanel:false});
  window.CourtPlayLibrary={loadPlay,openLibrary,openSaveMenu,openLibrarySaveChoices,saveCurrentToMyLibrary,saveCurrentToSystemFolder,createSystemFolder,loadLocalPlay,setPracticeFolder,categories:CATEGORY_DEFS,categoryLabel,suggestCategoriesFromCurrentPlay};
})();