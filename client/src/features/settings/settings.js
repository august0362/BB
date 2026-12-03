import {element, actionButton, field, selectInput, note} from '../../core/dom_helpers.js';
import {createNativePanel} from '../lobby/native_panel.js';
import {saveRendererPreference} from '../../rendering/sprite_surface.js';
import {nativeEventKey, quickcastSlots} from '../../gameplay/input_options.js';
import {M85_SETTINGS_ASSETS} from '../../resources/loaders/settings_assets.js';
import {nativeMenuFilters} from '../lobby/chrome.js';
import {canSurrenderBattle} from '../../gameplay/game_modes.js';
import {
  DEFAULT_GAME_SETTINGS,
  FPS_LIMIT_OPTIONS,
  PARTICLE_DENSITY_OPTIONS,
  RENDER_SCALE_OPTIONS,
  botModeLimits,
  clampBotSetupCounts,
  formatDomKeyCode,
  gameSettingsStore,
  isBattleAudioWanted,
} from '../../core/game_settings.ts';
import {
  ALLOWED_SETTING_KEYS,
  DEFAULT_SUPPORTED_ACTIONS,
  DEFAULT_SUPPORTED_QUICKCAST,
  MOVEMENT_DIRECTIONS,
  NATIVE_RESET_KEYS,
  QUICKCAST_SLOTS,
  SETTINGS_FLAGS,
  SETTINGS_KEYS,
  bindMovementKey,
  bindSettingsKey,
  detectControlConflicts,
  displayKeyName,
  resetSupportedSettings,
  setAllQuickcast,
  setSettingsFlag,
  settingKeyName,
  settingsBindings,
  toggleQuickcast,
  visibleQuickcastSlots,
  visibleSettingsKeys,
} from './controls_bindings.js';
import settingsCssUrl from '../../styles/settings.css?url';

export {
  ALLOWED_SETTING_KEYS,
  DEFAULT_SUPPORTED_ACTIONS,
  DEFAULT_SUPPORTED_QUICKCAST,
  MOVEMENT_DIRECTIONS,
  NATIVE_RESET_KEYS,
  QUICKCAST_SLOTS,
  SETTINGS_FLAGS,
  SETTINGS_KEYS,
  bindMovementKey,
  bindSettingsKey,
  detectControlConflicts,
  resetSupportedSettings,
  setAllQuickcast,
  setSettingsFlag,
  settingKeyName,
  settingsBindings,
  toggleQuickcast,
  visibleQuickcastSlots,
  visibleSettingsKeys,
};

let settingsFilterSequence=0;

// SystemSetFrame CImageCheckLocal center offsets, and tab x/y from native MXML.
export function settingsSkinGeometry(assets={}) {
  return [['bg',0,0],['inner',66,-9],['title',0,-221]].flatMap(([name,dx,dy])=>{
    const asset=assets[`settings.${name}`];
    return asset&&Number.isFinite(asset.width)&&Number.isFinite(asset.height)
      ? [{key:`settings.${name}`,x:Math.round((726-asset.width)/2)+dx,y:Math.round((510-asset.height)/2)+dy,width:asset.width,height:asset.height}]
      : [];
  });
}
function skinImage(asset,rect={}) {
  const node=element('img',null,'m81-settings-art');node.alt='';node.draggable=false;node.src=asset.url;
  for(const [name,value] of Object.entries({left:rect.x,top:rect.y,width:rect.width??asset.width,height:rect.height??asset.height}))if(value!=null)node.style[name]=`${value}px`;
  return node;
}
const copyOptions=options=>({keyBoardSet:[...(options?.keyBoardSet||[])],skillSlot:quickcastSlots(options)});
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// Literal BattleSettings descriptor coordinates. B/H are hidden by the active
// locale/configuration; native action identities remain in SETTINGS_KEYS.
export const NATIVE_SETTINGS_ROWS=Object.freeze([
  [82,30,137,258,136],[69,30,160,258,160],[32,30,185,258,184],[81,30,209,258,209],
  [1000,30,232,120,235],[1001,30,257,120,259],[71,30,280,120,283],
  [70,30,306,120,307],[90,210,232,300,234],[88,210,257,300,259],[67,210,280,300,282],
].map(([code,labelX,labelY,keyX,keyY])=>Object.freeze({code,labelX,labelY,keyX,keyY})));

function position(node,x,y,width,height){
  Object.assign(node.style,{position:'absolute',left:`${x}px`,top:`${y}px`});
  if(width!=null)node.style.width=`${width}px`;if(height!=null)node.style.height=`${height}px`;
  return node;
}

function movementCodeFromEvent(event) {
  if (event.code) return event.code;
  const key = String(event.key ?? '');
  if (key === ' ') return 'Space';
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  return key;
}

function buildBotDraft(setup) {
  const mode = setup?.mode || 'pk_robo';
  const rawAllies = Array.isArray(setup?.allies) ? setup.allies.length : 0;
  const rawEnemies = Array.isArray(setup?.enemies) ? setup.enemies.length : 3;
  const rawLevel = Number(setup?.enemies?.[0] ?? setup?.allies?.[0] ?? 5);
  const clamped = clampBotSetupCounts(mode, rawAllies, rawEnemies, rawLevel);
  return {
    mode,
    alliesCount: clamped.alliesCount,
    enemiesCount: clamped.enemiesCount,
    level: clamped.level,
    bot_ai_allies: setup?.bot_ai_allies || setup?.bot_ai || 'legacy',
    bot_ai_enemies: setup?.bot_ai_enemies || setup?.bot_ai || 'legacy',
    quanvu_execute_hint: !!setup?.quanvu_execute_hint,
  };
}

/** Server data is authoritative for C79/C88/bot setup; local graphics/audio/HUD/movement
 * apply live through GameSettingsStore and never alter authoritative multiplayer rules.
 */
export class M81Settings {
  constructor({
    host,
    client,
    run=work=>work(),
    getBattleView=()=>null,
    menuAudio=null,
    onClose=()=>{},
    onFullscreen=null,
    supportedActions=DEFAULT_SUPPORTED_ACTIONS,
    supportedQuickcast=DEFAULT_SUPPORTED_QUICKCAST,
    assets=null,
    settingsStore=gameSettingsStore,
  }) {
    Object.assign(this,{
      host,client,run,getBattleView,menuAudio,onClose,onFullscreen,settingsStore,
      assets:assets?{...(assets.assets||assets),...M85_SETTINGS_ASSETS}:null,
      supportedActions:[...supportedActions],supportedQuickcast:[...supportedQuickcast],
    });
    this.disposed=false;this.epoch=0;this.identity=null;this.generation=client.generation;
    this.snapshot=null;this.base=null;this.draft=null;this.pending=false;this.leaving=false;this.surrenderConfirm=false;
    this.savingBots=false;this.notice='';this.tab='battle';
    this.captureAction=null;this.captureMovementDir=null;this.draggingSlider=false;
    this.rendererDraft=this.settingsStore.get().graphics.renderer;
    this.botDraft=null;this.botSourceKey='';
    this.content=element('section',null,'m81-settings');
    this.content.setAttribute('aria-label','Cài đặt');
    this.content.tabIndex=-1;
    this.doc=this.host?.ownerDocument||globalThis.document;
    this.win=this.doc?.defaultView||globalThis.window;

    this.handleKeyDown=event=>{
      if(this.disposed)return;
      const inSettings=this.host?.contains(event.target)||this.captureAction!=null||this.captureMovementDir!=null;
      if(!inSettings && event.key!=='Escape')return;
      event.stopPropagation();
      if(event.key==='Escape'){
        event.preventDefault();
        if(this.captureAction!=null||this.captureMovementDir!=null){
          this.captureAction=null;this.captureMovementDir=null;this.notice='';this.render();
        } else if(!this.pending) this.close();
        return;
      }
      if(this.captureAction!=null){
        event.preventDefault();
        if(!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey)this.captureKey(nativeEventKey(event));
        return;
      }
      if(this.captureMovementDir!=null){
        event.preventDefault();
        if(!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey)this.captureMovementKey(movementCodeFromEvent(event));
        return;
      }
      if(event.key==='Tab'){
        const list=[...this.host.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(node=>!node.hidden);
        if(!list.length){event.preventDefault();return;}
        const index=list.indexOf(this.doc.activeElement);
        if(event.shiftKey&&(index<=0)||!event.shiftKey&&(index<0||index===list.length-1)){
          event.preventDefault();list[event.shiftKey?list.length-1:0].focus({preventScroll:true});
        }
      }
    };
    this.stopKeyUp=event=>{
      if(this.disposed)return;
      if(this.host?.contains(event.target)||this.captureAction!=null||this.captureMovementDir!=null)event.stopPropagation();
    };
    if(this.win?.addEventListener){
      this.win.addEventListener('keydown',this.handleKeyDown,true);
      this.win.addEventListener('keyup',this.stopKeyUp,true);
    }else{
      this.host.addEventListener('keydown',this.handleKeyDown);
      this.host.addEventListener('keyup',this.stopKeyUp);
    }
    this.unsubscribeSettings=this.settingsStore.subscribe(()=>{
      if(!this.disposed&&!this.draggingSlider)this.render();
    });

    // Mount the identical native +30 RGB filter in this visible surface.
    const filters=nativeMenuFilters(),prefix=`m85-settings-${++settingsFilterSequence}-`;
    for(const filter of filters.querySelectorAll('filter'))filter.id=filter.id.replace('m83-native-',prefix);
    this.host.style.setProperty('--m85-settings-highlight',`url("#${prefix}highlight")`);
    const css=element('link');
    css.rel='stylesheet';css.href=settingsCssUrl;
    if(this.assets){
      this.panel=createNativePanel({assets:this.assets,width:726,height:510,kind:'box1',
        close:this.assets['public.close']?{asset:'public.close',x:687,y:14,label:'Đóng'}:undefined,onClose:()=>this.close()});
      this.content.classList.add('m81-settings-skinned');
      const geometry=settingsSkinGeometry(this.assets);
      if(this.assets['settings.bg'])this.panel.frame.replaceChildren();
      for(const rect of geometry)this.panel.frame.append(skinImage(this.assets[rect.key],rect));
      this.panel.content.append(this.content);host.replaceChildren(css,filters,this.panel.root);
    }else host.replaceChildren(css,filters,this.content);
    this.render();
  }

  get mutable(){
    return !this.disposed&&!this.pending&&this.snapshot?.phase==='ready'&&!this.snapshot?.play?.busy
      &&['lobby','room','scene'].includes(this.snapshot?.play?.phase);
  }
  get changed(){
    return Boolean(this.base&&this.draft&&(!equal(this.base.options,this.draft.options)||this.base.settingFlag!==this.draft.settingFlag));
  }
  get canEditPrivateBots(){
    return !this.disposed&&!this.pending&&!this.savingBots&&this.snapshot?.phase==='ready'
      &&!this.snapshot?.play?.busy&&this.snapshot?.play?.phase==='lobby'
      &&!!this.snapshot?.play?.setup&&!this.snapshot?.multiplayer?.queue?.active
      &&typeof this.client.saveBotSetup==='function';
  }

  update(snapshot) {
    if(this.disposed)return;
    const identity=snapshot?.accountId??snapshot?.meta?.character?.accountId??null;
    if(identity!==this.identity||this.generation!==this.client.generation){
      this.epoch++;this.identity=identity;this.generation=this.client.generation;
      this.base=null;this.draft=null;this.pending=false;this.leaving=false;this.surrenderConfirm=false;this.savingBots=false;
      this.notice='';this.captureAction=null;this.captureMovementDir=null;
      this.settingsStore.setAccountId(identity);
      this.rendererDraft=this.settingsStore.get().graphics.renderer;
    }
    this.snapshot=snapshot;
    const settings=snapshot?.meta?.settings;
    const botSetup=snapshot?.play?.setup||null;
    const nextBotKey=JSON.stringify(botSetup);
    if(botSetup&&nextBotKey!==this.botSourceKey&&!this.savingBots){
      this.botSourceKey=nextBotKey;
      this.botDraft=buildBotDraft(botSetup);
    }
    const updateKey=JSON.stringify([
      identity,this.generation,snapshot?.phase,snapshot?.play?.phase,snapshot?.play?.busy,
      settings,nextBotKey,!!snapshot?.multiplayer?.queue?.active,this.getBattleView?.()?.roboSoundWanted,
    ]);
    if(updateKey===this.lastSettingsUpdateKey)return;
    this.lastSettingsUpdateKey=updateKey;
    if(settings){
      const next={settingFlag:settings.settingFlag>>>0,options:copyOptions(settings.options)};
      if(!this.base){this.base=next;this.draft={settingFlag:next.settingFlag,options:copyOptions(next.options)};}
      else if(!this.pending){
        const changedBits=(this.draft.settingFlag^this.base.settingFlag)>>>0;
        this.draft.settingFlag=((next.settingFlag&~changedBits)|(this.draft.settingFlag&changedBits))>>>0;
        for(const key of ['keyBoardSet','skillSlot'])if(equal(this.draft.options[key],this.base.options[key]))this.draft.options[key]=[...next.options[key]];
        this.base=next;
      }
    }
    if(!this.draggingSlider)this.render();
  }

  close(){if(!this.pending&&!this.disposed)this.run(()=>this.applyAndClose());}

  async applyAndClose(){
    if(this.pending||this.disposed)return;
    const epoch=this.epoch;
    if(this.changed){
      if(!this.mutable)return;
      await this.save();
    }
    if(!this.disposed&&epoch===this.epoch&&!this.changed){
      this.getBattleView?.()?.input?.releaseAll?.('settings');
      this.onClose();
    }
  }

  async leaveBattle(){
    if(!this.mutable||this.snapshot?.play?.phase!=='scene'||typeof this.client.leaveRoom!=='function')return;
    const epoch=this.epoch,generation=this.client.generation;
    if(this.changed)await this.save();
    if(this.disposed||epoch!==this.epoch||generation!==this.client.generation||this.changed||!this.mutable||this.snapshot?.play?.phase!=='scene')return;
    this.pending=true;this.leaving=true;this.notice='Đang rời trận…';this.render();
    try{
      this.getBattleView?.()?.input?.releaseAll('leave-settings');
      await this.client.leaveRoom();
      if(!this.disposed&&epoch===this.epoch&&generation===this.client.generation)this.onClose();
    }catch(error){
      if(!this.disposed&&epoch===this.epoch&&generation===this.client.generation)this.notice=error.message;
      throw error;
    }finally{
      if(!this.disposed&&epoch===this.epoch&&generation===this.client.generation){this.pending=false;this.leaving=false;this.render();}
    }
  }

  async surrenderBattle(){
    if(!this.mutable||this.snapshot?.play?.phase!=='scene'||typeof this.client.surrenderBattle!=='function')return;
    this.surrenderConfirm=false;
    this.getBattleView?.()?.input?.releaseAll('surrender-settings');
    await this.client.surrenderBattle(1);
    if(!this.disposed)this.onClose();
  }

  toggleFullscreen(){
    if(this.pending||this.snapshot?.play?.phase!=='scene'||typeof this.onFullscreen!=='function')return;
    const action=this.onFullscreen;
    this.getBattleView?.()?.input?.releaseAll?.('settings');
    this.onClose();
    return action();
  }

  editKey(action,key){
    if(!this.mutable||!this.draft)return;
    try{
      this.draft.options.keyBoardSet=bindSettingsKey(this.draft.options.keyBoardSet,action,key,{
        supportedActions:this.supportedActions,
        movementKeys:this.settingsStore.get().controls.movementKeys,
      });
      this.notice='';
    }catch(error){this.notice=error.message;}
    this.render();
  }

  resetDisplayed(){
    if(this.pending)return;
    try{
      this.settingsStore.resetSection('controls');
      if(this.mutable&&this.draft){
        this.draft.options=resetSupportedSettings(this.draft.options,this.supportedActions,this.supportedQuickcast);
        this.notice='Đã khôi phục phím điều khiển và thi triển nhanh. Bấm OK để lưu lên máy chủ.';
      }else{
        this.notice='Đã khôi phục phím di chuyển và độ nhạy ngắm mặc định.';
      }
    }catch(error){this.notice=error.message;}
    this.render();
  }

  resetAllDefaults(){
    if(this.pending)return;
    try{
      this.settingsStore.resetAll();
      this.rendererDraft=DEFAULT_GAME_SETTINGS.graphics.renderer;
      if(this.menuAudio)this.menuAudio.reset();
      if(this.mutable&&this.draft){
        this.draft.options=resetSupportedSettings(this.draft.options,this.supportedActions,this.supportedQuickcast);
        for(const row of SETTINGS_FLAGS)this.draft.settingFlag=setSettingsFlag(this.draft.settingFlag,row.bit,false);
        this.notice='Đã khôi phục toàn bộ cài đặt về mặc định. Bấm OK để lưu cài đặt tài khoản.';
      }else{
        this.notice='Đã khôi phục toàn bộ cài đặt cục bộ về mặc định.';
      }
    }catch(error){this.notice=error.message;}
    this.render();
  }

  async saveBotSettings(){
    if(!this.canEditPrivateBots||!this.botDraft)return;
    const setup=this.snapshot?.play?.setup;
    if(!setup)return;
    const clamped=clampBotSetupCounts(this.botDraft.mode,this.botDraft.alliesCount,this.botDraft.enemiesCount,this.botDraft.level);
    this.savingBots=true;this.notice='Đang lưu cài đặt phòng bot…';this.render();
    try{
      await this.client.saveBotSetup({
        mode:this.botDraft.mode,
        allies:Array(clamped.alliesCount).fill(clamped.level),
        enemies:Array(clamped.enemiesCount).fill(clamped.level),
        bot_guild:!!setup.bot_guild,
        bot_crystals:!!setup.bot_crystals,
        bot_military:!!setup.bot_military,
        bot_ai:this.botDraft.bot_ai_allies,
        bot_ai_allies:this.botDraft.bot_ai_allies,
        bot_ai_enemies:this.botDraft.bot_ai_enemies,
        quanvu_execute_hint:!!this.botDraft.quanvu_execute_hint,
      });
      if(!this.disposed){
        this.botDraft={...this.botDraft,alliesCount:clamped.alliesCount,enemiesCount:clamped.enemiesCount,level:clamped.level};
        this.notice='Đã lưu cài đặt phòng Bot riêng (áp dụng khi tạo phòng mới).';
      }
    }catch(error){
      if(!this.disposed)this.notice=error.message||'Không thể lưu cài đặt Bot.';
      throw error;
    }finally{
      if(!this.disposed){this.savingBots=false;this.render();}
    }
  }

  async save(){
    if(!this.mutable||!this.changed)return;
    const epoch=this.epoch;
    const desired={settingFlag:this.draft.settingFlag,options:copyOptions(this.draft.options)};
    const before={settingFlag:this.base.settingFlag,options:copyOptions(this.base.options)};
    this.pending=true;this.notice='';this.render();
    try{
      const changes={};
      for(const key of ['keyBoardSet','skillSlot'])if(!equal(before.options[key],desired.options[key]))changes[key]=desired.options[key];
      if(Object.keys(changes).length){
        await this.client.savePlayerOptions(changes);
        if(this.disposed||epoch!==this.epoch)return;
        const liveOptions=this.client.state?.meta?.settings?.options??this.snapshot?.meta?.settings?.options;
        if(!Object.keys(changes).every(key=>equal(liveOptions?.[key],changes[key]))){
          throw new Error('Chưa nhận được thiết lập phím khớp từ máy chủ.');
        }
        for(const key of Object.keys(changes))this.base.options[key]=[...changes[key]];
      }
      if(before.settingFlag!==desired.settingFlag){
        const mask=(before.settingFlag^desired.settingFlag)>>>0;
        const liveFlag=(this.client.state?.meta?.settings?.settingFlag??this.snapshot?.meta?.settings?.settingFlag)>>>0;
        const flags=((liveFlag&~mask)|(desired.settingFlag&mask))>>>0;
        await this.client.saveSettingFlags(flags);
        if(this.disposed||epoch!==this.epoch)return;
        const confirmedFlag=(this.client.state?.meta?.settings?.settingFlag??this.snapshot?.meta?.settings?.settingFlag)>>>0;
        if(confirmedFlag!==flags)throw new Error('Chưa nhận được thiết lập khớp từ máy chủ.');
        this.base.settingFlag=flags;this.draft.settingFlag=flags;
      }
      this.notice='Đã lưu cài đặt.';
    }catch(error){if(!this.disposed&&epoch===this.epoch)this.notice=error.message;throw error;}
    finally{if(!this.disposed&&epoch===this.epoch){this.pending=false;this.render();}}
  }

  button(label,work,options={}){return actionButton(label,()=>this.run(work),options);}
  artwork(key,x,y){const asset=this.assets?.[`settings.${key}`];return asset?skinImage(asset,{x,y}):null;}
  artButton(key,label,x,y,work,{icon=null,disabled=false,testId=''}={}){
    const asset=this.assets?.[`settings.${key}`],button=this.button(asset?'':label,work,{disabled,className:'m85-settings-button',testId});
    button.setAttribute('aria-label',label);button.title=label;
    position(button,x,y,asset?.width,asset?.height);
    if(asset)button.append(skinImage(asset,{x:0,y:0}));
    const word=this.assets?.[`settings.${icon}`];if(word)button.append(skinImage(word,{x:(asset.width-word.width)/2,y:(asset.height-word.height)/2}));
    return button;
  }
  nativeCheck(label,checked,x,y,change,{disabled=!this.mutable,testId='',local=false}={}){
    const asset=this.assets?.['settings.unchecked'],mark=this.assets?.['settings.checked'];
    const host=position(element('label',null,'m85-settings-check'),x,y,Math.max(asset?.width||24,mark?.width||24),Math.max(asset?.height||24,mark?.height||24));
    const input=element('input');input.type='checkbox';input.checked=checked;input.disabled=disabled;
    input.setAttribute('aria-label',label);input.dataset.focusKey=testId||label;if(testId)input.dataset.testid=testId;
    const image=this.artwork(checked?'checked':'unchecked',0,0);if(image)host.append(image);
    host.append(input);host.title=label;
    input.addEventListener('change',()=>{if(!input.disabled&&(local||this.mutable)){change(input.checked);this.render();}});
    return host;
  }

  startCapture(action){
    if(this.mutable&&this.draft&&this.supportedActions.includes(action)){
      this.captureMovementDir=null;this.captureAction=action;this.notice='';this.render();
    }
  }
  startMovementCapture(direction){
    if(!this.pending&&MOVEMENT_DIRECTIONS.some(item=>item.dir===direction)){
      this.captureAction=null;this.captureMovementDir=direction;this.notice='';this.render();
    }
  }
  captureKey(key){
    if(!this.mutable||!this.draft||this.captureAction==null)return;
    try{
      this.draft.options.keyBoardSet=bindSettingsKey(this.draft.options.keyBoardSet,this.captureAction,key,{
        supportedActions:this.supportedActions,
        movementKeys:this.settingsStore.get().controls.movementKeys,
      });
      this.captureAction=null;this.notice='Đã cập nhật phím. Bấm OK để lưu.';
    }catch(error){this.notice=error.message;}
    this.render();
  }
  captureMovementKey(code){
    if(this.pending||this.captureMovementDir==null)return;
    try{
      const nextMove=bindMovementKey(
        this.settingsStore.get().controls.movementKeys,
        this.captureMovementDir,
        code,
        {keyBoardSet:this.draft?.options?.keyBoardSet||[],supportedActions:this.supportedActions},
      );
      this.settingsStore.updateControls({movementKeys:nextMove});
      this.captureMovementDir=null;
      this.notice='Đã cập nhật phím di chuyển (áp dụng ngay).';
    }catch(error){this.notice=error.message;}
    this.render();
  }

  renderBattle(body){
    body.classList.add('m85-settings-battle');
    const localControls=this.settingsStore.get().controls;
    const conflicts=detectControlConflicts(this.draft?.options?.keyBoardSet||[],localControls.movementKeys,this.supportedActions);

    const nativeStage=element('div',null,'m9-battle-native-stage');
    for(const [key,x,y,center] of [
      ['hotkey',20,9,false],['battleInner1',0,49,true],['keyHeader',29,112,true],
      ['quickHeader',111,111,true],['battleInner2',-45,134,true],['castingBackground',32,60,true],['help',428,108,false],
    ]){
      const asset=this.assets?.[`settings.${key}`];if(!asset)continue;
      const node=this.artwork(key,center?Math.round((531-asset.width)/2)+x:x,y);nativeStage.append(node);
    }
    const help=position(element('span',null,'m85-settings-help'),428,108,24,24);
    help.tabIndex=0;help.setAttribute('aria-label','Hướng dẫn thi triển nhanh');help.title='Bật thi triển nhanh để dùng kỹ năng ngay theo vị trí chuột. Bỏ chọn để ngắm rồi bấm chuột trái.';nativeStage.append(help);
    const reset=this.assets?.['settings.reset'];
    nativeStage.append(this.artButton('reset','Khôi phục điều khiển mặc định',531-(reset?.width||110)-12,9,()=>this.resetDisplayed(),{disabled:this.pending,testId:'m81-settings-reset'}));
    const canEditServer=this.mutable&&!!this.draft;
    for(const [enabled,key,icon,x,label] of [[false,'normalButton','normalLabel',148,'Thi triển thường hết'],[true,'fastButton','fastLabel',296,'Thi triển nhanh hết']]){
      nativeStage.append(this.artButton(key,label,x,61,()=>{
        if(!canEditServer)return;
        this.draft.options.skillSlot=setAllQuickcast(this.draft.options.skillSlot,enabled,this.supportedQuickcast);
        this.notice='';this.render();
      },{icon,disabled:!canEditServer,testId:enabled?'m85-all-fast':'m85-all-normal'}));
    }
    const bindings=settingsBindings(this.draft?.options?.keyBoardSet||[]),frame=this.assets?.['settings.keyFrame'];
    const conflictKeyLabels=new Set(conflicts.map(item=>item.keyLabel));
    for(const row of NATIVE_SETTINGS_ROWS){
      const setting=SETTINGS_KEYS.find(item=>item.code===row.code),supported=this.supportedActions.includes(row.code);
      const label=position(element('span',setting.label,'m85-settings-row-label'),row.labelX,row.labelY,100,22);label.title=setting.label;nativeStage.append(label);
      const key=this.artButton('keyFrame',`Đổi phím ${setting.label}`,row.keyX,row.keyY,()=>this.startCapture(row.code),{disabled:!canEditServer||!supported,testId:`m81-key-${row.code}`});
      key.classList.add('m85-settings-key');key.dataset.focusKey=`m81-key-${row.code}`;
      const boundName=settingKeyName(bindings[row.code]);
      if(supported&&conflictKeyLabels.has(boundName))key.classList.add('m9-key-conflict');
      key.append(position(element('span',displayKeyName(bindings[row.code]),'m85-settings-key-label'),0,0,frame?.width||76,frame?.height||18));
      if(!supported){key.classList.add('m85-settings-unavailable');key.title=`${setting.label}: chưa hỗ trợ trong bản HTML5 này`;}
      nativeStage.append(key);
    }
    QUICKCAST_SLOTS.forEach((slot,index)=>nativeStage.append(this.nativeCheck(
      `Thi triển nhanh ${SETTINGS_KEYS[index].label}`,
      !!this.draft?.options?.skillSlot?.includes(slot),
      364,[131,155,180,204][index],
      enabled=>{this.draft.options.skillSlot=toggleQuickcast(this.draft.options.skillSlot,slot,enabled);this.notice='';},
      {disabled:!canEditServer||!this.supportedQuickcast.includes(slot),testId:`m85-quick-${slot}`},
    )));
    body.append(nativeStage);

    if(!this.draft){
      body.append(note('Đang đồng bộ phím kỹ năng từ máy chủ — phím di chuyển & độ nhạy ngắm vẫn chỉnh được ngay.'));
    }
    if(conflicts.length){
      const warn=element('div',null,'m9-settings-warning');
      warn.setAttribute('role','alert');warn.dataset.testid='m9-key-conflicts';
      warn.textContent='Trùng phím: '+conflicts.map(c=>`${c.keyLabel} (${c.owners.join(' / ')})`).join('; ');
      body.append(warn);
    }

    // Rebindable movement keys + mouse/aim sensitivity (live-applicable).
    const extra=element('div',null,'m9-settings-section');
    extra.append(element('h3','Di chuyển & Ngắm (Áp dụng ngay)'));
    const moveGrid=element('div',null,'m9-move-grid');
    for(const {dir,label} of MOVEMENT_DIRECTIONS){
      const code=localControls.movementKeys[dir];
      const cell=element('div',null,'m9-move-cell');
      cell.append(element('span',label,'m9-move-label'));
      const keyLabel=formatDomKeyCode(code);
      const btn=actionButton(keyLabel,()=>this.startMovementCapture(dir),{
        disabled:this.pending,
        className:`m9-move-btn${conflictKeyLabels.has(keyLabel)?' m9-key-conflict':''}`,
        testId:`m9-move-${dir}`,
      });
      btn.dataset.focusKey=`m9-move-${dir}`;
      btn.title=`Đổi phím ${label} (hiện tại: ${keyLabel})`;
      cell.append(btn);
      moveGrid.append(cell);
    }
    extra.append(moveGrid);
    extra.append(note('Phím mũi tên vẫn dùng được song song nếu không bị gán trùng hướng khác.'));

    const sensRow=element('div',null,'m9-range-row');
    const sensSlider=element('input');
    sensSlider.type='range';sensSlider.min='0.5';sensSlider.max='2';sensSlider.step='0.1';
    sensSlider.value=String(localControls.aimSensitivity);
    sensSlider.disabled=this.pending;
    sensSlider.dataset.testid='m9-aim-sensitivity';
    sensSlider.dataset.focusKey='m9-aim-sensitivity';
    sensSlider.setAttribute('aria-label','Độ nhạy ngắm chuột');
    const sensOut=element('output',`${localControls.aimSensitivity.toFixed(1)}x`);
    sensSlider.addEventListener('pointerdown',()=>{this.draggingSlider=true;});
    sensSlider.addEventListener('pointerup',()=>{this.draggingSlider=false;});
    sensSlider.addEventListener('input',()=>{
      const val=Number(sensSlider.value);
      sensOut.textContent=`${val.toFixed(1)}x`;
      this.settingsStore.updateControls({aimSensitivity:val});
    });
    sensSlider.addEventListener('change',()=>{
      this.draggingSlider=false;
      this.notice=`Đã cập nhật độ nhạy ngắm ${Number(sensSlider.value).toFixed(1)}x.`;
      this.render();
    });
    sensRow.append(sensSlider,sensOut);
    extra.append(field('Độ nhạy ngắm chuột',sensRow));
    body.append(extra);
  }

  renderCapture(){
    const shade=element('div',null,'m85-settings-capture-shade'),dialog=element('div',null,'m85-settings-capture');
    dialog.tabIndex=-1;dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Đổi phím');
    const title=this.captureAction!=null
      ? `Bấm phím cho ${SETTINGS_KEYS.find(item=>item.code===this.captureAction)?.label||'hành động'}`
      : `Bấm phím di chuyển: ${MOVEMENT_DIRECTIONS.find(item=>item.dir===this.captureMovementDir)?.label||''}`;
    const hint=this.captureAction!=null
      ? 'Hỗ trợ phím chữ, số, Space, chuột trái/phải · Bấm Esc để hủy'
      : 'Hỗ trợ phím chữ, số, mũi tên, Space · Bấm Esc để hủy';
    dialog.append(element('strong',title),element('span',hint),element('p',this.notice||'','m85-settings-capture-error'));
    shade.append(dialog);
    shade.addEventListener('mousedown',event=>{
      event.preventDefault();event.stopPropagation();
      if(this.captureAction!=null)this.captureKey(nativeEventKey(event));
      else{this.notice='Phím di chuyển chỉ nhận phím bàn phím.';this.render();}
    });
    shade.addEventListener('contextmenu',event=>event.preventDefault());
    return {shade,dialog};
  }

  renderGraphics(body){
    body.classList.add('m9-settings-scroll');
    const g=this.settingsStore.get().graphics;
    const view=this.getBattleView();
    const headerRow=element('div',null,'m9-section-header');
    headerRow.append(element('h3','Cài đặt Đồ họa'),element('span','Áp dụng ngay trong trận','m9-badge-live'));
    body.append(headerRow);

    const preset=selectInput([
      {value:'auto',label:'Tự động (Auto · tự cân bằng)'},
      {value:'low',label:'Thấp (Low · ưu tiên FPS)'},
      {value:'medium',label:'Trung bình (Medium · 60 FPS)'},
      {value:'high',label:'Cao (High · sắc nét)'},
    ],g.preset);
    preset.dataset.testid='m4-quality';preset.dataset.focusKey='m4-quality';
    preset.addEventListener('change',()=>{
      if(view?.setQualityPreference)view.setQualityPreference(preset.value);
      else this.settingsStore.updateGraphics({preset:preset.value},{applyPresetDefaults:true});
      this.notice='Đã áp dụng cấu hình đồ họa '+preset.value.toUpperCase()+'.';
      this.render();
    });
    body.append(field('Chất lượng tổng thể',preset));

    const fps=selectInput(FPS_LIMIT_OPTIONS.map(v=>({value:String(v),label:v===0?'Không giới hạn (theo màn hình)':`${v} FPS`})),String(g.fpsLimit));
    fps.dataset.testid='m9-fps-limit';fps.dataset.focusKey='m9-fps-limit';
    fps.addEventListener('change',()=>{
      this.settingsStore.updateGraphics({fpsLimit:Number(fps.value)});
      this.notice='Đã cập nhật giới hạn FPS.';this.render();
    });
    body.append(field('Giới hạn FPS',fps));

    const scale=selectInput(RENDER_SCALE_OPTIONS.map(v=>({value:String(v),label:`${Math.round(v*100)}%`})),String(g.renderScale));
    scale.dataset.testid='m9-render-scale';scale.dataset.focusKey='m9-render-scale';
    scale.addEventListener('change',()=>{
      this.settingsStore.updateGraphics({renderScale:Number(scale.value)});
      this.notice='Đã cập nhật tỉ lệ độ phân giải.';this.render();
    });
    body.append(field('Tỉ lệ độ phân giải',scale));

    const tex=selectInput([{value:'low',label:'Thấp (Nearest)'},{value:'medium',label:'Trung bình'},{value:'high',label:'Cao (Linear)'}],g.textureQuality);
    tex.dataset.testid='m9-texture-quality';tex.dataset.focusKey='m9-texture-quality';
    tex.addEventListener('change',()=>{
      this.settingsStore.updateGraphics({textureQuality:tex.value});
      this.notice='Đã cập nhật chất lượng kết cấu.';this.render();
    });
    body.append(field('Chất lượng kết cấu',tex));

    const fx=selectInput([{value:'low',label:'Thấp (Tắt lọc màu & vệt tốc độ)'},{value:'medium',label:'Trung bình'},{value:'high',label:'Cao (Đầy đủ hiệu ứng)'}],g.effectsQuality);
    fx.dataset.testid='m9-effects-quality';fx.dataset.focusKey='m9-effects-quality';
    fx.addEventListener('change',()=>{
      this.settingsStore.updateGraphics({effectsQuality:fx.value});
      this.notice='Đã cập nhật chất lượng hiệu ứng.';this.render();
    });
    body.append(field('Chất lượng hiệu ứng',fx));

    const particles=selectInput(PARTICLE_DENSITY_OPTIONS.map(v=>({value:String(v),label:`${Math.round(v*100)}%`})),String(g.particleDensity));
    particles.dataset.testid='m9-particle-density';particles.dataset.focusKey='m9-particle-density';
    particles.addEventListener('change',()=>{
      this.settingsStore.updateGraphics({particleDensity:Number(particles.value)});
      this.notice='Đã cập nhật mật độ hạt hiệu ứng.';this.render();
    });
    body.append(field('Mật độ hạt hiệu ứng',particles));

    body.append(this.localCheckbox('Rung màn hình khi nổ/kỹ năng',g.screenShake,enabled=>{
      this.settingsStore.updateGraphics({screenShake:enabled});
      this.notice=enabled?'Đã bật rung màn hình.':'Đã tắt rung màn hình.';
    },'m9-screen-shake'));

    body.append(this.localCheckbox('Hiện số sát thương & hồi máu',g.damageNumbers,enabled=>{
      this.settingsStore.updateGraphics({damageNumbers:enabled});
      this.notice=enabled?'Đã bật hiển thị số sát thương.':'Đã tắt hiển thị số sát thương.';
    },'m9-damage-numbers'));

    const restartBox=element('div',null,'m9-settings-section m9-restart-box');
    const restartHead=element('div',null,'m9-section-header');
    restartHead.append(element('h3','Trình kết xuất (Renderer)'),element('span','Cần tải lại trang','m9-badge-restart'));
    restartBox.append(restartHead);
    const renderer=selectInput([
      {value:'auto',label:'Tự động · ưu tiên WebGL GPU'},
      {value:'canvas',label:'Tương thích · Canvas 2D'},
    ],this.rendererDraft);
    renderer.dataset.testid='m8-renderer';renderer.dataset.focusKey='m8-renderer';
    renderer.addEventListener('change',()=>{this.rendererDraft=renderer.value;this.render();});
    restartBox.append(field('Chế độ đồ họa trận',renderer));
    const rendererChanged=this.rendererDraft!==g.renderer;
    restartBox.append(note(rendererChanged
      ? 'Đã chọn chế độ đồ họa mới — cần tải lại trang để áp dụng.'
      : 'Lưu tại trình duyệt này. Đổi giữa WebGL và Canvas 2D cần tải lại trang.'));
    const actionsRow=element('div',null,'m9-actions-row');
    actionsRow.append(this.button('Lưu đồ họa & tải lại',async()=>{
      if(this.changed&&this.mutable)await this.save();
      saveRendererPreference(this.rendererDraft);
      this.settingsStore.updateGraphics({renderer:this.rendererDraft});
      globalThis.location?.reload?.();
    },{disabled:this.pending,testId:'m8-renderer-save'}));
    if(this.snapshot?.play?.phase==='scene'&&typeof this.onFullscreen==='function'){
      actionsRow.append(this.button(this.doc?.fullscreenElement?'Thoát toàn màn hình':'Toàn màn hình',()=>this.toggleFullscreen(),{
        disabled:this.pending,testId:'m85-settings-fullscreen',
      }));
    }
    actionsRow.append(this.button('Đặt lại Đồ họa',()=>{
      this.settingsStore.resetSection('graphics');
      this.rendererDraft=DEFAULT_GAME_SETTINGS.graphics.renderer;
      this.notice='Đã đặt lại cài đặt đồ họa về mặc định.';
      this.render();
    },{disabled:this.pending,testId:'m9-graphics-reset'}));
    restartBox.append(actionsRow);
    body.append(restartBox);
  }

  renderAudio(body){
    body.classList.add('m9-settings-scroll');
    const audio=this.settingsStore.get().audio;
    const apply=(changes,msg)=>{
      this.settingsStore.updateAudio(changes);
      this.notice=msg||(this.settingsStore.storageSaved?'Đã lưu âm thanh (áp dụng ngay).':'Đã áp dụng âm thanh; trình duyệt hiện không cho lưu lựa chọn.');
    };
    const headerRow=element('div',null,'m9-section-header');
    headerRow.append(element('h3','Cài đặt Âm thanh'),element('span','Áp dụng ngay','m9-badge-live'));
    body.append(headerRow);

    body.append(this.localCheckbox('Tắt toàn bộ âm thanh (Mute)',audio.muted,enabled=>{
      apply({muted:enabled},enabled?'Đã tắt toàn bộ âm thanh.':'Đã bật lại âm thanh.');
      const view=this.getBattleView();
      if(view){
        if(enabled)view.audio.setEnabled(false).catch(()=>{});
        else if(isBattleAudioWanted(this.settingsStore.get().audio))view.audio.setEnabled(true).catch(()=>{});
      }
    },'m9-audio-mute'));

    const addSlider=(labelText,value,testId,onInputValue,dimmed=false)=>{
      const wrap=element('div',null,`m9-range-row${dimmed?' m9-range-dimmed':''}`);
      const slider=element('input');
      slider.type='range';slider.min='0';slider.max='100';slider.step='1';slider.value=String(value);
      slider.disabled=this.pending;
      slider.dataset.testid=testId;slider.dataset.focusKey=testId;
      slider.setAttribute('aria-label',labelText);
      const out=element('output',`${value}%`);
      slider.addEventListener('pointerdown',()=>{this.draggingSlider=true;});
      slider.addEventListener('pointerup',()=>{this.draggingSlider=false;});
      slider.addEventListener('input',()=>{
        const nextVal=Number(slider.value);
        out.textContent=`${nextVal}%`;
        onInputValue(nextVal);
      });
      slider.addEventListener('change',()=>{
        this.draggingSlider=false;
        this.render();
      });
      wrap.append(slider,out);
      body.append(field(labelText,wrap));
    };

    addSlider('Âm lượng tổng (Master)',audio.masterVolume,'m9-audio-master-volume',val=>apply({masterVolume:val}),audio.muted);

    body.append(this.localCheckbox('Bật nhạc nền (Music)',audio.musicOn,enabled=>apply({musicOn:enabled}),'m82-audio-music-on'));
    addSlider('Âm lượng nhạc nền',audio.musicVolume,'m82-audio-music-volume',val=>apply({musicVolume:val}),audio.muted||!audio.musicOn);

    body.append(this.localCheckbox('Bật hiệu ứng & âm thanh trận (SFX)',audio.effectsOn,enabled=>{
      apply({effectsOn:enabled});
      const view=this.getBattleView();
      if(view){
        if(!enabled)view.audio.setEnabled(false).catch(()=>{});
        else if(isBattleAudioWanted(this.settingsStore.get().audio))view.audio.setEnabled(true).catch(()=>{});
      }
    },'m82-audio-effects-on'));
    addSlider('Âm lượng hiệu ứng (SFX)',audio.effectsVolume,'m82-audio-effects-volume',val=>apply({effectsVolume:val}),audio.muted||!audio.effectsOn);

    const actionsRow=element('div',null,'m9-actions-row');
    const battleWanted=isBattleAudioWanted(audio);
    actionsRow.append(this.button(battleWanted?'Tắt nhanh âm thanh trận':'Bật nhanh âm thanh trận',async()=>{
      const nextWanted=!isBattleAudioWanted(this.settingsStore.get().audio);
      if(nextWanted){
        const cur=this.settingsStore.get().audio;
        this.settingsStore.updateAudio({
          muted:false,effectsOn:true,
          masterVolume:cur.masterVolume>0?cur.masterVolume:100,
          effectsVolume:cur.effectsVolume>0?cur.effectsVolume:60,
        });
      }else{
        this.settingsStore.updateAudio({effectsOn:false});
      }
      const view=this.getBattleView();
      if(view){
        await view.audio.setEnabled(nextWanted).catch(()=>{});
        view.roboSoundWanted=nextWanted;
      }
      this.notice=nextWanted?'Đã bật âm thanh trong trận.':'Đã tắt âm thanh trong trận.';
      this.render();
    },{disabled:this.pending,testId:'m8-sound'}));

    actionsRow.append(this.button('Về mặc định',()=>{
      this.settingsStore.resetSection('audio');
      if(this.menuAudio)this.menuAudio.reset();
      this.notice='Đã khôi phục âm thanh mặc định (Tổng 100%, Nhạc 50%, Hiệu ứng 60%).';
      this.render();
    },{disabled:this.pending,testId:'m82-audio-reset'}));
    body.append(actionsRow);
  }

  renderOther(body){
    body.classList.add('m9-settings-scroll');
    const gameplay=this.settingsStore.get().gameplay;
    const headerRow=element('div',null,'m9-section-header');
    headerRow.append(element('h3','Lối chơi & Giao diện'),element('span','Áp dụng ngay','m9-badge-live'));
    body.append(headerRow);

    const hudSelect=selectInput([
      {value:'full',label:'Đầy đủ (Mặc định)'},
      {value:'compact',label:'Gọn nhẹ (Ẩn khung chat & mục tiêu phụ)'},
      {value:'minimal',label:'Tối giản (Chỉ giữ tỉ số, HP/MP, kỹ năng)'},
    ],gameplay.hudMode);
    hudSelect.dataset.testid='m9-hud-mode';hudSelect.dataset.focusKey='m9-hud-mode';
    hudSelect.addEventListener('change',()=>{
      this.settingsStore.updateGameplay({hudMode:hudSelect.value});
      this.notice='Đã cập nhật chế độ hiển thị HUD.';
      this.render();
    });
    body.append(field('Chế độ hiển thị HUD',hudSelect));

    body.append(this.localCheckbox('Tự động bắn thường (Chuột phải trong trận)',gameplay.autoFire,enabled=>{
      this.settingsStore.updateGameplay({autoFire:enabled});
      this.notice=enabled?'Đã bật tự động bắn thường.':'Đã tắt tự động bắn thường.';
      this.render();
    },'m122-auto-fire'));

    if(this.draft){
      for(const row of SETTINGS_FLAGS){
        body.append(this.checkbox(row.label,!!(this.draft.settingFlag&row.bit),enabled=>{
          this.draft.settingFlag=setSettingsFlag(this.draft.settingFlag,row.bit,enabled);
        }));
      }
    }

    // Private-room Bot Settings (strictly lobby-only & private bot rooms; never alters multiplayer).
    const botSection=element('div',null,'m9-settings-section');
    botSection.append(element('h3','Cài đặt phòng Bot riêng'));
    botSection.append(note('Chỉ áp dụng cho phòng Bot riêng khi tạo phòng mới; không ảnh hưởng trận ghép nhiều người.'));
    const botDraft=this.botDraft||buildBotDraft(this.snapshot?.play?.setup);
    this.botDraft=botDraft;
    const limits=botModeLimits(botDraft.mode);
    const botEditable=this.canEditPrivateBots;

    const enemyDiff=selectInput([{value:'legacy',label:'Bot gốc (Thường)'},{value:'prov3',label:'ProV3 (Thông minh · Khó)'}],botDraft.bot_ai_enemies);
    enemyDiff.disabled=!botEditable;enemyDiff.dataset.testid='m9-bot-diff-enemy';enemyDiff.dataset.focusKey='m9-bot-diff-enemy';
    enemyDiff.addEventListener('change',()=>{botDraft.bot_ai_enemies=enemyDiff.value;this.render();});
    botSection.append(field('Độ khó Bot địch',enemyDiff));

    const allyDiff=selectInput([{value:'legacy',label:'Bot gốc (Thường)'},{value:'prov3',label:'ProV3 (Thông minh · Khó)'}],botDraft.bot_ai_allies);
    allyDiff.disabled=!botEditable;allyDiff.dataset.testid='m9-bot-diff-ally';allyDiff.dataset.focusKey='m9-bot-diff-ally';
    allyDiff.addEventListener('change',()=>{botDraft.bot_ai_allies=allyDiff.value;this.render();});
    botSection.append(field('Độ khó Bot đồng đội',allyDiff));

    const levelOpts=[];
    for(let lvl=limits.levelMin;lvl<=limits.levelMax;lvl++)levelOpts.push({value:String(lvl),label:`Cấp ${lvl}`});
    const botLevel=selectInput(levelOpts,String(botDraft.level));
    botLevel.disabled=!botEditable||limits.fixed;botLevel.dataset.testid='m9-bot-level';botLevel.dataset.focusKey='m9-bot-level';
    botLevel.addEventListener('change',()=>{botDraft.level=Number(botLevel.value);this.render();});
    botSection.append(field('Cấp độ Bot',botLevel));

    const allyOpts=[];
    for(let n=limits.alliesMin;n<=limits.alliesMax;n++)allyOpts.push({value:String(n),label:`${n} Bot`});
    const botAllies=selectInput(allyOpts,String(botDraft.alliesCount));
    botAllies.disabled=!botEditable||limits.fixed;botAllies.dataset.testid='m9-bot-allies';botAllies.dataset.focusKey='m9-bot-allies';
    botAllies.addEventListener('change',()=>{botDraft.alliesCount=Number(botAllies.value);this.render();});
    botSection.append(field(`Số Bot đồng đội (${limits.alliesMin}–${limits.alliesMax})`,botAllies));

    const enemyOpts=[];
    for(let n=limits.enemiesMin;n<=limits.enemiesMax;n++)enemyOpts.push({value:String(n),label:`${n} Bot`});
    const botEnemies=selectInput(enemyOpts,String(botDraft.enemiesCount));
    botEnemies.disabled=!botEditable||limits.fixed;botEnemies.dataset.testid='m9-bot-enemies';botEnemies.dataset.focusKey='m9-bot-enemies';
    botEnemies.addEventListener('change',()=>{botDraft.enemiesCount=Number(botEnemies.value);this.render();});
    botSection.append(field(`Số Bot địch (${limits.enemiesMin}–${limits.enemiesMax})`,botEnemies));

    const qvInput=element('input');
    qvInput.type='checkbox';qvInput.checked=!!botDraft.quanvu_execute_hint;qvInput.disabled=!botEditable;
    qvInput.dataset.testid='m9-bot-quanvu-hint';qvInput.dataset.focusKey='m9-bot-quanvu-hint';
    qvInput.addEventListener('change',()=>{botDraft.quanvu_execute_hint=qvInput.checked;this.render();});
    botSection.append(field('Gợi ý trảm Quan Vũ',qvInput));

    if(!botEditable){
      const reason=this.snapshot?.multiplayer?.queue?.active
        ? 'Đang ghép trận nhiều người — không thể chỉnh Bot lúc này.'
        : this.snapshot?.play?.phase!=='lobby'
          ? 'Chỉ chỉnh được khi ở sảnh (ngoài phòng/trận).'
          : 'Đang chờ dữ liệu cài đặt phòng Bot.';
      botSection.append(note(reason));
    }else{
      botSection.append(this.button(this.savingBots?'Đang lưu Bot…':'Lưu cài đặt Bot',()=>this.saveBotSettings(),{
        disabled:!botEditable,testId:'m9-bot-save',
      }));
    }
    body.append(botSection);

    const footerActions=element('div',null,'m9-actions-row m9-other-actions');
    if(this.snapshot?.play?.phase==='scene'){
      const room=this.snapshot.play?.room;
      const canSurrender=canSurrenderBattle(this.client.combat||this.snapshot.play.combat,room)
        &&typeof this.client.surrenderBattle==='function';
      if(canSurrender){
        if(!this.surrenderConfirm){
          footerActions.append(this.button('Đầu hàng',()=>{this.surrenderConfirm=true;this.render();},{
            disabled:!this.mutable,testId:'m122-settings-surrender',
          }));
        }else{
          footerActions.append(this.button('Xác nhận đầu hàng',()=>this.surrenderBattle(),{
            disabled:!this.mutable,testId:'m122-settings-surrender-confirm',
          }));
          footerActions.append(this.button('Hủy đầu hàng',()=>{this.surrenderConfirm=false;this.render();},{
            disabled:this.pending,testId:'m122-settings-surrender-cancel',
          }));
        }
      }
      footerActions.append(this.button(this.leaving?'Đang rời trận…':'Rời trận & về sảnh',()=>this.leaveBattle(),{
        disabled:!this.mutable||typeof this.client.leaveRoom!=='function',testId:'m85-settings-leave',
      }));
    }
    footerActions.append(this.button('Khôi phục tất cả mặc định',()=>this.resetAllDefaults(),{
      disabled:this.pending,testId:'m9-reset-all',
    }));
    body.append(footerActions);
  }

  checkbox(label,checked,change){
    const input=element('input');input.type='checkbox';input.dataset.focusKey=label;input.checked=checked;input.disabled=!this.mutable;
    input.addEventListener('change',()=>{if(this.mutable){change(input.checked);this.render();}});
    return field(label,input);
  }

  localCheckbox(label,checked,change,testId=''){
    const input=element('input');input.type='checkbox';input.checked=!!checked;input.disabled=this.pending;
    input.dataset.focusKey=testId||label;if(testId)input.dataset.testid=testId;
    input.addEventListener('change',()=>{if(!this.pending){change(input.checked);this.render();}});
    return field(label,input);
  }

  render(){
    if(this.disposed||!this.content)return;
    const localSettings=this.settingsStore.get();
    const renderKey=JSON.stringify([
      this.tab,this.draft,this.pending,this.leaving,this.surrenderConfirm,this.savingBots,this.notice,this.mutable,this.changed,
      this.captureAction,this.captureMovementDir,this.supportedActions,this.supportedQuickcast,
      localSettings,this.rendererDraft,this.botDraft,this.canEditPrivateBots,
      this.snapshot?.play?.phase,this.getBattleView()?.roboSoundWanted,
    ]);
    if(renderKey===this.lastRenderKey)return;this.lastRenderKey=renderKey;
    const active=this.content.contains(this.doc?.activeElement)?this.doc.activeElement:null;
    const focusKey=active?.dataset?.focusKey||active?.dataset?.testid;
    const header=element('header',null,'m81-settings-header');
    const heading=element('h2','Cài đặt');if(this.assets?.['settings.title'])heading.className='m85-settings-sr-only';header.append(heading);
    if(this.panel?.close){this.panel.close.disabled=this.pending;this.panel.close.dataset.testid='m81-settings-close';}
    else header.append(actionButton('Đóng',()=>this.close(),{disabled:this.pending,testId:'m81-settings-close'}));
    const tabs=element('nav',null,'m81-settings-tabs');tabs.setAttribute('aria-label','Nhóm cài đặt');
    for(const [id,label] of [['battle','Chiến đấu'],['graphics','Đồ họa'],['audio','Âm thanh'],['other','Khác']]){
      const button=actionButton(label,()=>{this.tab=id;this.captureAction=null;this.captureMovementDir=null;this.render();});
      button.dataset.focusKey=`tab-${id}`;button.dataset.testid=`tab-${id}`;
      button.setAttribute('aria-pressed',String(this.tab===id));
      const tabSkin=this.assets?.[this.tab===id?'settings.tabDown':'settings.tabUp'];
      if(tabSkin){
        button.classList.add('m81-settings-native-tab');button.style.width=`${tabSkin.width}px`;button.style.height=`${tabSkin.height}px`;
        button.style.backgroundImage=`url("${tabSkin.url}")`;
        const name={battle:'battle',graphics:'picture',audio:'audio',other:'other'}[id];
        const word=this.assets[`settings.${name}${this.tab===id?'Down':'Up'}`];
        if(word){button.textContent='';button.setAttribute('aria-label',label);button.append(skinImage(word,{x:(tabSkin.width-word.width)/2,y:(tabSkin.height-word.height)/2}));}
      }
      tabs.append(button);
    }
    const body=element('div',null,'m81-settings-body');
    if(this.tab==='battle')this.renderBattle(body);
    else if(this.tab==='graphics')this.renderGraphics(body);
    else if(this.tab==='audio')this.renderAudio(body);
    else if(this.tab==='other')this.renderOther(body);

    const footer=element('footer',null,'m81-settings-footer');
    const busyLabel=this.leaving?'Đang rời trận…':'Đang lưu…';
    const save=this.button(this.pending?busyLabel:'OK',()=>this.applyAndClose(),{disabled:this.pending||!!this.changed&&!this.mutable,testId:'m81-settings-save'});
    const confirm=this.assets?.['settings.confirm'];
    if(confirm){save.textContent='';save.setAttribute('aria-label',this.pending?busyLabel:'OK');save.title='Lưu cài đặt và đóng';save.classList.add('m81-settings-native-confirm');save.style.width=`${confirm.width}px`;save.style.height=`${confirm.height}px`;save.append(skinImage(confirm,{x:0,y:0}));}
    footer.append(save);
    const capturing=this.captureAction!=null||this.captureMovementDir!=null;
    const status=note(capturing?'':this.notice||(this.changed?'Có thay đổi phím/tài khoản chưa lưu (bấm OK để lưu).':' '));
    status.setAttribute('role','status');footer.append(status);
    this.content.replaceChildren(header,tabs,body,footer);
    if(capturing){
      const {shade,dialog}=this.renderCapture();this.content.append(shade);dialog.focus({preventScroll:true});
    }else if(focusKey){
      const restored=[...this.content.querySelectorAll('[data-focus-key],[data-testid]')].find(node=>(node.dataset.focusKey||node.dataset.testid)===focusKey);
      if(restored&&!restored.disabled)restored.focus({preventScroll:true});else this.content.focus({preventScroll:true});
    }else if(!this.host.contains(this.doc?.activeElement)){
      this.content.focus({preventScroll:true});
    }
  }

  dispose(){
    this.disposed=true;this.epoch++;this.captureAction=null;this.captureMovementDir=null;this.draggingSlider=false;
    this.unsubscribeSettings?.();this.unsubscribeSettings=null;
    if(this.win?.removeEventListener){
      this.win.removeEventListener('keydown',this.handleKeyDown,true);
      this.win.removeEventListener('keyup',this.stopKeyUp,true);
    }else{
      this.host.removeEventListener('keydown',this.handleKeyDown);
      this.host.removeEventListener('keyup',this.stopKeyUp);
    }
    this.getBattleView?.()?.input?.releaseAll?.('settings');
    this.host.style.removeProperty('--m85-settings-highlight');
    this.host.replaceChildren();
  }
}
