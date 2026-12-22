import * as T from 'three';
import {compact} from './quality.js';

// A single opaque surface shades rock, loose sand or the transition between
// them. Sample derivatives are taken outside divergent control flow.
export function groundMaterial(trail,dry,sand){
  const floor=compact ? new T.MeshBasicMaterial({map:trail.map,vertexColors:true})
    :new T.MeshStandardMaterial({map:trail.map,normalMap:trail.normalMap,vertexColors:true});
  floor.name='Loose sand';
  floor.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,sand,{
      rockAlbedo:{value:dry.map},rockNormal:{value:dry.normalMap},
      rockArm:{value:dry.roughnessMap},trailArm:{value:trail.roughnessMap}
    });
    if(compact)shader.defines={LIGHT_FIELD:1};
    const varying='varying vec2 vGravel; varying vec2 vRut; varying float sunSlope;\n';
    shader.vertexShader=varying+'attribute vec2 gravel; uniform vec4 patchPose; uniform vec2 patchSize;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vGravel=gravel;
        vec2 local=uv*2.-patchPose.xy;
        vRut=.5+vec2(dot(local,patchPose.zw),dot(local,vec2(-patchPose.w,patchPose.z)))/patchSize;
        sunSlope=clamp(dot(normal,vec3(-.82,.52,.216)),.02,.97);
      `);
    shader.fragmentShader=varying+`
      uniform sampler2D grainMap,sandNormal,sandRough,rutMap;
      uniform sampler2D rockAlbedo,rockNormal,rockArm,trailArm;
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 st=vMapUv;
      vec2 dx=dFdx(st),dy=dFdy(st);
      float coverage=vGravel.y;
      vec3 gravelBase=vec3(0.),sandBase=vec3(0.);
      vec3 hardN=vec3(0.,0.,1.),softN=hardN;
      float hardR=.83,softR=.9;
      if(coverage<.9999){
        vec3 chips=textureGrad(map,st,dx,dy).rgb;
        #ifdef LIGHT_FIELD
          gravelBase=mix(chips*vec3(1.50,1.87,2.47),vec3(.43,.415,.404),.22);
          gravelBase*=1.05-.11*vGravel.x;
        #else
          vec2 uvRock=st*1.1111;
          vec3 bed=textureGrad(rockAlbedo,uvRock,dx*1.1111,dy*1.1111).rgb;
          mat2 twist=mat2(.648,.486,-.486,.648);
          vec3 fine=textureGrad(map,twist*st,twist*dx,twist*dy).rgb;
          float closeUp=1.-smoothstep(8.,29.,length(vViewPosition));
          float slab=(1.-smoothstep(.15,.79,vGravel.x+.9*(fine.g-.22)))*(.45+.24*closeUp);
          vec3 grit=mix(chips,fine,.24)*vec3(1.46,1.84,2.48);
          vec3 albedo=mix(grit,bed*vec3(1.05,1.21,1.43),slab);
          albedo=mix(vec3(dot(albedo,vec3(.27,.63,.1)))*vec3(1.04,1.,.94),albedo,.56);
          vec2 arm=textureGrad(trailArm,st,dx,dy).rg;
          gravelBase=mix(vec3(.43,.421,.403),albedo,.64+.33*closeUp)*(.91+.13*arm.r);
          hardR=clamp(.16+mix(arm.g,textureGrad(rockArm,uvRock,dx*1.1111,dy*1.1111).g,slab),.62,.98);
          hardN=mix(textureGrad(normalMap,st,dx,dy).xyz,textureGrad(rockNormal,uvRock,dx*1.1111,dy*1.1111).xyz,slab)*2.-1.;
          hardN.xy*=.78*(.2+.8*closeUp);
        #endif
      }
      // Fixed world orientation prevents the ripples from rotating when the
      // nearest track atlas changes. The wind spacing stays in metres.
      mat2 windFrame=mat2(-.37,-.929,.929,-.37);
      vec2 dune=windFrame*st;
      vec2 metres=dune*2.;
      float phaseWidth=length(vec2(dot(dx,vec2(1.,.024)),dot(dy,vec2(1.,.024))))*62.;
      if(coverage>.0001){
        vec3 grain=textureGrad(grainMap,dune,windFrame*dx,windFrame*dy).rgb;
        vec2 printRG=texture2D(rutMap,vRut).rg;
        float rut=printRG.r,lip=printRG.g*(1.-rut);
        float drift=sin(metres.x*1.28+sin(metres.y*2.4))+.46*cos(metres.y*2.7-.82*metres.x);
        float phase=dot(metres,vec2(10.54,29.14))+3.3*drift+sin(3.2*metres.x+metres.y);
        float wave=(1.-smoothstep(.65,2.7,phaseWidth))*(.43+.57*smoothstep(-.55,.93,drift));
        float ripple=sin(phase)*wave;
        float fleck=grain.g-.098;
        float brightness=1.+.078*drift+.102*ripple+1.5*fleck;
        #ifdef LIGHT_FIELD
          brightness+=.098*ripple;
        #else
          brightness+=.027*sin(2.*phase-.76)*wave;
          softN=textureGrad(sandNormal,dune,windFrame*dx,windFrame*dy).xyz*2.-1.;
          softN.xy=transpose(windFrame)*(.72*softN.xy-vec2(.11,.275)*cos(phase)*wave*(1.-rut));
          softR=.65+.31*textureGrad(sandRough,dune,windFrame*dx,windFrame*dy).g;
        #endif
        sandBase=grain*vec3(3.65,2.55,1.39)*brightness*(1.-.52*rut+.26*lip);
        coverage=clamp(coverage+4.*coverage*(1.-coverage)*(.082*drift+2.*fleck),0.,1.);
      }
      vec3 paint=mix(gravelBase*vColor.rgb,sandBase,coverage);
      #ifdef LIGHT_FIELD
        paint*=.68+.56*sunSlope;
      #endif
      diffuseColor.rgb*=paint;
    `).replace('#include <color_fragment>','')
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(hardR,softR,coverage);')
      .replace('#include <normal_fragment_maps>','normal=normalize(tbn*mix(hardN,softN,coverage));');
  };
  return floor;
}
