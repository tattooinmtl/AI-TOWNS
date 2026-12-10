import * as THREE from 'three';
import type { TownLocation } from './town';

const SPEED = 2.2; // units per second
const ARRIVE_DIST = 0.6;

const PALETTE = [0xe07a5f, 0x81b29a, 0xf2cc8f, 0x9a8c98, 0x6d9dc5, 0xc9ada7];
const NAMES = ['Ada', 'Bolt', 'Cleo', 'Dot', 'Echo', 'Fenn'];

function makeLabel(name: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(11,13,20,0.75)';
  ctx.roundRect(0, 0, 128, 32, 8);
  ctx.fill();
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillStyle = '#e6e8ef';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 64, 17);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
  sprite.scale.set(1.6, 0.4, 1);
  sprite.position.y = 2.1;
  return sprite;
}

export class Agent {
  readonly name: string;
  readonly group: THREE.Group;
  private target: TownLocation | null = null;
  private idleFor = Math.random() * 4;
  private bobPhase = Math.random() * Math.PI * 2;

  constructor(name: string, color: number, spawn: THREE.Vector3, label: boolean) {
    this.name = name;
    this.group = new THREE.Group();

    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.35, 0.7, 4, 8),
      new THREE.MeshStandardMaterial({ color, roughness: 0.7 }),
    );
    body.position.y = 0.85;
    this.group.add(body);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xf5e0d0, roughness: 0.8 }),
    );
    head.position.y = 1.75;
    this.group.add(head);

    if (label) this.group.add(makeLabel(name));

    this.group.position.copy(spawn);
  }

  update(dt: number, locations: TownLocation[]) {
    if (this.target) {
      const pos = this.group.position;
      const to = this.target.position.clone().sub(pos);
      to.y = 0;
      const dist = to.length();

      if (dist <= ARRIVE_DIST) {
        this.target = null;
        this.idleFor = 2 + Math.random() * 5;
      } else {
        to.normalize();
        pos.addScaledVector(to, SPEED * dt);

        const face = Math.atan2(to.x, to.z);
        this.group.rotation.y = face;

        this.bobPhase += dt * 9;
        this.group.position.y = Math.abs(Math.sin(this.bobPhase)) * 0.09;
      }
    } else {
      this.group.position.y = THREE.MathUtils.lerp(this.group.position.y, 0, dt * 8);
      this.idleFor -= dt;
      if (this.idleFor <= 0) {
        this.target = locations[Math.floor(Math.random() * locations.length)];
      }
    }
  }
}

export function spawnAgents(scene: THREE.Scene, locations: TownLocation[], count: number): Agent[] {
  const agents: Agent[] = [];
  for (let i = 0; i < count; i++) {
    const name = NAMES[i % NAMES.length];
    const spawn = locations[i % locations.length].position
      .clone()
      .add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3));
    const agent = new Agent(name, PALETTE[i % PALETTE.length], spawn, i < 6);
    agents.push(agent);
    scene.add(agent.group);
  }
  return agents;
}
