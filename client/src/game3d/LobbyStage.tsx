import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { TEAM_COLORS, type Avatar, type TeamId } from '@shared/index';
import { Kid3D } from './Kid3D';
import * as T from './textures';

interface P {
  id: string;
  name: string;
  team: TeamId;
  avatar: Avatar;
  ready: boolean;
  isBot: boolean;
}

/** The lobby lineup: every player's 3D kid standing with their team against a neighbourhood wall. */
export function LobbyStage({ players, meId }: { players: P[]; meId: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const playersRef = useRef(players);
  playersRef.current = players;

  useEffect(() => {
    const canvas = ref.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#e9b27c');
    scene.fog = new THREE.Fog('#e9b27c', 12, 30);
    const cam = new THREE.PerspectiveCamera(36, 2, 0.1, 100);
    scene.add(new THREE.HemisphereLight('#ffe0b0', '#6b5040', 1.2));
    const sun = new THREE.DirectionalLight('#ffc184', 3);
    sun.position.set(-6, 6, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);
    const asphalt = T.asphalt().clone();
    asphalt.needsUpdate = true;
    asphalt.repeat.set(4, 2);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 10), new THREE.MeshStandardMaterial({ map: asphalt, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    const brick = T.brick('#d8b98c').clone();
    brick.needsUpdate = true;
    brick.repeat.set(6, 2);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(20, 5, 0.5), new THREE.MeshStandardMaterial({ map: brick, roughness: 0.9 }));
    wall.position.set(0, 2.5, -2.6);
    wall.receiveShadow = true;
    scene.add(wall);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.4), new THREE.MeshStandardMaterial({ map: T.door('#2f7d6d', 1), metalness: 0.3, roughness: 0.6 }));
    door.position.set(0, 1.2, -2.34);
    scene.add(door);
    const kids = new Map<string, Kid3D>();
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const ps = playersRef.current;
      for (const [id, k] of kids) {
        if (!ps.some((p) => p.id === id && p.team === (k.root.userData.team as TeamId))) {
          scene.remove(k.root);
          kids.delete(id);
        }
      }
      for (const team of ['A', 'B'] as TeamId[]) {
        const list = ps.filter((p) => p.team === team);
        list.forEach((p, i) => {
          let k = kids.get(p.id);
          if (!k) {
            k = new Kid3D({ avatar: p.avatar, team });
            k.root.userData.team = team;
            scene.add(k.root);
            kids.set(p.id, k);
          }
          k.setLabel(p.name, TEAM_COLORS[team].dark, p.isBot ? 'آلي 🤖' : p.ready ? 'جاهز ✓' : undefined);
          const x = (team === 'A' ? 1 : -1) * (1.1 + i * 0.85);
          k.root.position.set(x, 0, -0.4 + (i % 2) * 0.5);
          k.root.rotation.y = (team === 'A' ? -0.35 : 0.35) + Math.sin(now / 1500 + i) * 0.1;
          k.setOverlay({ me: p.id === meId });
          k.update(dt, {
            speed: 0,
            sprinting: false,
            airborne: false,
            charging: 0,
            chargeStyle: 'overhand',
            holdingBall: false,
            carrying: false,
            catching: false,
            eliminated: false,
            huddle: false,
            mood: p.ready || p.isBot ? 'none' : 'none',
            wave: p.ready && Math.sin(now / 900 + i * 2) > 0.85 ? 1 : 0,
          });
        });
      }
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w && h && (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio()))) {
        renderer.setSize(w, h, false);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
      }
      const a = Math.sin(now / 4000) * 0.25;
      cam.position.set(Math.sin(a) * 5.6, 1.9, Math.cos(a) * 5.6);
      cam.lookAt(0, 1.0, -0.3);
      renderer.render(scene, cam);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
    };
  }, [meId]);

  return <canvas ref={ref} className="lobby-stage" aria-label="تشكيلة الفريقين" />;
}
