import {compact} from './quality.js';
// Match all three simplified mechanical views to the live left-front corner.
import * as T from 'three';
import {steeringSection,suspensionSection} from './inspection.js';
import {hubSection} from './hub-inspection.js';
import {linkage as k} from './suspension-linkage.js';
// Upper mount to rocker output at nominal ride height in body coordinates.
// Fold longitudinal and lateral offset into the run of this elevation view.
const mountTilt=Math.atan2(k.upperY-(k.pivotY+k.outputY),
  Math.hypot(k.pivotX-k.upperX,k.pivotZ+k.outputZ-k.upperZ));
const V=(x,y,z)=>new T.Vector3(x,y,z);
const settings={
  hub:{make:hubSection,centre:V(0,0,-.012),eye:V(.49,.24,-1),width:.48,height:.438*150/141},
  // Compose around the stationary tick arc rather than the sweeping linkage.
  steer:{make:steeringSection,centre:V(.031,.282,-.0012),eye:V(-.29,1,0),up:V(1,0,0),
    width:.305,height:.231},
  suspension:{make:suspensionSection,centre:V(.026,.165,0),eye:V(.06,-.06,1),bearing:mountTilt-Math.PI,width:.344,height:.269}
};
function pane(name,spec,source){
  const scene=new T.Scene();
  scene.name='左前特写-'+name;
  const inspection=spec.make(scene,source);
  // Keep the moving scale available to the lens even beyond the displayed crop.
  const overscan=inspection.loupeFocus ? 1.35 : 1;
  scene.userData.detailAnchorId=inspection.anchor.id;
  const camera=new T.OrthographicCamera(-1,1,1,-1,.05,6);
  const direction=spec.eye.clone().normalize();
  camera.position.copy(spec.centre).addScaledVector(direction,2);
  if(spec.up)camera.up.copy(spec.up);
  camera.lookAt(spec.centre);camera.updateMatrixWorld();
  if(spec.bearing!==undefined){
    // Orient the upper mount at upper right once; the cutaway camera is
    // independent of vehicle motion and of the viewer's main camera.
    const e=camera.matrixWorld.elements;
    camera.rotateZ(Math.atan2(e[5],e[1])-spec.bearing);
    camera.updateMatrixWorld();
  }
  // Broad diffuse shading preserves depth without specular streaks.
  scene.add(new T.HemisphereLight(0xffffff,0xdfe3e8,1.12));
  const key=new T.DirectionalLight(0xffffff,1.32);
  key.position.copy(V(-.8,1.1,.92).applyQuaternion(camera.quaternion));
  scene.add(key);
  // A wide satin highlight models the curvature without any engraved texture.
  const size=name==='hub' ? .46 : .31;
  const fill=new T.PointLight(0xfffdf9,.64*size*size);
  fill.position.set(-.32,.36,.72).multiplyScalar(size).applyQuaternion(camera.quaternion).add(spec.centre);
  scene.add(fill);
  let aspect=0,target;
  const inverse=new T.Matrix4();
  const projectedFocus=new T.Vector3();
  const composite=makeComposite(name);
  function draw(renderer,rect){
    if(!rect||rect.width<1||rect.height<1)return;
    const a=rect.width/rect.height;
    if(Math.abs(a-aspect)>.00001){
      const h=Math.max(spec.height,spec.width/a)*overscan;
      camera.left=-(camera.right=h*a/2);camera.bottom=-(camera.top=h/2);
      camera.updateProjectionMatrix();aspect=a;
    }
    inspection.sync(inverse.copy(inspection.anchor.matrixWorld).invert());
    const d=Math.min((compact?1.65:2.2)*renderer.getPixelRatio()*overscan,(compact?320:512)/Math.max(rect.width,rect.height));
    const w=Math.max(1,Math.round(rect.width*d)),h=Math.max(1,Math.round(rect.height*d));
    if(!target){
      const type=renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType;
      target=new T.WebGLRenderTarget(w,h,{type});
    }else target.setSize(w,h);
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
    const uniforms=composite.material.uniforms;
    uniforms.detail.value=target.texture;
    uniforms.paneSize.value.set(rect.width,rect.height);
    if(inspection.loupeFocus){
      projectedFocus.copy(inspection.loupeFocus).project(camera);
      uniforms.loupeSource.value.set(projectedFocus.x*.5*overscan+.5,projectedFocus.y*.5*overscan+.5);
      uniforms.textureScale.value=1/overscan;
    }
    renderer.setViewport(rect.x,rect.y,rect.width,rect.height);
    renderer.setScissor(rect.x,rect.y,rect.width,rect.height);
    renderer.render(composite,camera);
  }
  draw.release=dispose=>{
    target?.dispose();
    target=undefined;
    composite.material.uniforms.detail.value=null;
    dispose(composite);
    dispose(scene);
  };
  return draw;
}
// Keep alpha through the display transform. Only the magnifier has a solid
// backing. Dissolve cut ends in the same design pixels as the previous crop.
function makeComposite(name){
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    defines:name==='suspension'?{STROKE_LOUPE:1}:name==='steer'?{STEER:1}:{},
    depthTest:false,depthWrite:false,uniforms:{
      detail:{value:null},loupeSource:{value:new T.Vector2()},paneSize:{value:new T.Vector2()},textureScale:{value:1}
    },
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`uniform sampler2D detail;varying vec2 st;
      uniform vec2 paneSize;
      #ifdef STROKE_LOUPE
      uniform vec2 loupeSource;
      uniform float textureScale;
      #endif
      void main(){
        vec2 uv=st;
        vec2 dx=dFdx(st)*.25,dy=dFdy(st)*.25;
        #ifdef STROKE_LOUPE
        // Distances are in panel pixels, so the lens stays circular at any aspect.
        const vec2 centre=vec2(.386,.637);
        const float magnification=2.1;
        vec2 offset=(st-centre)*paneSize;
        float radius=min(paneSize.x,paneSize.y)*.221;
        float edge=length(offset)-radius;
        float aa=max(fwidth(edge),.35);
        if(edge<0.){
          uv=loupeSource+(st-centre)/magnification;
          dx/=magnification;dy/=magnification;
        }
        uv=.5+(uv-.5)*textureScale;
        dx*=textureScale;dy*=textureScale;
        #endif
        vec4 p=.25*(texture2D(detail,uv-dx-dy)+texture2D(detail,uv+dx-dy)
                    +texture2D(detail,uv-dx+dy)+texture2D(detail,uv+dx+dy));
        gl_FragColor=vec4(p.rgb/max(p.a,.0001),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*p.a,p.a);
        #ifdef STROKE_LOUPE
        if(edge<0.)gl_FragColor+=vec4(vec3(252.,253.,254.)/255.,1.)*(1.-p.a);
        // A short leader starts just beyond the source marks and meets the rim.
        vec2 source=(loupeSource-centre)*paneSize;
        vec2 toward=normalize(source);
        vec2 start=source-12.*toward,segment=radius*toward-start;
        float along=clamp(dot(offset-start,segment)/max(dot(segment,segment),.01),0.,1.);
        float lineDistance=length(offset-start-along*segment);
        float leader=1.-smoothstep(.25,.25+aa,lineDistance);
        float rim=1.-smoothstep(.42,.42+aa,abs(edge));
        gl_FragColor=mix(gl_FragColor,vec4(.53,.56,.58,1.),leader*.70);
        gl_FragColor=mix(gl_FragColor,vec4(.45,.51,.57,1.),rim*.78);
        #endif
        #if defined(STROKE_LOUPE) || defined(STEER)
        vec2 pos=st*paneSize;
        #ifdef STROKE_LOUPE
        vec2 lo=clamp((pos-vec2(38.,11.))/vec2(6.,20.),0.,1.);
        vec2 hi=clamp((vec2(159.,144.)-pos)/vec2(14.,16.),0.,1.);
        #else
        vec2 lo=clamp((pos-vec2(39.,12.))/vec2(12.,20.),0.,1.);
        vec2 hi=clamp((vec2(159.,147.)-pos)/vec2(14.,12.),0.,1.);
        #endif
        gl_FragColor*=lo.x*lo.y*hi.x*hi.y;
        #endif
      }`
  }));
  quad.frustumCulled=false;
  return quad;
}
export function createDetailViews(model){
  const panes=Object.entries(settings).map(([name,spec])=>[name,pane(name,spec,model.details[name])]);
  return {release(dispose){
    for(const [,draw] of panes)draw.release(dispose);
  },render(renderer,rects){
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    for(const [name,draw] of panes)draw(renderer,rects[name]);
  }};
}
