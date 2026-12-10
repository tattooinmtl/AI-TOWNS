import * as THREE from 'three';

// Phase 0: empty Three.js canvas + health check.
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x0b0d14);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop(() => renderer.render(scene, camera));

const hud = document.createElement('div');
hud.id = 'hud';
hud.textContent = 'AI Towns — Phase 0';
document.body.appendChild(hud);

fetch('/api/health')
  .then((r) => r.json())
  .then((h) => (hud.textContent += ` | providers: ${JSON.stringify(h.configured)}`))
  .catch(() => (hud.textContent += ' | api offline'));
