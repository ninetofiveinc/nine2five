// Single-subject render for asset sheets: full body, standing idle, plain white.
// /render.html?model=chars/Casual_Male&skin=ecc7a6&turn=0.35
// /render.html?gpu=2&bg=0                     one of the three graphics cards instead
// bg=0 drops the backdrop instead, for cut-outs that go on coloured cards.
//
// The cards are built by the same gpu.js the office uses, so a render is the object the game
// actually shows rather than a picture of one drawn to look like it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { setSkin } from './skin.js';

const q = new URLSearchParams(location.search);
const GPU = q.get('gpu');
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

let model;
if (GPU !== null) {
  // A card is dark and mostly flat, so the character lighting leaves it as a silhouette. One hard
  // rim from behind picks the shroud's top edge out, which is what makes it read as an object.
  const rim = new THREE.DirectionalLight(0xffffff, 2.2);
  rim.position.set(-1.5, 2.5, -3);
  scene.add(rim);

  const { buildCard } = await import('./gpu.js');
  const { CARDS } = await import('./mining.js');
  const { group } = buildCard(CARDS[Math.min(+GPU || 0, 2)]);
  group.rotation.set(0.26, TURN, 0.04);        // three-quarter view, the angle the card panel uses
  model = group;
} else {
  const gltf = await new GLTFLoader().loadAsync(`/${MODEL}.gltf`);
  model = gltf.scene;
  model.rotation.y = TURN;
  const idle = gltf.animations.find((a) => a.name === 'Idle') ?? gltf.animations[0];
  if (idle) {
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(idle).play();
    mixer.update(POSE_AT);
  }
  if (SKIN) setSkin(model, parseInt(SKIN, 16));
}
scene.add(model);
model.updateMatrixWorld(true);

// Frame the whole subject. Both axes, not just height: a figure is tall and a graphics card is wide
// and shallow, and backing off far enough for the taller one leaves the wider one a stamp in the
// middle of the frame.
const box = new THREE.Box3().setFromObject(model);
const midY = (box.max.y + box.min.y) / 2;
const midX = (box.max.x + box.min.x) / 2;
const vFov = THREE.MathUtils.degToRad(26);
const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (innerWidth / innerHeight));
const dist = Math.max(
  (box.max.y - box.min.y) / 2 / Math.tan(vFov / 2),
  (box.max.x - box.min.x) / 2 / Math.tan(hFov / 2),
) * 1.22;
camera.position.set(midX, midY, dist);
camera.lookAt(midX, midY, 0);
camera.updateProjectionMatrix();

renderer.render(scene, camera);
window.__ready = true;
