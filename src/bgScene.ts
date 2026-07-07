import * as THREE from 'three';

/**
 * Purely decorative ambient background: soft glowing particles drifting
 * upward plus two large slow-moving bokeh orbs, tinted by the current
 * cycle phase color. Renders on a fixed full-viewport canvas behind
 * the app content and never intercepts pointer events.
 */

let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let renderer: THREE.WebGLRenderer;
let particles: THREE.Points;
let particleMaterial: THREE.PointsMaterial;
let orbA: THREE.Mesh;
let orbB: THREE.Mesh;
let orbMatA: THREE.MeshBasicMaterial;
let orbMatB: THREE.MeshBasicMaterial;

const PARTICLE_COUNT = 90;
let velocities: Float32Array;
let baseX: Float32Array;
let phaseOffsets: Float32Array;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function makeSoftDotTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function initBgScene(canvas: HTMLCanvasElement, initialColorHex: string) {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.z = 18;

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const color = new THREE.Color(initialColorHex);

  // Floating particle field
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  velocities = new Float32Array(PARTICLE_COUNT);
  baseX = new Float32Array(PARTICLE_COUNT);
  phaseOffsets = new Float32Array(PARTICLE_COUNT);

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const x = (Math.random() - 0.5) * 26;
    const y = (Math.random() - 0.5) * 30;
    const z = (Math.random() - 0.5) * 14 - 4;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    baseX[i] = x;
    velocities[i] = 0.35 + Math.random() * 0.65;
    phaseOffsets[i] = Math.random() * Math.PI * 2;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  particleMaterial = new THREE.PointsMaterial({
    size: 0.55,
    map: makeSoftDotTexture(),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color,
  });
  particles = new THREE.Points(geo, particleMaterial);
  scene.add(particles);

  // Two large soft bokeh orbs drifting slowly
  const orbGeo = new THREE.SphereGeometry(1, 24, 24);
  orbMatA = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false });
  orbMatB = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false });
  orbA = new THREE.Mesh(orbGeo, orbMatA);
  orbA.scale.setScalar(7);
  orbA.position.set(-5, 4, -8);
  orbB = new THREE.Mesh(orbGeo, orbMatB);
  orbB.scale.setScalar(9);
  orbB.position.set(6, -6, -10);
  scene.add(orbA, orbB);

  window.addEventListener('resize', onResize);
  onResize();

  if (!reducedMotion) {
    requestAnimationFrame(animate);
  } else {
    renderer.render(scene, camera);
  }
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();

  const pos = particles.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    let y = pos.getY(i) + velocities[i] * 0.01;
    if (y > 16) y = -16;
    const sway = Math.sin(t * 0.4 + phaseOffsets[i]) * 0.6;
    pos.setX(i, baseX[i] + sway);
    pos.setY(i, y);
  }
  pos.needsUpdate = true;
  particles.rotation.z = Math.sin(t * 0.05) * 0.05;

  orbA.position.x = -5 + Math.sin(t * 0.08) * 2;
  orbA.position.y = 4 + Math.cos(t * 0.06) * 1.5;
  orbB.position.x = 6 + Math.cos(t * 0.07) * 2.2;
  orbB.position.y = -6 + Math.sin(t * 0.05) * 1.8;

  renderer.render(scene, camera);
}

export function setBgPhaseColor(hex: string) {
  if (!particleMaterial) return;
  const target = new THREE.Color(hex);
  particleMaterial.color.copy(target);
  orbMatA.color.copy(target);
  orbMatB.color.copy(target);
}
