import {visualPosition} from '../gameplay/combat_state.js';
import {clampSkillAim} from '../gameplay/battle_input.js';
import {selectionMode} from '../gameplay/tank_registry.js';
import {resourceSequence} from './battle_effects.js';
import {songokuMuzzle, songokuSkillRange} from './songoku_visuals.js';
import {luffySkillRange} from './luffy_visuals.js';

/** SelfTank.showSkillRange; ranges are presentation metadata, never hit tests. */
export function nativeSkillPreview(skill,from,to) {
  if(!skill||!(Number(skill.iRange)>0)||!from||!to)return null;
  const type=Number(skill.iSRangeType)||0,target=Number(skill.iSType),radius=Number(skill.iSelectRange)||0;
  const param=Number(skill.iSRangeParam)||0,sectorOffset=type===2&&!skill.sectorAtHullCenter?36:0;
  const range=Number(skill.iRange)+sectorOffset;
  const dx=to.x-from.x,dy=to.y-from.y,distance=Math.hypot(dx,dy),heading=Math.atan2(dy,dx);
  const result={from,to,range,maxRing:distance>range,shape:null,heading};
  if(![0,1,10,11].includes(target))return result;
  if(type===0&&target===0)result.shape={kind:'circle',radius};
  else if(type===3)result.shape={kind:'asset',asset:'select_arrow',x:from.x,y:from.y,rotation:heading+Math.PI/2,
    scaleX:param>0&&radius>0?param/48:1,scaleY:param>0&&radius>0?radius/165:Math.min(range,Math.max(165,distance))/165};
  else if(type===1||type===5)result.shape={kind:'asset',asset:param?'select_rect':'select_arrow',x:from.x,y:from.y,
    rotation:heading+Math.PI/2,scaleX:param?param/70:1,scaleY:param?radius/225:range/165};
  else if(type===2)result.shape={kind:'sector',radius,angle:param,rotation:heading-Math.PI/2,offset:sectorOffset};
  else if(type===6)result.shape={kind:'asset',asset:'select_vertical_dir',x:to.x,y:to.y,
    rotation:heading-Math.PI/2,scaleX:param/215,scaleY:1};
  return result;
}

export function drawNativeTargeting(view,state,now) {
  const input=view.input.snapshot(),self=state.actors[String(state.selfObjectId)];
  if(!self||self.dead||self.removed||self.hp<=0||state.result)return;
  const slots=state.skills?.[String(self.objectId)]||{};
  // Feedback and inspection are presentation-only. Never select a slot or
  // substitute their aim for the live input/cast path.
  const current=preview=>preview&&preview.skillId>0&&slots[String(preview.slot)]?.skillId===preview.skillId;
  const warning=current(input.rangeFeedback)&&input.rangeFeedback.expiresAt>now;
  const mouseSelected=input.active&&input.buttonSelection&&input.selectedSlot;
  const hover=!warning&&!mouseSelected&&current(input.hoveredSkill);
  if(!warning&&!hover&&!mouseSelected&&(!input.active||!input.selectedSlot||!input.aim))return;
  const slot=mouseSelected?input.selectedSlot:warning?input.rangeFeedback.slot:hover?input.hoveredSkill.slot:input.selectedSlot;
  const entry=slots[String(slot)];
  const catalog=view.prepared.catalog;
  const native = catalog.skills[String(entry?.skillId)];
  const skill = luffySkillRange(catalog.luffyCombat, self, songokuSkillRange(catalog.songokuCombat, self, native));
  const from=visualPosition(self,now);
  let aim=input.aim;
  if(warning||hover||mouseSelected){
    aim=mouseSelected ? aim||input.lastMapAim : input.lastMapAim||aim;
    if(!aim||!Number.isFinite(aim.x)||!Number.isFinite(aim.y)
        ||Math.hypot(aim.x-from.x,aim.y-from.y)<.001){
      const angle=(Number(self.cannonAngle)||0)*Math.PI/180,range=Number(skill?.iRange)||0;
      aim={x:from.x+Math.sin(angle)*range,y:from.y-Math.cos(angle)*range};
    }
  }
  const mode=selectionMode(skill,entry?.skillId);
  const reticle=mouseSelected&&input.aim&&(mode==='point'||mode==='selected');
  if(mouseSelected&&aim)aim=clampSkillAim(from,aim,Number(skill?.iRange)||0);
  const heading=aim&&Math.atan2(aim.y-from.y,aim.x-from.x);
  const beamOrigin=skill?.songokuV2&&Number(skill.nId)===catalog.songokuCombat?.space&&catalog.songokuV2&&Number.isFinite(heading)
    ?songokuMuzzle(catalog.songokuV2,self.externalId,heading,from.x,from.y):from;
  const value=nativeSkillPreview(skill,beamOrigin,aim);
  if(!value)return;
  const c=view.context,origin=view.screenPoint(value.from.x,value.from.y),zoom=view.camera.zoom;
  c.save();c.translate(origin.x,origin.y);c.scale(zoom,zoom);
  if(warning||hover||mouseSelected||value.maxRing||skill?.hybridTarget){
    c.strokeStyle=warning?'#ff0000':'#02f0ff';c.lineWidth=2;c.beginPath();c.arc(0,0,value.range,0,Math.PI*2);c.stroke();
  }
  if((reticle||skill?.hybridTarget&&!warning)&&aim){
    const dx=aim.x-value.from.x,dy=aim.y-value.from.y,dist=Math.hypot(dx,dy),r=value.range;
    const scale=r>0&&dist>r?r/dist:1;
    const lx=dx*scale,ly=dy*scale;
    c.save();c.strokeStyle='rgba(2,240,255,.75)';c.fillStyle='rgba(2,240,255,.22)';c.lineWidth=1.5;
    c.setLineDash([6,4]);c.beginPath();c.moveTo(0,0);c.lineTo(lx,ly);c.stroke();
    c.setLineDash([]);c.beginPath();c.arc(lx,ly,20,0,Math.PI*2);c.fill();c.stroke();c.restore();
  }
  const shape=warning&&!mouseSelected?null:value.shape;
  if(shape?.kind==='circle'){c.fillStyle=hover||mouseSelected?'rgba(2,240,255,.3)':'rgba(255,0,0,.3)';c.beginPath();c.arc(0,0,shape.radius,0,Math.PI*2);c.fill();}
  if(shape?.kind==='sector'){
    c.rotate(shape.rotation);c.beginPath();c.moveTo(0,shape.offset);
    for(let i=0;i<shape.angle;i++){const a=((180-shape.angle)/2+i)*Math.PI/180;c.lineTo(shape.radius*Math.cos(a),shape.radius*Math.sin(a)+shape.offset);}
    c.closePath();c.fillStyle='rgba(2,240,255,.4)';c.strokeStyle='rgba(2,240,255,.5)';c.lineWidth=3;c.fill();c.stroke();
  }
  c.restore();
  if(shape?.kind==='asset'){
    const sequence=resourceSequence(view.store,view.prepared.catalog.modePresentation?.resources?.[shape.asset]);
    if(sequence)view.drawSequence(sequence,Math.floor(Math.max(0,now-view.animationStart)/sequence.frameMs)%sequence.frames.length,
      shape.x,shape.y,shape.rotation,1,{scaleX:shape.scaleX,scaleY:shape.scaleY});
  }
}
