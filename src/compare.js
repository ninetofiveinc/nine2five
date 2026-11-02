// Side-by-side line-up of candidate characters, each idling, with a label under its feet.
// Debug-only page: /compare.html?set=new
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SETS = {
  current: ['chars/Casual_Male', 'chars/Casual_Female', 'chars/Casual2_Male', 'chars/Doctor_Male_Young',
    'chars/Kimono_Female', 'chars/BlueSoldier_Male'],
  new: ['candidates/M_Suit', 'candidates/W_Suit', 'candidates/W_Formal', 'candidates/M_Casual_2',
    'candidates/W_Casual', 'candidates/M_Worker'],
  mixed: ['chars/Casual_Male', 'candidates/M_Suit', 'chars/Casual_Female', 'candidates/W_Suit',
    'chars/Doctor_Male_Young', 'candidates/M_Casual_2'],
};
const names = SETS[new URLSearchParams(location.search).get('set') ?? 'new'] ?? SETS.new;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1d22);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.0));
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.position.set(6, 12, 8);
scene.add(sun);
scene.add(new THREE.GridHelper(40, 40, 0x445, 0x334));

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const mixers = [];

function label(text, x) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#e8e8ea'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center';
  g.fillText(text, 256, 68);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true }));
  s.position.set(x, -0.55, 0);
  s.scale.set(4.2, 0.79, 1);
  scene.add(s);
}

const loader = new GLTFLoader();
const SPACING = 3.4;
await Promise.all(names.map(async (path, i) => {
  const gltf = await loader.loadAsync(`/${path}.gltf`);
  const root = gltf.scene;
  const x = (i - (names.length - 1) / 2) * SPACING;
  root.position.x = x;
  scene.add(root);
  const idle = gltf.animations.find((a) => a.name === 'Idle') ?? gltf.animations[0];
  const m = new THREE.AnimationMixer(root);
  m.clipAction(idle).play();
  m.update(0.5);
  mixers.push(m);
  const box = new THREE.Box3().setFromObject(root);
  label(`${path.split('/')[1]}  ${(box.max.y - box.min.y).toFixed(2)}`, x);
}));

const width = names.length * SPACING + 1;
const aspect = innerWidth / innerHeight;
const half = Math.max(width / 2, (width / 2) / aspect);
Object.assign(camera, { left: -half, right: half, top: half / aspect, bottom: -half / aspect });
camera.position.set(0, 1.8, 14);
camera.lookAt(0, 1.8, 0);
camera.updateProjectionMatrix();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  mixers.forEach((m) => m.update(dt));
  renderer.render(scene, camera);
});
window.__ready = true;
