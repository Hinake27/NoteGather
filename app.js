'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const ui = Object.fromEntries(['audioFile','dropZone','dropTitle','dropDetail','selectedFile','fileName','fileSize','changeFile','originalPlayer','originalAudio','convertForm','settings','engine','engineHint','engineSettingHint','bpm','profile','profileLabel','profileHint','difficultyLabel','level','style','length','transposition','skipIntro','mabiTarget','mabiSettings','mabiTracks','mabiInstrument','mabiRangeFields','mabiLow','mabiHigh','mabiRangePolicy','downloadMml','convertButton','convertLabel','inputError','resultSubtitle','statusBadge','progressPanel','progressSpinner','stageText','progressValue','progressBar','progressFill','progressHint','resultError','resultToolbar','resultTitle','resultMeta','downloadXml','downloadMidi','playbackPanel','playButton','playLabel','stopButton','playbackTime','handSelect','volume','playbackFill','playbackStatus','emptyState','scoreLoading','scoreLoadingText','scoreNotice','score'].map(id => [id,$(id)]));
  const MAX_BYTES = 40 * 1024 * 1024;
  const state = {file:null,busy:false,jobId:null,pollTimer:null,pollErrors:0,originalUrl:null,result:null,eventPromise:null,events:null,osmd:null,renderToken:0};
  const transport = {context:null,master:null,buffers:new Map(),active:new Set(),playing:false,loading:false,token:0,interval:null,frame:null,origin:0,duration:0,index:0,notes:[]};
  const sampleNames = [...Array.from({length:8},(_,i)=>`A${i}`),...Array.from({length:8},(_,i)=>`C${i+1}`),...Array.from({length:7},(_,i)=>`D#${i+1}`),...Array.from({length:7},(_,i)=>`F#${i+1}`)];
  const samplePitches = sampleNames.map(name => {const match=name.match(/^([A-G])(#?)(\d)$/);const pitch={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[match[1]]+(match[2]?1:0);return {name,midi:(Number(match[3])+1)*12+pitch};});

  function showError(element,message){element.textContent=message;element.hidden=!message;}
  function formatTime(seconds){seconds=Math.max(0,Number(seconds)||0);return `${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;}
  function bytesLabel(bytes){return bytes>=1024*1024?`${(bytes/(1024*1024)).toFixed(1)} MiB`:`${Math.max(1,Math.round(bytes/1024))} KiB`;}
  const isLocal=['127.0.0.1','localhost'].includes(location.hostname);
  let endpoint=(isLocal?location.origin:String(window.NOTEGATHER_API||'')).replace(/\/$/,'');
  function localUrl(value){
    if(!endpoint || (!isLocal && !/^https:\/\/[^/]+$/.test(endpoint)))throw Error('尚未設定轉譜服務');
    const url=new URL(value,endpoint);
    if(url.origin!==endpoint||!url.pathname.startsWith('/api/'))throw Error('轉譜服務網址無效');
    return url.href;
  }
  // A Quick Tunnel receives a new address on each launch. Read the published
  // setting as data, including on tabs opened before the latest Pages deploy.
  let probing=null;
  async function refreshEndpoint(){
    if(isLocal||location.protocol!=='https:')return;
    const url=new URL('./config.js',location.href);
    url.searchParams.set('check',String(Date.now()));
    const res=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000)});
    if(!res.ok)throw Error('設定讀取失敗');
    const match=(await res.text()).match(/^\s*window\.NOTEGATHER_API\s*=\s*["'](https:\/\/[a-zA-Z0-9.-]+(?::\d+)?|)["']\s*;?\s*$/m);
    if(!match)throw Error('無法讀取服務網址');
    endpoint=match[1];
  }
  async function checkService(){
    const label=$('connection');
    try{
      await refreshEndpoint();
      const res=await fetch(localUrl('/api/health'),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6500)});
      if(!res.ok||!(await res.json()).ok)throw Error();
      label.textContent='服務在線';
      delete label.dataset.offline;return true;
    }catch{
      label.textContent=endpoint?'服務離線 · 自動重試':'等待連線 · 自動重試';
      label.dataset.offline='yes';return false;
    }
  }
  function probe(){
    if(!probing)probing=checkService().finally(()=>{probing=null;});
    return probing;
  }
  function checkVisible(){if(!document.hidden&&!state.busy)probe();}
  probe();
  setInterval(checkVisible,30000);
  document.addEventListener('visibilitychange',checkVisible);
  window.addEventListener('online',checkVisible);

  function setBadge(text,kind=''){ui.statusBadge.textContent=text;ui.statusBadge.className=`status-badge ${kind}`;}
  function setBusy(busy){state.busy=busy;ui.settings.disabled=busy;ui.audioFile.disabled=busy;ui.changeFile.disabled=busy;ui.convertButton.disabled=busy||!state.file;ui.convertButton.classList.toggle('is-busy',busy);ui.convertLabel.textContent=busy?'正在轉譜':'開始轉譜';ui.dropZone.setAttribute('aria-disabled',String(busy));}
  function updateProgress(stage,progress,hint){const number=Number(progress);const percent=Number.isFinite(number)?Math.max(0,Math.min(100,number)):0;ui.progressPanel.hidden=false;ui.stageText.textContent=stage||'正在轉譜';ui.progressValue.textContent=`${Math.round(percent)}%`;ui.progressFill.style.width=`${percent}%`;ui.progressBar.setAttribute('aria-valuenow',String(Math.round(percent)));ui.progressHint.textContent=hint||'正在處理音樂，請保持這個頁面開啟。';}

  function chooseFile(file){
    if(state.busy||!file)return;
    if(file.size===0){showError(ui.inputError,'這個檔案是空的，請重新選擇。');return;}
    if(file.size>MAX_BYTES){showError(ui.inputError,'檔案超過 40 MiB，請先裁切音樂或選擇較小的檔案。');return;}
    if(!/^audio\//.test(file.type)&&! /\.(wav|mp3|flac|m4a|aac|ogg|opus|aif|aiff|wma|mp4|webm)$/i.test(file.name)){showError(ui.inputError,'請選擇 MP3、WAV、M4A 等音樂檔案。');return;}
    showError(ui.inputError,'');state.file=file;
    if(state.originalUrl)URL.revokeObjectURL(state.originalUrl);
    state.originalUrl=URL.createObjectURL(file);ui.originalAudio.src=state.originalUrl;
    ui.dropZone.hidden=true;ui.selectedFile.hidden=false;ui.originalPlayer.hidden=false;ui.fileName.textContent=file.name;ui.fileName.title=file.name;ui.fileSize.textContent=bytesLabel(file.size);ui.dropTitle.textContent='已選擇音樂檔';ui.dropDetail.textContent='點此更換，或拖曳另一個檔案';ui.convertButton.disabled=false;
  }

  ui.dropZone.addEventListener('click',()=>{if(!state.busy)ui.audioFile.click();});
  ui.dropZone.addEventListener('keydown',event=>{if((event.key==='Enter'||event.key===' ')&&!state.busy){event.preventDefault();ui.audioFile.click();}});
  ui.changeFile.addEventListener('click',()=>ui.audioFile.click());
  ui.audioFile.addEventListener('change',()=>{chooseFile(ui.audioFile.files[0]);ui.audioFile.value='';});
  for(const type of ['dragenter','dragover'])ui.dropZone.addEventListener(type,event=>{event.preventDefault();if(!state.busy)ui.dropZone.classList.add('dragging');});
  for(const type of ['dragleave','drop'])document.querySelector('.input-panel').addEventListener(type,event=>{event.preventDefault();ui.dropZone.classList.remove('dragging');});
  document.querySelector('.input-panel').addEventListener('drop',event=>{if(state.busy)return;const files=event.dataTransfer?.files;if(files?.length>1){showError(ui.inputError,'一次請選擇一個音樂檔。');return;}chooseFile(files?.[0]);});
  // Prevent a missed drop from navigating away from the local workspace.
  window.addEventListener('dragover',event=>event.preventDefault());
  window.addEventListener('drop',event=>event.preventDefault());

  function upload(form){return new Promise((resolve,reject)=>{
    const request=new XMLHttpRequest();request.open('POST',localUrl('/api/jobs'));request.setRequestHeader('X-NoteGather','1');request.timeout=120000;
    request.upload.onprogress=event=>{if(event.lengthComputable)updateProgress('正在傳入音樂檔',event.loaded/event.total*100,'這是音樂檔的傳入進度，完成後開始分析。');};
    request.onerror=()=>reject(new Error('無法連上轉譜服務，請稍後再試。'));
    request.ontimeout=()=>reject(new Error('傳入音樂檔逾時，請確認轉譜服務或換一個較小的檔案。'));
    request.onload=()=>{let data;try{data=JSON.parse(request.responseText);}catch{reject(new Error('轉譜服務回傳了無法讀取的回應。'));return;}if(request.status<200||request.status>=300){reject(new Error(data.error||data.message||`建立工作失敗（${request.status}）`));return;}if(!data.jobId){reject(new Error('轉譜服務沒有回傳工作編號。'));return;}resolve(data);};
    request.send(form);
  });}

  ui.convertForm.addEventListener('submit',async event=>{
    event.preventDefault();if(state.busy||!state.file)return;
    stopPlayback();resetSheet();if(matchMedia('(max-width:900px)').matches)document.querySelector('.result-panel').scrollIntoView({block:'start'});ui.originalAudio.pause();clearTimeout(state.pollTimer);state.renderToken++;state.result=null;syncMabiControls();state.events=null;state.eventPromise=null;state.jobId=null;state.pollErrors=0;
    ui.resultToolbar.hidden=true;ui.playbackPanel.hidden=true;ui.score.hidden=true;ui.score.textContent='';ui.scoreNotice.hidden=true;ui.scoreLoading.hidden=true;ui.emptyState.hidden=false;
    ui.progressSpinner.hidden=false;showError(ui.inputError,'');showError(ui.resultError,'');setBusy(true);setBadge('轉換中','running');ui.resultSubtitle.textContent='音樂分析與樂譜生成中';updateProgress('檢查轉譜服務',0);
    const form=new FormData();form.append('audio',state.file);for(const name of ['engine','source','profile','level','style','length','transposition','skipIntro','bpm'])form.append(name,$(name).value);
    try{if(!await probe())throw Error(endpoint?'轉譜服務目前離線，請稍後再試。':'網站管理員尚未設定服務網址。');const data=await upload(form);state.jobId=String(data.jobId);updateProgress('工作已建立，等待轉譜',0);pollJob();}catch(error){failJob(error.message||'無法開始轉譜。');}
  });

  async function pollJob(){
    const id=state.jobId;if(!id)return;
    try{
      const response=await fetch(localUrl(`/api/jobs/${encodeURIComponent(id)}`),{cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(!response.ok){if(response.status===404){failJob('這個轉譜工作已不存在，請重新開始。');return;}throw new Error('JOB_STATUS_FAILED');}
      const job=await response.json();if(id!==state.jobId)return;state.pollErrors=0;
      if(job.status==='error'){failJob(job.error||'轉譜未完成，請換一個音樂檔或調整設定後再試。');return;}
      if(job.status==='complete'){await completeJob(job.result);return;}
      if(!['queued','running'].includes(job.status)){failJob('轉譜服務回傳了未知的工作狀態。');return;}
      updateProgress(job.stage||(job.status==='queued'?'等待模型處理':'正在轉譜'),job.progress);
      state.pollTimer=setTimeout(pollJob,1000);
    }catch(error){
      if(id!==state.jobId)return;state.pollErrors++;
      if(state.pollErrors>=12){failJob('轉譜服務暫時無法連線。');return;}if(state.pollErrors>=3){ui.stageText.textContent='暫時無法讀取進度';ui.progressHint.textContent='正在重新連接轉譜服務，請稍候，不需要重複送出。';}
      state.pollTimer=setTimeout(pollJob,Math.min(5000,1000+state.pollErrors*500));
    }
  }

  function failJob(message){clearTimeout(state.pollTimer);state.jobId=null;setBusy(false);setBadge('轉換未完成','error');ui.progressSpinner.hidden=true;ui.stageText.textContent='轉譜未完成';ui.progressHint.textContent='你可以調整設定後重新開始。';ui.resultSubtitle.textContent='調整設定或更換音樂檔後再試';showError(ui.resultError,String(message));}

  async function completeJob(result){
    clearTimeout(state.pollTimer);setBusy(false);ui.progressSpinner.hidden=true;
    if(!result?.xmlUrl||!result?.midiUrl||!result?.eventsUrl){failJob('轉譜結果缺少樂譜或 MIDI 檔案。');return;}
    if(!result.demo)try{result={...result,practiceUrl:result.practiceUrl?localUrl(result.practiceUrl):null,xmlUrl:localUrl(result.xmlUrl),midiUrl:localUrl(result.midiUrl),eventsUrl:localUrl(result.eventsUrl)};}catch(error){failJob(error.message);return;}
    state.result=result;setBadge(result.demo?'範例樂譜':'已完成','complete');ui.progressPanel.hidden=true;ui.resultSubtitle.textContent=result.demo?'試聽《晨光小品》，或匯入自己的音樂。':'可修改譜名，再下載整份樂譜。';ui.resultTitle.textContent=result.title||state.file?.name||'轉譜樂譜';ui.resultTitle.title=ui.resultTitle.textContent;
    titleInput.value=ui.resultTitle.textContent;ui.downloadXml.href=result.xmlUrl;ui.downloadMidi.href=result.midiUrl;ui.resultToolbar.hidden=false;syncMabiControls();ui.playbackPanel.hidden=false;ui.playbackStatus.textContent='試聽完整鋼琴譜，遊戲聲部請在遊戲內確認。';ui.playButton.disabled=false;ui.playLabel.textContent='鋼琴試聽';ui.emptyState.hidden=true;
    updateResultMeta(result.notes,result.duration,result.bpm);if(result.chorus)ui.resultMeta.textContent+=` · 已自動挑選第 ${result.chorus.startBar} 小節起的副歌／高潮`;if(result.autoIntro)ui.resultMeta.textContent+=` · 已自動略過前奏 ${result.autoIntro.bars} 小節`;
    notation.querySelector('[value="practice"]').disabled=!result.practiceUrl;
    if(result.practiceUrl && result.recognition==='piano')notation.value='practice';
    else if(notation.value==='practice')notation.value='staff';
    renderScore(result.xmlUrl);
    getEvents().then(events=>{if(state.result!==result)return;transport.duration=events.duration;updateResultMeta(events.notes.length,events.duration,events.bpm);updateTransportUi(0,events.duration);}).catch(()=>{if(state.result===result)ui.playbackStatus.textContent='試聽資料暫時無法讀取，可點播放重試；樂譜與 MIDI 仍可下載。';});
  }

  function updateResultMeta(notes,duration,bpm){const parts=[];if(Number.isFinite(Number(notes))&&Number(notes)>0)parts.push(`${Number(notes).toLocaleString()} 個音符`);if(Number.isFinite(Number(duration))&&Number(duration)>0)parts.push(formatTime(duration));if(Number.isFinite(Number(bpm))&&Number(bpm)>0)parts.push(`${Number(bpm).toFixed(1)} BPM`);parts.push('鋼琴樂譜');ui.resultMeta.textContent=parts.join(' · ');}
  function populateMabiPitchOptions(select,selected){const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];select.replaceChildren();for(let midi=24;midi<=108;midi++){const option=document.createElement('option');option.value=String(midi);option.textContent=`${names[midi%12]}${Math.floor(midi/12)-1}`;select.append(option);}select.value=String(selected);}

  let mmlVersion=0,mmlLink='';
  const copyPanel=$('gameParts'), message=$('partMessage');
  function nameMml(){
    ui.downloadMml.download=(titleInput.value.trim()||'拾音譜')+'_'+ui.mabiTracks.value+'聲部.txt';
  }
  async function syncMabiControls(){
    const version=++mmlVersion;
    if(mmlLink)URL.revokeObjectURL(mmlLink);
    mmlLink='';ui.downloadMml.hidden=true;ui.downloadMml.removeAttribute('href');
    ui.downloadMml.textContent='下載 MML';
    const active=ui.mabiTarget.value==='mabinogi_mobile';
    ui.mabiSettings.hidden=!active;
    const custom=ui.mabiInstrument.value==='custom';
    ui.mabiRangeFields.hidden=!custom;ui.mabiRangePolicy.disabled=!!state.result?.demo;
    copyPanel.hidden=!active||!state.result;
    $('partButtons').replaceChildren();
    if(copyPanel.hidden)return;
    message.textContent='準備聲部中…';
    const tracks=ui.mabiTracks.value;
    const opts=new URLSearchParams({tracks,instrument:ui.mabiInstrument.value,low:ui.mabiLow.value,high:ui.mabiHigh.value,rangePolicy:ui.mabiRangePolicy.value});
    try{
      let text='';
      if(state.result.demo){
        if(custom)throw Error('範例提供魯特琴與曼陀林。轉譜後可使用自訂音域。');
        text=window.pianoDemo.parts[tracks].replace('魯特琴',ui.mabiInstrument.value==='mandolin'?'曼陀林':'魯特琴');
      }else{
        if(custom&&+ui.mabiLow.value>=+ui.mabiHigh.value)throw Error('最低音必須低於最高音。');
        const res=await fetch(state.result.eventsUrl.replace(/events\.json$/,'score.mml')+'?'+opts,{cache:'no-store'});
        if(!res.ok)throw Error('聲部讀取失敗，請確認服務在線且樂譜尚未過期。');
        text=await res.text();
      }
      if(version!==mmlVersion)return;
      const parts=text.match(/^MML@([^;\r\n]+);/m)?.[1].split(',');
      if(parts?.length!==Number(tracks))throw Error('無法讀取樂譜聲部');
      ui.downloadMml.href=mmlLink=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
      nameMml();ui.downloadMml.hidden=false;
      const warn=text.match(/提醒：\r?\n([\s\S]*?)\r?\n\r?\n/);
      message.classList.toggle('warn',!!warn);
      message.textContent=warn?warn[1].replace(/^- /gm,''):'點選聲部即可複製，依序貼入遊戲的旋律與和音欄位。';
      parts.forEach((body,i)=>{
        const limit=2400;
        const label=i?'和音 '+i:'旋律';
        const button=document.createElement('button');
        button.type='button';button.title='複製'+label;
        button.className=body.length>limit?'part over':'part';
        const count=document.createElement('small');
        count.textContent=body.length+' / '+limit;
        const action=document.createElement('span');action.textContent='複製';
        if(!body){button.disabled=true;action.textContent='留白';}button.append(label,count,action);
        button.onclick=async()=>{
          try{
            await navigator.clipboard.writeText(body);
            action.textContent='已複製';
            setTimeout(()=>action.textContent='複製',2000);
          }catch{
            $('copyText').value=body;$('manual').showModal();$('copyText').select();
          }
        };
        $('partButtons').append(button);
      });
    }catch(e){if(version===mmlVersion){message.classList.add('warn');message.textContent=e.message;}}
  }



  const pdfButton=$('downloadPdf'), titleInput=$('scoreTitle');
  const layout={backend:'svg',autoResize:false,newSystemFromXML:true,drawMeasureNumbersOnlyAtSystemStart:true,
    drawTitle:true,drawPartNames:false,drawPartAbbreviations:false,followCursor:false};
  let studyXml='';
  let xmlSource='',xmlLink='',timeline=null,resizeTimer;
  function resetSheet(){
    studyXml='';numeric=null;
    clearTimeout(resizeTimer);
    timeline=null;
    xmlSource='';
    pdfButton.disabled=true;
    titleInput.disabled=true;
    if(xmlLink)URL.revokeObjectURL(xmlLink);
    xmlLink='';
    state.osmd?.clear();
    state.osmd=null;
  }
  // OSMD needs explicit tuplet bounds to space both staves on the same beats.
  function markTriplets(root,el){
    function mark(note,type){
      let tags=note.querySelector('notations');
      if(!tags){tags=el('notations');note.append(tags);}
      const tag=el('tuplet');
      tag.setAttribute('type',type);
      tags.append(tag);
    }
    for(const measure of root.querySelectorAll('measure')){
      if(!measure.querySelector('time-modification')||measure.querySelector('tuplet'))continue;
      const voices=new Map();
      for(const note of measure.querySelectorAll('note')){
        if(note.querySelector('chord'))continue;
        const key=['staff','voice'].map(k=>note.querySelector(k)?.textContent).join('/');
        const mod=note.querySelector('time-modification');
        if(mod?.querySelector('actual-notes')?.textContent!=='3'||mod.querySelector('normal-notes')?.textContent!=='2'){
          voices.delete(key);
          continue;
        }
        const units=Number(note.querySelector('duration')?.textContent);
        const group=voices.get(key)||{first:note,total:0,unit:units};
        group.total+=units;
        group.unit=Math.min(group.unit,units);
        if(group.total===3*group.unit){
          mark(group.first,'start');
          mark(note,'stop');
          voices.delete(key);
        }else voices.set(key,group);
      }
    }
  }

  function namedXml(){
    const doc=new DOMParser().parseFromString(notation.value==='practice'?groupEnding(studyXml):xmlSource,'application/xml');
    if(doc.querySelector('parsererror'))throw Error('無法讀取譜面標題');
    const root=doc.documentElement;
    const el=name=>doc.createElementNS(root.namespaceURI,name);
    markTriplets(root,el);
    let work=root.querySelector('work');
    if(!work){work=el('work');root.prepend(work);}
    let title=work.querySelector('work-title');
    if(!title){title=el('work-title');work.append(title);}
    const name=titleInput.value.trim()||state.result.title||'樂譜';
    titleInput.value=name;
    for(const node of root.querySelectorAll('credit-words')){
      if(/^(normalized|alternative)$/i.test(node.textContent.trim())||node.textContent.trim()===title.textContent)node.textContent=name;
    }
    title.textContent=name;
    const movement=root.querySelector('movement-title');
    if(movement)movement.textContent=name;
    const xml='<?xml version="1.0" encoding="UTF-8"?>\n'+new XMLSerializer().serializeToString(root);
    if(xmlLink)URL.revokeObjectURL(xmlLink);
    xmlLink=URL.createObjectURL(new Blob([xml],{type:'application/vnd.recordare.musicxml+xml'}));
    ui.downloadXml.href=xmlLink;
    ui.downloadXml.download=name+(notation.value==='practice'?'_鋼琴演奏譜':'')+'.musicxml';
    nameMml();ui.downloadMidi.download=name+'.mid';
    ui.resultTitle.textContent=ui.resultTitle.title=name;
    return xml;
  }

  function engravePiano(sheet){
    // Limit line length without squeezing dense bars into a fixed width.
    const rules=sheet.EngravingRules;
    rules.RenderXMeasuresPerLineAkaSystem=4;
    rules.MeasureNumberLabelHeight=1.65;
    rules.MeasureNumberLabelXOffset=-2.4;
    rules.BetweenStaffDistance=Math.max(6,rules.BetweenStaffDistance||0);
  }
  function markHands(host){
    const ns='http://www.w3.org/2000/svg';
    for(const [i,page] of [...host.querySelectorAll('svg')].entries()){
      page.querySelectorAll('.piano-guide').forEach(n=>n.remove());
      function label(x,y,text,size){
        const el=document.createElementNS(ns,'text');
        for(const [k,v] of Object.entries({x,y,'class':'piano-guide','font-family':'Georgia, Times New Roman, serif','font-size':size,'text-anchor':'middle',fill:'#343434'}))el.setAttribute(k,v);
        el.textContent=text;page.append(el);
      }
      const lines=page.querySelectorAll('g.staffline');
      for(const [h,line] of [...lines].slice(0,2).entries()){
        const path=line.querySelector('.vf-measure > path');
        if(!path)continue;
        const p=path.getPointAtLength(0);
        if(p.x>=44)label((p.x-12)/2,p.y+25,h?'L.H.':'R.H.',13);
        if(!i&&!h&&p.y>175)label(page.viewBox.baseVal.width/2,122,'P I A N O   S O L O',13);
      }
    }
  }
  function groupEnding(xml){
    const bars=Array.from(xml.matchAll(/<measure\b[^>]*>[\s\S]*?<\/measure>/g));
    if(bars.length<5)return xml;
    let i=bars.length-1;
    function onlyTiedNotes(bar){
      const pitched=(bar.match(/<note\b[^>]*>[\s\S]*?<\/note>/g)||[]).filter(n=>n.includes('<pitch>'));
      return pitched.length && pitched.every(n=>n.includes('<tie type="stop"'));
    }
    while(i>bars.length-4 && onlyTiedNotes(bars[i][0]))i--;
    if(i>=bars.length-2 || bars[i][0].includes('<print'))return xml;
    const pos=xml.indexOf('>',bars[i].index)+1;
    let result=xml.slice(0,pos)+'<print new-system="yes"/>'+xml.slice(pos);
    // Balance the previous phrase if the break leaves a one-bar line.
    if(i%4===1 && i>=5 && !bars[i-3][0].includes('<print')){
      const before=xml.indexOf('>',bars[i-3].index)+1;
      result=result.slice(0,before)+'<print new-system="yes"/>'+result.slice(before);
    }
    return result;
  }

  function fitTitle(host){
    const page=host.querySelector('svg');
    if(!page)return;
    const width=page.viewBox.baseVal.width;
    for(const text of page.querySelectorAll('text')){
      if(text.textContent!==titleInput.value)continue;
      const length=text.getComputedTextLength();
      if(length>width*.9){
        const size=parseFloat(getComputedStyle(text).fontSize)*width*.9/length;
        text.setAttribute('font-size',size+'px');
        text.setAttribute('x',width/2);
        text.setAttribute('text-anchor','middle');
      }
    }
  }
  // One marker shares the engraved cursor's coordinate system and scrolls with it.
  const star=document.createElement('span');
  star.className='note-star';
  star.setAttribute('aria-hidden','true');
  star.innerHTML=`<svg width="42" height="30" viewBox="0 0 42 30" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <g stroke="#62432d" stroke-width="1.7">
      <path fill="#eda044" d="M21 3 Q22 3 25 10 L32 11 Q36 12 29 19 L29.7 25 Q30 29 21 24 L14 27 Q10 28 13 19 L8 13 Q7 10 17 10 Q19 3 21 3Z"/>
      <path fill="#ffdc68" d="M19.3 3.3 Q21 0 23 3.5 L25.3 8.4 L31.5 9.3 Q35 9.7 32.5 12.9 L28 17.2 L29 23 Q29.6 26 26.4 24.7 L21 22 L15.6 24.8 Q12 26.3 13 22.6 L14 17.1 L9.5 12.6 Q7 9.8 10.6 9.3 L16.7 8.3Z"/>
    </g>
    <path d="M18.5 9 L20.6 4.9 M13 11.8 L15.4 11.4" stroke="#fff9cc" stroke-width="2"/>
    <path d="M17.6 13.6v1.3 M24.4 13.6v1.3 M19.6 16.4 Q21 18.5 22.4 16.4" stroke="#583628" stroke-width="1.6"/>
    <path d="M15 16.1h1.5 M25.5 16.1H27" stroke="#f39471" stroke-width="2"/>
    <g class="glints" fill="#ffd47c" stroke="#865732" stroke-width="1">
      <path d="M5 2L6 5 9 6 6 7 5 10 4 7 1 6 4 5Z M37 15L38 18 41 19 38 20 37 23 36 20 33 19 36 18Z"/>
    </g>
  </svg>`;
  const glints=star.querySelector('.glints');
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let attackIndex=-1;
  function resetStar(){
    star.remove();
    attackIndex=-1;
  }
  function positionStar(mark,newRow){
    if(star.parentElement!==mark.parentElement)mark.after(star);
    star.style.left=mark.style.left;
    star.style.top=mark.style.top;
    star.style.width=mark.width+'px';
    if(newRow)star.getAnimations().forEach(a=>a.finish());
  }
  // Follow actual attacks in the selected hand. Chords bounce once, ties don't restart.
  function bounceStar(seconds){
    if(!star.isConnected)return;
    const notes=transport.notes;
    while(attackIndex+1<notes.length && notes[attackIndex+1].start<=seconds+.0001)attackIndex++;
    const start=notes[attackIndex]?.start;
    const duration=Math.min(.38,(notes[attackIndex+1]?.start??Infinity)-start);
    const phase=reduceMotion.matches||attackIndex<0?1:Math.min(1,Math.max(0,(seconds-start)/duration));
    const arc=4*phase*(1-phase);
    const lift=arc*Math.min(12,duration*46);
    const tilt=(attackIndex%2?1:-1)*arc*10;
    const squash=Math.max(0,1-phase*6);
    star.firstElementChild.style.transform='translateY('+(-lift)+'px) rotate('+tilt+'deg) scale('+(1+.1*squash)+','+(1-.14*squash)+')';
    glints.style.opacity=String(.18+.82*arc);
  }


  // OSMD timestamps count whole notes. Index visible entries once per layout.
  function indexCursor(){
    resetStar();fitTitle(ui.score);if(notation.value==='practice')markHands(ui.score);
    timeline=null;
    const c=state.osmd.cursor;
    if(!c)return;
    try{
      c.hide();c.reset();
      const beats=[];
      while(!c.Iterator.EndReached && beats.length<100000){
        const time=c.Iterator.CurrentSourceTimestamp?.RealValue;
        beats.push(Number.isFinite(time)?time*4:0);
        c.next();
      }
      c.reset();
      timeline={c,beats,index:0,row:null};
    }catch{c.hide();}
  }
  let numeric=null;
  const notation=$('notation');
  notation.onchange=()=>{stopPlayback();if(xmlSource)renderScore();};
  function makeNumbers(events,xml){
    const fifths=Number(xml.match(/<fifths>\s*(-?\d+)/)?.[1]||0);
    const key=((7*fifths)%12+12)%12;
    const names=fifths<0?'C D♭ D E♭ E F G♭ G A♭ A B♭ B':'C C♯ D D♯ E F F♯ G G♯ A A♯ B';
    const scale=(fifths<0?'1 ♭2 2 ♭3 3 4 ♭5 5 ♭6 6 ♭7 7':'1 ♯1 2 ♯2 3 4 ♯4 5 ♯5 6 ♯6 7').split(' ');
    const unit=60/events.bpm/12;
    const right=events.notes.filter(n=>String(n.staff??1)==='1');
    const attacks=new Map();
    for(const n of right.length?right:events.notes){
      const t=Math.round(n.start/unit);
      if(!attacks.has(t)||attacks.get(t).note<n.note)attacks.set(t,n);
    }
    const starts=[...attacks.keys()];
    const notes=starts.map((t,i)=>{
      const n=attacks.get(t);
      const end=Math.min(starts[i+1]??Infinity,Math.max(t+1,Math.round((n.start+n.duration)/unit)));
      return {...n,t,end,start:t*unit,duration:(end-t)*unit};
    });
    const meter=xml.includes('<beats>3</beats>')?3:4,barSteps=meter*12;
    const bars=[];
    let idx=0;
    for(let b=0;b<Math.ceil((notes.at(-1)?.end||1)/barSteps);b++){
      const beats=[];
      for(let t=b*barSteps;t<(b+1)*barSteps;t+=12){
        const spans=[];
        for(let p=t;p<t+12;){
          while(notes[idx]?.end<=p)idx++;
          const n=notes[idx], sounding=n?.t<=p;
          const end=Math.min(t+12,sounding?n.end:n?.t??Infinity);
          spans.push({p,end,n:sounding?n:null});
          p=end;
        }
        const triplet=spans.some(s=>(s.end-s.p)%3);
        const cells=[];
        for(const {p,end,n} of spans){
          const diff=n?n.note-60-key:0;
          for(let q=p;q<end;){
            const [len,lines,dot]=(triplet?[[8,0],[6,1,true],[4,1],[3,2,true],[2,2],[1,3]]:[[12,0],[9,1,true],[6,1],[3,2]]).find(([v])=>v<=end-q);
            const held=n&&q>n.t;
            const glyph=!n?'0':held&&len===12?'–':scale[(diff%12+12)%12];
            cells.push({q,glyph,lines,dot,oct:glyph==='–'?0:Math.floor(diff/12),tie:held&&len!==12});
            q+=len;
          }
        }
        beats.push({cells,triplet});
      }
      bars.push({beats,b,width:beats.reduce((s,v)=>s+Math.max(44,v.cells.length*32),0)});
    }
    return {meter,bars,notes,unit,key:names.split(' ')[key],bpm:events.bpm};
  }

  function drawNumbers(host,data,pdf=false){
    const width=pdf?960:Math.max(300,host.clientWidth-42,...data.bars.map(b=>b.width+28));
    const rows=[];
    let row=[],used=0;
    for(const bar of data.bars){
      if(row.length===4||used+bar.width>width-28){rows.push(row);row=[];used=0;}
      row.push(bar);used+=bar.width;
    }
    rows.push(row);
    host.replaceChildren();
    const wrap=document.createElement('div');
    wrap.className='number-sheet';wrap.style.width=width+'px';host.append(wrap);
    const marks=[];
    for(let page=0;page<rows.length;page+=12){
      const group=rows.slice(page,page+12),height=pdf?1358:110+group.length*102;
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('width',width);svg.setAttribute('height',height);
      svg.setAttribute('viewBox','0 0 '+width+' '+height);
      wrap.append(svg);
      let body='';
      function label(x,y,s,size=22,color='#413429'){
        body+='<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'">'+s+'</text>';
      }
      function line(x,y,w,h=0){
        body+='<path d="M'+x+' '+y+'l'+w+' '+h+'" stroke="#604c39" stroke-width="1.5"/>';
      }
      label(width/2,33,'',25);
      label(width/2,62,'1 = '+data.key+'　 '+data.meter+'/4　 ♩ = '+Math.round(data.bpm)+'　 主旋律',15,'#397764');
      group.forEach((bars,r)=>{
        const y=133+r*102;
        let x=14;
        const factor=Math.min(1.42,(width-28)/bars.reduce((s,b)=>s+b.width,0));
        line(x,y-18,0,28);
        for(const bar of bars){
          label(x+8,y-33,bar.b+1,11,'#937956');
          for(const beat of bar.beats){
            const w=Math.max(44,beat.cells.length*32)*factor,step=w/beat.cells.length;
            if(beat.triplet){
              label(x+w/2,y-38,3,12);
              line(x+6,y-42,w/2-13);line(x+w/2+7,y-42,w/2-13);
            }
            beat.cells.forEach((c,i)=>{
              const cx=x+(i+.5)*step;
              if(!pdf)marks.push({q:c.q,x:cx,y:y+page/12*1334,b:bar.b});
              label(cx,y,c.glyph.slice(-1));
              if(c.glyph.length>1)label(cx-10,y-10,c.glyph[0],14);
              if(c.dot)label(cx+10,y-3,'·',18);
              for(let k=0;k<c.lines;k++)line(cx-10,y+5+k*4,20);
              for(let k=0;k<Math.abs(c.oct);k++){
                const cy=c.oct>0?y-22-5*k:y+7+4*c.lines+5*k;
                body+='<circle cx="'+cx+'" cy="'+cy+'" r="1.7" fill="#413429"/>';
              }
              if(c.tie)body+='<path d="M'+(cx-14)+' '+(y-21)+'q6 -8 12 -5" fill="none" stroke="#413429"/>';
            });
            x+=w;
          }
          line(x,y-18,0,28);
        }
      });
      svg.innerHTML='<g text-anchor="middle" font-family="Arial, Microsoft JhengHei, sans-serif" font-weight="600">'+body+'</g>';
      const title=svg.querySelector('text');
      title.textContent=titleInput.value;
      if(title.getComputedTextLength()>width-24){title.setAttribute('textLength',width-24);title.setAttribute('lengthAdjust','spacingAndGlyphs');}
    }
    if(!pdf){
      const mark=document.createElement('span');mark.className='number-mark';mark.width=28;mark.hidden=true;wrap.append(mark);
      Object.assign(data,{marks,mark,index:-1});
    }
  }
  const bar=$('transportBar'), follow=$('autoFollow'), barFollow=$('barFollow');
  function revealMark(mark,newRow){
    if(!follow.checked||!mark||mark.hidden)return;
    const box=mark.getBoundingClientRect(),bounds=ui.score.getBoundingClientRect();
    if(newRow&&(box.top<52||box.bottom>innerHeight-bar.offsetHeight-28)){
      mark.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    }else if(box.right>bounds.right||box.left<bounds.left){
      ui.score.scrollLeft+=box.left-bounds.left-bounds.width*.3;
    }
  }
  function setFollow(on){
    follow.checked=barFollow.checked=on;
    if(on&&transport.playing)revealMark(numeric?.mark||timeline?.c.cursorElement,true);
  }
  for(const control of [follow,barFollow])control.onchange=()=>setFollow(control.checked);
  function releaseFollow(){
    if(follow.checked&&(transport.playing||transport.loading))setFollow(false);
  }
  for(const event of ['wheel','touchmove'])window.addEventListener(event,releaseFollow,{passive:true});
  function showTransport(original=false){
    bar.hidden=false;
    barFollow.parentElement.hidden=original;
    $('playingInfo').textContent=original?'原音試聽':'準備音色';
  }
  function stopAll(){
    ui.originalAudio.pause();
    if(ui.originalAudio.currentTime)ui.originalAudio.currentTime=0;
    stopPlayback();
  }
  $('quickStop').onclick=stopAll;
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!bar.hidden&&!document.querySelector('dialog[open]'))stopAll();
    if(['PageUp','PageDown','Home','End','ArrowUp','ArrowDown'].includes(e.key))releaseFollow();
  });
  function followNumbers(seconds){
    const d=numeric,mark=d.mark;
    const prev=d.marks[d.index];
    while(d.marks[d.index+1]?.q*d.unit<=seconds+.0001)d.index++;
    const m=d.marks[d.index];
    if(!m||prev===m)return;
    mark.hidden=false;mark.style.left=m.x-14+'px';mark.style.top=m.y-24+'px';
    positionStar(mark,m.y!==prev?.y);
    $('measureNow').textContent='第 '+(m.b+1)+' 小節';
    revealMark(mark,m.y!==prev?.y);
  }


  function followScore(seconds){
    if(numeric)return followNumbers(seconds);
    if(!timeline||!state.events)return;
    const {c,beats}=timeline;
    if(!beats.length)return;
    const beat=seconds*state.events.bpm/60;
    try{
      if(!c.Hidden && (timeline.index+1===beats.length||beats[timeline.index+1]>beat+.0001))return;
      while(timeline.index+1<beats.length && beats[timeline.index+1]<=beat+.0001){
        c.next();timeline.index++;
      }
      if(c.Hidden)c.show();
      const mark=c.cursorElement;
      const row=mark.offsetTop;
      positionStar(mark,row!==timeline.row);
      const newRow=row!==timeline.row;
      if(newRow){
        mark.getAnimations().forEach(animation=>animation.finish());
        timeline.row=row;
      }
      revealMark(mark,newRow);
      $('measureNow').textContent='第 '+(c.Iterator.CurrentMeasureIndex+1)+' 小節';
    }catch{resetStar();c.hide();timeline=null;$('measureNow').textContent='';}
  }
  function rewindCursor(){
    if(numeric){numeric.mark.hidden=true;numeric.index=-1;}
    resetStar();
    if(timeline){
      timeline.c.hide();timeline.c.reset();timeline.index=0;timeline.row=null;
    }
    $('measureNow').textContent='';
  }
  async function renderScore(url){
    const token=++state.renderToken;
    resetStar();timeline=null;pdfButton.disabled=true;
    ui.scoreLoading.hidden=false;ui.scoreLoadingText.textContent='正在排版樂譜…';
    ui.scoreNotice.hidden=true;ui.score.hidden=false;
    try{
      if(url){
        const response=await fetch(url);
        if(!response.ok)throw Error('樂譜檔案無法讀取。');
        const raw=await response.text();if(token!==state.renderToken)return;
        xmlSource=raw;studyXml="";titleInput.disabled=false;
      }
      if(notation.value==='practice'&&!studyXml){
        try{
          const res=await fetch(state.result.practiceUrl);
          if(!res.ok)throw Error();
          const data=await res.text();
          if(token!==state.renderToken)return;
          studyXml=data;
        }catch{
          if(token!==state.renderToken)return;
          notation.value='staff';
          showError(ui.scoreNotice,'演奏譜暫時無法載入，改為顯示完整五線譜。');
        }
      }
      const xml=namedXml();
      state.osmd?.clear();state.osmd=null;ui.score.replaceChildren();numeric=null;
      const numbers=notation.value==='number';
      ui.handSelect.hidden=numbers;
      pdfButton.textContent=numbers?'下載簡譜 PDF':'下載 PDF';
      if(!transport.playing)ui.playbackStatus.textContent=numbers?'試聽簡譜主旋律 · 0 休止，橫線延音，上下點表示八度。遊戲 MML 另含和音。':'試聽完整鋼琴譜，遊戲聲部請在遊戲內確認。';
      if(numbers){
        const events=await getEvents();
        if(token!==state.renderToken)return;
        const data=makeNumbers(events,xml);
        drawNumbers(ui.score,data);
        numeric=data;pdfButton.disabled=false;return;
      }
      const Constructor=window.opensheetmusicdisplay?.OpenSheetMusicDisplay;
      if(!Constructor)throw Error('無法載入預覽元件，仍可下載 MusicXML。');
      const sheet=new Constructor(ui.score,{...layout,cursorsOptions:[{type:0,color:'#00a675',alpha:.36,follow:false}]});
      await sheet.load(xml);if(token!==state.renderToken)return;
      if(notation.value==='practice')engravePiano(sheet);state.osmd=sheet;sheet.render();indexCursor();
      pdfButton.disabled=false;
    }catch(error){
      if(token!==state.renderToken)return;
      ui.score.hidden=true;showError(ui.scoreNotice,error.message||'樂譜預覽無法顯示。');
    }finally{if(token===state.renderToken)ui.scoreLoading.hidden=true;}
  }
  titleInput.addEventListener('change',()=>{if(xmlSource)renderScore();});
  titleInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();titleInput.blur();}});
  let lastWidth=0;
  new ResizeObserver(([entry])=>{
    const width=Math.round(entry.contentRect.width);
    if(width===lastWidth)return;
    lastWidth=width;clearTimeout(resizeTimer);
    if(width&&numeric)resizeTimer=setTimeout(()=>{if(numeric&&!ui.score.hidden)drawNumbers(ui.score,numeric);},200);
    if(width&&state.osmd)resizeTimer=setTimeout(()=>{
      if(!state.osmd||ui.score.hidden)return;
      state.osmd.render();indexCursor();
    },200);
  }).observe(ui.score);

  // Embed one rasterized sheet per A4 page. Track byte offsets, not JS string lengths.
  function pagePdf(images){
    const chunks=[],offsets=[0],encoder=new TextEncoder();
    let length=0;
    const put=data=>{
      const bytes=typeof data==='string'?encoder.encode(data):data;
      chunks.push(bytes);length+=bytes.length;
    };
    function object(id,dict,data){
      offsets[id]=length;
      put(id+' 0 obj\n<< '+dict+(data?' /Length '+data.length:'')+' >>\n');
      if(data){put('stream\n');put(data);put('\nendstream\n');}
      put('endobj\n');
    }
    put('%PDF-1.4\n');
    object(1,'/Type /Catalog /Pages 2 0 R');
    object(2,'/Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+']');
    images.forEach(({data,width,height,gray},i)=>{
      const id=3+3*i;
      object(id,'/Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Sheet '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R');
      object(id+1,'',encoder.encode('q 595 0 0 842 0 0 cm /Sheet Do Q'));
      object(id+2,'/Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /BitsPerComponent 8 /ColorSpace '+(gray?'/DeviceGray /Filter /FlateDecode':'/DeviceRGB /Filter /DCTDecode'),data);
    });
    const start=length;
    put('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for(const offset of offsets.slice(1))put(String(offset).padStart(10,'0')+' 00000 n \n');
    put('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
    return new Blob(chunks,{type:'application/pdf'});
  }
  async function pageImage(svg,number,total){
    const image=new Image();
    const src=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
    try{
      image.src=src;await image.decode();
      const canvas=document.createElement('canvas');
      const width=canvas.width=2068,height=canvas.height=2924;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,width,height);
      const scale=Math.min((width-100)/image.naturalWidth,(height-164)/image.naturalHeight);
      const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
      ctx.drawImage(image,(width-w)/2,50,w,h);
      ctx.fillStyle='#555';ctx.font='34px Georgia,serif';ctx.textAlign='center';
      ctx.fillText(number+' / '+total,width/2,height-55);
      // Lossless grayscale avoids JPEG halos on fine ledger lines and stems.
      if(!numeric && typeof CompressionStream==='function'){
        const pixels=ctx.getImageData(0,0,width,height).data;
        const mono=new Uint8Array(width*height);
        for(let i=0;i<mono.length;i++)mono[i]=pixels[4*i];
        canvas.width=0;
        const stream=new Blob([mono]).stream().pipeThrough(new CompressionStream('deflate'));
        return {data:new Uint8Array(await new Response(stream).arrayBuffer()),width,height,gray:true};
      }
      const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.98));
      canvas.width=0;
      return {data:new Uint8Array(await jpeg.arrayBuffer()),width,height};
    }finally{URL.revokeObjectURL(src);}
  }
  pdfButton.addEventListener('click',async()=>{
    if(!xmlSource||pdfButton.disabled)return;
    const token=state.renderToken,host=document.createElement('div');
    host.style.cssText='position:fixed;left:-12000px;top:0;width:1000px;pointer-events:none';
    document.body.append(host);
    pdfButton.disabled=true;pdfButton.textContent='排版中…';
    ui.scoreNotice.hidden=true;
    try{
      if(numeric)drawNumbers(host,numeric,true);
      else {
      const sheet=new window.opensheetmusicdisplay.OpenSheetMusicDisplay(host,{...layout,pageFormat:'A4_P',disableCursor:true});
      await sheet.load(namedXml());if(token!==state.renderToken)return;
      if(notation.value==='practice')engravePiano(sheet);
      sheet.render();fitTitle(host);if(notation.value==='practice')markHands(host);
      }
      const pages=host.querySelectorAll('svg'),images=[];
      if(!pages.length)throw Error('empty');
      for(const page of pages){
        if(token!==state.renderToken)return;
        pdfButton.textContent='製作 PDF '+(images.length+1)+' / '+pages.length;
        images.push(await pageImage(page,images.length+1,pages.length));
      }
      if(token!==state.renderToken)return;
      const a=document.createElement('a');
      a.href=URL.createObjectURL(pagePdf(images));a.download=titleInput.value+(numeric?'_簡譜':notation.value==='practice'?'_鋼琴演奏譜':'')+'.pdf';
      document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    }catch{
      if(token===state.renderToken)showError(ui.scoreNotice,'PDF 匯出失敗，請再試一次或先下載 MusicXML。');
    }finally{
      host.remove();if(token===state.renderToken){pdfButton.textContent=numeric?'下載簡譜 PDF':'下載 PDF';pdfButton.disabled=!state.osmd&&!numeric;}
    }
  });

  async function getEvents(){
    if(state.events)return state.events;if(state.eventPromise)return state.eventPromise;if(!state.result)throw new Error('尚無試聽結果');
    const result=state.result;
    const promise=(async()=>{
      const response=await fetch(result.eventsUrl,{cache:'no-store'});if(!response.ok)throw new Error('試聽資料無法讀取');const raw=await response.json();
      const bpm=Number(raw.bpm)>0?Number(raw.bpm):120;const ticks=Number(raw.ticksPerBeat)>0?Number(raw.ticksPerBeat):480;const factor=60/bpm/ticks;
      if(!Array.isArray(raw.notes))throw new Error('試聽資料格式無效');
      const notes=raw.notes.map(note=>({...note,note:Number(note.note),start:Number(note.start)*factor,duration:Number(note.duration)*factor,velocity:Number.isFinite(Number(note.velocity))?Math.max(0,Math.min(127,Number(note.velocity))):80})).filter(note=>Number.isFinite(note.note)&&note.note>=0&&note.note<=127&&Number.isFinite(note.start)&&note.start>=0&&Number.isFinite(note.duration)&&note.duration>0).sort((a,b)=>a.start-b.start);
      const duration=notes.reduce((max,note)=>Math.max(max,note.start+note.duration),0);const events={bpm,ticksPerBeat:ticks,notes,duration};if(state.result===result)state.events=events;return events;
    })();state.eventPromise=promise;
    try{return await promise;}finally{if(state.eventPromise===promise)state.eventPromise=null;}
  }

  function ensureContext(){
    if(!transport.context){const Constructor=window.AudioContext||window.webkitAudioContext;if(!Constructor)throw new Error('這個瀏覽器無法使用鋼琴試聽，請改用新版 Chrome 或 Edge。');transport.context=new Constructor();transport.master=transport.context.createGain();transport.master.gain.value=Number(ui.volume.value)/100*.75;transport.master.connect(transport.context.destination);}
    return transport.context;
  }
  function nearestSample(pitch){return samplePitches.reduce((best,item)=>Math.abs(item.midi-pitch)<Math.abs(best.midi-pitch)?item:best,samplePitches[0]);}
  async function loadSample(sample){
    if(transport.buffers.has(sample.name))return transport.buffers.get(sample.name);
    const promise=(async()=>{const response=await fetch(`./piano-samples/${encodeURIComponent(sample.name)}v10.mp3`);if(!response.ok)throw new Error('鋼琴音色檔案無法讀取');const buffer=await response.arrayBuffer();return ensureContext().decodeAudioData(buffer);})();transport.buffers.set(sample.name,promise);
    try{return await promise;}catch(error){transport.buffers.delete(sample.name);throw error;}
  }

  function updateTransportUi(elapsed,total){
    if(transport.playing&&$('playingInfo').textContent!==formatTime(elapsed))$('playingInfo').textContent=formatTime(elapsed);
    ui.playbackTime.textContent=`${formatTime(elapsed)} / ${formatTime(total)}`;ui.playbackFill.style.width=`${total?Math.min(100,elapsed/total*100):0}%`;}
  function stopPlayback({finished=false}={}){
    bar.hidden=ui.originalAudio.paused;transport.token++;transport.playing=false;transport.loading=false;clearInterval(transport.interval);cancelAnimationFrame(transport.frame);transport.interval=null;transport.frame=null;
    for(const node of transport.active){try{node.source.stop();}catch{}try{node.source.disconnect();node.gain.disconnect();}catch{}}transport.active.clear();
    rewindCursor();
    ui.playButton.disabled=false;ui.playLabel.textContent='鋼琴試聽';ui.stopButton.disabled=true;updateTransportUi(finished?transport.duration:0,transport.duration||state.events?.duration||0);
    if(state.result)ui.playbackStatus.textContent=finished?'試聽完畢。':numeric?'試聽簡譜主旋律，遊戲 MML 另含和音。':'試聽完整鋼琴譜，遊戲聲部請在遊戲內確認。';
  }

  function scheduleNote(note){
    const ctx=transport.context;const sample=nearestSample(note.note);const buffer=transport.buffers.get(sample.name);if(!buffer||buffer instanceof Promise)return;
    const source=ctx.createBufferSource();const gain=ctx.createGain();source.buffer=buffer;source.playbackRate.value=2**((note.note-sample.midi)/12);source.connect(gain);gain.connect(transport.master);
    const start=Math.max(ctx.currentTime+.005,transport.origin+note.start);const duration=Math.max(.035,note.duration);const release=.1;const peak=Math.max(.005,note.velocity/127*.42);
    gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(peak,start+.007);gain.gain.setValueAtTime(peak,Math.max(start+.008,start+duration-.025));gain.gain.linearRampToValueAtTime(0,start+duration+release);
    const node={source,gain};transport.active.add(node);source.onended=()=>{transport.active.delete(node);try{source.disconnect();gain.disconnect();}catch{}};
    source.start(start);source.stop(start+duration+release+.02);
  }

  function scheduleWindow(){if(!transport.playing)return;const until=transport.context.currentTime-transport.origin+.25;while(transport.index<transport.notes.length&&transport.notes[transport.index].start<=until)scheduleNote(transport.notes[transport.index++]);}
  function animatePlayback(){if(!transport.playing)return;const elapsed=Math.max(0,transport.context.currentTime-transport.origin);updateTransportUi(elapsed,transport.duration);if(transport.context.currentTime>=transport.origin){followScore(elapsed);bounceStar(elapsed);}if(elapsed>=transport.duration+.15){stopPlayback({finished:true});return;}transport.frame=requestAnimationFrame(animatePlayback);}

  ui.playButton.addEventListener('click',async()=>{
    if(!state.result)return;if(notation.value==="number"&&!numeric){ui.playbackStatus.textContent="請等待簡譜排版完成，或切換至五線譜。";return;}stopPlayback();const token=transport.token;transport.loading=true;ui.playButton.disabled=true;ui.playLabel.textContent='準備音色';ui.stopButton.disabled=false;showTransport();ui.playbackStatus.textContent='正在讀取鋼琴取樣…';ui.originalAudio.pause();
    try{
      const ctx=ensureContext();await ctx.resume();const events=await getEvents();if(token!==transport.token)return;
      const hand=ui.handSelect.value;const notes=numeric?.notes??events.notes.filter(note=>hand==='both'||String(note.staff??'1')===(hand==='right'?'1':'2'));
      if(!notes.length)throw new Error(hand==='both'?'這份樂譜沒有可播放的音符。':`這份樂譜沒有${hand==='right'?'右':'左'}手音符。`);
      const required=[...new Map(notes.map(note=>{const sample=nearestSample(note.note);return [sample.name,sample];})).values()];
      await Promise.all(required.map(async sample=>{const buffer=await loadSample(sample);transport.buffers.set(sample.name,buffer);}));if(token!==transport.token)return;
      transport.loading=false;transport.notes=notes;transport.index=0;transport.duration=numeric?notes.at(-1).start+notes.at(-1).duration:events.duration;transport.origin=ctx.currentTime+.08;transport.playing=true;ui.playButton.disabled=false;ui.playLabel.textContent='重新播放';ui.playbackStatus.textContent=`正在播放${numeric?"簡譜主旋律":hand==='both'?'雙手':hand==='right'?'右手':'左手'}鋼琴 · ${events.bpm.toFixed(0)} BPM`;
      scheduleWindow();transport.interval=setInterval(scheduleWindow,50);animatePlayback();
    }catch(error){if(token!==transport.token)return;stopPlayback();ui.playbackStatus.textContent=error.message||'鋼琴試聽無法啟動，可重新點擊播放重試。';}
  });
  ui.stopButton.addEventListener('click',()=>stopPlayback());ui.handSelect.addEventListener('change',()=>stopPlayback());
  ui.volume.addEventListener('input',()=>{if(transport.master)transport.master.gain.setTargetAtTime(Number(ui.volume.value)/100*.75,transport.context.currentTime,.02);});
  ui.originalAudio.addEventListener('play',()=>{
    if(!ui.originalAudio.paused){stopPlayback();showTransport(true);}
  });
  ui.originalAudio.addEventListener('pause',()=>{
    if(!transport.playing&&!transport.loading)bar.hidden=true;
  });
  ui.style.addEventListener('change',()=>{if(ui.style.value==='accomp'&&ui.level.value==='1')ui.level.value='5';});populateMabiPitchOptions(ui.mabiLow,28);populateMabiPitchOptions(ui.mabiHigh,100);
  ui.mabiTarget.addEventListener('change',syncMabiControls);ui.mabiInstrument.addEventListener('change',syncMabiControls);ui.mabiTracks.addEventListener('change',syncMabiControls);ui.mabiLow.addEventListener('change',syncMabiControls);ui.mabiHigh.addEventListener('change',syncMabiControls);ui.mabiRangePolicy.addEventListener('change',syncMabiControls);syncMabiControls();
  $('help').onclick=()=>$('guide').showModal();
  const updateHint=()=>{
    ui.engineSettingHint.textContent=ui.length.value==='full'
      ? '完整全曲可能超過遊戲每聲部 2,400 字上限。'
      : Number(ui.skipIntro.value)>0 ? '從指定秒數開始擷取 60 秒。' : '自動短版會擷取適合遊戲演奏的片段。';
  };
  ui.length.onchange=ui.skipIntro.oninput=updateHint;
  updateHint();
  ui.convertForm.addEventListener('invalid',e=>{
    const details=e.target.closest('details');
    if(details)details.open=true;
  },true);
  const demo=window.pianoDemo;
  if(demo){
    const url=(data,type)=>URL.createObjectURL(new Blob([data],{type}));
    const xmlUrl=url(demo.xml,'application/xml');
    const eventsUrl=url(JSON.stringify(demo.events),'application/json');
    const midiUrl=url(Uint8Array.from(atob(demo.midi),c=>c.charCodeAt(0)),'audio/midi');
    completeJob({title:demo.title,demo:true,bpm:demo.events.bpm,xmlUrl,eventsUrl,midiUrl});
  }

  window.addEventListener('pagehide',()=>{clearTimeout(state.pollTimer);stopPlayback();if(state.originalUrl)URL.revokeObjectURL(state.originalUrl);});
})();
