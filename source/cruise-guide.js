import * as THREE from 'three';
import { groundHeight } from './world.js';

// A fine grid follows both the cross-slope and the crest under the planned path.
const rows = 81;
const columns = 9;
const halfWidth = .50;
const blue = new THREE.Color('#0678fa');
const nearOpacity = .71;
const lift = .025;
const markSpacing = .74;
// Distance traveled by the pattern relative to the nose, per metre driven.
const flowRatio = .30;

export function createCruiseGuide(scene) {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(rows*columns*3), 3);
  positions.setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(rows*columns*4), 4);
  const uv = new THREE.BufferAttribute(new Float32Array(rows*columns*2), 2);
  const indices = [];
  for (let row = 0; row < rows; row++) {
    const t = row / (rows-1);
    // Fade along the forecast. The sides end at the mesh silhouette, antialiased
    // by the renderer, so the ground shows through without a lateral glow.
    const alpha = nearOpacity * (1 - THREE.MathUtils.smoothstep(t, .36, 1));
    for (let col = 0; col < columns; col++) {
      const i = row*columns + col;
      colors.setXYZW(i, blue.r, blue.g, blue.b, alpha);
      uv.setXY(i, halfWidth*(2*col/(columns-1)-1), t);
      if (row+1 < rows && col+1 < columns) {
        indices.push(i, i+columns, i+1, i+columns, i+columns+1, i+1);
      }
    }
  }
  geometry.setAttribute('position', positions);
  geometry.setAttribute('color', colors);
  geometry.setAttribute('uv', uv);
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    vertexColors:true, fog:true, transparent:true, depthWrite:false, toneMapped:false,
    polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1,
    uniforms:{
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      pathLength:{value:0}, flowOffset:{value:0}, markSpacing:{value:markSpacing}, markScale:{value:1},
      markColor:{value:new THREE.Color('#064aa6')},strength:{value:1}
    },
    vertexShader:`
      #include <fog_pars_vertex>
      uniform float pathLength;
      varying vec2 pathMetres;
      varying vec4 guideColor;
      void main() {
        pathMetres = vec2(uv.x, uv.y * pathLength);
        guideColor = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      #include <fog_pars_fragment>
      uniform float flowOffset;
      uniform float strength;
      uniform float markSpacing;
      uniform float markScale;
      uniform vec3 markColor;
      varying vec2 pathMetres;
      varying vec4 guideColor;
      float distanceToChevron(vec2 p) {
        // Positive path y is forward. Both wings trail behind their central tip.
        const vec2 wing = vec2(0.40, -0.25);
        float along = clamp(dot(p, wing) / dot(wing, wing), 0.0, 1.0);
        return length(p - along * wing);
      }
      void main() {
        const float halfStroke = 0.058;
        float y = mod((pathMetres.y - flowOffset) / markScale - 0.32, markSpacing);
        vec2 p = vec2(abs(pathMetres.x) / markScale, y);
        // Include the neighbour so the two ends of each repeat meet seamlessly.
        float nearest = min(distanceToChevron(p), distanceToChevron(p - vec2(0.0, markSpacing)));
        float aa = max(0.001, 0.5 * fwidth(nearest));
        float ink = 1.0 - smoothstep(halfStroke - aa, halfStroke + aa, nearest);
        // A narrow denser lip keeps the route legible on the brightest
        // ground. It is part of the guide, with no glow outside the footprint.
        float edgeWidth=max(.001,fwidth(pathMetres.x));
        float edge=smoothstep(.5-1.3*edgeWidth,.5,abs(pathMetres.x));
        gl_FragColor = vec4(mix(guideColor.rgb,markColor,ink),strength*guideColor.a*(1.+.24*edge));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const ribbon = new THREE.Mesh(geometry, material);
  ribbon.name = 'Cruise guide';
  ribbon.frustumCulled = false;
  ribbon.visible = false;
  ribbon.renderOrder = 1;
  scene.add(ribbon);

  const lengths = [];
  const east = new Float64Array(rows), north = new Float64Array(rows);
  function hide() {
    ribbon.visible = false;
  }
  function update(points, originX = 0, originY = 0, travelledMetres = 0,strength=1) {
    material.uniforms.strength.value=strength;
    if (!points || points.length < 2) return hide();
    lengths[0] = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i-1], b = points[i];
      lengths[i] = lengths[i-1] + Math.hypot(b.X-a.X, b.Y-a.Y);
    }
    const total = lengths[points.length-1];
    if (!(total > .01) || !Number.isFinite(total)) return hide();

    let segment = 1;
    for (let row = 0; row < rows; row++) {
      const distance = total * row / (rows-1);
      while (segment+1 < points.length && lengths[segment] <= distance) segment++;
      const a = points[segment-1], b = points[segment];
      const span = lengths[segment] - lengths[segment-1];
      const weight = span ? (distance-lengths[segment-1])/span : 1;
      east[row] = a.X + (b.X-a.X)*weight;
      north[row] = a.Y + (b.Y-a.Y)*weight;
    }
    for (let row = 0; row < rows; row++) {
      const prev = Math.max(0, row-1), next = Math.min(rows-1, row+1);
      const dx = east[next]-east[prev], dy = north[next]-north[prev];
      const scale = halfWidth / (Math.hypot(dx,dy) || 1);
      for (let col = 0; col < columns; col++) {
        const offset = (2*col/(columns-1)-1)*scale;
        const X = east[row]-dy*offset, Y = north[row]+dx*offset;
        positions.setXYZ(row*columns+col, X-originX, groundHeight(X,Y)+lift, originY-Y);
      }
    }
    positions.needsUpdate = true;
    material.uniforms.pathLength.value = total;
    // Fit a complete repeat onto a short stopping cue. Subdividing by powers of two
    // preserves the exact same forward speed and the phase at the normal repeat boundary.
    material.uniforms.markScale.value = total < .45 ? .25 : total < .90 ? .5 : 1;
    material.uniforms.flowOffset.value = (travelledMetres * flowRatio) % markSpacing;
    ribbon.visible = true;
  }
  return { update, hide };
}
