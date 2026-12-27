"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const FACE_VALUES = [3, 4, 1, 6, 2, 5] as const;
const FACE_NORMALS: Record<number, THREE.Vector3> = {
  1: new THREE.Vector3(0, 1, 0),
  2: new THREE.Vector3(0, 0, 1),
  3: new THREE.Vector3(1, 0, 0),
  4: new THREE.Vector3(-1, 0, 0),
  5: new THREE.Vector3(0, 0, -1),
  6: new THREE.Vector3(0, -1, 0),
};

const PIPS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function faceTexture(value: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is required for dice textures.");
  context.fillStyle = "#fff3d9";
  context.fillRect(0, 0, 256, 256);
  const gradient = context.createRadialGradient(98, 82, 15, 128, 128, 180);
  gradient.addColorStop(0, "rgba(255,255,255,.72)");
  gradient.addColorStop(1, "rgba(191,133,73,.16)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  for (const [x, y] of PIPS[value]) {
    const px = 128 + x * 66;
    const py = 128 + y * 66;
    const pip = context.createRadialGradient(px - 5, py - 6, 2, px, py, 18);
    pip.addColorStop(0, "#704134");
    pip.addColorStop(1, "#2f1b1a");
    context.fillStyle = pip;
    context.beginPath();
    context.arc(px, py, 17, 0, Math.PI * 2);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function landingQuaternion(value: number) {
  const normal = FACE_NORMALS[value] ?? FACE_NORMALS[1];
  const align = new THREE.Quaternion().setFromUnitVectors(normal, new THREE.Vector3(0, 1, 0));
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 5);
  return turn.multiply(align);
}

export function ThreeDice({ value, rolling }: { value: number | null; rolling: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  const rollingRef = useRef(rolling);
  const wakeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    valueRef.current = value;
    rollingRef.current = rolling;
    wakeRef.current?.();
  }, [value, rolling]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
    camera.position.set(4.1, 5.1, 5.4);
    camera.lookAt(0, 0, 0);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(renderer.domElement);

    const textures = FACE_VALUES.map(faceTexture);
    const materials = textures.map((map) => new THREE.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0.03 }));
    const geometry = new RoundedBoxGeometry(1.72, 1.72, 1.72, 4, 0.18);
    const die = new THREE.Mesh(geometry, materials);
    die.castShadow = true;
    die.position.y = 0;
    scene.add(die);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.55, 32), new THREE.ShadowMaterial({ color: 0x5b3025, opacity: 0.2 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.94;
    floor.receiveShadow = true;
    scene.add(floor);

    scene.add(new THREE.HemisphereLight(0xfff7e6, 0x8d6b5a, 2.15));
    const key = new THREE.DirectionalLight(0xffffff, 3.8);
    key.position.set(-3, 6, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    scene.add(key);
    const rim = new THREE.PointLight(0xd95668, 1.5, 12);
    rim.position.set(4, 1.5, -3);
    scene.add(rim);

    let frame = 0;
    let disposed = false;
    let previousRolling = false;
    let previousValue: number | null = null;
    let rollStartedAt = performance.now();
    let target = landingQuaternion(valueRef.current ?? 1);
    const timer = new THREE.Timer();
    timer.connect(document);

    const scheduleFrame = () => {
      if (disposed || frame !== 0) return;
      frame = requestAnimationFrame(render);
    };
    wakeRef.current = scheduleFrame;

    const resize = () => {
      const width = Math.max(72, host.clientWidth);
      const height = Math.max(72, host.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      scheduleFrame();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const render = (now: number) => {
      frame = 0;
      if (disposed) return;
      timer.update(now);
      const delta = Math.min(timer.getDelta(), 0.04);
      const isRolling = rollingRef.current;
      const currentValue = valueRef.current;
      if (isRolling && !previousRolling) rollStartedAt = now;
      if (currentValue !== previousValue) {
        target = landingQuaternion(currentValue ?? 1);
        previousValue = currentValue;
      }

      let keepRunning = false;
      if (isRolling && !reducedMotion) {
        const elapsed = now - rollStartedAt;
        die.rotation.x += delta * 10.8;
        die.rotation.y += delta * 14.2;
        die.rotation.z += delta * 8.4;
        const decay = Math.max(0.16, Math.exp(-elapsed / 1050));
        die.position.x = Math.sin(elapsed / 108) * 0.25 * decay;
        die.position.y = Math.abs(Math.sin(elapsed / 145)) * (0.8 * decay + 0.18);
        die.position.z = Math.cos(elapsed / 132) * 0.13 * decay;
        keepRunning = true;
      } else if (currentValue) {
        die.quaternion.slerp(target, reducedMotion ? 1 : 0.16);
        die.position.x *= 0.78;
        die.position.y *= 0.68;
        die.position.z *= 0.78;
        const settled = die.quaternion.angleTo(target) < 0.002 && die.position.lengthSq() < 1e-5;
        if (settled) {
          die.quaternion.copy(target);
          die.position.set(0, 0, 0);
        } else {
          keepRunning = true;
        }
      } else if (!reducedMotion) {
        die.rotation.y += delta * 0.42;
        die.rotation.x += delta * 0.16;
        die.position.y = Math.sin(now / 620) * 0.035;
        keepRunning = true;
      }

      previousRolling = isRolling;
      renderer.render(scene, camera);
      if (keepRunning) scheduleFrame();
    };

    resize();
    scheduleFrame();

    return () => {
      disposed = true;
      wakeRef.current = null;
      if (frame !== 0) cancelAnimationFrame(frame);
      observer.disconnect();
      timer.dispose();
      geometry.dispose();
      floor.geometry.dispose();
      (floor.material as THREE.Material).dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={hostRef} className="xiangqi-three-die" role="img" aria-label={value ? `立體骰子 ${value} 點` : rolling ? "立體骰子滾動中" : "尚未擲骰的立體骰子"} />;
}
