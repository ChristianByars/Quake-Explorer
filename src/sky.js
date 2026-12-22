// Space behind the globe: one band of far-off stars with dust across it, and nearer stars scattered over that.
// It is drawn, not mapped. No star here is in its real place.
import * as THREE from 'three';
import { NOISE } from './surface.js';

const SEEN = Math.tan(0.56); // half the height of the view. Wider than the globe's own lens, or the band would fill the screen.
const TALL = 1.4; // how far the painted band reaches from edge to edge, in radians
const STARS = 42000; // over the whole sky; about a tenth are in view
const FOLLOW = 0.09; // how much of the globe's own turning the sky takes up

/** The band, painted once: how bright it is, how thick the dust, and how near the bright middle. */
const PAINT = `varying vec2 vAt;
  ${NOISE}
  void main(){
    float l=(vAt.x-.5)*6.283185307, b=(vAt.y-.5)*${TALL.toFixed(2)};
    vec3 d=vec3(cos(b)*sin(l),sin(b),-cos(b)*cos(l));
    vec3 bend=vec3(fbm(d*4.+11.),fbm(d*4.+23.),fbm(d*4.+37.))-.5, w=d+bend*.10;
    float mid=b+bend.y*.07, heart=exp(-(l*l/.10+mid*mid/.012));
    float band=exp(-mid*mid/.011)*(.40+.60*exp(-l*l/1.2))+.16*exp(-mid*mid/.07);
    float clouds=.40*fbm(w*9.+3.)+.32*fbm(w*27.+5.)+.28*fbm(w*80.);
    float light=band*mix(.10,1.,smoothstep(.30,.72,clouds))+heart*.6*mix(.35,1.,clouds);
    // Dust hangs along the middle of the band in torn threads, thick in some places and gone in others.
    vec3 q=w*vec3(1.,1.7,1.);
    float torn=1.-abs(2.*fbm(q*10.+17.)-1.), fine=1.-abs(2.*fbm(q*31.+9.)-1.), grain=fbm(q*95.);
    float off=(mid+.012)/.032, lane=exp(-off*off)*smoothstep(.30,.60,fbm(d*5.+41.));
    float dust=smoothstep(.60,.98,torn*.42+fine*.30+grain*.22+lane*.34)*exp(-mid*mid/.016);
    // Stars too faint to tell apart: one speck to a texel, thickest where the band is bright.
    float speck=pow(hash(floor(vec3(gl_FragCoord.xy,3.))*1.37),9.)*(.25+light*2.6)*(1.-.9*dust);
    light=light*.72+speck*.85*smoothstep(.02,.3,light);
    float edge=smoothstep(0.,.18,min(vAt.y,1.-vAt.y));
    gl_FragColor=vec4(sqrt(clamp(light*edge*.7,0.,1.)),dust,heart,1.);
  }`;

/** The same stars on every visit. */
function scatter() {
  let s = 20260;
  const roll = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const bell = () => Math.sqrt(-2 * Math.log(1 - roll())) * Math.cos(2 * Math.PI * roll());
  const at = [], how = [];
  for (let i = 0; i < STARS; i++) {
    const l = 2 * Math.PI * roll(), b = roll() < 0.62 ? Math.max(-1.5, Math.min(1.5, bell() * 0.13)) : Math.asin(2 * roll() - 1);
    at.push(Math.cos(b) * Math.sin(l), Math.sin(b), -Math.cos(b) * Math.cos(l));
    // Many faint stars and few bright ones, as in the real sky. Then its warmth, from blue-white to amber.
    how.push(Math.min(1, 0.03 * (1 - roll()) ** -0.6), roll());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('how', new THREE.Float32BufferAttribute(how, 2));
  return g;
}

/** `colour(name)` reads a named colour from the stylesheet. */
export function createSky(renderer, dpr, small, colour) {
  const shared = { turn: { value: new THREE.Matrix3() }, middle: { value: new THREE.Vector2() }, wide: { value: 1 } };
  const target = new THREE.WebGLRenderTarget(small ? 2048 : 4096, small ? 512 : 1024, { depthBuffer: false, wrapS: THREE.RepeatWrapping });
  const flat = new THREE.PlaneGeometry(2, 2);
  const painter = new THREE.Mesh(flat, new THREE.ShaderMaterial({ depthTest: false, vertexShader: 'varying vec2 vAt; void main(){ vAt=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: PAINT }));
  painter.frustumCulled = false;
  const nobody = new THREE.Camera();
  function paint() {
    renderer.setRenderTarget(target);
    renderer.render(painter, nobody);
    renderer.setRenderTarget(null);
  }
  paint();

  // Drawn at the far end of the depth range and after the globe, so nothing is spent on what the globe covers.
  const back = new THREE.Mesh(flat, new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: { ...shared, band: { value: target.texture }, space: { value: colour('backdrop') }, haze: { value: colour('haze') }, heart: { value: colour('haze-heart') }, dirt: { value: colour('dust') } },
    vertexShader: `varying vec2 vAt; uniform vec2 middle; uniform float wide;
      void main(){ vAt=(position.xy-middle)*vec2(wide,1.)*${SEEN.toFixed(4)}; gl_Position=vec4(position.xy,1.,1.); }`,
    fragmentShader: `varying vec2 vAt; uniform sampler2D band; uniform mat3 turn; uniform vec3 space, haze, heart, dirt;
      void main(){
        vec3 d=normalize(vec3(vAt,-1.))*turn; // the other way round: from the screen to the sky
        vec3 s=texture2D(band,vec2(atan(d.x,-d.z)/6.283185307+.5,clamp(asin(clamp(d.y,-1.,1.))/${TALL.toFixed(2)}+.5,0.,1.))).rgb;
        float light=s.r*s.r;
        vec3 glow=mix(haze,heart,sqrt(s.b)*.9)*light;
        vec3 c=space+glow*.36*(1.-.94*s.g)+dirt*s.g*light;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
        // A trace of grain, or such dark shades would show as steps.
        gl_FragColor.rgb+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/200.;
      }`,
  }));
  back.renderOrder = 100;

  const stars = new THREE.Points(scatter(), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...shared, dpr: { value: dpr }, band: { value: target.texture }, cool: { value: colour('star-cool') }, warm: { value: colour('star-warm') } },
    vertexShader: `attribute vec2 how; varying vec3 vTint; varying float vR, vSize, vHow, vShow; uniform mat3 turn; uniform vec2 middle; uniform float wide, dpr; uniform sampler2D band; uniform vec3 cool, warm;
      void main(){
        // Faint stars crowd where the band is bright and thin out behind dust.
        vec2 at=vec2(atan(position.x,-position.z)/6.283185307+.5,asin(clamp(position.y,-1.,1.))/${TALL.toFixed(2)}+.5);
        vec3 s=at.y>0.&&at.y<1.?texture2D(band,at).rgb:vec3(0.);
        float show=mix(clamp(.30+s.r*1.5-s.g*1.3,.04,1.),1.,smoothstep(.12,.4,how.x));
        vec3 p=turn*position; float far=-p.z;
        gl_Position=vec4(p.x/${SEEN.toFixed(4)}/wide+middle.x*far,p.y/${SEEN.toFixed(4)}+middle.y*far,far,far);
        vHow=how.x; vShow=show; vR=mix(.5,1.3,sqrt(how.x))*dpr; vSize=gl_PointSize=(how.x>.5?9.:3.)*vR+2.;
        vTint=how.y<.55?mix(cool,vec3(1.),how.y/.55):mix(vec3(1.),warm,(how.y-.55)/.45);
      }`,
    fragmentShader: `varying vec3 vTint; varying float vR, vSize, vHow, vShow;
      void main(){
        float r=length(gl_PointCoord-.5)*vSize/vR;
        float a=exp(-r*r*1.3)*mix(.22,1.,smoothstep(.03,.4,vHow))+smoothstep(.5,1.,vHow)*.16*exp(-r*1.1)*(1.-smoothstep(3.,4.4,r));
        gl_FragColor=vec4(vTint,a*vShow);
        #include <colorspace_fragment>
      }`,
  }));
  stars.renderOrder = -20;
  const group = new THREE.Group();
  for (const o of [back, stars]) { o.frustumCulled = false; group.add(o); }

  // Where the sky starts: the band climbs from lower left to upper right, its bright middle just clear of the globe.
  const now = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.36, -0.40, 0.72, 'YXZ'));
  const was = new THREE.Quaternion(), step = new THREE.Quaternion(), none = new THREE.Quaternion(), m = new THREE.Matrix4();
  let started = false;
  return {
    group,
    paint,
    recolour() { for (const [k, name] of [['space', 'backdrop'], ['haze', 'haze'], ['heart', 'haze-heart']]) back.material.uniforms[k].value.copy(colour(name)); },
    /** Keeps the sky centred on the globe, and lets it take up a little of the globe's turning. `x`, `y`: that centre, from -1 to 1. */
    set(x, y, wide, world, still) {
      if (started && !still) now.premultiply(step.copy(was).invert().premultiply(world).slerp(none, 1 - FOLLOW)).normalize();
      started = true;
      was.copy(world);
      shared.turn.value.setFromMatrix4(m.makeRotationFromQuaternion(now));
      shared.middle.value.set(x, y);
      shared.wide.value = wide;
    },
  };
}
