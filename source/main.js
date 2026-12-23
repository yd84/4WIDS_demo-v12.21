import {createTractionStory,createStoryDisplay} from './traction-story.js';
import {createRedistributionCue} from './redistribution.js';
import {createExhibitionCheck} from './exhibition-check.js';
import {compact,createBudget} from './quality.js';
import {fieldAssets} from './field-assets.js';
import * as THREE from 'three';
import { createPackChart } from './pack-chart.js';
import { createSandField } from './sand-field.js';
import { createSandSurface } from './sand-surface.js';
import { createTractionReference } from './traction-reference.js';
import { createTractionTrails } from './traction-trails.js';
import {createTurnComparison,preferTurnShot} from './turn-comparison.js';
import { Vehicle } from './physics.js';
import { createTerrain } from './terrain.js';
import { createVehicle } from './vehicle.js';
import { DriverInput } from './input.js';
import { createCommandDisplay } from './command-display.js';
import {createHaptics} from './haptics.js';
import {createPadPanel} from './pad-panel.js';
import { createGamepadReader } from './gamepad.js';
import { bindControls } from './controls.js';
import { bindFullscreen } from './fullscreen.js';
import { createOrbit } from './orbit.js';
import { createInstruments } from './instruments.js';
import { FixedClock, STEP } from './timing.js';
import {createPresentationClock} from './presentation-clock.js';
import { createCruiseMode, idleBeforeCruise } from './cruise-mode.js';
import {groundHeight} from './world.js';
import {SandEncounters} from './sand-encounters.js';
import { CruisePlanner } from './cruise-planner.js';
import { createCruiseGuide } from './cruise-guide.js';
import { createDetailViews } from './detail-views.js';
import { createSuspensionEvent } from './suspension-event.js';
import { createSuspensionShot, SHOT } from './suspension-shot.js';
import { createShotLookahead } from './shot-lookahead.js';
import { createShotRing } from './shot-ring.js';
import { createPassiveReference } from './passive-reference.js';
import { createSteeringCue } from './steering-cue.js';
import { createDeckOverlay } from './deck-overlay.js';
import { frameSurfaces } from './frames.js';

const canvas = document.getElementById('world');
const error = document.getElementById('error');
const clamp = THREE.MathUtils.clamp;
const rad = THREE.MathUtils.degToRad;
const clock = new FixedClock(), input = new DriverInput();
const stage = document.getElementById('stage');
const displayArea = document.getElementById('display-area');
const presentation = document.getElementById('presentation');
let stageScale=1;
function fitStage() {
  const box=displayArea.getBoundingClientRect();
  if(box.width<=0 || box.height<=0){stageScale=0;return;}
  // Fit the title and the entire fixed-aspect stage with a single scale.
  stageScale=Math.min(box.width/presentation.offsetWidth,box.height/presentation.offsetHeight);
  presentation.style.setProperty('--stage-scale',String(stageScale));
  stage.style.setProperty('--edge',1/Math.max(.1,stageScale)+'px');
}
fitStage();
frameSurfaces();
window.addEventListener('resize',fitStage);
const bodyFields = ['X','Y','z','heading','pitch','roll','speed','distance','u','v','r','p','q','limit','yawMomentRequest','activity','packPower','drawWh','recoveredWh'];
const wheelFields = ['x','y','X','Y','h','mu','sand','sinkage','hubH','delta','angle','omega','Fx','Fy','Fz','vLong','vLat','travel','torque','motorTorque','motorPower','suspensionPower','busPower','slip','powerLoss','activity'];
function buffer() { return { wheels:Array.from({length:4},()=>({})) }; }
function sample(into, next, prev=null, alpha=1) {
  into.referenceLimited=!!next.referenceLimited;
  for(const f of bodyFields) into[f]=prev ? prev[f]+(next[f]-prev[f])*alpha : next[f];
  for(let i=0;i<4;i++) {
    // control() sets the command BEFORE integrating delta. It applies
    // throughout that interval, even when we interpolate the wheel pose.
    into.wheels[i].target=next.wheels[i].target;
    for(const f of wheelFields) {
      const v=next.wheels[i][f]; into.wheels[i][f]=prev ? prev.wheels[i][f]+(v-prev.wheels[i][f])*alpha : v;
    }
  }
}
function showError(message) { error.hidden=false; error.textContent=message; }
// Three re-creates its caches on restoration. Remove the old dispose
// listeners before that happens, especially for tile geometries that will
// be retired later. These objects retain their CPU data for the next draw.
function releaseGraphics(root) {
  const resources=new Set();
  if(root.environment)resources.add(root.environment);
  root.traverse(object=>{
    if(object.geometry)resources.add(object.geometry);
    if(object.shadow)resources.add(object.shadow);
    if(object.isInstancedMesh)resources.add(object);
    const materials=Array.isArray(object.material)?object.material:[object.material];
    for(const material of materials){
      if(!material||resources.has(material))continue;
      for(const value of Object.values(material))if(value?.isTexture)resources.add(value);
      resources.add(material);
    }
  });
  for(const resource of resources)resource.dispose();
}
function boot() {
  const gl=canvas.getContext('webgl2',{antialias:!compact,alpha:false,powerPreference:'default'});
  if(!gl) {showError('此浏览器无法使用 WebGL 2。请开启硬件加速，或使用支持 WebGL 2 的浏览器重新打开。');return;}
  const renderer=new THREE.WebGLRenderer({canvas,context:gl,antialias:!compact});
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.1;
  renderer.shadowMap.enabled=!compact; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  // One transparent layer for the motors, above the glass. Render the map once.
  const motorCanvas=document.getElementById('detail-motors');
  const motors=new THREE.WebGLRenderer({canvas:motorCanvas,alpha:true,premultipliedAlpha:true});
  motors.outputColorSpace=renderer.outputColorSpace;
  motors.toneMapping=renderer.toneMapping;
  motors.toneMappingExposure=renderer.toneMappingExposure;
  motors.setClearColor(0,0);
  const scene=new THREE.Scene();
  const check=location.hash==='#check'||location.pathname.endsWith('/pi4-check.html')?createExhibitionCheck(canvas):null;
  const budget=createBudget();
  const sand=createSandField(),surface=createSandSurface(scene,()=>{redraw=true;},renderer);
  const terrain=createTerrain(scene,renderer,fieldAssets,()=>{redraw=true;},surface.uniforms), model=createVehicle(scene);
  const reference=createPassiveReference(),comparison=createDeckOverlay(model);
  function endComparison() {reference.reset();comparison.hide();}
  const detailViews=createDetailViews(model);
  const hubSpeed=document.getElementById('detail-rpm');
  const driveArea=canvas.parentElement;
  const detailSlots=[...document.querySelectorAll('#detail-panel [data-detail]')];
  const detailRects={};
  const card=document.getElementById('detail-panel');
  const dashboard=document.getElementById('panel');
  function togglePanel(panel,hiddenClass){
    const hidden=stage.classList.toggle(hiddenClass);
    panel.toggleAttribute('inert',hidden);
    redraw=true;
  }

  const traction=createTractionReference(), trails=createTractionTrails(scene);
  const turn=createTurnComparison();
  let turns=0,suspensions=0,sandStories=0;
  const turnTitle=document.getElementById('turn-title');
  let preview=document.body.hasAttribute('data-turn-preview');
  const start=preview?{X:-16,Y:48,heading:.40+Math.PI/2+1.058}:{};
  const vehicle=new Vehicle({...start,grip:sand.grip}), previous=buffer(), rendered=buffer();
  const steeringCue=createSteeringCue(vehicle.wheels),redistribution=createRedistributionCue();
  sample(previous,vehicle); sample(rendered,vehicle);
  const drawGauges=createInstruments(),packChart=createPackChart();
  const story=createTractionStory(),drawStory=createStoryDisplay();
  const camera=new THREE.PerspectiveCamera(37,1,.065,1500);
  // Preserve the framing of the zoom controls when fitting the wider lens.
  const distanceScale=Math.tan(rad(28.5/2))/Math.tan(rad(camera.fov/2));
  const cameraTarget=new THREE.Vector3(vehicle.X,vehicle.z+.55,-vehicle.Y);
  let originX=0,originY=0;
  let inspecting=false,paused=false,lost=false,blurred=false,prevTime=null,redraw=true,halo=0;
  const lecture=createPresentationClock();
  const canPoll=()=>!inspecting&&!paused&&!lost&&!blurred&&!document.hidden;
  const canDrive=()=>canPoll()&&!lecture.frozen;
  const reduce=matchMedia('(prefers-reduced-motion:reduce)');
  const orbit=createOrbit(canvas,document.getElementById('reset-view'),canDrive,()=>stageScale,reduce);
  // Test the patch centre and its interior against the most recently drawn
  // camera, excluding the strip under the detail panel. Only on route extension.
  const projected=new THREE.Vector3();
  const encounters=new SandEncounters(sand,p=>{
    const c=Math.cos(p.heading),s=Math.sin(p.heading);
    for(const u of [0,-.78,.78])for(const v of [0,-.72,.72]){
      const X=p.X+u*p.halfLength*c-v*p.halfWidth*s;
      const Y=p.Y+u*p.halfLength*s+v*p.halfWidth*c;
      projected.set(X-originX,groundHeight(X,Y),originY-Y).project(camera);
      if(Math.abs(projected.z)<1&&Math.abs(projected.y)<1&&
         projected.x>2*leftStrip/canvasW-1&&projected.x<2*(leftStrip+viewportW)/canvasW-1)return true;
    }
    return false;
  });
  const planner=new CruisePlanner(Math.random,encounters), guide=createCruiseGuide(scene);
  const suspensionEvent=createSuspensionEvent(), shot=createSuspensionShot();
  const lookahead=createShotLookahead(),drawRing=createShotRing(document.getElementById('shot-ring'));
  let queued=null;
  const onDemand=()=>!!(planner.requested||planner.presenting||queued);
  function cancelRequests(){
    planner.requested=queued=null;
    planner.presenting=false;
  }
  const cruise=createCruiseMode(document.getElementById('hint'),document.getElementById('screensaver'),
    (kind,continuing) => {
      if(!continuing)turns=suspensions=sandStories=0;
      suspensionEvent.reset();
      if(kind){
        encounters.release();traction.reset();redistribution.reset();
        shot.skipCooldown();
        if(orbit.target.distance<7.6)orbit.target.distance=10;
      }
      const forward=continuing?planner.forward:orbit.view.azimuth+Math.PI/2;
      planner.start(vehicle,forward,!kind,!kind&&preview,kind);preview=false;
      if(kind||!reduce.matches)lookahead.start(vehicle,planner);
    },
    () => {
      cancelRequests();
      turn.interrupt();encounters.release();if(story.active)redistribution.reset();
      story.interrupt();drawStory(story.sample());suspensionEvent.reset();lookahead.reset();
      shot.interrupt(lecture.time()/1000);endComparison();guide.hide();
    },lecture.time);
  function currentShot(time){
    return story.active?'sand':turn.active?'turn':shot.status(time/1000).phase==='focus'?'suspension':null;
  }
  function requestDemo(kind,time){
    const running=cruise.active&&screen.hidden&&currentShot(time);
    if(running){
      // Only keep the newest distinct request while the lens is occupied.
      if(kind!==running){queued=kind;cruise.presenting(true,time);}
    }else if(kind!==planner.requested){
      if(!cruise.active||!screen.hidden){shot.reset(time/1000);endComparison();}
      cruise.request(kind,time);
    }
  }
  function updateRequests(time){
    if(!onDemand())return;
    const current=currentShot(time);
    if(current){
      if(planner.requested===current){
        planner.requested=null;
        planner.presenting=true;
        cruise.presenting(true,time);
      }
      return;
    }
    if(queued){
      const kind=queued;
      queued=null;
      cruise.request(kind,time);
    }else if(planner.presenting){
      // The vehicle never stopped. Leave its exit path and controller intact.
      planner.presenting=false;
      cruise.presenting(false,time);
    }
  }
  const showCommand=createCommandDisplay(document.getElementById('legend'));
  const readPad=createGamepadReader(navigator);
  const haptics=createHaptics();
  window.addEventListener('gamepaddisconnected',e=>{
    readPad.disconnect(e.gamepad.index);
    haptics.disconnect(e.gamepad.index);
  });
  window.addEventListener('pagehide',haptics.stop);
  let padIndex=null;
  const fullscreenButton=document.getElementById('fullscreen-toggle');
  const toggleFullscreen=bindFullscreen(fullscreenButton,document.getElementById('fullscreen-message'));
  const controls=bindControls({input,cruise,enabled:canDrive,resetView:orbit.restore,fullscreenButton,toggleFullscreen});
  const padPanel=createPadPanel(readPad,open=>{
    inspecting=open;
    clear({keepAxes:true});
  },()=>lecture.frozen);
  // If motion preferences change mid-route, restart the independent
  // predictor at the current pose. Do not restart or reseed the planner.
  reduce.addEventListener('change',()=>{
    haptics.stop();
    turn.interrupt(true);
    story.interrupt(true);drawStory(story.sample());
    steeringCue.reset();redistribution.reset();
    lookahead.reset();suspensionEvent.reset();shot.reset(lecture.time()/1000);endComparison();
    if((!reduce.matches||onDemand())&&cruise.active)lookahead.start(vehicle,planner);
    redraw=true;
  });
  const haloEl=document.getElementById('coordination');
  let viewportW=0,viewportH=0,canvasW=0,leftStrip=0,anchorY=0;
  let displayDpr=0,gaugeDensity=1;
  let lastOffset=NaN,lastZoom=NaN,lift=0;
  function project(elevation=orbit.view.elevation) {
    const {distance}=orbit.view;
    const d=distance*distanceScale;
    // The optical target sits above the chassis. Frame the wheel assembly around the screen anchor.
    const offset=lift*viewportH+.20*Math.cos(elevation)*viewportH*camera.zoom/(2*d*Math.tan(rad(camera.fov/2)));
    if(camera.zoom===lastZoom && Math.abs(offset-lastOffset)<.05)return;
    lastOffset=offset;lastZoom=camera.zoom;
    camera.setViewOffset(viewportW,viewportH,-leftStrip,viewportH*.5-anchorY+offset,canvasW,viewportH);
  }
  let resizePending=false;
  function fit() {
    if(lecture.frozen){resizePending=true;return;}
    if(stageScale<=0 || lost)return;
    const h=driveArea.clientHeight;
    // Rendering density changes with the display. Logical camera and dial coordinates stay fixed.
    displayDpr=window.devicePixelRatio||1;
    const density=stageScale*displayDpr;
    gaugeDensity=Math.min(compact?1.5:3,Math.max(density*1.2,1.2));
    canvasW=canvas.clientWidth;
    leftStrip=canvasW-driveArea.clientWidth;
    comparison.resize(driveArea.clientWidth,h);
    // Prevent exceptionally wide, high-DPI screens from requesting a huge
    // multisample buffer; the DOM and gauge labels keep their native clarity.
    const glLimit=Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const renderScale=Math.min(density,Math.sqrt(budget.pixels/(canvasW*h)),glLimit/canvasW,glLimit/h);
    renderer.setDrawingBufferSize(canvasW,h,renderScale);
    const surface=card.getBoundingClientRect();
    const sx=card.clientWidth/surface.width,sy=card.clientHeight/surface.height;
    const detailScale=Math.min(density,Math.sqrt(budget.pixels/(driveArea.clientWidth*h)));
    motors.setDrawingBufferSize(card.clientWidth,card.clientHeight,detailScale);
    for(const slot of detailSlots) {
      const r=slot.getBoundingClientRect();
      detailRects[slot.dataset.detail]={x:(r.left-surface.left)*sx,y:(surface.bottom-r.bottom)*sy,
        width:r.width*sx,height:r.height*sy};
    }
    // Extend the map behind the card, preserving the original optical centre
    // in the usable driving area, even when the viewer zooms or orbits.
    viewportW=Math.max(1,card.offsetLeft);
    driveArea.style.setProperty('--drive-center',viewportW/2+'px');
    viewportH=h;
    anchorY=h*.54;
    camera.aspect=viewportW/h;
    lastOffset=NaN;project();
    drawGauges.resize(gaugeDensity);packChart.resize(gaugeDensity);redraw=true;
  }
  function clear({keepAxes=false}={}) {
    haptics.stop();
    if(!keepAxes)readPad.resetAxes();
    controls.clear();cruise.reset();steeringCue.reset();redistribution.reset();traction.reset();
    turn.interrupt(true);
    story.interrupt(true);drawStory(story.sample());simPaint=0;
    padIndex=null;showCommand();
    suspensionEvent.reset();shot.reset(lecture.time()/1000);
    input.clear();clock.remainder=0;prevTime=null;nextPaint=0;lastPaint=-Infinity;
    sample(previous,vehicle);orbit.release();redraw=true;
  }
  window.addEventListener('resize',fit);
  function clearUnlessFrozen(){if(!lecture.frozen)clear();}
  window.addEventListener('blur',()=>{blurred=true;clearUnlessFrozen();});
  window.addEventListener('focus',()=>{blurred=false;clearUnlessFrozen();});
  document.addEventListener('visibilitychange',clearUnlessFrozen);
  const lostSurfaces=new Set();
  for(const target of [canvas,motorCanvas]){
    target.addEventListener('webglcontextlost',e=>{
      e.preventDefault();lostSurfaces.add(target);lost=true;clear();
      showError('图形上下文已中断，正在等待浏览器恢复。');
      if(target===canvas)releaseGraphics(scene);
      else detailViews.release(releaseGraphics);
    });
    target.addEventListener('webglcontextrestored',()=>{
      lostSurfaces.delete(target);
      if(lostSurfaces.size)return;
      lost=false;clear();error.hidden=true;error.textContent='';fit();
    });
  }
  window.FourWheelLab=Object.freeze({
    submitInput(data){
      if(!canDrive())return false;
      const now=lecture.time(), valid=input.submit(data,now);
      if(valid && Math.max(input.frame.throttle,input.frame.brake,Math.abs(input.frame.steer))>.06)cruise.activity(now);
      return valid;
    },
    releaseInput(){input.release();},
    pause(){paused=true;clear();},
    resume(){paused=false;clear();}
  });
  const dustWheels=Array.from({length:4},()=>({}));
  const nextTarget=new THREE.Vector3();
  let firstStandstill=true,lastPaint=-Infinity,lastHUD=-Infinity,nextPaint=0;
  const screen=document.getElementById('screensaver');
  let lastGlass=false,simPaint=0;
  function frame(rawTime) {
    requestAnimationFrame(frame);
    if(lost||document.hidden||stageScale<=0){haptics.stop();return;}
    const device=canPoll()?readPad(lecture.frozen||!screen.hidden):null;
    // Consume the waking button before pause, point requests or page changes.
    // Keep simultaneous, newly applied stick input available for driving.
    const action=device?.buttonTap&&cruise.wakeSaver(lecture.time(rawTime))?null:device;
    if(action?.freeze){
      if(!lecture.frozen){
        haptics.stop();
        packChart.freeze(true);
        lecture.pause(rawTime);
        return;
      }
      lecture.resume(rawTime);
      packChart.freeze(false);
      if(cruise.active&&device.active)readPad.waitForRelease();
      if(resizePending){resizePending=false;fit();}
      return;
    }
    if(lecture.frozen)return;
    const time=lecture.time(rawTime);
    if((window.devicePixelRatio||1)!==displayDpr)fit();
    if(inspecting)padPanel.show(time);
    const live=canDrive();
    if(!live && !redraw)return;
    const mustRender=redraw;
    redraw=false;
    const dt=prevTime===null ? 0 : Math.min(.125,Math.max(0,(time-prevTime)/1000));
    prevTime=time;
    if(live&&action&&!action.glassPage){
      if(action.fullscreen)toggleFullscreen();
      if(action.resetView||action.orbitX||action.orbitY){
        // The initial still frame may be cached even if the car hasn't moved.
        firstStandstill=false;
        if(action.resetView)orbit.restore();
        else orbit.nudge(action.orbitX,action.orbitY,dt);
      }
      if(action.fullscreen||action.resetView||action.orbitX||action.orbitY)cruise.displayActivity(time);
    }
    const {azimuth,elevation,distance}=orbit.advance(dt);
    const external=input.frame && time<=input.deadline;
    // A neutral stick never overrides the automatic planner. Preserve the
    // existing external interface and keyboard priority when devices coexist.
    let pad=device?.active && !external && !input.keys.size ? device : null;
    if(live){
      cruise.gamepadConnected(device?.unmapped?'unmapped':!!device);
      if(action?.toggleDashboard||action?.toggleDetails){
        if(action.toggleDashboard)togglePanel(dashboard,'dashboard-hidden');
        if(action.toggleDetails)togglePanel(card,'details-hidden');
        cruise.displayActivity(time);
      }
      if(action?.demo){
        controls.clear();input.release();
        if(device.active)readPad.waitForRelease();
        pad=null;
        requestDemo(action.demo,time);
      }else if(action?.glassPage){
        if(onDemand()){
          cancelRequests();
          cruise.presenting(false,time);
        }
        // An already held accelerator must neither drive behind the glass
        // nor count as a fresh takeover on the next animation frame.
        cruise.togglePage(action.glassPage,time);
        if(!screen.hidden){
          controls.clear();
          input.release();
          if(device.active)readPad.waitForRelease();
          pad=null;
        }
      }
      const activeIndex=pad?.index??null;
      if(activeIndex!==padIndex){
        input.resetReverse();
        padIndex=activeIndex;
        if(pad)cruise.activity(time);
      }
      cruise.update(time,controls.held||!!pad);
    }
    const observeSuspension=cruise.active&&live&&(!reduce.matches||onDemand());
    if(reduce.matches&&!onDemand())shot.reset(time/1000);
    const glass=!screen.hidden;
    haptics.update(live&&!cruise.active&&!glass&&!reduce.matches?pad:null,time);
    if(glass&&story.active)story.interrupt(true);
    if(glass&&turn.active)turn.interrupt(true);
    const canExplain=observeSuspension&&!glass;
    const target=planner.requested;
    const eligible=kind=>target?target===kind:!planner.presenting&&!queued;
    function integrate(last){
      if(last)sample(previous,vehicle);
      const recovering=!!planner.escape;
      const command=cruise.active ? planner.command(vehicle,STEP) : input.read(vehicle.u,STEP,time,pad);
      if(cruise.active&&recovering!==!!planner.escape){
        suspensionEvent.reset();
        if(planner.escape||!observeSuspension)lookahead.reset();
        else lookahead.start(vehicle,planner);
      }
      if(last)showCommand(command);
      if(cruise.active)encounters.prepare(vehicle,!planner.escape&&canExplain&&story.ready&&eligible('sand'),target==='sand');
      traction.step(vehicle,command,onDemand()||story.active||!!encounters.pending);
      vehicle.step(command,reduce.matches&&!onDemand()?null:redistribution.report);
      if(!reduce.matches||onDemand()){
        steeringCue.step(STEP);
        redistribution.step(vehicle,command,STEP);
      }
      packChart.sample(vehicle.packPower,STEP);
      if(observeSuspension){
        // Share only the driver's command. A new fork already includes the
        // current tick, so its first independent step is on the next tick.
        reference.step(command);
        const event=suspensionEvent.update(vehicle,command,STEP);
        const early=lookahead.step(vehicle,planner,event,STEP);
        const turning=turn.active;
        const preferTurn=target==='turn'||preferTurnShot(turns,suspensions,sandStories);
        const canTurn=canExplain&&story.ready&&(turning||eligible('turn'))&&
          (target==='turn'||turning||!traction.active)&&!encounters.pending&&
          shot.status(time/1000).phase==='ready'&&orbit.target.distance>7.5;
        turn.step(vehicle,planner,canTurn,preferTurn);
        if(!turning&&turn.active)turns++;
        if(turning&&!turn.active){
          shot.afterTurn(time/1000);
          // A rock or loss of grip invalidated the comparison before its
          // normal fade. Seek another dry bend unless a newer choice exists.
          if(planner.presenting&&!queued)queued='turn';
        }
        if(turn.active)return;
        // Start from a measured transfer. The existing forecast only vetoes
        // short-lived or ambiguous transfers, never launches one in advance.
        const transfer=redistribution.transfer;
        if(canExplain&&eligible('sand')&&story.ready&&transfer&&shot.status(time/1000).phase!=='focus'&&
           encounters.tryStory(vehicle.wheels,story,transfer,lookahead,vehicle.tick))sandStories++;
        if(story.active||planner.escape)return;
        if(shot.status(time/1000).phase!=='focus'){
          if(!eligible('suspension'))return;
          // The live front-to-rear grade must also be visible on the gauge.
          if(target==='suspension'&&Math.abs(vehicle.p)<.035)return;
        }
        // Let a confirmed upcoming dry bend keep its slot instead of
        // letting the suspension lead-in claim the same manoeuvre.
        if(canTurn&&preferTurn&&(early||event.entered)&&lookahead.turnAhead())return;
        // Do not start a second comparison on top of the first one.
        if(orbit.target.distance>4.05&&(target==='suspension'||!(traction.active||encounters.pending)||shot.status(time/1000).phase==='focus')&&
           shot.observe(event,time/1000,early&&target!=='suspension',STEP)){
          suspensions++;
          reference.start(vehicle);
        }
      }
    }
    // A slow display must not advance past the event in its first long frame.
    // Only split presentation intervals. Every physics tick remains STEP.
    let alpha=1;
    if(live){
      let left=dt;
      do{
        const chunk=canExplain&&story.ready?Math.min(1/60,left):left;
        const turning=turn.active;
        const seconds=story.advance(turn.advance(chunk));
        if(turning&&!turn.active)shot.afterTurn(time/1000);
        simPaint+=seconds;
        alpha=clock.advance(seconds,integrate);
        left-=chunk;
      }while(left>1e-9);
    }
    if(live)updateRequests(time);
    const narration=story.sample();
    sample(rendered,vehicle,previous,alpha);
    rendered.steeringCue=steeringCue.sample((1-alpha)*STEP);
    rendered.driveCue=story.active?narration.cue:onDemand()?null:redistribution.sample((1-alpha)*STEP);
    if(story.active)rendered.steeringCue={arrival:0};
    const changed=glass!==lastGlass;
    lastGlass=glass;
    // Poll controls and advance the same fixed-step simulation on every RAF.
    // Vary presentation cadence only. Never defer a screensaver takeover.
    const interval=1000/(glass?12:60);
    if(!mustRender&&!changed&&time<nextPaint-1)return;
    if(changed||mustRender||time-nextPaint>interval*.8)nextPaint=time;
    nextPaint+=interval;
    const paintSeconds=Number.isFinite(lastPaint)?Math.min(.125,Math.max(0,(time-lastPaint)*.001)):0;
    const movingSeconds=Math.min(.125,simPaint);simPaint=0;
    lastPaint=time;
    const hud=mustRender||changed||time-lastHUD>=1000/(compact?30:60)-1;
    if(hud){packChart.draw(rendered,(1-alpha)*STEP);lastHUD=time;}
    // The initial vehicle is in static equilibrium. Keep the clock, power
    // history and countdown live, but let the compositor retain that first
    // WebGL image until a resize, input or the first automatic manoeuvre.
    firstStandstill=firstStandstill&&cruise.untouched&&!input.frame;
    if(firstStandstill&&!mustRender){budget.reset(time);return;}
    if(glass||!live||changed)budget.reset(time);
    else if(budget.observe(paintSeconds*1000,time)){
      const ratio=Math.min(stageScale*displayDpr,Math.sqrt(budget.pixels/(canvasW*viewportH)));
      if(Math.abs(renderer.getPixelRatio()-ratio)>.001)renderer.setDrawingBufferSize(canvasW,viewportH,ratio);
    }
    if(Math.abs(rendered.X-originX)>240||Math.abs(rendered.Y-originY)>240) {
      const nx=Math.round(rendered.X/20)*20,ny=Math.round(rendered.Y/20)*20;
      cameraTarget.x+=originX-nx;cameraTarget.z+=ny-originY;originX=nx;originY=ny;
    }
    drawStory(narration);
    terrain.update(rendered.X,rendered.Y,originX,originY);
    surface.update(sand.nearby(rendered.X,rendered.Y),originX,originY,rendered.X,rendered.Y);
    if(cruise.active)guide.update(planner.guidePoints(rendered),originX,originY,rendered.distance,1-turn.focus);
    const focus=shot.frame(time/1000),shotState=shot.status(time/1000);
    // The public focus phase includes approach and return, even at zero zoom.
    rendered.suspensionFocus=shotState.phase==='focus';
    rendered.turnFocus=turn.active;
    // The captions finish before the lens returns, including after a takeover.
    rendered.tractionFocus=story.active||narration.zoom>0;
    model.update(rendered,originX,originY,paused||blurred||reduce.matches ? 0 : movingSeconds);
    // Use the same interpolated left-front wheel state as the direct-drive rotor.
    const rpm=Math.round(rendered.wheels[0].omega*300/Math.PI)/10;
    const speedText=(rpm<0?'−':'')+Math.abs(rpm).toFixed(1)+' rpm';
    if(hubSpeed.textContent!==speedText)hubSpeed.textContent=speedText;
    for(let i=0;i<4;i++) {
      const w=rendered.wheels[i], d=dustWheels[i];
      d.X=w.X;d.Y=w.Y;d.heading=rendered.heading+w.delta;
      d.sand=w.sand;d.sinkage=w.sinkage;d.load=w.Fz;d.longitudinal=w.vLong;d.spin=w.omega;
      d.slipSpeed=w.Fz>0?w.slip:0;d.slipPower=w.Fz>0?w.powerLoss:0;
    }
    surface.effects(dustWheels,live?movingSeconds:0,originX,originY);
    terrain.updateEffects(paused||blurred ? 0 : movingSeconds,dustWheels,originX,originY);
    // Retain the driver's distance, target and orbit. Only the main lens gets
    // the transient magnification. Leave room to see all four corners at close range.
    const headroom=clamp((distance-4)/6,0,1);
    lift=.084*narration.zoom+.037*turn.focus;
    const storyZoom=Math.min(.72*headroom,Math.max(0,distance/6.2-1));
    camera.zoom=1+headroom*(SHOT.zoom-1)*focus+storyZoom*narration.zoom+(distance/turn.distance-1)*turn.focus;
    drawRing(observeSuspension&&!planner.requested,turn.active?turn.ring:shotState);
    if(!rendered.suspensionFocus)reference.reset();
    const paths=rendered.suspensionFocus||story.active||encounters.pending||(onDemand()&&!turn.active)?null:
      turn.active?turn.sample(rendered,alpha):traction.sample(rendered,alpha);
    const titleOpacity=paths?.turn?Math.min(paths.weight,turn.focus):0;
    if(turnTitle.hidden===(titleOpacity>.005))turnTitle.hidden=titleOpacity<=.005;
    if(!turnTitle.hidden)turnTitle.style.opacity=titleOpacity.toFixed(3);
    trails.draw(paths,originX,originY,renderer.getPixelRatio(),viewportW,leftStrip);
    nextTarget.set(rendered.X-originX,rendered.z+.55,-rendered.Y+originY);
    if(paths?.turn){
      const from=paths.actual[0],to=paths.referenceEnd;
      nextTarget.x+=turn.focus*(.445*(from.X-rendered.X)+.18*(to.X-rendered.X));
      nextTarget.z-=turn.focus*(.445*(from.Y-rendered.Y)+.18*(to.Y-rendered.Y));
      nextTarget.y-=.3*turn.focus;
    }
    cameraTarget.lerp(nextTarget,1-Math.exp(-13*movingSeconds));
    const d=distance*distanceScale;
    const pitch=elevation+turn.focus*Math.max(0,rad(64)-elevation);
    const hor=d*Math.cos(pitch);
    camera.position.set(cameraTarget.x+Math.sin(azimuth)*hor,cameraTarget.y+Math.sin(pitch)*d,cameraTarget.z+Math.cos(azimuth)*hor);
    project(pitch);camera.lookAt(cameraTarget);
    renderer.setScissorTest(false);
    renderer.setViewport(0,0,canvasW,viewportH);
    renderer.render(scene,camera);
    trails.labels(paths,camera,canvasW,viewportH,viewportW,rendered,originX,originY,paintSeconds);
    comparison.draw(camera,canvasW,viewportH,reference.sample(alpha),focus,viewportW);
    if(hud){
      detailViews.render(motors,detailRects);
      drawGauges(rendered);
    }
    check?.(time,cruise.active,rendered);
    halo+=(clamp(rendered.activity||0,0,1)-halo)*(1-Math.exp(-6*paintSeconds));
    const opacity=(halo*(reduce.matches ? .55 : .60+.06*Math.sin(time*.004))).toFixed(2);
    if(haloEl.style.opacity!==opacity)haloEl.style.opacity=opacity;
  }
  fit();
  // The dedicated turning comparison starts on the first frame.
  cruise.reset(preview ? -idleBeforeCruise : lecture.time());
  requestAnimationFrame(frame);
  // Warm up currently hidden guide, trail and spray materials while parked.
  const warm=()=>{if(!lost&&firstStandstill)renderer.compile(scene,camera);};
  if(window.requestIdleCallback)window.requestIdleCallback(warm,{timeout:1800});
  else setTimeout(warm,550);
}
try {boot();} catch(err) {console.error(err);showError('三维场景未能启动。请刷新页面，或在支持 WebGL 2 的浏览器中打开。');}
