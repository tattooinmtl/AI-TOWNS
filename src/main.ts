import * as THREE from 'three';
import { buildTown, addTownLighting, type TownLocation } from './town';
import { spawnAgents } from './agents';

// Phase 1: procedural town + wandering agents. Health check from Phase 0 retained.
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x0b0d14);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);
let orbit = 0.9; // camera angle around town center
const ORBIT_RADIUS = 34;
const ORBIT_HEIGHT = 20;

addTownLighting(scene);
const locations: TownLocation[] = buildTown(scene);
const agents = spawnAgents(scene, locations, 6);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const hud = document.createElement('div');
hud.id = 'hud';
hud.textContent = `AI Towns — Phase 1 | ${agents.length} agents exploring`;
document.body.appendChild(hud);

fetch('/api/health')
  .then((r) => r.json())
  .then((h) => (hud.textContent += ` | providers: ${JSON.stringify(h.configured)}`))
  .catch(() => (hud.textContent += ' | api offline'));

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  for (const agent of agents) agent.update(dt, locations);

  orbit += dt * 0.05;
  camera.position.set(Math.sin(orbit) * ORBIT_RADIUS, ORBIT_HEIGHT, Math.cos(orbit) * ORBIT_RADIUS);
  camera.lookAt(0, 0, 0);

  renderer.render(scene, camera);
});
