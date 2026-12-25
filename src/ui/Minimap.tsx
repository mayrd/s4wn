import { useEffect, useRef } from 'preact/hooks';
import { GameStore } from '../app/GameStore';
import { Terrain } from '../game/types';
import { getPlayerColor } from '../app/AssetManifest';

const TERRAIN_HEX: Record<Terrain, string> = {
  [Terrain.Grass]: '#6ea448',
  [Terrain.Forest]: '#6ea448',
  [Terrain.Mountain]: '#858078',
  [Terrain.Water]: '#3c96c2',
  [Terrain.DeepWater]: '#266a96',
  [Terrain.Desert]: '#d4ba7e',
  [Terrain.Snow]: '#d8e4ee',
  [Terrain.Swamp]: '#526842',
};

export function Minimap({ store }: { store: GameStore }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current;
      const data = store.commands?.getMinimapData?.();
      if (!canvas || !data) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cw = canvas.width;
      const ch = canvas.height;
      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, cw, ch);

      const sx = cw / data.width;
      const sy = ch / data.height;

      for (let y = 0; y < data.height; y++) {
        for (let x = 0; x < data.width; x++) {
          const t = data.tiles[y * data.width + x];
          if (!t?.explored) continue;
          let fill = TERRAIN_HEX[t.terrain] ?? '#6ea448';
          const isMtn = (nx: number, ny: number): boolean => {
            if (nx < 0 || nx >= data.width || ny < 0 || ny >= data.height) return false;
            const nt = data.tiles[ny * data.width + nx]?.terrain;
            return nt === Terrain.Mountain || nt === Terrain.Snow;
          };
          if (t.terrain === Terrain.Mountain || t.terrain === Terrain.Snow) {
            const nw = (isMtn(x - 1, y) ? 1 : 0) + (isMtn(x, y - 1) ? 1 : 0);
            const se = (isMtn(x + 1, y) ? 1 : 0) + (isMtn(x, y + 1) ? 1 : 0);
            if (se > nw) {
              // Sunlit NW-facing slope ridge
              fill = t.terrain === Terrain.Snow ? '#ecf4fa' : '#9e988e';
            } else if (nw > se) {
              // Shaded SE-facing slope flank
              fill = t.terrain === Terrain.Snow ? '#b8cad8' : '#6b6760';
            }
          } else if (t.terrain === Terrain.Grass || t.terrain === Terrain.Forest) {
            const adjMtn =
              (isMtn(x - 1, y) ? 1 : 0) +
              (isMtn(x + 1, y) ? 1 : 0) +
              (isMtn(x, y - 1) ? 1 : 0) +
              (isMtn(x, y + 1) ? 1 : 0);
            if (adjMtn >= 2) {
              fill = '#7d925c';
            }
          }
          ctx.fillStyle = fill;
          ctx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy));
          if (t.hasTree) {
            ctx.fillStyle = '#396f30';
            ctx.fillRect(
              x * sx + sx * 0.12,
              y * sy + sy * 0.12,
              Math.max(1.5, sx * 0.76),
              Math.max(1.5, sy * 0.76),
            );
          }
          if (t.territory > 0) {
            ctx.fillStyle = getPlayerColor(t.territory).hex + '55';
            ctx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy));
          }
          if (!t.visible) {
            ctx.fillStyle = 'rgba(12, 20, 30, 0.42)';
            ctx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy));
          }
        }
      }

      for (const b of data.buildings) {
        ctx.fillStyle = getPlayerColor(b.ownerId).hex;
        const sz = b.isCastle ? 5 : 3;
        ctx.fillRect(b.x * sx - sz / 2, b.y * sy - sz / 2, sz, sz);
      }
      for (const u of data.units) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(u.x * sx - 1, u.y * sy - 1, 2, 2);
      }

      if (data.portalGate) {
        const gx = data.portalGate.x * sx;
        const gy = data.portalGate.y * sy;
        const pulse = 5.5 + Math.sin(Date.now() * 0.006) * 1.6;
        const isEnemy = data.portalGate.ownerId !== 0 && !data.portalGate.captured;
        if (isEnemy) {
          ctx.strokeStyle = '#ff5a4a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(gx, gy, pulse + 2, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = '#ffd859';
        ctx.strokeStyle = '#1c1810';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(gx, gy - pulse);
        ctx.lineTo(gx + pulse, gy);
        ctx.lineTo(gx, gy + pulse);
        ctx.lineTo(gx - pulse, gy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      if (data.pings && data.pings.length > 0) {
        for (const p of data.pings) {
          const px = p.x * sx;
          const py = p.y * sy;
          const pulse = (p.age * 2.2) % 1;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, 3 + pulse * 10, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Camera crosshair
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(data.cameraTile.x * sx - 10, data.cameraTile.y * sy - 12, 20, 24);
    };

    draw();
    const id = setInterval(draw, 350);
    return () => clearInterval(id);
  }, [store]);

  const jumpFromPointer = (e: PointerEvent) => {
    const canvas = canvasRef.current;
    const data = store.commands?.getMinimapData?.();
    if (!canvas || !data) return;
    const rect = canvas.getBoundingClientRect();
    const tx = Math.max(0, Math.min(data.width - 1, ((e.clientX - rect.left) / rect.width) * data.width));
    const ty = Math.max(0, Math.min(data.height - 1, ((e.clientY - rect.top) / rect.height) * data.height));
    store.commands.focusTile(tx, ty);
  };

  return (
    <canvas
      ref={canvasRef}
      width={180}
      height={180}
      class="m-minimap-canvas"
      onPointerDown={(e) => {
        dragging.current = true;
        jumpFromPointer(e);
      }}
      onPointerMove={(e) => {
        if (dragging.current) jumpFromPointer(e);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerLeave={() => {
        dragging.current = false;
      }}
    />
  );
}
