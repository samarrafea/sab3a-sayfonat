import { useEffect, useRef } from 'react';
import { Game, type PlayerInit } from '@shared/index';
import { Renderer } from '../game/render';

/** Attract mode: a live bots-only match playing in the background of the landing page. */
export function DemoStreet() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const r = new Renderer(ref.current!);
    const make = () => {
      const ps: PlayerInit[] = [];
      for (let i = 0; i < 3; i++) {
        ps.push({ id: `a${i}`, name: ['حمودي', 'زهراء', 'كرار'][i], team: 'A', avatar: { skin: i, hair: i, style: [0, 3, 1][i], accent: i }, isBot: true });
        ps.push({ id: `b${i}`, name: ['سجاد', 'مريم', 'حيدر'][i], team: 'B', avatar: { skin: i + 1, hair: i + 1, style: [2, 3, 0][i], accent: i + 2 }, isBot: true });
      }
      return new Game({ difficulty: 'easy' }, ps, Math.floor(Math.random() * 1e9));
    };
    let g = make();
    let endAt = 0;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.step(dt * 0.8);
      r.handleEvents(g.drainEvents(), g.snapshot('neutral'));
      if (g.phase === 'ended') {
        if (!endAt) endAt = now;
        else if (now - endAt > 2500) {
          g = make();
          endAt = 0;
        }
      }
      r.draw(g.snapshot('neutral'), { localIds: [], activeId: null, aim: null, power: null, time: now / 1000 });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="demo-canvas" aria-hidden />;
}
