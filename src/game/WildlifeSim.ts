/**
 * S4WN v2 — Pure-Logic Ambient Wildlife Simulation (Babylon-free)
 *
 * Drives four ambient wildlife families that bring zoomed-in landscapes to life:
 * - Flocking sky birds circling over forests & meadows
 * - Meadow butterflies fluttering over grass & wildflowers
 * - Warm golden fireflies / sun-motes drifting near reeds & forest clearings
 * - Leaping lake fish arching out of water tiles with splash triggers
 */

import { Map as GameMap } from './Map';
import { Terrain } from './types';

export interface BirdEntity {
  x: number;
  y: number;
  z: number;
  centerX: number;
  centerZ: number;
  orbitRadius: number;
  angle: number;
  speed: number;
  altitude: number;
  yaw: number;
  wingPhase: number;
}

export interface ButterflyEntity {
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  phase: number;
  speed: number;
  yaw: number;
  wingPhase: number;
  colorIndex: number;
}

export interface FireflyEntity {
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  phase: number;
  glow: number;
}

export interface FishEntity {
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  timer: number;
  cycle: number;
  jumpDuration: number;
  dirX: number;
  dirZ: number;
  yaw: number;
  pitch: number;
  active: boolean;
  justSplashed: boolean;
}

function detHash(a: number, b: number): number {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export class WildlifeSim {
  readonly birds: BirdEntity[] = [];
  readonly butterflies: ButterflyEntity[] = [];
  readonly fireflies: FireflyEntity[] = [];
  readonly fish: FishEntity[] = [];

  private elapsed = 0;

  constructor(private map: GameMap) {
    this.populate();
  }

  private populate(): void {
    const w = this.map.width;
    const h = this.map.height;
    const grassTiles: Array<[number, number]> = [];
    const forestTiles: Array<[number, number]> = [];
    const waterTiles: Array<[number, number]> = [];

    for (let z = 3; z < h - 3; z += 2) {
      for (let x = 3; x < w - 3; x += 2) {
        const t = this.map.get(x, z)?.terrain;
        if (t === Terrain.Grass) grassTiles.push([x, z]);
        else if (t === Terrain.Forest) forestTiles.push([x, z]);
        else if (t === Terrain.Water || t === Terrain.DeepWater) waterTiles.push([x, z]);
      }
    }

    // 1. Flocking birds (10 birds across 3 circling flocks)
    const flockCount = 3;
    const birdsPerFlock = 3;
    for (let f = 0; f < flockCount; f++) {
      const anchor = forestTiles.length > 0
        ? forestTiles[Math.floor(detHash(f, 1) * forestTiles.length)]
        : [w * (0.25 + f * 0.25), h * (0.3 + f * 0.2)];
      const baseAlt = 8.5 + f * 2.2;
      const radius = 5.5 + detHash(f, 2) * 5.0;
      const speed = 0.28 + detHash(f, 3) * 0.14;
      for (let b = 0; b < birdsPerFlock; b++) {
        const angle = detHash(f, 10 + b) * Math.PI * 2;
        const r = radius + (b - 1) * 1.1;
        const x = anchor[0] + Math.cos(angle) * r;
        const z = anchor[1] + Math.sin(angle) * r;
        this.birds.push({
          x,
          y: baseAlt + (b % 2) * 0.6,
          z,
          centerX: anchor[0],
          centerZ: anchor[1],
          orbitRadius: r,
          angle,
          speed,
          altitude: baseAlt + (b % 2) * 0.6,
          yaw: angle + Math.PI / 2,
          wingPhase: b * 1.4,
        });
      }
    }

    // 2. Meadow butterflies (14 colorful butterflies over grass)
    const bfCount = Math.min(14, grassTiles.length);
    for (let i = 0; i < bfCount; i++) {
      const idx = Math.floor(detHash(i, 21) * grassTiles.length);
      const [gx, gz] = grassTiles[idx];
      const gy = this.map.getHeightAt(gx, gz);
      this.butterflies.push({
        x: gx,
        y: gy + 0.65,
        z: gz,
        homeX: gx,
        homeZ: gz,
        phase: detHash(i, 22) * Math.PI * 2,
        speed: 0.9 + detHash(i, 23) * 0.6,
        yaw: 0,
        wingPhase: detHash(i, 24) * 6.28,
        colorIndex: i % 3,
      });
    }

    // 3. Forest & meadow fireflies / golden sun-motes (12)
    const ffPool = forestTiles.length > 0 ? forestTiles : grassTiles;
    const ffCount = Math.min(12, ffPool.length);
    for (let i = 0; i < ffCount; i++) {
      const idx = Math.floor(detHash(i, 31) * ffPool.length);
      const [fx, fz] = ffPool[idx];
      const fy = this.map.getHeightAt(fx, fz);
      this.fireflies.push({
        x: fx,
        y: fy + 1.0,
        z: fz,
        homeX: fx,
        homeZ: fz,
        phase: detHash(i, 32) * Math.PI * 2,
        glow: 0.5,
      });
    }

    // 4. Leaping lake fish (up to 6 on water tiles)
    const fishCount = Math.min(6, waterTiles.length);
    for (let i = 0; i < fishCount; i++) {
      const idx = Math.floor(detHash(i, 41) * waterTiles.length);
      const [wx, wz] = waterTiles[idx];
      const angle = detHash(i, 42) * Math.PI * 2;
      const cycle = 5.5 + detHash(i, 43) * 5.0;
      this.fish.push({
        x: wx,
        y: -0.4,
        z: wz,
        homeX: wx,
        homeZ: wz,
        timer: detHash(i, 44) * cycle,
        cycle,
        jumpDuration: 1.05,
        dirX: Math.cos(angle),
        dirZ: Math.sin(angle),
        yaw: Math.atan2(Math.cos(angle), Math.sin(angle)),
        pitch: 0,
        active: false,
        justSplashed: false,
      });
    }
  }

  update(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;

    for (const b of this.birds) {
      b.angle += b.speed * safeDt;
      b.x = b.centerX + Math.cos(b.angle) * b.orbitRadius;
      b.z = b.centerZ + Math.sin(b.angle) * b.orbitRadius;
      b.y = b.altitude + Math.sin(this.elapsed * 0.9 + b.wingPhase) * 0.45;
      // Tangent heading along circular orbit
      b.yaw = Math.atan2(-Math.sin(b.angle), Math.cos(b.angle));
      b.wingPhase += safeDt * 7.5;
    }

    for (const bf of this.butterflies) {
      bf.phase += safeDt * bf.speed;
      const nx = bf.homeX + Math.sin(bf.phase * 0.9) * 1.6 + Math.cos(bf.phase * 0.4) * 0.7;
      const nz = bf.homeZ + Math.cos(bf.phase * 0.75) * 1.6;
      bf.yaw = Math.atan2(nx - bf.x, nz - bf.z);
      bf.x = nx;
      bf.z = nz;
      const ground = this.map.getHeightAt(bf.x, bf.z);
      bf.y = ground + 0.55 + Math.sin(bf.phase * 2.8) * 0.24;
      bf.wingPhase += safeDt * 18.0;
    }

    for (const ff of this.fireflies) {
      ff.phase += safeDt * 0.85;
      ff.x = ff.homeX + Math.sin(ff.phase) * 1.25;
      ff.z = ff.homeZ + Math.cos(ff.phase * 0.7) * 1.25;
      const ground = this.map.getHeightAt(ff.x, ff.z);
      ff.y = ground + 0.95 + Math.sin(ff.phase * 1.9) * 0.35;
      ff.glow = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(ff.phase * 3.2));
    }

    for (const f of this.fish) {
      const prevActive = f.active;
      f.justSplashed = false;
      f.timer = (f.timer + safeDt) % f.cycle;
      if (f.timer < f.jumpDuration) {
        const t = f.timer / f.jumpDuration; // 0..1
        f.active = true;
        f.x = f.homeX + f.dirX * (t - 0.5) * 1.6;
        f.z = f.homeZ + f.dirZ * (t - 0.5) * 1.6;
        f.y = -0.25 + 4 * t * (1 - t) * 0.95;
        f.pitch = (0.5 - t) * 1.4;
        if (!prevActive) {
          f.justSplashed = true;
        }
      } else {
        if (prevActive) {
          f.justSplashed = true;
        }
        f.active = false;
        f.y = -0.6;
      }
    }
  }
}
