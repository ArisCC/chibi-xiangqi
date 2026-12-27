import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BoardPiece } from "./XiangqiBoardRenderer";

const TAU = Math.PI * 2;
const GOLD = 0xd7ad59;
const SKIN = 0xf2c6a2;
const HAIR = 0x33282c;
const INK = 0x202a36;

const LABELS: Record<string, [string, string]> = {
  general: ["帥", "將"], advisor: ["仕", "士"], elephant: ["相", "象"],
  horse: ["傌", "馬"], rook: ["俥", "車"], cannon: ["炮", "砲"],
  soldier: ["兵", "卒"], pawn: ["兵", "卒"],
};

const ATLAS_TYPES = ["general", "advisor", "elephant", "horse", "rook", "cannon", "soldier"] as const;

export function pieceLabel(piece: Pick<BoardPiece, "side" | "type">) {
  return LABELS[piece.type]?.[piece.side === "red" ? 0 : 1] ?? "棋";
}

type XYZ = [number, number, number];

type SharedMaterials = {
  matte: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
};

function createMaterialPair(shared: boolean): SharedMaterials {
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.04 });
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35 });
  if (shared) {
    matte.userData.shared = true;
    metal.userData.shared = true;
  }
  return { matte, metal };
}

function paintVertexColors(geometry: THREE.BufferGeometry, hexColor: number) {
  const pos = geometry.getAttribute("position");
  const color = new THREE.Color(hexColor);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  // Remove UV on procedural meshes before merge so all attributes align cleanly
  if (geometry.getAttribute("uv")) geometry.deleteAttribute("uv");
}

/**
 * Merges rigid parts into at most 2 vertex-colored materials (matte + metallic gold),
 * reducing 32-piece material count from 656 down to 2 (~328x) while keeping identical visuals.
 */
class ModelBuilder {
  root = new THREE.Group();
  private materials: SharedMaterials;
  private entries: Array<{ mesh: THREE.Mesh; color: number; isMetal: boolean }> = [];

  constructor(materials: SharedMaterials) {
    this.materials = materials;
  }

  add(geometry: THREE.BufferGeometry, color: number, position: XYZ, scale: XYZ = [1, 1, 1], rotation: XYZ = [0, 0, 0]) {
    const isMetal = color === GOLD;
    const mesh = new THREE.Mesh(geometry, isMetal ? this.materials.metal : this.materials.matte);
    mesh.position.set(...position); mesh.scale.set(...scale); mesh.rotation.set(...rotation);
    this.root.add(mesh);
    this.entries.push({ mesh, color, isMetal });
    return mesh;
  }

  ball(color: number, position: XYZ, scale: XYZ) {
    return this.add(new THREE.SphereGeometry(1, 12, 9), color, position, scale);
  }

  box(color: number, position: XYZ, size: XYZ, rotation: XYZ = [0, 0, 0]) {
    return this.add(new RoundedBoxGeometry(...size, 1, Math.min(...size) * 0.16), color, position, [1, 1, 1], rotation);
  }

  cylinder(color: number, position: XYZ, top: number, bottom: number, height: number, rotation: XYZ = [0, 0, 0]) {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, 16), color, position, [1, 1, 1], rotation);
  }

  curve(color: number, points: XYZ[], radius: number) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return this.add(new THREE.TubeGeometry(curve, 10, radius, 6, false), color, [0, 0, 0]);
  }

  part(name: string, pivot: XYZ, build: (part: ModelBuilder) => void) {
    const builder = new ModelBuilder(this.materials);
    build(builder);
    const group = builder.finish();
    for (const child of group.children) {
      if ((child as THREE.Mesh).isMesh) (child as THREE.Mesh).geometry.translate(-pivot[0], -pivot[1], -pivot[2]);
    }
    group.name = name; group.position.set(...pivot);
    group.userData.restPosition = [...pivot];
    this.root.add(group);
    return group;
  }

  finish(markShared = false) {
    this.root.updateMatrixWorld(true);
    const matteGeoms: THREE.BufferGeometry[] = [];
    const metalGeoms: THREE.BufferGeometry[] = [];

    for (const { mesh, color, isMetal } of this.entries) {
      const transformed = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const normalized = transformed.index ? transformed.toNonIndexed() : transformed;
      if (normalized !== transformed) transformed.dispose();
      paintVertexColors(normalized, color);
      if (isMetal) metalGeoms.push(normalized);
      else matteGeoms.push(normalized);
      mesh.geometry.dispose();
      this.root.remove(mesh);
    }
    this.entries.length = 0;

    const batches: Array<[THREE.MeshStandardMaterial, THREE.BufferGeometry[]]> = [
      [this.materials.matte, matteGeoms],
      [this.materials.metal, metalGeoms],
    ];
    for (const [material, geometries] of batches) {
      if (geometries.length === 0) continue;
      const geometry = mergeGeometries(geometries, false);
      for (const part of geometries) part.dispose();
      if (!geometry) throw new Error("Unable to merge a chess character's geometry.");
      if (markShared) geometry.userData.shared = true;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.root.add(mesh);
    }
    return this.root;
  }
}

function face(b: ModelBuilder, y: number, z = 0, size = 1) {
  const at = (x: number, dy: number, dz: number): XYZ => [x * size, y + dy * size, z + dz * size];
  b.ball(SKIN, at(0, 0, 0), [0.2 * size, 0.21 * size, 0.18 * size]);
  for (const sign of [-1, 1]) {
    b.ball(SKIN, at(sign * 0.19, -0.015, 0), [0.038 * size, 0.055 * size, 0.04 * size]);
    b.ball(INK, at(sign * 0.072, 0.015, 0.163), [0.023 * size, 0.03 * size, 0.015 * size]);
    b.ball(0xffffff, at(sign * 0.072 - 0.006, 0.025, 0.178), [0.008 * size, 0.009 * size, 0.005 * size]);
    b.ball(0xe99687, at(sign * 0.117, -0.047, 0.145), [0.035 * size, 0.017 * size, 0.008 * size]);
  }
  b.ball(SKIN, at(0, -0.03, 0.175), [0.025 * size, 0.025 * size, 0.025 * size]);
  b.curve(HAIR, [at(-0.026, -0.085, 0.15), at(0, -0.091, 0.158), at(0.026, -0.085, 0.15)], 0.005 * size);
}

function human(b: ModelBuilder, color: number, kind: string) {
  for (const sign of [-1, 1]) {
    b.part(sign < 0 ? "leftLeg" : "rightLeg", [sign * .09, .29, 0], (limb) => {
      limb.cylinder(0x635044, [sign*.09,.23,0],.045,.047,.16);
      limb.box(HAIR, [sign*.09,.175,.04],[.12,.09,.2]);
    });
    b.part(sign < 0 ? "leftArm" : "rightArm", [sign*.205,.55,0], (limb) => {
      limb.ball(color,[sign*.205,.47,0],[.085,.135,.09]);
      limb.ball(SKIN,[sign*.215,.37,.05],[.058,.06,.055]);
    });
  }
  b.cylinder(color,[0,.41,0],.145,kind==="advisor"?.235:.195,.34);
  b.cylinder(GOLD,[0,.395,0],.19,.2,.045);
  b.box(GOLD,[0,.49,.15],[.13,.16,.04]);
  b.ball(color,[0,.43,-.14],[.22,.23,.07]);
  face(b,.75);
  b.add(new THREE.SphereGeometry(.205,14,9,0,TAU,0,Math.PI/2),kind==="advisor"?HAIR:color,[0,.79,0]);
  b.cylinder(GOLD,[0,.8,0],.205,.205,.032);
  if(kind==="general") {
    b.box(GOLD,[0,.965,.015],[.3,.08,.12]);
    for(const x of [-.105,0,.105])b.cylinder(GOLD,[x,1.035,.015],.015,.04,.11);
    b.ball(0x7ae1cd,[0,.9,.19],[.037,.05,.015]);
    for(const sign of [-1,1])b.ball(GOLD,[sign*.23,.54,-.01],[.1,.065,.11]);
    b.part("weapon",[.29,.4,.08],w=>{
      w.box(HAIR,[.29,.44,.08],[.05,.17,.055]);
      w.box(GOLD,[.29,.52,.08],[.17,.035,.07]);
      w.box(0xdce9dd,[.29,.73,.08],[.065,.4,.025],[0,0,-.1]);
      w.cylinder(0xdce9dd,[.31,.95,.08],0,.045,.11);
    });
  } else if(kind==="advisor") {
    b.box(HAIR,[0,.93,0],[.27,.15,.2]);b.box(GOLD,[0,.9,0],[.55,.035,.09]);
    b.part("weapon",[.16,.46,.15],w=>{
      w.box(0xf8ead1,[.16,.48,.155],[.21,.17,.055],[0,0,-.2]);
      w.box(color,[.16,.48,.19],[.025,.17,.012],[0,0,-.2]);
    });
  } else {
    b.ball(color,[0,.99,-.02],[.04,.09,.055]);
    b.part("weapon",[.29,.42,.035],w=>{
      w.cylinder(0x855a36,[.29,.56,.035],.02,.02,.72);
      w.cylinder(0xd5dce3,[.29,1,.035],0,.052,.17);
    });
  }
}

function wheels(b: ModelBuilder) {
  let index=0;
  for(const x of [-.29,.29])for(const z of [-.19,.19]) {
    b.part(`wheel${index++}`,[x,.25,z],w=>{
      w.cylinder(HAIR,[x,.25,z],.14,.14,.07,[0,0,Math.PI/2]);
      w.cylinder(GOLD,[x*1.08,.25,z],.065,.065,.016,[0,0,Math.PI/2]);
      for(const angle of [0,Math.PI/2])w.box(0xe0c488,[x*1.14,.25,z],[.018,.21,.02],[angle,0,0]);
    });
  }
}

function cavalry(b: ModelBuilder, color: number) {
  const coat = color === 0xc24b4d ? 0xa9794f : 0x879ca3;
  b.ball(coat, [0, 0.45, -0.035], [0.23, 0.205, 0.31]);
  for (const x of [-0.15, 0.15]) for (const z of [-0.22, 0.15]) {
    b.part(`${z > 0 ? "front" : "rear"}${x < 0 ? "Left" : "Right"}Leg`,[x,.39,z],leg=>{
      leg.cylinder(coat,[x,.29,z],.063,.05,.22);
      leg.box(HAIR,[x,.185,z+.018],[.11,.08,.14]);
    });
  }
  b.ball(coat, [0, 0.67, 0.16], [0.13, 0.265, 0.14]);
  b.ball(coat, [0, 0.845, 0.285], [0.155, 0.155, 0.19]);
  b.ball(0xd9bea0, [0, 0.78, 0.41], [0.14, 0.085, 0.085]);
  b.ball(HAIR, [0, 0.735, 0.045], [0.09, 0.22, 0.05]);
  for (const sign of [-1, 1]) {
    b.cylinder(coat, [sign * 0.09, 1.015, 0.25], 0.01, 0.052, 0.15, [0, 0, -sign * 0.14]);
    b.ball(INK, [sign * 0.13, 0.87, 0.33], [0.016, 0.025, 0.022]);
  }
  b.box(color, [0, 0.6, -0.09], [0.46, 0.05, 0.28]);
  b.box(GOLD, [0, 0.64, -0.09], [0.23, 0.065, 0.23]);
  b.part("tail",[0,.55,-.29],tail=>tail.curve(HAIR,[[0,.55,-.29],[0,.45,-.4],[.06,.27,-.41]],.045));
}

function elephant(b: ModelBuilder, color: number) {
  const gray = 0x9dabb5;
  for (const x of [-0.17, 0.17]) for (const z of [-0.2, 0.16]) {
    b.part(`${z > 0 ? "front" : "rear"}${x < 0 ? "Left" : "Right"}Leg`,[x,.405,z],leg=>{
      leg.cylinder(gray,[x,.285,z],.085,.07,.24);
      leg.ball(0xd4d8db,[x,.18,z+.035],[.08,.035,.075]);
    });
  }
  b.ball(gray, [0, 0.465, -0.065], [0.29, 0.24, 0.31]);
  b.ball(gray, [0, 0.615, 0.235], [0.215, 0.23, 0.2]);
  for (const sign of [-1, 1]) {
    b.ball(gray, [sign * 0.22, 0.62, 0.17], [0.13, 0.2, 0.055]);
    b.ball(0xd7a7aa, [sign * 0.238, 0.62, 0.215], [0.08, 0.135, 0.015]);
    b.ball(INK, [sign * 0.106, 0.66, 0.405], [0.018, 0.028, 0.013]);
    b.curve(0xffedcc, [[sign * 0.12, 0.52, 0.375], [sign * 0.135, 0.47, 0.465], [sign * 0.13, 0.515, 0.51]], 0.023);
  }
  b.part("trunk",[0,.595,.39],trunk=>trunk.curve(gray,[[0,.595,.39],[0,.48,.475],[0,.33,.455],[0,.32,.555]],.055));
  b.box(color, [0, 0.67, -0.095], [0.49, 0.055, 0.3]);
  b.box(GOLD, [0, 0.715, -0.095], [0.27, 0.05, 0.21]);
  b.cylinder(GOLD, [0, 0.85, 0.235], 0.035, 0.11, 0.13);
}

/**
 * Single 7x2 CanvasTexture atlas holding all 14 piece badges (1 texture + 1 material total).
 */
function createBadgeAtlas() {
  const cell = 128;
  const cols = 7;
  const rows = 2;
  const canvas = document.createElement("canvas");
  canvas.width = cell * cols;
  canvas.height = cell * rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Chess labels require a canvas context.");

  const sides: Array<"red" | "black"> = ["red", "black"];
  for (let row = 0; row < rows; row++) {
    const side = sides[row];
    for (let col = 0; col < cols; col++) {
      const type = ATLAS_TYPES[col];
      const cx = col * cell + 64;
      const cy = row * cell + 64;
      ctx.fillStyle = side === "red" ? "#b73d46" : "#233d50";
      ctx.beginPath(); ctx.arc(cx, cy, 58, 0, TAU); ctx.fill();
      ctx.strokeStyle = "#efc875"; ctx.lineWidth = 5; ctx.stroke();
      ctx.fillStyle = "#fff5df";
      ctx.font = '800 76px "PingFang TC", "Microsoft JhengHei", sans-serif';
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(pieceLabel({ side, type }), cx, cy + 3);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.shared = true;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.1,
    depthTest: true,
    depthWrite: false,
  });
  material.userData.shared = true;

  const geometries = new Map<string, THREE.PlaneGeometry>();
  for (let row = 0; row < rows; row++) {
    const side = sides[row];
    // Canvas y=0 is top, WebGL v=1 is top
    const vTop = 1 - row / rows;
    const vBottom = 1 - (row + 1) / rows;
    for (let col = 0; col < cols; col++) {
      const type = ATLAS_TYPES[col];
      const uLeft = col / cols;
      const uRight = (col + 1) / cols;
      const geom = new THREE.PlaneGeometry(0.38, 0.38);
      const uv = geom.getAttribute("uv") as THREE.BufferAttribute;
      // PlaneGeometry default vertex order: TL(0), TR(1), BL(2), BR(3)
      uv.setXY(0, uLeft, vTop);
      uv.setXY(1, uRight, vTop);
      uv.setXY(2, uLeft, vBottom);
      uv.setXY(3, uRight, vBottom);
      uv.needsUpdate = true;
      geom.userData.shared = true;
      geometries.set(`${side}:${type}`, geom);
    }
  }

  return { texture, material, geometries };
}

function buildPieceTemplate(side: "red" | "black", type: string, materials: SharedMaterials, markShared: boolean) {
  const b = new ModelBuilder(materials);
  const color = side === "red" ? 0xc24b4d : 0x345468;
  b.cylinder(0x332f32, [0, 0.055, 0], 0.33, 0.355, 0.11);
  b.cylinder(GOLD, [0, 0.11, 0], 0.334, 0.334, 0.035);
  b.cylinder(color, [0, 0.145, 0], 0.305, 0.325, 0.04);
  b.part("body", [0, 0, 0], (body) => {
    if (type === "horse") cavalry(body, color);
    else if (type === "elephant") elephant(body, color);
    else if (type === "rook") {
      wheels(body);
      body.box(color, [0, 0.345, 0], [0.51, 0.23, 0.48]);
      body.box(GOLD, [0, 0.47, 0], [0.54, 0.045, 0.51]);
      for (const x of [-0.2, 0, 0.2]) body.box(color, [x, 0.555, 0.19], [0.095, 0.13, 0.105]);
      face(body, 0.74, -0.04, 0.8);
      body.add(new THREE.SphereGeometry(0.17, 12, 9, 0, TAU, 0, Math.PI / 2), color, [0, 0.775, -0.04]);
      body.cylinder(GOLD, [0, 0.945, -0.04], 0, 0.065, 0.12);
    } else if (type === "cannon") {
      wheels(body);
      body.box(color, [0, 0.3, 0], [0.48, 0.17, 0.47]);
      body.part("barrel", [0, .495, .1], (barrel) => {
        barrel.cylinder(0x657785, [0, .495, .1], .15, .18, .56, [Math.PI / 2, 0, 0]);
        barrel.cylinder(GOLD, [0, .495, .375], .17, .17, .055, [Math.PI / 2, 0, 0]);
        barrel.cylinder(0x1c2430, [0, .495, .407], .108, .108, .012, [Math.PI / 2, 0, 0]);
      });
      face(body, 0.695, -0.185, 0.65);
      body.add(new THREE.SphereGeometry(0.14, 12, 9, 0, TAU, 0, Math.PI / 2), color, [0, 0.715, -0.185]);
      body.ball(GOLD, [0, 0.865, -0.185], [0.035, 0.06, 0.04]);
    } else {
      human(body, color, type);
    }
  });
  const root = b.finish(markShared);
  if (markShared) {
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).geometry.userData.shared = true;
      }
    });
  }
  return root;
}

function attachPartsIndex(root: THREE.Group) {
  const parts: Record<string, THREE.Group> = {};
  root.traverse((child) => {
    if (child instanceof THREE.Group && child.userData.restPosition) {
      parts[child.name] = child;
    }
  });
  root.userData.parts = parts;
}

/**
 * Per-scene / per-renderer asset pool sharing 2 vertex-colored materials,
 * 14 piece templates, and 1 single 14-in-1 badge atlas (total: 3 materials).
 * Must be disposed once on scene unmount so captured pieces never break live ones.
 */
export class PieceAssetPool {
  private materials = createMaterialPair(true);
  private templates = new Map<string, THREE.Group>();
  private badgeAtlas: ReturnType<typeof createBadgeAtlas> | null = null;

  acquire(piece: BoardPiece, withLabel = true): THREE.Group {
    const normalizedType = piece.type === "pawn" ? "soldier" : piece.type;
    const identity = `${piece.side}:${normalizedType}`;
    let template = this.templates.get(identity);
    if (!template) {
      template = buildPieceTemplate(piece.side, normalizedType, this.materials, true);
      this.templates.set(identity, template);
    }

    // Template carries no circular userData.parts, so clone(true) is safe and shares BufferGeometry
    const instance = template.clone(true);
    instance.name = `chess-${piece.id}`;
    instance.userData.pieceId = piece.id;
    instance.userData.identity = `${piece.side}:${piece.type}`;
    attachPartsIndex(instance);

    if (withLabel) {
      if (!this.badgeAtlas) this.badgeAtlas = createBadgeAtlas();
      const geom = this.badgeAtlas.geometries.get(identity) ?? this.badgeAtlas.geometries.get("red:soldier")!;
      const badgeMesh = new THREE.Mesh(geom, this.badgeAtlas.material);
      badgeMesh.name = "piece-badge";
      badgeMesh.position.set(0, 0.24, 0);
      badgeMesh.castShadow = false;
      badgeMesh.receiveShadow = false;
      instance.add(badgeMesh);
      instance.userData.badge = badgeMesh;
    }

    return instance;
  }

  getStats() {
    return {
      templates: this.templates.size,
      materials: this.badgeAtlas ? 3 : 2,
      textures: this.badgeAtlas ? 1 : 0,
    };
  }

  dispose() {
    for (const template of this.templates.values()) {
      template.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
    }
    this.templates.clear();
    this.materials.matte.dispose();
    this.materials.metal.dispose();
    if (this.badgeAtlas) {
      for (const geom of this.badgeAtlas.geometries.values()) geom.dispose();
      this.badgeAtlas.texture.dispose();
      this.badgeAtlas.material.dispose();
      this.badgeAtlas = null;
    }
  }
}

/**
 * Standalone builder kept for unit/rig tests (owns its own unshared resources so
 * `disposeObject(model)` remains 100% safe for isolated callers).
 */
export function createPieceModel(piece: BoardPiece, withLabel = true) {
  const materials = createMaterialPair(false);
  const root = buildPieceTemplate(piece.side, piece.type, materials, false);
  root.name = `chess-${piece.id}`;
  root.userData.pieceId = piece.id;
  root.userData.identity = `${piece.side}:${piece.type}`;
  attachPartsIndex(root);
  if (withLabel) {
    const atlas = createBadgeAtlas();
    const normalizedType = piece.type === "pawn" ? "soldier" : piece.type;
    const geom = atlas.geometries.get(`${piece.side}:${normalizedType}`)!.clone();
    delete geom.userData.shared;
    const mat = atlas.material;
    delete mat.userData.shared;
    delete atlas.texture.userData.shared;
    for (const g of atlas.geometries.values()) g.dispose();
    const badgeMesh = new THREE.Mesh(geom, mat);
    badgeMesh.name = "piece-badge";
    badgeMesh.position.set(0, 0.24, 0);
    root.add(badgeMesh);
    root.userData.badge = badgeMesh;
  }
  return root;
}

function boardTexture() {
  const canvas = document.createElement("canvas"); canvas.width = 1536; canvas.height = 1728;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Chessboard requires a canvas context.");
  const w = canvas.width, h = canvas.height;
  const px = (x: number) => (x + 4.65) / 9.3 * w;
  const pz = (z: number) => (z + 5.15) / 10.3 * h;
  const sand = ctx.createLinearGradient(0, 0, w, h);
  sand.addColorStop(0, "#bcb98d"); sand.addColorStop(.5, "#e5d8ac"); sand.addColorStop(1, "#bda880");
  ctx.fillStyle = sand; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 1700; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * w;
    const y = (Math.sin(i * 7.233) * 12543.123 % 1 + 1) % 1 * h;
    ctx.fillStyle = i % 2 ? "rgba(86,98,51,.09)" : "rgba(255,249,216,.16)";
    ctx.fillRect(x, y, 2 + i % 6, 2 + i % 5);
  }
  ctx.clearRect(0, pz(-.42), w, pz(.42) - pz(-.42));
  for (const z of [-4.5, 2.5]) {
    ctx.fillStyle = z < 0 ? "rgba(58,88,104,.1)" : "rgba(161,76,61,.1)";
    ctx.fillRect(px(-1), pz(z), px(1) - px(-1), pz(z + 2) - pz(z));
  }
  const line = (x1: number, z1: number, x2: number, z2: number) => {
    ctx.beginPath(); ctx.moveTo(px(x1), pz(z1)); ctx.lineTo(px(x2), pz(z2)); ctx.stroke();
  };
  ctx.strokeStyle = "rgba(245,234,193,.7)"; ctx.lineWidth = 8;
  for (let y = 0; y < 10; y++) line(-4, y - 4.5, 4, y - 4.5);
  for (let x = -4; x <= 4; x++) { line(x, -4.5, x, -.5); line(x, .5, x, 4.5); }
  ctx.strokeStyle = "#696348"; ctx.lineWidth = 4;
  for (let y = 0; y < 10; y++) line(-4, y - 4.5, 4, y - 4.5);
  for (let x = -4; x <= 4; x++) { line(x, -4.5, x, -.5); line(x, .5, x, 4.5); }
  for (const z of [-4.5, 2.5]) { line(-1, z, 1, z + 2); line(1, z, -1, z + 2); }
  for (let y = 0; y < 10; y++) for (let x = -4; x <= 4; x++) {
    ctx.fillStyle = "#817149"; ctx.beginPath(); ctx.arc(px(x), pz(y - 4.5), 4, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = "#655f42"; ctx.font = '600 27px "PingFang TC",sans-serif'; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let x = 0; x < 9; x++) { ctx.fillText(String(x + 1), px(x - 4), pz(-4.92)); ctx.fillText(["九", "八", "七", "六", "五", "四", "三", "二", "一"][x], px(x - 4), pz(4.92)); }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; return texture;
}

function bannerTexture(label: string, color: string) {
  const canvas = document.createElement("canvas"); canvas.width = 256; canvas.height = 320;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = "#e4c47e"; ctx.lineWidth = 12; ctx.strokeRect(12, 12, 232, 296);
  ctx.fillStyle = "#f5dfa5"; ctx.font = '800 160px "PingFang TC",serif'; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(label, 128, 160);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return texture;
}

/** A miniature fortified river battlefield; scenery lives outside the legal 9×10 grid. */
export function createBoardScene(shadowSize = 2048) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x202c29);
  scene.fog = new THREE.Fog(0x202c29, 32, 66);
  scene.add(new THREE.HemisphereLight(0xfff0c9, 0x617266, 2.1));
  const sun = new THREE.DirectionalLight(0xffd6a0, 3.4); sun.position.set(-8, 15, 4); sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize); Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 11, bottom: -11, near: .5, far: 40 });
  sun.shadow.bias = -.0003; sun.shadow.normalBias = .035; scene.add(sun);
  const fill = new THREE.DirectionalLight(0xb4d4dc, .9); fill.position.set(8, 6, -7); scene.add(fill);
  const envMats = createMaterialPair(false);
  const b = new ModelBuilder(envMats);
  b.box(0x344137, [0, -.66, 0], [13.5, .55, 15.1]);
  b.box(0x727b50, [0, -.28, 0], [13.3, .4, 14.9]);
  for (const sign of [-1, 1]) b.box(0xa2966b, [0, -.09, sign * 2.79], [9.45, .24, 4.77]);
  for (const sign of [-1, 1]) for (let i = 0; i < 18; i++) b.box(i % 2 ? 0x9c9c78 : 0xb0ab84, [-4.5 + i * .53, -.03, sign * .46], [.51, .13, .17]);
  const terrain = b.finish(); terrain.name = "battlefield-terrain"; scene.add(terrain);
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(9.3, 10.3), new THREE.MeshStandardMaterial({ map: boardTexture(), transparent: true, alphaTest: .3, roughness: .95 }));
  surface.rotation.x = -Math.PI / 2; surface.position.y = .035; surface.receiveShadow = true; surface.name = "board-grid"; scene.add(surface);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(13.3, .83), new THREE.MeshStandardMaterial({ color: 0x398f94, roughness: .26, metalness: .28 }));
  water.rotation.x = -Math.PI / 2; water.position.y = -.035; water.name = "chu-river"; scene.add(water);
  for (const [label, x] of [["楚 河", -2.2], ["漢 界", 2.2]] as const) {
    const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext("2d")!; ctx.fillStyle = "#d8ece0"; ctx.font = '700 85px "Songti TC",serif'; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(label, 256, 64);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const text = new THREE.Mesh(new THREE.PlaneGeometry(1.9, .45), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
    text.rotation.x = -Math.PI / 2; text.position.set(x, -.017, 0); scene.add(text);
  }
  const scenery = new ModelBuilder(envMats);
  for (let i = 0; i < 30; i++) { const x = -6.2 + i * .42, z = Math.sin(i * 5.3) * .24; scenery.curve(i % 3 ? 0x6cbbbc : 0xa6d6cb, [[x, -.025, z], [x + .15, -.025, z + .035], [x + .28, -.025, z]], .008); }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 9; i++) scenery.box(0x9a7450, [sign * 5.4, .04, -.62 + i * .155], [.85, .12, .14]);
    for (const x of [sign * 5.01, sign * 5.8]) { scenery.box(0x68563b, [x, .28, 0], [.045, .045, 1.6]); for (const z of [-.7, 0, .7]) scenery.cylinder(0x65523a, [x, .17, z], .035, .045, .4); }
  }
  const roof = (x: number, y: number, z: number, color: number, size: number) => {
    scenery.add(new THREE.CylinderGeometry(.15, size, .43, 4), color, [x, y, z], [1, 1, .8], [0, Math.PI / 4, 0]);
    scenery.box(0xc3a568, [x, y + .23, z], [size * 1.25, .055, .07]);
  };
  const tower = (x: number, z: number, color: number) => {
    scenery.box(0x878975, [x, .48, z], [.85, 1.05, .85]);
    scenery.box(0xb1af91, [x, 1.04, z], [1.05, .12, 1.05]);
    for (const dx of [-.3, .3]) for (const dz of [-.3, .3]) scenery.box(0x614b36, [x + dx, 1.3, z + dz], [.06, .55, .06]);
    roof(x, 1.69, z, color, .88);
    scenery.box(0x2f4037, [x, .64, z + .43], [.21, .27, .018]);
  };
  const chuBannerMat = new THREE.MeshStandardMaterial({ map: bannerTexture("楚", "#9c413c"), side: THREE.DoubleSide, roughness: .85 });
  const hanBannerMat = new THREE.MeshStandardMaterial({ map: bannerTexture("漢", "#315c69"), side: THREE.DoubleSide, roughness: .85 });
  const cloth = new THREE.PlaneGeometry(.58, .78, 6, 8);
  const cpos = cloth.getAttribute("position");
  for (let i = 0; i < cpos.count; i++) cpos.setZ(i, Math.sin(cpos.getX(i) * 9 + cpos.getY(i) * 3) * .07);
  cloth.computeVertexNormals();

  for (const side of [-1, 1]) {
    const color = side > 0 ? 0x985348 : 0x3d6570;
    const z = side * 6.2;
    for (const x of [-4.9, 4.9]) tower(x, z, color);
    for (const x of [-3.1, 3.1]) {
      scenery.box(0x858872, [x, .22, z], [2.8, .56, .32]);
      for (let i = 0; i < 7; i++) scenery.box(0xaaab89, [x - 1.25 + i * .42, .59, z], [.25, .22, .4]);
    }
    for (const x of [-.79, .79]) scenery.box(0x9a9980, [x, .38, z], [.35, .86, .48]);
    scenery.box(0x78795f, [0, .82, z], [1.95, .2, .52]); roof(0, 1.17, z, color, 1.23);
    for (const x of [-2.1, 2.1]) {
      scenery.cylinder(0x725c3d, [x, 1.2, z], .033, .045, 2.6);
      scenery.ball(0xe0bb75, [x, 2.54, z], [.07, .07, .07]);
      const flag = new THREE.Mesh(cloth, side > 0 ? chuBannerMat : hanBannerMat);
      flag.position.set(x + .28, 2.06, z); flag.castShadow = true; scene.add(flag);
    }
    for (const x of [-5.65, 5.65]) {
      for (const zz of [side * 2.2, side * 4.2]) {
        scenery.add(new THREE.ConeGeometry(.63, .65, 4), side > 0 ? 0xc39d72 : 0x819e94, [x, .32, zz], [1, 1, .9], [0, Math.PI / 4, 0]);
        scenery.box(0x463d2e, [x, .09, zz + .39], [.18, .28, .016]);
        scenery.box(0x826543, [x - .4, .05, zz - .6], [.24, .27, .24]);
        scenery.box(0xa58859, [x - .4, .195, zz - .6], [.26, .03, .26]);
      }
    }
  }
  for (let i = 0; i < 28; i++) {
    const side = i % 2 ? 1 : -1, x = side * (5.55 + (i % 4) * .26), z = -6.85 + (i * 2.37 % 13.7);
    if (Math.abs(z) < 1.1 || Math.abs(z) > 5.6) continue;
    scenery.add(new THREE.DodecahedronGeometry(.21 + (i % 3) * .05), i % 2 ? 0x6a796b : 0x8b8b76, [x, -.01, z], [1, .7, 1], [i, .4 * i, 0]);
    if (i % 3 === 0) {
      scenery.cylinder(0x685640, [x, .18, z], .06, .09, .5);
      for (let k = 0; k < 3; k++) scenery.add(new THREE.ConeGeometry(.4 - k * .08, .62, 7), k % 2 ? 0x52684a : 0x3d5946, [x, .51 + k * .29, z]);
    }
  }
  for (const x of [-5.9, -3.5, 3.5, 5.9]) for (const z of [-7, 7]) {
    scenery.cylinder(0x5c5034, [x, .25, z], .06, .07, .6);
    scenery.add(new THREE.ConeGeometry(.23, .8, 7), 0x45604a, [x, .86, z]);
    scenery.add(new THREE.ConeGeometry(.19, .64, 7), 0x607446, [x, 1.14, z]);
  }
  const props = scenery.finish(); props.name = "fortified-camps"; scene.add(props);
  // Release unused metallic material if scenery/terrain contained no metallic parts
  let metalUsed = false;
  scene.traverse((child) => {
    if ((child as THREE.Mesh).isMesh && (child as THREE.Mesh).material === envMats.metal) metalUsed = true;
  });
  if (!metalUsed) envMats.metal.dispose();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(55, 48), new THREE.MeshStandardMaterial({ color: 0x202c29, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -.98; ground.receiveShadow = true; scene.add(ground);
  return scene;
}

export function disposeObject(object: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && !mesh.geometry.userData?.shared) geometries.add(mesh.geometry);
    const renderable = child as THREE.Mesh | THREE.Sprite;
    if (renderable.material) {
      for (const material of Array.isArray(renderable.material) ? renderable.material : [renderable.material]) {
        if (material.userData?.shared) continue;
        materials.add(material);
        const map = (material as THREE.MeshStandardMaterial).map;
        if (map && !map.userData?.shared) textures.add(map);
      }
    }
  });
  geometries.forEach((g) => g.dispose());
  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
}
