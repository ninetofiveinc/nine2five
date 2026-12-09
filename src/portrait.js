// Head-and-shoulders portrait of a live agent, drawn on its own small canvas so the card can show a
// real picture of that character rather than a generic icon.
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

const SIZE = 256;
const FOV = 30;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(2);
renderer.setSize(SIZE, SIZE);
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4453, 2.4));
const key = new THREE.DirectionalLight(0xffffff, 2.0);
key.position.set(1.2, 2, 2.4);
scene.add(key);

const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
const _head = new THREE.Vector3();
const _box = new THREE.Box3();

/// `full` frames the whole figure instead of the head, for the podium. `stand` is the agent's idle
/// clip: the copy is put in its first frame, because whoever is being drawn may be sitting at a desk
/// or mid-stride, and a seated figure hanging in the air is not a portrait of anyone.
export function portrait(agentRoot, { full = false, stand = null } = {}) {
  const copy = skeletonClone(agentRoot);
  copy.position.set(0, 0, 0);
  copy.rotation.set(0, 0.32, 0);       // face the camera, turned slightly for a three-quarter view
  if (stand) {
    const mixer = new THREE.AnimationMixer(copy);
    mixer.clipAction(stand).play();
    mixer.setTime(0);
  }
  // The earnings tag floats over the agent's head as a child sprite; left in, it counted as the top
  // of the head and the crop pulled back to a tiny full-length figure.
  const sprites = [];
  copy.traverse((o) => { if (o.isSprite) sprites.push(o); });
  sprites.forEach((s) => s.removeFromParent());
  scene.add(copy);
  copy.updateMatrixWorld(true);

  // Frame from the neck joint up to the top of the hair. Measuring the head itself keeps the crop
  // right for both casts, whose head-to-body ratios are nothing alike.
  _box.setFromObject(copy);
  let neckY = _box.min.y + (_box.max.y - _box.min.y) * 0.75;
  copy.traverse((o) => { if (o.name === 'Head') { o.getWorldPosition(_head); neckY = _head.y; } });
  const headSpan = Math.max(_box.max.y - neckY, 0.05);

  const tall = _box.max.y - _box.min.y;
  const frameHeight = full ? tall * 1.06 : headSpan * 2.6;  // the whole figure, or head plus a little shoulder
  const centerY = full ? _box.min.y + tall / 2 : neckY + headSpan * 0.45;
  const distance = (frameHeight / 2) / Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
  camera.position.set(0, centerY, distance);
  camera.lookAt(0, centerY, 0);
  camera.updateProjectionMatrix();

  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(copy);
  return url;
}
