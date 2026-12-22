// What the ground looks like: NASA's photo, light on its slopes, and warm rock where a plate has been lifted away.
import * as THREE from 'three';
import { FIRST, LAST, grid } from './tiles.js';

const STEEPEST = 0.16; // how the slope maps are packed; see tools/build_images.py
const RELIEF = 11; // slopes are drawn this many times steeper than they are, or the light would miss them
const SUN = 'vec3(-.45,.55,.7)'; // over your left shoulder, wherever the globe is turned
const size = level => `vec2(${grid(level).map(n => n.toFixed(1))})`; // of the tile grid, for a shader

export const NOISE = `
  float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float fbm(vec3 p){ return noise(p)*.52+noise(p*2.1+7.)*.28+noise(p*4.3+3.)*.2; }`;

/** Rock that glows where it is hottest. `heat` runs from 0, cold, to 1. */
const ROCK = `
  uniform vec3 rock, ember;
  vec3 warmRock(vec3 p, float heat){
    float n=fbm(p*22.), crack=1.-smoothstep(.0,.07,abs(fbm(p*11.+4.)-.5));
    return mix(rock*mix(.35,1.7,n), ember*mix(.8,1.3,n), clamp(heat*(smoothstep(.45,.8,n)*.5+crack*.85),0.,1.));
  }`;

/** The top of every plate, its thick sides, and the strips that carry the photo across the gaps. */
export function groundMaterial(clippingPlanes, detail, colours) {
  return new THREE.ShaderMaterial({
    clipping: true,
    clippingPlanes,
    uniforms: {
      photo: { value: null }, photoOn: { value: 0 }, slopes: { value: null }, slopesOn: { value: 0 }, rich: { value: 0 },
      plain: { value: colours.plain }, rock: { value: colours.rock }, ember: { value: colours.ember }, ...detail,
    },
    vertexShader: `#include <clipping_planes_pars_vertex>
      attribute float side; varying vec3 vAt, vEye, vSun, vN; varying float vSide;
      void main(){
        vAt=position; vN=normal; vSide=side;
        // The camera and the sun as this plate sees them, so a lifted plate keeps its own piece of the photo.
        mat3 turn=transpose(mat3(modelViewMatrix));
        vEye=-(turn*modelViewMatrix[3].xyz);
        vSun=turn*normalize(${SUN});
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      precision highp sampler2DArray;
      uniform sampler2D photo, slopes, pages; uniform sampler2DArray tiles;
      uniform float photoOn, slopesOn, detail, rich; uniform vec3 plain;
      varying vec3 vAt, vEye, vSun, vN; varying float vSide;
      const float TURN=6.283185307;
      ${NOISE} ${ROCK}
      vec3 piece(float slot, float level, vec2 uv, vec2 gx, vec2 gy){
        vec2 n=${size(FIRST)}*exp2(level);
        return textureGrad(tiles, vec3(fract(uv*n),slot-1.), gx*n, gy*n).rgb;
      }
      vec3 ground(){
        // Look along the line of sight at a perfect sphere, not at the flat triangles that stand in for it.
        vec3 ray=normalize(vAt-vEye); float b=dot(vEye,ray);
        vec3 d=normalize(vEye+ray*(-b-sqrt(max(0.,b*b-dot(vEye,vEye)+1.))));
        // The steps across the screen come from the direction as well, so nothing jumps at 180 degrees.
        vec3 dx=dFdx(d), dy=dFdy(d); float q=max(d.x*d.x+d.z*d.z,1e-9), s=sqrt(q);
        vec2 uv=vec2(atan(d.x,d.z)/TURN+.5, atan(s,d.y)/TURN*2.);
        vec2 gx=vec2((d.z*dx.x-d.x*dx.z)/(q*TURN), -dx.y/(s*TURN)*2.), gy=vec2((d.z*dy.x-d.x*dy.z)/(q*TURN), -dy.y/(s*TURN)*2.);
        vec3 c=plain;
        if(photoOn>0.) c=mix(c,textureGrad(photo,uv,gx,gy).rgb,photoOn);
        if(detail>0.){
          // Each cell says which sharper pieces lie there: the finest, how far it has faded in, and the one beneath it.
          vec4 cell=floor(texelFetch(pages,ivec2(min(uv*${size(LAST)},${size(LAST)}-1.)),0)*255.+.5);
          vec3 fine=c;
          if(cell.b>0.) fine=piece(cell.b,floor(cell.g/4.),uv,gx,gy);
          if(cell.r>0.) fine=mix(fine,piece(cell.r,mod(cell.g,4.),uv,gx,gy),cell.a/255.);
          c=mix(c,fine,detail);
        }
        if(rich>0.){
          vec3 g=sRGBTransferOETF(vec4(c,1.)).rgb;
          g=mix(vec3(dot(g,vec3(.2126,.7152,.0722))),g,1.2);
          g=(g-.32)*1.08+.32;
          c=mix(c,sRGBTransferEOTF(vec4(clamp(g,0.,1.),1.)).rgb,rich);
        }
        float light=dot(d,vSun), shade=mix(.42,1.04,smoothstep(-.42,.4,light));
        if(slopesOn>0.){
          vec2 e=(textureGrad(slopes,uv,gx,gy).rg*255.-128.)/127.*${(STEEPEST * RELIEF).toFixed(3)};
          vec3 east=vec3(d.z,0.,-d.x)/s, north=vec3(-d.y*d.x,q,-d.y*d.z)/s;
          float tilt=dot(normalize(d-east*e.x-north*e.y),vSun)-light;
          shade*=1.+clamp(tilt,-.55,.75)*slopesOn;
        }
        return c*shade;
      }
      void main(){
        #include <clipping_planes_fragment>
        vec3 c;
        if(vSide<0.) c=ground();
        else {
          float layers=.82+.3*noise(vec3(vSide*14.,vAt.xz*30.));
          c=warmRock(vAt,.85*(1.-smoothstep(.0,.75,vSide)))*layers*mix(.6,1.15,smoothstep(-.6,.7,dot(normalize(vN),vSun)));
        }
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** What shows through the hole a lifted plate leaves. */
export function emberMaterial(clippingPlanes, colours) {
  return new THREE.ShaderMaterial({
    clipping: true,
    clippingPlanes,
    uniforms: { rock: { value: colours.rock }, ember: { value: colours.ember } },
    vertexShader: `#include <clipping_planes_pars_vertex>
      varying vec3 vAt; varying float vL;
      void main(){
        vAt=position; vL=dot(normalize(normalMatrix*normal),normalize(${SUN}));
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      varying vec3 vAt; varying float vL;
      ${NOISE} ${ROCK}
      void main(){
        #include <clipping_planes_fragment>
        gl_FragColor=vec4(warmRock(vAt,1.)*mix(.5,1.05,smoothstep(-.4,.5,vL)),1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** A thin blue-white rim. It is a flat ring behind the globe's edge, always facing the camera. */
export function createGlow(colour) {
  const WIDE = 0.03; // of the globe's radius
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.99, 1 + WIDE, 180, 1),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tint: { value: colour }, strength: { value: 1 } },
      vertexShader: 'varying float vR; void main(){ vR=length(position.xy); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 tint; uniform float strength; varying float vR;
        void main(){ float t=clamp((vR-1.)/${WIDE.toFixed(3)},0.,1.); gl_FragColor=vec4(mix(vec3(1.),tint,smoothstep(0.,.35,t)),strength*.85*pow(1.-t,2.4));
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.renderOrder = -10;
  return {
    mesh,
    /** far: the camera's distance from the middle of the Earth, in Earth radii. */
    set(far, strength) {
      const edge = Math.sqrt(1 - 1 / (far * far)); // the circle where the line of sight just grazes the globe
      mesh.position.z = 1 / far;
      mesh.scale.set(edge, edge, 1);
      mesh.visible = strength > 0.004;
      mesh.material.uniforms.strength.value = strength;
    },
  };
}

/** Fetches one of the bundled images and hands it over as a texture, ready to wrap round the globe. */
export async function loadMap(url, { colour, anisotropy }) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} ${answer.status}`);
  const image = await createImageBitmap(await answer.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const map = new THREE.Texture(image);
  map.flipY = false;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  if (colour) map.colorSpace = THREE.SRGBColorSpace;
  else map.format = THREE.RGFormat;
  map.needsUpdate = true;
  return map;
}
