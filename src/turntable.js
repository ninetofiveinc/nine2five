// A small character stage: one model, lit, framed head to toe, turning by itself until you grab it.
// Shared by the profile panel and the character creator.
import * as THREE from 'three';

export function createTurntable(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4453, 2.2));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(1.5, 3, 2.5);
  scene.add(key);

  const FOV = 32;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 80);
  const clock = new THREE.Clock();
  let model = null, mixer = null, spin = 0, dragging = null, auto = true, raf = 0;

  function resize() {
    const box = canvas.parentElement.getBoundingClientRect();
    if (!box.width || !box.height) return;
    renderer.setSize(box.width, box.height, false);
    camera.aspect = box.width / box.height;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);

  canvas.addEventListener('pointerdown', (e) => {
    dragging = { x: e.clientX, spin };
    auto = false;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => { if (dragging) spin = dragging.spin + (e.clientX - dragging.x) * 0.012; });
  const release = () => { dragging = null; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  function loop() {
    raf = requestAnimationFrame(loop);
    const dt = clock.getDelta();
    mixer?.update(dt);
    if (model) { if (auto && !dragging) spin += dt * 0.35; model.rotation.y = spin; }
    renderer.render(scene, camera);
  }

  return {
    // object3d is yours to keep; the stage only positions and frames it.
    show(object3d, clip, { keepAngle = false } = {}) {
      if (model) scene.remove(model);
      model = object3d;
      model.position.set(0, 0, 0);
      model.rotation.set(0, 0, 0);
      scene.add(model);

      mixer = null;
      if (clip) { mixer = new THREE.AnimationMixer(model); mixer.clipAction(clip).play(); mixer.update(0.6); }
      model.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(model);
      const height = box.max.y - box.min.y;
      const midY = (box.max.y + box.min.y) / 2;
      const dist = (height / 2) / Math.tan(THREE.MathUtils.degToRad(FOV) / 2) * 1.32;
      camera.position.set(0, midY + height * 0.04, dist);
      camera.lookAt(0, midY, 0);
      if (!keepAngle) { spin = 0; auto = true; }
      resize();
    },
    start() { if (!raf) { clock.getDelta(); loop(); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
    resize,
    face(angle = 0) { spin = angle; auto = false; },
  };
}
