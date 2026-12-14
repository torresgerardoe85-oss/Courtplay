/* CourtPlay v97 — importación revisable de archivos CourtPlay JSON.
   No convierte automáticamente imágenes, PDFs o videos en movimientos. */
(function(root){
  'use strict';
  const VALID_TYPES=new Set(['move','dribble','pass','screen','handoff','shot']);
  const BACKUP_KEY='courtplay_before_import_v1';
  const MAX_BYTES=6*1024*1024;
  const copy=v=>JSON.parse(JSON.stringify(v));
  const isPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
  function check(raw){
    const warnings=[],errors=[];
    const play=raw&&raw.play&&Array.isArray(raw.play.frames)?raw.play:raw;
    if(!play||typeof play!=='object'||!Array.isArray(play.frames)){
      return{ok:false,errors:['Archivo incompatible. Se necesita JSON de CourtPlay con una lista frames.'],warnings,data:null,phaseCount:0,actionCount:0};
    }
    if(!play.frames.length||play.frames.length>200)errors.push('La jugada debe contener de 1 a 200 fases.');
    let actionCount=0;
    play.frames.slice(0,200).forEach((f,fi)=>{
      const label='Fase '+(fi+1);
      if(!f||typeof f!=='object'){errors.push(label+': datos inválidos.');return;}
      if(!Array.isArray(f.players)||!f.players.length||f.players.length>40){
        errors.push(label+': se necesitan entre 1 y 40 jugadores.');return;
      }
      const keys=new Set();
      f.players.forEach((p,pi)=>{
        if(!p||typeof p.key!=='string'||!p.key.trim()||keys.has(p.key)){
          errors.push(label+': jugador '+(pi+1)+' sin clave única.');return;
        }
        keys.add(p.key);
        if(!isPoint(p))errors.push(label+': coordenadas inválidas de '+p.key+'.');
        else if(p.x< -100||p.x>1100||p.y< -100||p.y>960)
          warnings.push(label+': '+p.key+' está fuera de la zona habitual de la cancha.');
      });
      if(!Array.isArray(f.lines)||f.lines.length>500){
        errors.push(label+': secuencia de acciones inválida o excesiva.');return;
      }
      const owner=f.ball&&f.ball.owner;
      if(owner&&!keys.has(owner))errors.push(label+': el poseedor inicial del balón no existe.');
      if(!f.ball||(!f.ball.owner&&!isPoint(f.ball)))warnings.push(label+': revisar posesión inicial.');
      if(f.ball&&(!Number.isFinite(f.ball.x)||!Number.isFinite(f.ball.y)))warnings.push(label+': coordenadas del balón incompletas.');
      if(!Number.isFinite(Number(f.seconds))||Number(f.seconds)<.5||Number(f.seconds)>8){
        warnings.push(label+': duración no habitual; CourtPlay limita fases a 0.5–8 segundos al editarlas.');
      }
      let possession=owner||null;
      f.lines.forEach((a,ai)=>{
        actionCount++;
        const id=label+' · acción '+(ai+1);
        if(!a||!VALID_TYPES.has(a.type)){errors.push(id+': tipo de movimiento desconocido.');return;}
        if(!Array.isArray(a.points)||a.points.length<2||a.points.length>100||!a.points.every(isPoint)){
          errors.push(id+': ruta sin puntos válidos.');return;
        }
        if(a.sourceKey&&!keys.has(a.sourceKey))errors.push(id+': jugador de origen inexistente.');
        if(a.targetKey&&!keys.has(a.targetKey))errors.push(id+': receptor inexistente.');
        if(!a.sourceKey&&!a.sourceDetached)warnings.push(id+': falta identificar al jugador que actúa.');
        if((a.type==='pass'||a.type==='handoff')&&!a.targetKey)
          warnings.push(id+': pase/handoff sin receptor asignado.');
        if(a.type==='handoff'){
          if(!a.targetKey||!a.sourceKey||a.targetKey===a.sourceKey)warnings.push(id+': el handoff requiere dos jugadores distintos.');
          if(a.handoffReceiverSide&&a.handoffReceiverSide!=='over')warnings.push(id+': revisar el cruce OVER del receptor.');
        }
        if(a.type==='screen'&&!Number.isFinite(a.screenAngle))
          warnings.push(id+': revisar el ángulo de la pantalla antes de utilizarla.');
        if(!a.isOption&&a.sourceKey&&['pass','handoff','dribble','shot'].includes(a.type)){
          if(possession&&possession!==a.sourceKey)
            warnings.push(id+': '+a.sourceKey+' actúa con balón, pero el poseedor calculado es '+possession+'. Revisar timing/opciones.');
          if(a.type==='pass'||a.type==='handoff')possession=a.targetKey||null;
          else if(a.type==='dribble')possession=a.sourceKey;
          else if(a.type==='shot')possession=null;
        }
      });
    });
    if(actionCount>5000)errors.push('El archivo contiene demasiadas acciones.');
    // No «arreglar» automáticamente un screen, handoff ni una discontinuidad:
    // podría cambiar la decisión táctica. Avisar para revisión en cámara lenta.
    if(!errors.length&&root.CourtPlayEngine){
      for(let i=0;i<play.frames.length-1;i++){
        const a=play.frames[i],b=play.frames[i+1];
        if(!a||!b||!Array.isArray(a.players)||!Array.isArray(b.players)||!Array.isArray(a.lines))continue;
        try{
          const resolved=root.CourtPlayEngine.resolvePhase(copy(a),{mutateActions:false});
          const next=new Map(b.players.map(p=>[p.key,p]));
          const displaced=(resolved.players||[]).filter(p=>{
            const q=next.get(p.key);
            return q&&Number.isFinite(q.x)&&Number.isFinite(q.y)&&Math.hypot(q.x-p.x,q.y-p.y)>35;
          });
          if(displaced.length)warnings.push('Entre fases '+(i+1)+' y '+(i+2)+': saltan de posición '+displaced.map(p=>p.key).join(', ')+'. Revisar continuidad.');
          if(resolved.ball&&b.ball&&resolved.ball.owner!==b.ball.owner)
            warnings.push('Entre fases '+(i+1)+' y '+(i+2)+': cambia el dueño del balón sin una transferencia visible.');
        }catch(e){warnings.push('Fase '+(i+1)+': no se pudo verificar continuidad automáticamente.');}
      }
    }
    return{ok:errors.length===0,errors,warnings:[...new Set(warnings)].slice(0,65),data:errors.length?null:copy(play),phaseCount:play.frames.length,actionCount};
  }
  function status(text,type){
    if(typeof root.showToast==='function')root.showToast(text,type||'ok',5000);
    else if(typeof setStatus==='function')setStatus(text);
  }
  function apply(play){
    if(typeof data==='undefined'||typeof migrate!=='function'||!root.CourtPlayEngine)
      throw new Error('El editor de CourtPlay no está listo.');
    commit();
    try{localStorage.setItem(BACKUP_KEY,JSON.stringify(data));}
    catch(e){throw new Error('No hay espacio para respaldar tu jugada actual. Guárdala antes de importar.');}
    const next=migrate(copy(play));
    if(!next||!next.frames||!next.frames.length)throw new Error('La jugada importada es inválida.');
    delete next.libraryId;
    delete next.systemFolderId;
    delete next.sourcePublishedSlug;
    delete next.sourcePublishedName;
    delete next.savedAt;
    next.name=typeof next.name==='string'&&next.name.trim()?next.name.trim():'Jugada importada';
    next.importedAt=new Date().toISOString();
    next.importQualityStatus='pending-slow-motion-review';
    if(typeof pausePlayback==='function')pausePlayback();
    data=next;
    CourtPlayEngine.reflow(data.frames,0);
    current=0;selectedLine=-1;selectedPlayer=null;selectedHandoffBranch=null;
    tool='select';drag=null;draft=null;pendingToken=null;assignBall=false;
    if(typeof playbackPlanCache!=='undefined')playbackPlanCache=null;
    if(typeof playbackPosition!=='undefined')playbackPosition=0;
    playNameEl.value=data.name;
    document.querySelectorAll('.tool,.tokenBtn').forEach(x=>x.classList.remove('active'));
    document.getElementById('selectBtn')?.classList.add('active');
    render();
    if(typeof updatePlaybackUI==='function')updatePlaybackUI(0,null,0);
    const speed=document.getElementById('playbackSpeed');if(speed){speed.value='0.5';speed.dispatchEvent(new Event('change',{bubbles:true}));}
    status('Jugada importada para revisión a 0.5×. Aún no está guardada ni aprobada.');
    return true;
  }
  function restore(){
    const backup=localStorage.getItem(BACKUP_KEY);
    if(!backup)throw new Error('No existe un respaldo de una importación anterior.');
    const found=check(JSON.parse(backup));
    if(!found.ok)throw new Error('El respaldo no pasa la revisión de estructura.');
    if(typeof pausePlayback==='function')pausePlayback();
    data=migrate(found.data);
    CourtPlayEngine.reflow(data.frames,0);
    current=0;selectedLine=-1;selectedPlayer=null;selectedHandoffBranch=null;
    tool='select';drag=null;draft=null;pendingToken=null;assignBall=false;
    if(typeof playbackPlanCache!=='undefined')playbackPlanCache=null;
    if(typeof playbackPosition!=='undefined')playbackPosition=0;
    playNameEl.value=data.name||'Jugada';
    render();
    localStorage.removeItem(BACKUP_KEY);
    status('Restaurada la jugada anterior. Puedes seguir editándola.');
  }
  function openModal(){
    document.getElementById('courtplayImportOverlay')?.remove();
    const overlay=document.createElement('div');overlay.id='courtplayImportOverlay';overlay.className='importOverlay';
    const panel=document.createElement('section');panel.className='importPanel';panel.setAttribute('role','dialog');
    panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label','Importar jugada CourtPlay');
    const heading=document.createElement('h2');heading.textContent='Importar jugada a CourtPlay';
    const intro=document.createElement('p');intro.textContent='Importa un .courtplay.json o JSON compatible y revisa su lógica antes de guardarlo. No reemplaza tu Biblioteca.';
    const picker=document.createElement('input');picker.type='file';picker.accept='.json,.courtplay.json,application/json';picker.className='importFile';
    const paste=document.createElement('textarea');paste.className='importPaste';paste.placeholder='O pega aquí el JSON de una jugada CourtPlay…';paste.setAttribute('aria-label','JSON de la jugada');
    const analyze=document.createElement('button');analyze.type='button';analyze.textContent='1. Analizar jugada';analyze.className='importPrimary';
    const report=document.createElement('div');report.className='importReport';report.setAttribute('role','status');
    const footer=document.createElement('div');footer.className='importFooter';
    const importBtn=document.createElement('button');importBtn.type='button';importBtn.className='importPrimary';importBtn.textContent='2. Importar para revisar';importBtn.disabled=true;
    const restoreBtn=document.createElement('button');restoreBtn.type='button';restoreBtn.textContent='Restaurar jugada anterior';
    const closeBtn=document.createElement('button');closeBtn.type='button';closeBtn.textContent='Cerrar';
    const note=document.createElement('p');note.className='importNote';
    note.textContent='Importar no significa validar. Revisa la posesión, el orden SET → USE → ROLL/POP, los cruces OVER/UNDER y la continuidad completa a 1×, 0.75× y 0.5×. Imágenes, PDF y video de iCoachBasketball necesitan reconstrucción táctica previa.';
    let candidate=null;
    analyze.addEventListener('click',async()=>{
      importBtn.disabled=true;candidate=null;report.textContent='Analizando…';
      try{
        let input=paste.value.trim();
        if(!input){
          const file=picker.files&&picker.files[0];
          if(!file)throw new Error('Selecciona un JSON o pega su contenido.');
          if(file.size>MAX_BYTES)throw new Error('El archivo supera el máximo de 6 MB.');
          input=await file.text();
        }
        if(input.length>MAX_BYTES)throw new Error('El JSON supera el máximo de 6 MB.');
        const found=check(JSON.parse(input));
        const lines=[
          found.ok?'ESTRUCTURA COMPATIBLE — revisión táctica pendiente':'IMPORTACIÓN BLOQUEADA',
          String(found.phaseCount)+' fases · '+String(found.actionCount)+' acciones',
          ...found.errors.map(x=>'⛔ '+x),
          ...found.warnings.map(x=>'⚠ '+x),
          'Verificación visual obligatoria a 1×, 0.75× y 0.5× antes de considerarla lista.'
        ];
        report.textContent=lines.join('\n');
        if(found.ok){candidate=found.data;importBtn.disabled=false;}
      }catch(e){report.textContent='⛔ '+(e.message||'Archivo no válido.');}
    });
    importBtn.addEventListener('click',()=>{
      if(!candidate)return;
      try{apply(candidate);overlay.remove();}
      catch(e){report.textContent='⛔ '+e.message;}
    });
    restoreBtn.addEventListener('click',()=>{
      try{restore();overlay.remove();}
      catch(e){report.textContent='⛔ '+e.message;}
    });
    closeBtn.addEventListener('click',()=>overlay.remove());
    overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove();});
    footer.append(importBtn,restoreBtn,closeBtn);
    panel.append(heading,intro,picker,paste,analyze,report,note,footer);
    overlay.appendChild(panel);document.body.appendChild(overlay);picker.focus();
  }
  root.CourtPlayImport={check,openModal,apply,restore};
  if(typeof document!=='undefined')document.getElementById('importPlayBtn')?.addEventListener('click',openModal);
})(typeof window!=='undefined'?window:globalThis);
