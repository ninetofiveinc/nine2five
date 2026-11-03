// Single-character render for asset sheets: full body, standing idle, plain white.
// /render.html?model=chars/Casual_Male&skin=ecc7a6&turn=0.35
// bg=0 drops the backdrop instead, for cut-outs that go on coloured cards.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { setSkin } from './skin.js';

const q = new URLSearchParams(location.search);
const MODEL = q.get('model') ?? 'chars/Casual_Male';
const SKIN = q.get('skin');
const TURN = +(q.get('turn') ?? 0.35);
const POSE_AT = +(q.get('pose') ?? 0.6);   // seconds into Idle, so the pose is the same every time
const PLAIN = q.get('bg') !== '0';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: !PLAIN });
renderer.setPixelRatio(1);                 // one canvas pixel per output pixel, no resampling
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0xffffff, PLAIN ? 1 : 0);
document.body.appendChild(renderer.domElement);
// render.html paints both html and body white; a cut-out needs them out of the way too, or the
// screenshot composites the canvas over them whatever omitBackground says.
if (!PLAIN) {
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
}

const scene = new THREE.Scene();
if (PLAIN) scene.background = new THREE.Color(0xffffff);
// Bright, flat-ish lighting so nothing goes muddy against white.
scene.add(new THREE.HemisphereLight(0xffffff, 0xd8dee8, 2.6));
const key = new THREE.DirectionalLight(0xffffff, 1.7);
key.position.set(2, 3.5, 3);
scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 0.6);
fill.position.set(-2.5, 1.5, 1.5);
scene.add(fill);

const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.05, 120);

const gltf = await new GLTFLoader().loadAsync(`/${MODEL}.gltf`);
const model = gltf.scene;
model.rotation.y = TURN;
scene.add(model);

const idle = gltf.animations.find((a) => a.name === 'Idle') ?? gltf.animations[0];
if (idle) {
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(idle).play();
  mixer.update(POSE_AT);
}
if (SKIN) setSkin(model, parseInt(SKIN, 16));
model.updateMatrixWorld(true);

// Frame the whole figure with even margin top and bottom.
const box = new THREE.Box3().setFromObject(model);
const height = box.max.y - box.min.y;
const midY = (box.max.y + box.min.y) / 2;
const dist = (height / 2) / Math.tan(THREE.MathUtils.degToRad(26) / 2) * 1.22;
camera.position.set(0, midY, dist);
camera.lookAt(0, midY, 0);
camera.updateProjectionMatrix();

renderer.render(scene, camera);
window.__ready = true;
