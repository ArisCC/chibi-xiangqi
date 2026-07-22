"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

type MotionMode = "待機" | "走路" | "攻擊";

type CharacterRig = {
  character: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  cape: THREE.Group;
  leftShoulder: THREE.Group;
  rightShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  rightHip: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftEye: THREE.Group;
  rightEye: THREE.Group;
  sword: THREE.Group;
};

const COLORS = {
  skin: 0xffc28f,
  skinLight: 0xffd8ad,
  hair: 0x24315f,
  hairLight: 0x3b4b88,
  red: 0xed4e62,
  redDark: 0xb9254c,
  redLight: 0xff7180,
  gold: 0xffc94f,
  goldLight: 0xffe287,
  cream: 0xfff7d0,
  navy: 0x23315e,
  teal: 0x46c7c2,
  blush: 0xff8e9b,
  cape: 0xd92e50,
  floor: 0xffe4b8,
};

function material(color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.58,
    metalness: 0.04,
    ...options,
  });
}

function capsule(
  radius: number,
  length: number,
  mat: THREE.Material,
  scale?: [number, number, number],
) {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 8, 20), mat);
  if (scale) mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function sphere(
  radius: number,
  mat: THREE.Material,
  scale?: [number, number, number],
) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 18), mat);
  if (scale) mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function box(size: [number, number, number], mat: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function addChild(parent: THREE.Object3D, child: THREE.Object3D, position: [number, number, number]) {
  child.position.set(...position);
  parent.add(child);
  return child;
}

function createSmile(mat: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.04, 0),
    new THREE.Vector3(-0.1, -0.06, 0.025),
    new THREE.Vector3(0, -0.08, 0.035),
    new THREE.Vector3(0.1, -0.06, 0.025),
    new THREE.Vector3(0.22, 0.04, 0),
  ]);
  const smile = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.035, 8, false), mat);
  smile.castShadow = true;
  return smile;
}

function createCape() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.82, 0.25);
  shape.quadraticCurveTo(-0.92, -0.65, -0.66, -1.72);
  shape.quadraticCurveTo(0, -2.08, 0.66, -1.72);
  shape.quadraticCurveTo(0.92, -0.65, 0.82, 0.25);
  shape.lineTo(0.5, 0.42);
  shape.quadraticCurveTo(0, 0.58, -0.5, 0.42);
  shape.closePath();

  const cape = new THREE.Group();
  const capeMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.045,
      bevelThickness: 0.035,
      curveSegments: 8,
    }),
    material(COLORS.cape, { roughness: 0.7 }),
  );
  capeMesh.position.z = -0.52;
  capeMesh.castShadow = true;
  capeMesh.receiveShadow = true;
  cape.add(capeMesh);

  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(0.72, 0.035, 8, 32, Math.PI * 0.9),
    material(COLORS.goldLight),
  );
  trim.rotation.x = Math.PI / 2;
  trim.rotation.z = Math.PI * 0.05;
  trim.position.set(0, -1.55, -0.455);
  trim.scale.set(1, 0.55, 1);
  cape.add(trim);
  return cape;
}

function buildCharacter(): CharacterRig {
  const skin = material(COLORS.skin);
  const skinLight = material(COLORS.skinLight);
  const hair = material(COLORS.hair, { roughness: 0.42 });
  const hairLight = material(COLORS.hairLight, { roughness: 0.42 });
  const red = material(COLORS.red);
  const redDark = material(COLORS.redDark);
  const redLight = material(COLORS.redLight);
  const gold = material(COLORS.gold, { metalness: 0.18, roughness: 0.38 });
  const goldLight = material(COLORS.goldLight, { metalness: 0.14, roughness: 0.4 });
  const cream = material(COLORS.cream, { roughness: 0.45 });
  const navy = material(COLORS.navy, { roughness: 0.32 });
  const teal = material(COLORS.teal, { metalness: 0.12, roughness: 0.32 });
  const blush = material(COLORS.blush, { roughness: 0.72 });

  const character = new THREE.Group();
  character.name = "紅方小主公";
  character.position.y = 0.04;

  const cape = createCape();
  cape.position.y = 3.28;
  character.add(cape);

  const body = new THREE.Group();
  body.position.y = 2.28;
  character.add(body);

  const torso = capsule(0.74, 1.05, red, [1.18, 1, 0.78]);
  body.add(torso);
  addChild(body, sphere(0.46, redLight, [1.35, 0.38, 0.7]), [0, 0.2, 0.2]);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.12, 10, 28), gold);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.57, 0.02);
  collar.castShadow = true;
  body.add(collar);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.83, 0.78, 0.16, 28), gold);
  belt.position.y = -0.52;
  belt.castShadow = true;
  body.add(belt);
  const beltGem = sphere(0.15, teal, [1, 1, 0.35]);
  beltGem.position.set(0, -0.52, 0.72);
  body.add(beltGem);

  const bib = box([0.5, 0.56, 0.13], goldLight);
  bib.position.set(0, 0.03, 0.68);
  bib.rotation.z = Math.PI / 36;
  body.add(bib);
  addChild(body, sphere(0.11, teal), [0, 0.03, 0.78]);

  const pelvis = new THREE.Group();
  pelvis.position.y = 1.55;
  character.add(pelvis);
  addChild(pelvis, capsule(0.6, 0.32, redDark, [1.18, 0.72, 0.82]), [0, 0, 0]);

  const leftShoulder = new THREE.Group();
  const rightShoulder = new THREE.Group();
  leftShoulder.position.set(-0.9, 2.77, 0);
  rightShoulder.position.set(0.9, 2.77, 0);
  character.add(leftShoulder, rightShoulder);

  for (const [shoulder, side] of [
    [leftShoulder, -1],
    [rightShoulder, 1],
  ] as const) {
    const pad = sphere(0.37, goldLight, [1.2, 0.65, 1.15]);
    pad.position.y = 0.02;
    shoulder.add(pad);
    const upper = capsule(0.24, 0.43, red, [1, 1, 1]);
    upper.position.set(0, -0.4, 0);
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.82, 0);
    shoulder.add(elbow);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.055, 8, 20), gold);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = 0.02;
    elbow.add(cuff);
    const forearm = capsule(0.22, 0.38, redDark);
    forearm.position.y = -0.29;
    elbow.add(forearm);
    const hand = new THREE.Group();
    hand.position.set(0, -0.61, 0);
    elbow.add(hand);
    const handMesh = sphere(0.25, skinLight, [0.94, 1.08, 0.9]);
    hand.add(handMesh);
    // A tiny thumb makes the mitten-like hand read as a jointed character rather than a blob.
    const thumb = sphere(0.12, skin, [0.9, 1, 0.8]);
    thumb.position.set(side * 0.18, -0.02, 0.2);
    thumb.rotation.z = side * 0.45;
    hand.add(thumb);
    if (side === 1) {
      const sword = new THREE.Group();
      sword.name = "玩具短劍";
      sword.position.set(0.05, -0.08, 0.19);
      sword.rotation.z = -0.3;
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.34, 12), navy);
      grip.position.y = -0.18;
      grip.castShadow = true;
      sword.add(grip);
      const pommel = sphere(0.1, goldLight, [1, 1, 0.85]);
      pommel.position.y = -0.38;
      sword.add(pommel);
      const guard = box([0.46, 0.09, 0.1], gold);
      guard.position.y = 0.02;
      sword.add(guard);
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.78, 4), teal);
      blade.position.y = 0.43;
      blade.rotation.y = Math.PI / 4;
      blade.castShadow = true;
      sword.add(blade);
      const bladeHighlight = box([0.045, 0.52, 0.03], goldLight);
      bladeHighlight.position.set(-0.04, 0.43, 0.14);
      bladeHighlight.rotation.z = -Math.PI / 4;
      sword.add(bladeHighlight);
      hand.add(sword);
    }
  }

  const leftElbow = leftShoulder.children.find((child) => child instanceof THREE.Group) as THREE.Group;
  const rightElbow = rightShoulder.children.find((child) => child instanceof THREE.Group) as THREE.Group;
  const rightHand = rightElbow.children.find((child) => child instanceof THREE.Group) as THREE.Group;
  const sword = rightHand.children.find((child) => child.name === "玩具短劍") as THREE.Group;

  const leftHip = new THREE.Group();
  const rightHip = new THREE.Group();
  leftHip.position.set(-0.42, 1.24, 0);
  rightHip.position.set(0.42, 1.24, 0);
  character.add(leftHip, rightHip);
  const leftKnee = new THREE.Group();
  const rightKnee = new THREE.Group();
  leftKnee.position.set(0, -0.78, 0);
  rightKnee.position.set(0, -0.78, 0);
  leftHip.add(leftKnee);
  rightHip.add(rightKnee);

  for (const [hip, knee, side] of [
    [leftHip, leftKnee, -1],
    [rightHip, rightKnee, 1],
  ] as const) {
    const thigh = capsule(0.28, 0.47, redDark, [0.95, 1, 0.9]);
    thigh.position.y = -0.38;
    hip.add(thigh);
    const kneePad = sphere(0.25, goldLight, [0.95, 0.72, 0.84]);
    kneePad.position.set(0, -0.04, 0.06);
    knee.add(kneePad);
    const shin = capsule(0.24, 0.42, red, [0.9, 1, 0.92]);
    shin.position.y = -0.34;
    knee.add(shin);
    const boot = sphere(0.34, navy, [1.04, 0.62, 1.42]);
    boot.position.set(side * 0.07, -0.73, 0.17);
    knee.add(boot);
    const bootStripe = box([0.42, 0.1, 0.08], gold);
    bootStripe.position.set(0, -0.56, 0.43);
    bootStripe.rotation.z = side * 0.1;
    knee.add(bootStripe);
  }

  const head = new THREE.Group();
  head.position.y = 4.17;
  character.add(head);
  const neck = capsule(0.3, 0.22, skin, [1, 0.82, 0.85]);
  neck.position.y = -0.84;
  head.add(neck);
  const face = sphere(0.84, skinLight, [1, 1.04, 0.9]);
  head.add(face);

  const hairCap = sphere(0.87, hair, [1.04, 0.63, 0.96]);
  hairCap.position.set(0, 0.49, -0.04);
  head.add(hairCap);
  const leftLock = sphere(0.32, hairLight, [0.9, 1.45, 0.86]);
  leftLock.position.set(-0.76, 0.02, -0.08);
  head.add(leftLock);
  const rightLock = sphere(0.32, hairLight, [0.9, 1.45, 0.86]);
  rightLock.position.set(0.76, 0.02, -0.08);
  head.add(rightLock);
  for (const x of [-0.42, 0, 0.42]) {
    const fringe = sphere(0.25, hair, [1.08, 0.75, 0.5]);
    fringe.position.set(x, 0.3 + Math.abs(x) * 0.1, 0.68);
    fringe.rotation.z = -x * 0.4;
    head.add(fringe);
  }

  const crownBase = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.43, 0.14, 20), gold);
  crownBase.position.set(0, 0.98, 0);
  crownBase.castShadow = true;
  head.add(crownBase);
  for (const x of [-0.26, 0, 0.26]) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 4), goldLight);
    spike.position.set(x, 1.22 + (x === 0 ? 0.08 : 0), 0);
    spike.rotation.y = Math.PI / 4;
    spike.castShadow = true;
    head.add(spike);
  }
  const crownJewel = sphere(0.1, teal, [1, 1, 0.65]);
  crownJewel.position.set(0, 1.02, 0.38);
  head.add(crownJewel);

  const leftEye = new THREE.Group();
  const rightEye = new THREE.Group();
  leftEye.position.set(-0.33, 0.08, 0.76);
  rightEye.position.set(0.33, 0.08, 0.76);
  head.add(leftEye, rightEye);
  for (const eye of [leftEye, rightEye]) {
    const white = sphere(0.28, cream, [0.84, 1.15, 0.55]);
    eye.add(white);
    const iris = sphere(0.15, teal, [0.92, 1.08, 0.48]);
    iris.position.set(0, -0.01, 0.14);
    eye.add(iris);
    const pupil = sphere(0.075, navy, [0.88, 1.05, 0.34]);
    pupil.position.set(0.01, -0.015, 0.22);
    eye.add(pupil);
    const highlight = sphere(0.035, cream, [1, 1, 0.48]);
    highlight.position.set(-0.05, 0.08, 0.27);
    eye.add(highlight);
  }

  const browMat = material(COLORS.hairLight);
  for (const [x, rotation] of [
    [-0.34, -0.16],
    [0.34, 0.16],
  ] as const) {
    const brow = capsule(0.055, 0.25, browMat, [1.7, 0.7, 0.8]);
    brow.position.set(x, 0.41, 0.78);
    brow.rotation.z = rotation;
    head.add(brow);
  }

  const leftBlush = sphere(0.13, blush, [1.35, 0.58, 0.35]);
  leftBlush.position.set(-0.54, -0.2, 0.79);
  head.add(leftBlush);
  const rightBlush = sphere(0.13, blush, [1.35, 0.58, 0.35]);
  rightBlush.position.set(0.54, -0.2, 0.79);
  head.add(rightBlush);
  const smile = createSmile(navy);
  smile.position.set(0, -0.29, 0.81);
  head.add(smile);
  const tooth = sphere(0.075, cream, [1.4, 0.65, 0.35]);
  tooth.position.set(0, -0.28, 0.88);
  head.add(tooth);

  return {
    character,
    body,
    head,
    cape,
    leftShoulder,
    rightShoulder,
    leftElbow,
    rightElbow,
    leftHip,
    rightHip,
    leftKnee,
    rightKnee,
    leftEye,
    rightEye,
    sword,
  };
}

function disposeScene(scene: THREE.Scene) {
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((mat) => mat.dispose());
  });
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function smoothStep(value: number) {
  return value * value * (3 - 2 * value);
}

export function ChibiCommander() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef<MotionMode>("待機");
  const zoomRef = useRef(7.8);
  const [mode, setMode] = useState<MotionMode>("待機");
  const [rendererError, setRendererError] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      queueMicrotask(() => setRendererError(true));
      return;
    }

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xfff4df);
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 2.85, zoomRef.current);
    camera.lookAt(0, 2.85, 0);

    const hemi = new THREE.HemisphereLight(0xfff8e9, 0xd58b83, 2.2);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff4d7, 4.2);
    key.position.set(-4, 8, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1536, 1536);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 22;
    key.shadow.camera.left = -6;
    key.shadow.camera.right = 6;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -4;
    scene.add(key);
    const fill = new THREE.PointLight(0x91dfe1, 2.1, 14, 2);
    fill.position.set(4, 4, 3);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xff92a5, 1.3);
    rim.position.set(0, 4, -5);
    scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      material(COLORS.floor, { roughness: 0.88, metalness: 0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    floor.receiveShadow = true;
    scene.add(floor);

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.25, 48),
      new THREE.MeshBasicMaterial({ color: 0x9f5262, transparent: true, opacity: 0.13, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.58, 0.82, 1);
    shadow.position.y = 0.006;
    scene.add(shadow);

    const rig = buildCharacter();
    scene.add(rig.character);

    let width = 1;
    let height = 1;
    const resize = () => {
      const rect = stage.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);

    let dragging = false;
    let lastX = 0;
    const pointerDown = (event: PointerEvent) => {
      dragging = true;
      lastX = event.clientX;
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add("is-dragging");
    };
    const pointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      const delta = event.clientX - lastX;
      lastX = event.clientX;
      rig.character.rotation.y = clamp(rig.character.rotation.y + delta * 0.012, -1.55, 1.55);
    };
    const pointerUp = (event: PointerEvent) => {
      dragging = false;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      canvas.classList.remove("is-dragging");
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomRef.current = clamp(zoomRef.current + event.deltaY * 0.005, 5.8, 10.5);
    };
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerUp);
    canvas.addEventListener("wheel", wheel, { passive: false });

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const clock = new THREE.Clock();
    let frameId = 0;
    const animate = () => {
      const elapsed = clock.getElapsedTime();
      const activeMode = modeRef.current;
      const t = reducedMotion ? 0 : elapsed;
      const breath = Math.sin(t * 2.05) * 0.045;
      const blinkPhase = t % 4.9;
      const blink = blinkPhase < 0.17 ? Math.sin((blinkPhase / 0.17) * Math.PI) : 0;
      rig.leftEye.scale.y = 1 - blink * 0.88;
      rig.rightEye.scale.y = 1 - blink * 0.88;

      rig.character.rotation.y = THREE.MathUtils.lerp(rig.character.rotation.y, clamp(rig.character.rotation.y, -1.55, 1.55), 0.12);
      camera.position.z = THREE.MathUtils.lerp(camera.position.z, zoomRef.current, 0.12);
      camera.lookAt(0, 2.85, 0);

      rig.body.position.y = 2.28;
      rig.body.position.z = 0;
      rig.body.rotation.set(0, 0, 0);
      rig.head.position.y = 4.17;
      rig.head.position.z = 0;
      rig.cape.position.y = 3.28;
      rig.leftShoulder.rotation.set(0, 0, 0.08);
      rig.rightShoulder.rotation.set(0, 0, -0.08);
      rig.leftElbow.rotation.set(0, 0, 0.12);
      rig.rightElbow.rotation.set(0, 0, -0.12);
      rig.leftHip.rotation.set(0, 0, 0);
      rig.rightHip.rotation.set(0, 0, 0);
      rig.leftKnee.rotation.set(0, 0, 0);
      rig.rightKnee.rotation.set(0, 0, 0);
      rig.sword.rotation.set(0, 0, -0.3);
      rig.cape.rotation.set(0, 0, 0);

      if (activeMode === "待機") {
        rig.body.position.y += breath;
        rig.head.position.y += breath * 0.72;
        rig.cape.position.y += breath * 0.52;
        rig.body.rotation.z = Math.sin(t * 0.85) * 0.025;
        rig.head.rotation.z = Math.sin(t * 0.85 + 0.8) * 0.018;
        const wavePhase = t % 6.4;
        const wave = wavePhase > 3.35 && wavePhase < 4.75 ? Math.sin(((wavePhase - 3.35) / 1.4) * Math.PI) : 0;
        rig.rightShoulder.rotation.z = -0.1 - wave * 0.38;
        rig.rightElbow.rotation.z = -0.25 + wave * 0.55;
        rig.cape.rotation.z = Math.sin(t * 0.72) * 0.018;
      } else if (activeMode === "走路") {
        const gait = Math.sin(t * 6.2);
        rig.body.position.y += Math.abs(gait) * 0.11;
        rig.head.position.y += Math.abs(gait) * 0.085;
        rig.cape.position.y += Math.abs(gait) * 0.06;
        rig.body.rotation.z = gait * 0.035;
        rig.head.rotation.z = -gait * 0.028;
        rig.leftHip.rotation.x = gait * 0.58;
        rig.rightHip.rotation.x = -gait * 0.58;
        rig.leftKnee.rotation.x = Math.max(0, -gait) * 0.4;
        rig.rightKnee.rotation.x = Math.max(0, gait) * 0.4;
        rig.leftShoulder.rotation.z = 0.14 - gait * 0.28;
        rig.rightShoulder.rotation.z = -0.14 + gait * 0.28;
        rig.leftElbow.rotation.z = 0.14 - gait * 0.18;
        rig.rightElbow.rotation.z = -0.14 + gait * 0.18;
        rig.cape.rotation.z = -gait * 0.035;
      } else {
        const phase = t % 3.05;
        rig.head.rotation.z = Math.sin(t * 1.3) * 0.018;
        if (phase < 0.7) {
          const p = smoothStep(phase / 0.7);
          rig.body.position.y += breath * 0.35;
          rig.head.position.y += breath * 0.25;
          rig.cape.position.y += breath * 0.18;
          rig.body.position.z = -0.12 * p;
          rig.body.rotation.z = -0.04 * p;
          rig.rightShoulder.rotation.z = -0.1 - 0.74 * p;
          rig.rightElbow.rotation.z = -0.15 - 0.82 * p;
          rig.leftShoulder.rotation.z = 0.1 + 0.16 * p;
          rig.rightHip.rotation.x = -0.15 * p;
          rig.leftHip.rotation.x = 0.18 * p;
          rig.sword.rotation.z = -0.3 - 0.78 * p;
        } else if (phase < 1.22) {
          const p = smoothStep((phase - 0.7) / 0.52);
          rig.body.position.y += 0.04 * p;
          rig.head.position.y += 0.03 * p;
          rig.cape.position.y += 0.02 * p;
          rig.body.position.z = -0.12 + 0.26 * p;
          rig.body.rotation.z = -0.04 + 0.15 * p;
          rig.rightShoulder.rotation.z = -0.84 + 1.55 * p;
          rig.rightElbow.rotation.z = -0.97 + 1.3 * p;
          rig.leftShoulder.rotation.z = 0.26 - 0.28 * p;
          rig.rightHip.rotation.x = -0.15 + 0.48 * p;
          rig.leftHip.rotation.x = 0.18 - 0.12 * p;
          rig.rightKnee.rotation.x = 0.35 * p;
          rig.sword.rotation.z = -1.08 + 1.72 * p;
        } else {
          const p = smoothStep((phase - 1.22) / 1.83);
          rig.body.position.y += 0.04 * (1 - p);
          rig.head.position.y += 0.03 * (1 - p);
          rig.cape.position.y += 0.02 * (1 - p);
          rig.body.position.z = 0.14 * (1 - p);
          rig.body.rotation.z = 0.11 * (1 - p);
          rig.rightShoulder.rotation.z = 0.71 * (1 - p) - 0.1 * p;
          rig.rightElbow.rotation.z = 0.33 * (1 - p) - 0.12 * p;
          rig.leftShoulder.rotation.z = -0.02 * (1 - p) + 0.08 * p;
          rig.rightHip.rotation.x = 0.33 * (1 - p);
          rig.leftHip.rotation.x = 0.06 * (1 - p);
          rig.rightKnee.rotation.x = 0.35 * (1 - p);
          rig.sword.rotation.z = 0.64 * (1 - p) - 0.3 * p;
          rig.cape.rotation.z = Math.sin(p * Math.PI) * -0.04;
        }
      }

      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerUp);
      canvas.removeEventListener("wheel", wheel);
      disposeScene(scene);
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, []);

  const zoomIn = () => {
    zoomRef.current = clamp(zoomRef.current - 0.65, 5.8, 10.5);
  };
  const zoomOut = () => {
    zoomRef.current = clamp(zoomRef.current + 0.65, 5.8, 10.5);
  };

  return (
    <section className="commander-app" aria-label="紅方小主公角色品質驗證">
      <div className="commander-topbar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">楚</span>
          <div>
            <p className="eyebrow">中國象棋 · 角色實驗室</p>
            <h1>紅方小主公</h1>
          </div>
        </div>
        <div className="topbar-status"><span className="status-dot" /> 3D 角色品質驗證中</div>
      </div>

      <div className="commander-layout">
        <div className="commander-stage-card">
          <div className="stage-heading">
            <span className="stage-kicker">01 / 可互動模型</span>
            <span className="stage-chip">原生 Three.js</span>
          </div>
          <div ref={stageRef} className="commander-canvas-wrap">
            <canvas ref={canvasRef} className="commander-canvas" aria-label="可旋轉的紅方小主公 3D 模型" />
            {rendererError && <div className="renderer-error">目前裝置未啟用 3D，請改用支援 WebGL 的瀏覽器。</div>}
            <div className="drag-hint" aria-hidden="true"><span className="drag-icon">↔</span> 拖曳旋轉 · 滾輪縮放</div>
          </div>
          <div className="stage-footer">
            <span><i className="legend-dot legend-red" /> 糖果色盔甲</span>
            <span><i className="legend-dot legend-teal" /> 關節式動畫</span>
            <span><i className="legend-dot legend-gold" /> 柔和陰影</span>
          </div>
        </div>

        <aside className="commander-panel">
          <div className="quality-badge"><span>✦</span> 角色品質驗證 <strong>PASS</strong></div>
          <p className="panel-kicker">紅方 · 小主公</p>
          <h2>會呼吸、會走路，<br />也會揮劍的夥伴。</h2>
          <p className="panel-copy">先把角色做對，再讓他走進棋盤。這是一名真正由多個 3D 關節組成的 Q 版主公。</p>

          <div className="motion-block">
            <div className="motion-label"><span>動作測試</span><span className="motion-current">目前：{mode}</span></div>
            <div className="motion-buttons" role="group" aria-label="選擇角色動作">
              {(["待機", "走路", "攻擊"] as MotionMode[]).map((motion) => (
                <button
                  key={motion}
                  type="button"
                  className={mode === motion ? "motion-button is-active" : "motion-button"}
                  aria-pressed={mode === motion}
                  onClick={() => setMode(motion)}
                >
                  <span className={`motion-glyph glyph-${motion}`} aria-hidden="true" />
                  {motion}
                </button>
              ))}
            </div>
          </div>

          <div className="zoom-controls" aria-label="模型縮放控制">
            <span>視角</span>
            <div>
              <button type="button" onClick={zoomOut} aria-label="縮小角色">−</button>
              <span aria-hidden="true">滾輪</span>
              <button type="button" onClick={zoomIn} aria-label="放大角色">＋</button>
            </div>
          </div>

          <div className="feature-list">
            <div><span className="feature-icon">◉</span><span><strong>2.5 頭身比例</strong><small>完整頭、身體、手腳與靴子</small></span></div>
            <div><span className="feature-icon">⌁</span><span><strong>可旋轉模型</strong><small>滑鼠或觸控拖曳查看立體細節</small></span></div>
            <div><span className="feature-icon">♢</span><span><strong>玩具感短劍</strong><small>攻擊動作包含蓄力、揮擊與回復</small></span></div>
          </div>

          <p className="panel-note">這裡只驗證角色品質與動作手感，棋局規則與連線功能將在下一階段接上。</p>
        </aside>
      </div>
    </section>
  );
}
