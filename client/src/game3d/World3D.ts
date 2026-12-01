/**
 * The 3D دربونة: a dead-end residential street in 1990s Baghdad at golden hour.
 * Brick (طابوق) houses with painted metal doors, شناشيل bay windows, water tanks and
 * TV antennas on the roofs, evaporative coolers, a corner shop, palms, lamp posts
 * with tangled wires, painted curbs and the kids' chalk drawings.
 */
import * as THREE from 'three';
import { LAYOUT, mulberry32 } from '@shared/index';
import { wx, wz } from './coords';
import * as T from './textures';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type Quality = 'high' | 'low';

const WALL_COLORS = ['#d8b98c', '#e3c79c', '#cfa877', '#e6d0a8', '#c99d6b', '#dcc29a', '#d2b088'];
const DOOR_COLORS = ['#2f7d6d', '#2a5f8f', '#6b3a22', '#3d7a3a', '#7d2f2f', '#4b5d73', '#2c6f85'];

const SIDEWALK_H = 0.12;
const TOP_FACADE_Z = wz(LAYOUT.topSidewalkTop); // -6.0
const TOP_CURB_Z = wz(LAYOUT.streetTop); // -4.7
const BOT_CURB_Z = wz(LAYOUT.streetBottom); // 5.3
const BOT_FACADE_Z = wz(LAYOUT.bottomSidewalkBottom); // 6.9

export function groundHeightAt(z: number) {
  return z < TOP_CURB_Z || z > BOT_CURB_Z ? SIDEWALK_H : 0;
}

export class World3D {
  group = new THREE.Group();
  colliders: THREE.Object3D[] = [];
  grid = new T.ChalkGrid();
  sun: THREE.DirectionalLight;
  private dust: THREE.Points;
  private birds: THREE.Group[] = [];
  private cloth: THREE.Mesh[] = [];
  private mats = new Map<string, THREE.Material>();

  constructor(
    private scene: THREE.Scene,
    lineX: number,
    public quality: Quality,
  ) {
    const rng = mulberry32(1996);
    this.sky();
    this.sun = this.lights();
    this.ground(lineX);
    this.street(rng);
    this.dust = this.makeDust();
    this.makeBirds(rng);
    scene.add(this.group);
  }

  /** soft image-based lighting so metal (caps, doors, poles) and skin read naturally */
  applyEnvironment(renderer: THREE.WebGLRenderer) {
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.38;
    pm.dispose();
  }

  private mat(key: string, make: () => THREE.Material) {
    let m = this.mats.get(key);
    if (!m) {
      m = make();
      this.mats.set(key, m);
    }
    return m;
  }
  private std(color: string, opts: THREE.MeshStandardMaterialParameters = {}) {
    return this.mat(`std${color}${JSON.stringify(Object.keys(opts))}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...opts }));
  }
  private box(w: number, h: number, d: number, m: THREE.Material | THREE.Material[], x: number, y: number, z: number, parent: THREE.Object3D, shadow = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadow && this.quality === 'high';
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------- sky
  private sky() {
    const geo = new THREE.SphereGeometry(400, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { sunDir: { value: new THREE.Vector3(-1, 0.2, 0.25).normalize() } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 sunDir;
        void main(){
          float h = clamp(vDir.y, -0.2, 1.0);
          vec3 horizon = vec3(0.98, 0.62, 0.33);
          vec3 mid = vec3(0.96, 0.78, 0.55);
          vec3 top = vec3(0.38, 0.52, 0.72);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, h));
          c = mix(c, top, smoothstep(0.18, 0.75, h));
          float s = max(dot(normalize(vDir), sunDir), 0.0);
          c += vec3(1.0, 0.7, 0.35) * pow(s, 64.0) * 1.6 + vec3(1.0, 0.55, 0.25) * pow(s, 6.0) * 0.35;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -1;
    this.scene.add(sky);
    this.scene.fog = new THREE.Fog('#e9b27c', 32, 110);
    this.scene.background = new THREE.Color('#e9b27c');
  }

  private lights() {
    const hemi = new THREE.HemisphereLight('#ffe0b0', '#6b5040', 1.15);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#ffc184', 3.1);
    // low sun from the west → long warm shadows across the street
    sun.position.set(-30, 17, 9);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    const s = sun.shadow;
    s.mapSize.set(this.quality === 'high' ? 2048 : 1024, this.quality === 'high' ? 2048 : 1024);
    s.camera.left = -26;
    s.camera.right = 26;
    s.camera.top = 16;
    s.camera.bottom = -16;
    s.camera.near = 1;
    s.camera.far = 90;
    s.bias = -0.0004;
    s.radius = 3;
    s.normalBias = 0.03;
    this.scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight('#9fb6ff', 0.35);
    fill.position.set(20, 10, -10);
    this.scene.add(fill);
    return sun;
  }

  // ------------------------------------------------------------- ground
  private ground(lineX: number) {
    const asphaltTex = T.asphalt().clone();
    asphaltTex.needsUpdate = true;
    asphaltTex.repeat.set(22, 8);
    const rough = T.asphaltRough().clone();
    rough.needsUpdate = true;
    rough.repeat.set(22, 8);
    const asphalt = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 34),
      new THREE.MeshStandardMaterial({ map: asphaltTex, roughnessMap: rough, roughness: 1, color: '#d9d3c8' }),
    );
    asphalt.rotation.x = -Math.PI / 2;
    asphalt.position.set(-6, 0, 0.3);
    asphalt.receiveShadow = true;
    this.group.add(asphalt);
    this.colliders.push(asphalt);

    // sidewalks (raised) with painted curbs
    const swTex = T.sidewalk().clone();
    swTex.needsUpdate = true;
    swTex.repeat.set(30, 1.4);
    const swMat = new THREE.MeshStandardMaterial({ map: swTex, roughness: 0.95 });
    const curbTex = T.curb().clone();
    curbTex.needsUpdate = true;
    curbTex.repeat.set(36, 1);
    const curbMat = new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.8 });
    const top = this.box(60, SIDEWALK_H, TOP_CURB_Z - TOP_FACADE_Z, swMat, -6, SIDEWALK_H / 2, (TOP_CURB_Z + TOP_FACADE_Z) / 2, this.group, false);
    const bot = this.box(60, SIDEWALK_H, BOT_FACADE_Z - BOT_CURB_Z, swMat, -6, SIDEWALK_H / 2, (BOT_CURB_Z + BOT_FACADE_Z) / 2, this.group, false);
    this.colliders.push(top, bot);
    this.box(60, SIDEWALK_H + 0.02, 0.14, curbMat, -6, (SIDEWALK_H + 0.02) / 2, TOP_CURB_Z - 0.07, this.group, false);
    this.box(60, SIDEWALK_H + 0.02, 0.14, curbMat, -6, (SIDEWALK_H + 0.02) / 2, BOT_CURB_Z + 0.07, this.group, false);

    // chalk decal over the street (throw line, hopscotch, names…)
    const decal = T.groundDecal(lineX);
    const dm = new THREE.MeshStandardMaterial({ map: decal, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
    const street = new THREE.Mesh(new THREE.PlaneGeometry(32, 18), dm);
    street.rotation.x = -Math.PI / 2;
    street.position.set(0, 0.004, 0);
    street.receiveShadow = true;
    this.group.add(street);
    // the same canvas, cropped to the bottom sidewalk, for the chalk prison
    const pTex = decal.clone();
    pTex.needsUpdate = true;
    pTex.repeat.set(1, (LAYOUT.bottomSidewalkBottom - LAYOUT.streetBottom) / 900);
    pTex.offset.set(0, 1 - LAYOUT.bottomSidewalkBottom / 900);
    const prison = new THREE.Mesh(
      new THREE.PlaneGeometry(32, BOT_FACADE_Z - BOT_CURB_Z),
      new THREE.MeshStandardMaterial({ map: pTex, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    prison.rotation.x = -Math.PI / 2;
    prison.position.set(0, SIDEWALK_H + 0.004, (BOT_CURB_Z + BOT_FACADE_Z) / 2);
    prison.receiveShadow = true;
    this.group.add(prison);

    // the seven squares (drawn live during the intro)
    const g = this.grid;
    const gm = new THREE.Mesh(
      new THREE.PlaneGeometry(g.rect.w * 0.02, g.rect.h * 0.02),
      new THREE.MeshStandardMaterial({ map: g.texture, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3 }),
    );
    gm.rotation.x = -Math.PI / 2;
    gm.position.set(wx(g.rect.x + g.rect.w / 2), 0.006, wz(g.rect.y + g.rect.h / 2));
    gm.receiveShadow = true;
    this.group.add(gm);

    // a manhole cover
    const mh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.02, 24), this.std('#3a3835', { metalness: 0.4 }));
    mh.position.set(wx(640), 0.01, wz(640));
    mh.receiveShadow = true;
    this.group.add(mh);
  }

  // -------------------------------------------------------------- street
  private street(rng: () => number) {
    // houses on both sides; the street is closed at the east end (a real دربونة)
    let x = -46;
    let i = 0;
    while (x < 21) {
      const w = 6 + Math.floor(rng() * 3.5);
      this.house(x, w, 'top', rng, i);
      x += w + 0.05;
      i++;
    }
    x = -46;
    while (x < 21) {
      const w = 6 + Math.floor(rng() * 3.5);
      this.house(x, w, 'bottom', rng, i);
      x += w + 0.05;
      i++;
    }
    // closing house at the end of the lane
    const end = new THREE.Group();
    end.rotation.y = -Math.PI / 2;
    end.position.set(21, 0, TOP_FACADE_Z);
    this.scene.add(end);
    this.houseBody(end, BOT_FACADE_Z - TOP_FACADE_Z, 8, '#d5b58a', rng, 3, true);

    // lamp posts + tangled electric wires
    const poles: THREE.Vector3[][] = [[], []];
    for (const [side, z] of [
      [0, TOP_FACADE_Z + 0.35],
      [1, BOT_FACADE_Z - 0.35],
    ] as const) {
      for (let px = -38; px <= 18; px += 13) {
        const top = this.lampPost(px + side * 5, z, side === 0 ? 1 : -1);
        poles[side].push(top);
      }
    }
    const wireMat = this.std('#1d1d1d', { roughness: 0.6 });
    for (const row of poles) for (let k = 0; k < row.length - 1; k++) for (let w = 0; w < 3; w++) this.wire(row[k], row[k + 1], 0.12 * w, 0.6 + rng() * 0.4, wireMat);
    for (let k = 0; k < poles[0].length; k += 2) if (poles[1][k]) this.wire(poles[0][k], poles[1][k], 0, 1.1, wireMat);

    // palms behind the houses
    for (let px = -44; px < 22; px += 7 + rng() * 6) {
      this.palm(px, TOP_FACADE_Z - 9 - rng() * 4, 9 + rng() * 4, rng);
      if (rng() < 0.7) this.palm(px + 3, BOT_FACADE_Z + 9 + rng() * 4, 8 + rng() * 4, rng);
    }
    // an old orange sedan parked near the mouth of the lane (outside the play area)
    this.car(-21, BOT_CURB_Z - 1.1);
    this.bicycle(18.5, TOP_FACADE_Z + 0.4);
  }

  private house(x0: number, w: number, side: 'top' | 'bottom', rng: () => number, idx: number) {
    const g = new THREE.Group();
    if (side === 'top') g.position.set(x0, 0, TOP_FACADE_Z);
    else {
      g.rotation.y = Math.PI;
      g.position.set(x0 + w, 0, BOT_FACADE_Z);
    }
    this.scene.add(g);
    const color = WALL_COLORS[idx % WALL_COLORS.length];
    const floors = rng() < 0.6 ? 2 : 1;
    const H = floors === 2 ? 6.4 + rng() * 0.8 : 3.8 + rng() * 0.6;
    this.houseBody(g, w, H, color, rng, idx, false);
  }

  /** builds a house in local coords: facade on z=0 facing +z, from x=0 to x=w */
  private houseBody(g: THREE.Group, w: number, H: number, color: string, rng: () => number, idx: number, plain: boolean) {
    const depth = 9;
    const brickTex = T.brick(color).clone();
    brickTex.needsUpdate = true;
    brickTex.repeat.set(w / 2.2, H / 2.2);
    const wallMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.92 });
    const body = this.box(w, H, depth, wallMat, w / 2, H / 2, -depth / 2, g);
    this.colliders.push(body);
    // parapet with cut-outs
    const pm = this.std('#b89a74');
    this.box(w, 0.5, 0.25, pm, w / 2, H + 0.25, -0.12, g);
    for (let px = 0.4; px < w - 0.3; px += 0.9) this.box(0.45, 0.35, 0.26, pm, px, H + 0.67, -0.12, g);
    // a plaster band (كتيبة) above the ground floor
    this.box(w, 0.22, 0.12, this.std('#e6d4b0'), w / 2, 3.35, 0.05, g);
    if (plain) return;

    // door
    const dw = 1.35;
    const dx = 0.9 + rng() * (w - dw - 1.8);
    const dc = DOOR_COLORS[Math.floor(rng() * DOOR_COLORS.length)];
    const door = new THREE.Mesh(new THREE.PlaneGeometry(dw, 2.35), new THREE.MeshStandardMaterial({ map: T.door(dc, idx), roughness: 0.55, metalness: 0.35 }));
    door.position.set(dx + dw / 2, 1.175 + SIDEWALK_H, 0.03);
    door.receiveShadow = true;
    g.add(door);
    const frameMat = this.std('#8b7355');
    this.box(0.14, 2.45, 0.14, frameMat, dx - 0.07, 1.22 + SIDEWALK_H, 0.05, g);
    this.box(0.14, 2.45, 0.14, frameMat, dx + dw + 0.07, 1.22 + SIDEWALK_H, 0.05, g);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(dw / 2 + 0.07, 0.08, 8, 20, Math.PI), frameMat);
    arch.position.set(dx + dw / 2, 2.4 + SIDEWALK_H, 0.05);
    arch.castShadow = true;
    g.add(arch);
    const fan = new THREE.Mesh(new THREE.CircleGeometry(dw / 2, 20, 0, Math.PI), new THREE.MeshStandardMaterial({ map: T.grille(), roughness: 0.6 }));
    fan.position.set(dx + dw / 2, 2.4 + SIDEWALK_H, 0.02);
    g.add(fan);
    this.box(dw + 0.5, 0.14, 0.45, this.std('#a8906e'), dx + dw / 2, SIDEWALK_H + 0.07, 0.22, g);

    // ground floor window with an iron grille, and maybe a cooler (مبردة)
    const wxp = dx > w / 2 ? 0.7 : w - 2.1;
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.1), new THREE.MeshStandardMaterial({ map: T.grille(), roughness: 0.5, emissive: '#ff9a40', emissiveIntensity: 0.08 }));
    win.position.set(wxp + 0.65, 1.75, 0.03);
    g.add(win);
    this.box(1.5, 0.08, 0.2, this.std('#9c8a6e'), wxp + 0.65, 1.15, 0.08, g);
    if (rng() < 0.55) this.cooler(g, wxp + 0.65, 0.55, 0.32);

    if (H > 5) {
      // upper floor: شناشيل or a window + cooler
      const ux = 0.6 + rng() * (w - 3.2);
      if (rng() < 0.5) {
        const lat = new THREE.MeshStandardMaterial({ map: T.lattice(), roughness: 0.7, emissive: '#ffb060', emissiveIntensity: 0.12 });
        const wood = this.std('#6e4325');
        this.box(2.4, 1.5, 0.7, [wood, wood, wood, wood, lat, wood], ux + 1.2, 4.6, 0.35, g);
        this.box(2.7, 0.12, 0.9, wood, ux + 1.2, 5.42, 0.4, g);
        this.box(2.6, 0.1, 0.8, wood, ux + 1.2, 3.82, 0.38, g);
        for (let k = 0; k < 4; k++) {
          const corbel = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.45, 4), wood);
          corbel.rotation.x = Math.PI;
          corbel.position.set(ux + 0.15 + k * 0.7, 3.55, 0.5);
          g.add(corbel);
        }
      } else {
        const w2 = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshStandardMaterial({ map: T.grille(), roughness: 0.5, emissive: '#ff9a40', emissiveIntensity: 0.1 }));
        w2.position.set(ux + 0.8, 4.7, 0.03);
        g.add(w2);
        if (rng() < 0.7) this.cooler(g, ux + 0.8, 3.75, 0.32);
      }
    }
    // roof: water tank, TV antenna, clothesline
    if (rng() < 0.75) this.tank(g, 0.8 + rng() * (w - 1.6), H, -2.5 - rng() * 3);
    if (rng() < 0.6) this.antenna(g, 0.6 + rng() * (w - 1.2), H, -1.5 - rng() * 3);
    if (rng() < 0.3) this.clothesline(g, w, H, rng);
    // corner shop
    if (idx % 9 === 2) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshStandardMaterial({ map: T.sign('دكان أبو حسين'), roughness: 0.7 }));
      sign.position.set(dx + dw / 2, 3.0, 0.08);
      g.add(sign);
      for (let k = 0; k < 3; k++) this.crate(g, dx + dw + 0.5 + k * 0.5, k === 2 ? 0.42 : 0, 0.4);
    }
    // wall graffiti
    if (rng() < 0.5) {
      const words = ['عاشت الحارة', 'حمودي ♥', 'سبع سيفونات', 'دربونة الورد', 'ممنوع الوقوف', '١٩٩٦'];
      const word = words[Math.floor(rng() * words.length)];
      const gm = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.5), new THREE.MeshBasicMaterial({ map: T.graffiti(word, idx), transparent: true, depthWrite: false }));
      gm.position.set(dx > w / 2 ? dx - 1.3 : dx + dw + 1.3, 0.9, 0.02);
      if (gm.position.x > 0.8 && gm.position.x < w - 0.8) g.add(gm);
    }
  }

  private cooler(g: THREE.Group, x: number, y: number, z: number) {
    const lv = new THREE.MeshStandardMaterial({ map: T.louver(), roughness: 0.7 });
    const side = this.std('#c8c0a8');
    this.box(0.8, 0.75, 0.6, [side, side, side, side, lv, side], x, y + 0.37, z, g);
  }
  private tank(g: THREE.Group, x: number, H: number, z: number) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.95, 18), this.std('#e9e4d8'));
    t.position.set(x, H + 1.2, z);
    t.castShadow = this.quality === 'high';
    g.add(t);
    const leg = this.std('#5f5850', { metalness: 0.5 });
    for (const [lx, lz] of [
      [-0.4, -0.4],
      [0.4, -0.4],
      [-0.4, 0.4],
      [0.4, 0.4],
    ])
      this.box(0.06, 0.75, 0.06, leg, x + lx, H + 0.37, z + lz, g, false);
  }
  private antenna(g: THREE.Group, x: number, H: number, z: number) {
    const m = this.std('#8a8a8a', { metalness: 0.7, roughness: 0.4 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.4, 6), m);
    pole.position.set(x, H + 1.2, z);
    g.add(pole);
    for (let k = 0; k < 5; k++) this.box(1.2 - k * 0.15, 0.02, 0.02, m, x, H + 1.6 + k * 0.18, z, g, false);
  }
  private clothesline(g: THREE.Group, w: number, H: number, rng: () => number) {
    const colors = ['#c2453a', '#f1e9d8', '#3a6ea5', '#e3b448', '#7a9a5a'];
    for (let k = 0; k < 4; k++) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.7, 4, 4), new THREE.MeshStandardMaterial({ color: colors[Math.floor(rng() * colors.length)], side: THREE.DoubleSide, roughness: 0.9 }));
      c.position.set(0.8 + k * 0.7 * (w / 4), H + 1.2, -3);
      c.castShadow = this.quality === 'high';
      g.add(c);
      this.cloth.push(c);
    }
  }
  private crate(g: THREE.Group, x: number, y: number, z: number) {
    this.box(0.45, 0.4, 0.35, this.std('#b8322a'), x, y + 0.2 + SIDEWALK_H, z, g);
    const bottle = this.std('#3d5a2a', { roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.9 } as any);
    for (let k = 0; k < 6; k++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.2, 8), bottle);
      b.position.set(x - 0.15 + (k % 3) * 0.15, y + 0.5 + SIDEWALK_H, z - 0.08 + Math.floor(k / 3) * 0.16);
      g.add(b);
    }
  }

  private lampPost(x: number, z: number, dir: number) {
    const m = this.std('#4a4a46', { metalness: 0.5, roughness: 0.6 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 7, 8), m);
    pole.position.set(x, 3.5, z);
    pole.castShadow = true;
    this.group.add(pole);
    this.box(0.08, 0.08, 1.6, m, x, 6.6, z + dir * 0.8, this.group);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.25, 12, 1, true), this.std('#2b2b28', { side: THREE.DoubleSide } as any));
    head.position.set(x, 6.45, z + dir * 1.55);
    this.group.add(head);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshStandardMaterial({ color: '#fff1b8', emissive: '#ffd27a', emissiveIntensity: 2.2 }));
    bulb.position.set(x, 6.32, z + dir * 1.55);
    this.group.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.softDot(), color: '#ffcf80', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(1.6, 1.6, 1);
    glow.position.copy(bulb.position);
    this.group.add(glow);
    return new THREE.Vector3(x, 6.9, z);
  }

  private wire(a: THREE.Vector3, b: THREE.Vector3, dy: number, sag: number, m: THREE.Material) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.y += dy - sag * 4 * t * (1 - t);
      pts.push(p);
    }
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.012, 4), m);
    this.group.add(tube);
  }

  private palm(x: number, z: number, h: number, rng: () => number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const bark = this.std('#6b4a2b');
    const lean = (rng() - 0.5) * 0.2;
    for (let k = 0; k < 8; k++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, h / 8, 8), bark);
      seg.position.set(lean * k * 0.6, h / 16 + (k * h) / 8, 0);
      seg.rotation.z = lean * 0.3;
      seg.castShadow = this.quality === 'high';
      g.add(seg);
    }
    const leafMat = this.mat('leaf', () => new THREE.MeshStandardMaterial({ map: T.leaf(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 }));
    const crown = new THREE.Vector3(lean * 4.8, h, 0);
    for (let k = 0; k < 12; k++) {
      const frond = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 3.6, 1, 6), leafMat);
      // bend the frond downwards
      const pos = frond.geometry.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const yy = pos.getY(v) + 1.8;
        pos.setZ(v, -yy * yy * 0.12);
      }
      frond.geometry.computeVertexNormals();
      frond.geometry.translate(0, 1.8, 0);
      frond.position.copy(crown);
      frond.rotation.order = 'YXZ';
      frond.rotation.y = (k / 12) * Math.PI * 2 + rng() * 0.3;
      frond.rotation.x = -0.9 - rng() * 0.4;
      frond.castShadow = this.quality === 'high';
      g.add(frond);
    }
    const dates = this.std('#c08a2e');
    for (let k = 0; k < 5; k++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 5), dates);
      d.position.set(crown.x + (rng() - 0.5) * 0.4, h - 0.35, (rng() - 0.5) * 0.4);
      g.add(d);
    }
    this.group.add(g);
  }

  private car(x: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = 0.04;
    const paint = this.std('#d8822f', { metalness: 0.4, roughness: 0.45 });
    const glass = this.std('#2f3f4a', { metalness: 0.6, roughness: 0.15 });
    this.box(4.2, 0.65, 1.7, paint, 0, 0.65, 0, g);
    this.box(2.3, 0.55, 1.55, glass, -0.2, 1.25, 0, g);
    this.box(2.1, 0.08, 1.5, paint, -0.2, 1.55, 0, g);
    const tire = this.std('#1a1a1a');
    for (const [tx, tz] of [
      [-1.35, 0.82],
      [1.35, 0.82],
      [-1.35, -0.82],
      [1.35, -0.82],
    ]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16), tire);
      t.rotation.x = Math.PI / 2;
      t.position.set(tx, 0.32, tz);
      g.add(t);
    }
    this.box(0.05, 0.16, 0.35, new THREE.MeshStandardMaterial({ color: '#fff2b0', emissive: '#fff2b0', emissiveIntensity: 0.4 }), 2.1, 0.75, 0.55, g, false);
    this.box(0.05, 0.16, 0.35, new THREE.MeshStandardMaterial({ color: '#fff2b0', emissive: '#fff2b0', emissiveIntensity: 0.4 }), 2.1, 0.75, -0.55, g, false);
    this.group.add(g);
  }

  private bicycle(x: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, SIDEWALK_H, z);
    const m = this.std('#2b2b2b', { metalness: 0.6 });
    for (const dx of [-0.5, 0.5]) {
      const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.025, 6, 20), m);
      w.position.set(dx, 0.33, 0);
      g.add(w);
    }
    const frame = this.std('#b8322a', { metalness: 0.5 });
    const bar = (a: THREE.Vector3, b: THREE.Vector3) => {
      const len = a.distanceTo(b);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, len, 6), frame);
      c.position.copy(a).add(b).multiplyScalar(0.5);
      c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      g.add(c);
    };
    const pedal = new THREE.Vector3(0, 0.33, 0);
    bar(new THREE.Vector3(-0.5, 0.33, 0), pedal);
    bar(pedal, new THREE.Vector3(-0.15, 0.85, 0));
    bar(pedal, new THREE.Vector3(0.4, 0.85, 0));
    bar(new THREE.Vector3(-0.15, 0.85, 0), new THREE.Vector3(0.4, 0.85, 0));
    bar(new THREE.Vector3(0.4, 0.85, 0), new THREE.Vector3(0.5, 0.33, 0));
    bar(new THREE.Vector3(-0.15, 0.85, 0), new THREE.Vector3(-0.5, 0.33, 0));
    g.rotation.z = 0.08;
    this.group.add(g);
  }

  private makeDust() {
    const n = this.quality === 'high' ? 500 : 180;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 40;
      pos[i * 3 + 1] = Math.random() * 5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 0.05, map: T.softDot(), color: '#ffe2b0', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.group.add(pts);
    return pts;
  }

  private makeBirds(rng: () => number) {
    const m = new THREE.MeshBasicMaterial({ color: '#3b2f2a', side: THREE.DoubleSide, fog: true });
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const wing = new THREE.BufferGeometry();
      wing.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, -0.35, 0, 0.12, 0, 0, 0.25, 0, 0, 0, 0.35, 0, 0.12, 0, 0, 0.25]), 3));
      const l = new THREE.Mesh(wing, m);
      g.add(l);
      g.userData = { r: 10 + rng() * 14, h: 12 + rng() * 6, s: 0.15 + rng() * 0.12, p: rng() * 6, cx: -10 + rng() * 20 };
      this.birds.push(g);
      this.group.add(g);
    }
  }

  update(t: number, dt: number) {
    const pos = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) + dt * 0.05 * Math.sin(i + t * 0.3);
      let x = pos.getX(i) + dt * 0.12;
      if (x > 20) x = -20;
      if (y > 5) y = 0;
      if (y < 0) y = 5;
      pos.setXY(i, x, y);
    }
    pos.needsUpdate = true;
    for (const b of this.birds) {
      const u = b.userData;
      const a = t * u.s + u.p;
      b.position.set(u.cx + Math.cos(a) * u.r, u.h + Math.sin(t * 0.7 + u.p) * 0.8, Math.sin(a) * u.r * 0.5);
      b.rotation.y = -a;
      b.scale.y = 1;
      b.children[0].scale.set(1, 1, 1);
      (b.children[0] as THREE.Mesh).rotation.z = Math.sin(t * 10 + u.p) * 0.4;
    }
    for (const [k, c] of this.cloth.entries()) c.rotation.x = Math.sin(t * 2 + k) * 0.15;
  }
}
