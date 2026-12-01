import {element,actionButton,note,setText} from '../../core/dom_helpers.js';
import {createNativePanel} from '../lobby/native_panel.js';
import {
  MAP_CATEGORIES,
  TEAM_SIZE_OPTIONS,
  RANDOM_MAP_MODES,
  isRandomMode,
  getMapMeta,
  getSelectableMaps,
  validateMapSelection,
  mapPreviewAsset,
} from '../../gameplay/game_modes.js';
import {sharedWaitingRoom} from './rooms_ui.js';

function place(node,x,y,width,height){
  Object.assign(node.style,{position:'absolute',left:`${x}px`,top:`${y}px`});
  if(width!=null)node.style.width=`${width}px`;
  if(height!=null)node.style.height=`${height}px`;
  return node;
}

function formatDuration(seconds){
  if(!seconds)return 'Không giới hạn';
  const mins=Math.floor(seconds/60),secs=seconds%60;
  return secs?`${mins}p${secs}s`:`${mins} phút`;
}

function randomModeForCategory(category){
  return category==='all'?'random':`random_${category}`;
}

export function formatTeamSizes(teamSizes=[1,3,5]){
  return teamSizes.map(n=>`${n}v${n}`).join(' · ');
}

export function createMapPicker({
  assets,
  initialMode='pk_robo',
  initialTeamSize=5,
  multiplayer=false,
  includePractice=true,
  onChange=null,
}={}){
  const root=element('div',null,'m91-map-picker');
  const categories=MAP_CATEGORIES.filter(cat=>cat.id!=='practice'||(includePractice&&!multiplayer));

  let selectedMode=getMapMeta(initialMode)?initialMode:'pk_robo';
  if(multiplayer&&selectedMode==='test_desert')selectedMode='pk_robo';
  let selectedTeamSize=TEAM_SIZE_OPTIONS.includes(Number(initialTeamSize))?Number(initialTeamSize):5;
  let activeCategory='all';
  let disabled=false;

  const initialMeta=getMapMeta(selectedMode);
  if(initialMeta?.category&&categories.some(c=>c.id===initialMeta.category)){
    activeCategory=initialMeta.category==='all'?'all':initialMeta.category;
  }

  const controls=element('div',null,'m91-picker-bar');
  const tabRow=element('div',null,'m91-picker-tabs');
  tabRow.setAttribute('role','tablist');
  tabRow.setAttribute('aria-label','Chế độ chơi');

  const sizeRow=element('div',null,'m91-picker-sizes');
  sizeRow.setAttribute('role','group');
  sizeRow.setAttribute('aria-label','Quy mô đội hình');

  const detail=element('section',null,'m91-map-detail');
  detail.setAttribute('aria-label','Thông tin bản đồ đã chọn');
  const detailThumb=element('div',null,'m91-detail-thumb-box');
  const detailBody=element('div',null,'m91-detail-body');
  const detailHeader=element('div',null,'m91-detail-header');
  const detailName=element('strong','','m91-detail-name');
  const detailBadges=element('div',null,'m91-detail-badges');
  const detailObjective=element('p','','m91-detail-objective');
  detailHeader.append(detailName,detailBadges);
  detailBody.append(detailHeader,detailObjective);
  detail.append(detailThumb,detailBody);

  const grid=element('div',null,'m91-map-grid');
  grid.setAttribute('role','listbox');
  grid.setAttribute('aria-label','Danh sách bản đồ khả dụng');

  controls.append(tabRow,sizeRow);
  root.append(controls,detail,grid);

  const tabButtons=new Map();
  for(const cat of categories){
    const btn=actionButton(cat.label,()=>{
      if(disabled||activeCategory===cat.id)return;
      activeCategory=cat.id;
      render();
    },{className:'m91-tab-btn',testId:`m91-cat-${cat.id}`});
    btn.setAttribute('role','tab');
    tabButtons.set(cat.id,btn);
    tabRow.append(btn);
  }

  const sizeButtons=new Map();
  for(const size of TEAM_SIZE_OPTIONS){
    const btn=actionButton(`${size}v${size}`,()=>{
      if(disabled||selectedMode==='test_desert'||selectedTeamSize===size)return;
      selectedTeamSize=size;
      render();
      emit('teamSize');
    },{className:'m91-size-btn',testId:`m91-team-size-${size}`});
    sizeButtons.set(size,btn);
    sizeRow.append(btn);
  }

  function emit(source){
    onChange?.({mode:selectedMode,teamSize:selectedTeamSize,source});
  }

  function renderDetail(){
    const meta=getMapMeta(selectedMode);
    detailThumb.replaceChildren();
    detailBadges.replaceChildren();
    if(!meta){
      setText(detailName,'Chưa chọn bản đồ');
      setText(detailObjective,'');
      return;
    }
    if(isRandomMode(selectedMode)){
      const pool=getSelectableMaps({category:meta.category,teamSize:selectedTeamSize,multiplayer,includePractice:false});
      const badge=element('div','?','m91-random-thumb');
      detailThumb.append(badge);
      setText(detailName,meta.label);
      detailBadges.append(
        element('span',meta.group,'m91-badge m91-badge-mode'),
        element('span',`${selectedTeamSize}v${selectedTeamSize}`,'m91-badge m91-badge-size'),
        element('span',`${pool.length} bản đồ hợp lệ`,'m91-badge m91-badge-meta'),
      );
      setText(detailObjective,meta.description);
      return;
    }
    const preview=mapPreviewAsset(assets,meta.mapId);
    if(preview){
      const img=element('img',null,'m91-detail-thumb');
      img.src=preview.src;
      img.alt=meta.name;
      img.loading='lazy';
      img.decoding='async';
      detailThumb.append(img);
    }else{
      detailThumb.append(element('div',meta.group,'m91-random-thumb'));
    }
    setText(detailName,meta.name);
    const sizeText=meta.category==='practice'?'Đơn · Luyện tập':`${selectedTeamSize}v${selectedTeamSize} (${formatTeamSizes(meta.teamSizes)})`;
    detailBadges.append(
      element('span',meta.group,'m91-badge m91-badge-mode'),
      element('span',sizeText,'m91-badge m91-badge-size'),
      element('span',formatDuration(meta.durationSec),'m91-badge m91-badge-meta'),
    );
    setText(detailObjective,meta.objective);
  }

  function renderGrid(){
    grid.replaceChildren();
    const isPracticeTab=activeCategory==='practice';
    const maps=getSelectableMaps({
      category:activeCategory,
      teamSize:isPracticeTab?null:selectedTeamSize,
      multiplayer,
      includePractice,
    });
    if(!isPracticeTab){
      const randomKey=randomModeForCategory(activeCategory);
      const randomSpec=RANDOM_MAP_MODES.find(row=>row.mode===randomKey);
      const randomPool=getSelectableMaps({
        category:activeCategory,
        teamSize:selectedTeamSize,
        multiplayer,
        includePractice:false,
      });
      if(randomSpec&&randomPool.length>0){
        const card=actionButton('',()=>{
          if(disabled)return;
          selectedMode=randomKey;
          render();
          emit('mode');
        },{className:`m91-map-card m91-map-card-random${selectedMode===randomKey?' selected':''}`,testId:`m91-map-card-${randomKey}`});
        card.setAttribute('role','option');
        card.setAttribute('aria-selected',String(selectedMode===randomKey));
        card.disabled=disabled;
        const thumb=element('div','🎲','m91-card-random-art');
        const info=element('div',null,'m91-card-info');
        info.append(
          element('span',randomSpec.label,'m91-card-name'),
          element('span',`${randomPool.length} bản đồ · ${selectedTeamSize}v${selectedTeamSize}`,'m91-card-sub'),
        );
        card.append(thumb,info);
        grid.append(card);
      }
    }
    for(const entry of maps){
      const selected=selectedMode===entry.mode;
      const card=actionButton('',()=>{
        if(disabled)return;
        selectedMode=entry.mode;
        render();
        emit('mode');
      },{className:`m91-map-card${selected?' selected':''}`,testId:`m91-map-card-${entry.mode}`});
      card.setAttribute('role','option');
      card.setAttribute('aria-selected',String(selected));
      card.disabled=disabled;
      card.title=`${entry.name} (${entry.group}) — ${entry.objective}`;
      const preview=mapPreviewAsset(assets,entry.mapId);
      const media=element('div',null,'m91-card-media');
      if(preview){
        const img=element('img',null,'m91-card-thumb');
        img.src=preview.src;
        img.alt=entry.name;
        img.width=preview.width;
        img.height=preview.height;
        img.loading='lazy';
        img.decoding='async';
        media.append(img);
      }else{
        media.append(element('span',entry.group,'m91-card-fallback'));
      }
      media.append(element('span',entry.group,'m91-card-badge'));
      const info=element('div',null,'m91-card-info');
      info.append(
        element('span',entry.name,'m91-card-name'),
        element('span',entry.category==='practice'?'Đơn · Luyện chiêu':`${formatTeamSizes(entry.teamSizes)} · ${formatDuration(entry.durationSec)}`,'m91-card-sub'),
      );
      card.append(media,info);
      grid.append(card);
    }
  }

  function render(){
    const practice=selectedMode==='test_desert';
    for(const [catId,btn] of tabButtons){
      const active=catId===activeCategory;
      btn.classList.toggle('active',active);
      btn.setAttribute('aria-selected',String(active));
      btn.disabled=disabled;
    }
    for(const [size,btn] of sizeButtons){
      const active=!practice&&selectedTeamSize===size;
      btn.classList.toggle('active',active);
      btn.setAttribute('aria-pressed',String(active));
      btn.disabled=disabled||practice;
    }
    renderDetail();
    renderGrid();
  }

  render();

  return {
    root,
    getValue(){return {mode:selectedMode,teamSize:selectedTeamSize};},
    setMode(mode,{silent=true}={}){
      const meta=getMapMeta(mode);
      if(!meta)return;
      if(multiplayer&&mode==='test_desert')return;
      selectedMode=mode;
      if(meta.category&&tabButtons.has(meta.category)&&activeCategory!=='all'&&activeCategory!==meta.category){
        activeCategory=meta.category;
      }
      render();
      if(!silent)emit('mode');
    },
    setTeamSize(size,{silent=true}={}){
      const next=Number(size);
      if(!TEAM_SIZE_OPTIONS.includes(next))return;
      selectedTeamSize=next;
      render();
      if(!silent)emit('teamSize');
    },
    setDisabled(flag){
      disabled=!!flag;
      render();
    },
  };
}

export function showRoomMapModal(ui){
  const managed=sharedWaitingRoom(ui.state);
  if(!managed||managed.owner_id!==ui.state.accountId||managed.ranked||ui.state?.play?.busy||ui.roomMapShade)return;
  const generation=ui.client.generation,accountId=ui.state.accountId,token=ui.screenToken,roomId=managed.room_id;
  const shade=place(element('div',null,'m81-create-shade m91-room-map-shade'),0,0,1018,618);
  ui.roomMapShade=shade;
  for(const child of ui.content.children)child.inert=true;
  const close=()=>{
    if(ui.state?.play?.busy)return;
    shade.remove();
    ui.roomMapShade=null;
    for(const child of ui.content.children)child.inert=false;
    ui.roomChangeMapButton?.focus();
  };
  const panel=createNativePanel({
    assets:{...ui.assets.ui.assets,...ui.assets.panels.assets},
    width:684,
    height:536,
    kind:'box1',
    state:'CONFIRM',
    close:{asset:'public.close',x:630,y:15,label:'Đóng'},
    onClose:close,
  });
  place(panel.root,167,41,684,536);
  shade.append(panel.root);
  shade.setAttribute('role','dialog');
  shade.setAttribute('aria-modal','true');
  shade.setAttribute('aria-label','Chọn bản đồ phòng chơi');

  const heading=place(element('h2','Chọn bản đồ & quy mô phòng','m91-modal-title'),24,18,600,28);
  const currentMeta=getMapMeta(managed.mode_key||managed.map_id);
  const status=note('Chủ phòng có thể đổi bản đồ, chế độ chơi hoặc quy mô 1v1 / 3v3 / 5v5. Bot vượt quá quy mô mới sẽ tự động thu gọn.');
  status.setAttribute('role','status');
  status.className='m91-modal-status';

  const camp1Humans=managed.seats.filter(row=>row.camp===1&&row.kind==='human').length;
  const camp2Humans=managed.seats.filter(row=>row.camp===2&&row.kind==='human').length;

  let confirmBtn=null;
  const validateCurrent=({mode,teamSize})=>{
    const check=validateMapSelection({
      mode,
      teamSize,
      botAIAllies:managed.bot_ai_camps?.['1']||'legacy',
      botAIEnemies:managed.bot_ai_camps?.['2']||'legacy',
      multiplayer:true,
    });
    if(!check.ok){
      setText(status,check.reason);
      if(confirmBtn)confirmBtn.disabled=true;
      return false;
    }
    if(camp1Humans>teamSize||camp2Humans>teamSize){
      setText(status,`Không thể chọn ${teamSize}v${teamSize}: hiện có phe gồm ${Math.max(camp1Humans,camp2Humans)} người chơi.`);
      if(confirmBtn)confirmBtn.disabled=true;
      return false;
    }
    setText(status,isRandomMode(mode)
      ?`Máy chủ sẽ chọn ngẫu nhiên 1 bản đồ hợp lệ cho đội hình ${teamSize}v${teamSize}.`
      :`Sẵn sàng áp dụng bản đồ mới (${teamSize}v${teamSize}). Mọi thành viên sẽ cần sẵn sàng lại.`);
    if(confirmBtn)confirmBtn.disabled=false;
    return true;
  };

  const picker=createMapPicker({
    assets:ui.assets,
    initialMode:currentMeta?.mode||'pk_robo',
    initialTeamSize:managed.team_size??5,
    multiplayer:true,
    includePractice:false,
    onChange:validateCurrent,
  });
  const body=place(element('div',null,'m91-modal-body'),28,54,628,410);
  body.append(picker.root,status);

  confirmBtn=actionButton('Áp dụng bản đồ',()=>ui.run(async()=>{
    const value=picker.getValue();
    if(!validateCurrent(value))return;
    picker.setDisabled(true);
    confirmBtn.disabled=true;
    try{
      if(ui.roomMapShade!==shade||ui.screenToken!==token||ui.client.generation!==generation
          ||ui.state.accountId!==accountId||sharedWaitingRoom(ui.state)?.room_id!==roomId)return;
      await ui.client.setRoomMap(value.mode,value.teamSize);
      if(ui.roomMapShade===shade)close();
    }catch(error){
      if(ui.roomMapShade===shade){
        setText(status,error.message);
        picker.setDisabled(false);
        validateCurrent(picker.getValue());
      }
      throw error;
    }
  }),{className:'primary',testId:'room-map-confirm'});
  const cancelBtn=actionButton('Hủy',close,{testId:'room-map-cancel'});
  const footer=place(element('div',null,'m91-modal-actions'),28,476,628,42);
  footer.append(cancelBtn,confirmBtn);
  panel.content.append(heading,body,footer);
  validateCurrent(picker.getValue());

  shade.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.stopPropagation();close();}
  });
  ui.content.append(shade);
  confirmBtn.focus();
}
