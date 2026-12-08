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

export type GrazingSpecies = 'deer' | 'sheep';

export interface GrazingAnimalEntity {
  species: GrazingSpecies;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  targetX: number;
  targetZ: number;
  yaw: number;
  speed: number;
  state: 'graze' | 'walk';
  stateTimer: number;
  headPitch: number;
  legPhase: number;
  hasAntlers: boolean;
  seed: number;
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
  readonly grazers: GrazingAnimalEntity[] = [];

  private elapsed = 0;

  constructor(private map: GameMap) {
    this.populate();
  }

  private isGrazeable(tx: number, tz: number): boolean {
    const ix = Math.round(tx);
    const iz = Math.round(tz);
    if (ix < 2 || iz < 2 || ix >= this.map.width - 2 || iz >= this.map.height - 2) {
      return false;
    }
    const t = this.map.get(ix, iz)?.terrain;
    return t === Terrain.Grass || t === Terrain.Forest;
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

    // 1. Flocking birds (9 birds across 3 circling flocks)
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

    // 5. Grazing Woodland Deer (up to 6 near forest edges & clearings)
    const deerPool = forestTiles.length > 0 ? forestTiles : grassTiles;
    const deerCount = Math.min(6, deerPool.length);
    for (let i = 0; i < deerCount; i++) {
      const idx = Math.floor(detHash(i, 51) * deerPool.length);
      const [dx, dz] = deerPool[idx];
      const ox = (detHash(i, 52) - 0.5) * 0.9;
      const oz = (detHash(i, 53) - 0.5) * 0.9;
      const x = dx + ox;
      const z = dz + oz;
      const y = this.map.getHeightAt(x, z);
      this.grazers.push({
        species: 'deer',
        x,
        y,
        z,
        homeX: dx,
        homeZ: dz,
        targetX: x,
        targetZ: z,
        yaw: detHash(i, 54) * Math.PI * 2,
        speed: 0.85 + detHash(i, 55) * 0.25,
        state: i % 2 === 0 ? 'graze' : 'walk',
        stateTimer: 1.4 + detHash(i, 56) * 3.8,
        headPitch: i % 2 === 0 ? 0.45 : 0.0,
        legPhase: detHash(i, 57) * 6.28,
        hasAntlers: i % 2 === 0,
        seed: i * 17.3 + 1.1,
      });
    }

    // 6. Meadow Sheep (up to 8 in cozy small flocks on open grass)
    const sheepFlocks = Math.min(3, grassTiles.length);
    let sheepSpawned = 0;
    for (let f = 0; f < sheepFlocks && sheepSpawned < 8; f++) {
      const idx = Math.floor(detHash(f, 61) * grassTiles.length);
      const [fx, fz] = grassTiles[idx];
      const countInFlock = f === 0 ? 3 : 2 + (f % 2);
      for (let s = 0; s < countInFlock && sheepSpawned < 8; s++) {
        const ang = detHash(f * 5 + s, 62) * Math.PI * 2;
        const rad = 0.7 + detHash(f * 5 + s, 63) * 1.4;
        const candX = fx + Math.cos(ang) * rad;
        const candZ = fz + Math.sin(ang) * rad;
        const x = this.isGrazeable(candX, candZ) ? candX : fx;
        const z = this.isGrazeable(candX, candZ) ? candZ : fz;
        const y = this.map.getHeightAt(x, z);
        this.grazers.push({
          species: 'sheep',
          x,
          y,
          z,
          homeX: fx,
          homeZ: fz,
          targetX: x,
          targetZ: z,
          yaw: detHash(sheepSpawned, 64) * Math.PI * 2,
          speed: 0.55 + detHash(sheepSpawned, 65) * 0.18,
          state: 'graze',
          stateTimer: 1.8 + detHash(sheepSpawned, 66) * 4.5,
          headPitch: 0.5,
          legPhase: detHash(sheepSpawned, 67) * 6.28,
          hasAntlers: false,
          seed: sheepSpawned * 23.7 + 4.2,
        });
        sheepSpawned++;
      }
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

    for (let i = 0; i < this.grazers.length; i++) {
      const g = this.grazers[i];
      g.stateTimer -= safeDt;
      if (g.state === 'graze') {
        const targetPitch = (g.species === 'sheep' ? 0.54 : 0.44)
          + Math.sin(this.elapsed * 3.2 + g.seed) * 0.14;
        g.headPitch += (targetPitch - g.headPitch) * Math.min(1, safeDt * 5.0);
        if (g.stateTimer <= 0) {
          // Pick a nearby grazeable spot within 3.2 tiles of home
          let chosenX = g.homeX;
          let chosenZ = g.homeZ;
          const stepHash = Math.floor(this.elapsed * 10) + i * 31;
          for (let attempt = 0; attempt < 4; attempt++) {
            const ang = detHash(stepHash + attempt * 7, g.seed) * Math.PI * 2;
            const dist = 1.0 + detHash(stepHash + attempt * 13, g.seed + 3.1) * 2.2;
            const cx = g.homeX + Math.cos(ang) * dist;
            const cz = g.homeZ + Math.sin(ang) * dist;
            if (this.isGrazeable(cx, cz)) {
              chosenX = cx;
              chosenZ = cz;
              break;
            }
          }
          g.targetX = chosenX;
          g.targetZ = chosenZ;
          g.state = 'walk';
          g.stateTimer = 4.5 + detHash(stepHash, g.seed + 9.2) * 3.5;
        }
      } else {
        const dx = g.targetX - g.x;
        const dz = g.targetZ - g.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.18 || g.stateTimer <= 0) {
          g.state = 'graze';
          g.stateTimer = 3.2 + detHash(Math.floor(this.elapsed * 7) + i, g.seed) * 4.0;
        } else {
          const step = Math.min(dist, g.speed * safeDt);
          const nx = g.x + (dx / dist) * step;
          const nz = g.z + (dz / dist) * step;
          if (this.isGrazeable(nx, nz)) {
            g.x = nx;
            g.z = nz;
            g.y = this.map.getHeightAt(g.x, g.z);
            g.yaw = Math.atan2(dx, dz);
            g.legPhase += safeDt * (g.species === 'deer' ? 8.2 : 6.4);
            const walkHead = Math.sin(g.legPhase * 0.5) * 0.08;
            g.headPitch += (walkHead - g.headPitch) * Math.min(1, safeDt * 6.0);
          } else {
            g.state = 'graze';
            g.stateTimer = 2.8;
          }
        }
      }
    }
  }
}
