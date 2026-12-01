import { useEffect, useRef } from 'react';
import type { Avatar as AvatarT, TeamId } from '@shared/index';
import { drawKid } from '../game/sprites';

export function Avatar({ avatar, team = null, size = 48, shirt }: { avatar: AvatarT; team?: TeamId | null; size?: number; shirt?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = size * dpr;
    c.height = size * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const s = size / 50;
    drawKid(ctx, size / 2, size * 0.68, { team, avatar, facing: Math.PI / 2, t: 0, moving: false, scale: s * 1.05, shirt });
  }, [avatar.skin, avatar.hair, avatar.style, avatar.accent, team, size, shirt]);
  return <canvas ref={ref} className="avatar" style={{ width: size, height: size }} />;
}
