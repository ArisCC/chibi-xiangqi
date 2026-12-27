"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { XiangqiBoardRenderer, type BoardAnimation, type BoardPoint } from "./XiangqiBoardRenderer";
import { createBoardScene, createPieceModel, disposeObject, pieceLabel } from "./xiangqi3dScene";
import { resetPiecePose, animatePiecePose, createBattleEffects } from "./xiangqi3dBattle";
import { sampleBattleMotion } from "../domain/xiangqi3dMotion.js";
import { boardPointToWorld, worldPointToBoard, isClickGesture } from "../domain/xiangqi3dCoordinates.js";

type Props = ComponentProps<typeof XiangqiBoardRenderer>;
type View = "perspective" | "top";
type ViewController = { setView: (view: View) => void; flip: () => void; zoom: (factor:number) => void };

export function Xiangqi3DBoard(props: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  const controllerRef = useRef<ViewController | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [view, setView] = useState<View>("perspective");
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => { propsRef.current = props; }, [props]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || unavailable) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      queueMicrotask(() => setUnavailable(true));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const canvas = renderer.domElement;
    canvas.className = "xiangqi-3d-canvas";
    canvas.setAttribute("role", "application");
    canvas.setAttribute("aria-label", "3D 中國象棋棋盤；拖曳旋轉、滾輪縮放。方向鍵選格，Enter 落子。");
    canvas.tabIndex = 0;
    host.appendChild(canvas);
    const scene = createBoardScene();
    const effects = createBattleEffects(); scene.add(effects.group);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.1;
    controls.enablePan = false; controls.minPolarAngle = 0.015; controls.maxPolarAngle = Math.PI * 0.39;
    controls.rotateSpeed = 0.6; controls.zoomSpeed = 0.7;
    controls.target.set(0, 0.15, 0);
    const models = new Map<string, THREE.Group>();
    const markerGroup = new THREE.Group(); scene.add(markerGroup);
    const selection = new THREE.Mesh(new THREE.RingGeometry(0.375, 0.43, 48), new THREE.MeshBasicMaterial({ color: 0xffce67, side: THREE.DoubleSide, depthWrite: false }));
    selection.rotation.x = -Math.PI / 2; selection.position.y = 0.065; selection.visible = false; scene.add(selection);
    const focus = new THREE.Mesh(new THREE.RingGeometry(0.445, 0.47, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthWrite: false }));
    focus.rotation.x = -Math.PI / 2; focus.position.y = 0.07; focus.visible = false; scene.add(focus);
    let keyboardPoint: BoardPoint = { x: 4, y: 9 };
    let dirty = true;
    let frame = 0;
    let lastProps: Props | null = null;
    let lastAnimation: BoardAnimation | null | undefined;
    let animationStarted = 0;
    let currentView: View = "perspective";
    let flipped = false;
    let fitScale = 1;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const setView = (next: View) => {
      currentView = next;
      const side = flipped ? -1 : 1;
      if (next === "top") camera.position.set(0, 23 * fitScale, 0.025 * side);
      else if (host.clientWidth < 600) camera.position.set(1.8 * side * fitScale, 19 * fitScale, 11.5 * side * fitScale);
      else camera.position.set(7.7 * side * fitScale, 15.2 * fitScale, 16.7 * side * fitScale);
      controls.target.set(0, 0.15, 0); controls.update(); dirty = true;
    };
    controllerRef.current = { setView, flip: () => { flipped = !flipped; camera.position.x *= -1; camera.position.z *= -1; controls.update(); dirty = true; }, zoom: factor => {
      const offset = camera.position.clone().sub(controls.target);
      offset.setLength(THREE.MathUtils.clamp(offset.length()*factor,controls.minDistance,controls.maxDistance));
      camera.position.copy(controls.target).add(offset);controls.update();dirty=true;
    } };
    const resize = () => {
      const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight);
      const nextFit = Math.max(1, (width < 600 ? 1 : 1.18) / (width / height));
      if (camera.position.lengthSq() > 0) camera.position.sub(controls.target).multiplyScalar(nextFit / fitScale).add(controls.target);
      fitScale = nextFit;
      renderer.setSize(width, height, false);
      camera.aspect = width / height; camera.updateProjectionMatrix();
      controls.minDistance = 9 * fitScale; controls.maxDistance = 34 * fitScale;
      dirty = true;
    };
    const observer = new ResizeObserver(resize); observer.observe(host); resize(); setView(currentView);

    const sync = (now: number) => {
      const current = propsRef.current;
      if (current !== lastProps) {
        const alive = new Set(current.pieces.map((p) => p.id));
        for (const [id, model] of models) if (!alive.has(id)) { scene.remove(model); disposeObject(model); models.delete(id); }
        for (const piece of current.pieces) {
          let model = models.get(piece.id);
          if (model && model.userData.identity !== `${piece.side}:${piece.type}`) {
            scene.remove(model); disposeObject(model); models.delete(piece.id); model = undefined;
          }
          if (!model) { model = createPieceModel(piece); models.set(piece.id, model); scene.add(model); }
        }
        disposeObject(markerGroup); markerGroup.clear();
        for (const action of current.legalActions ?? []) {
          const capture = action.type === "capture";
          const marker = new THREE.Mesh(capture ? new THREE.RingGeometry(0.36, 0.405, 40) : new THREE.CircleGeometry(0.115, 24), new THREE.MeshBasicMaterial({ color: capture ? 0xf18c79 : 0x248878, side: THREE.DoubleSide, depthWrite: false }));
          const point = boardPointToWorld(action.to);
          marker.rotation.x = -Math.PI / 2; marker.position.set(point.x, 0.061, point.z); markerGroup.add(marker);
        }
        canvas.dataset.pieceCount = String(current.pieces.length);
        canvas.dataset.selectedPiece = current.selectedPieceId ?? "";
        canvas.dataset.legalCount = String(current.legalActions?.length ?? 0);
        lastProps = current; dirty = true; renderer.shadowMap.needsUpdate = true;
      }
      const animation = current.animation;
      if (animation !== lastAnimation) { lastAnimation = animation; animationStarted = now; dirty = true; }
      const progress = animation ? Math.min(1, Math.max(0, animation.progress ?? (now - animationStarted) / Math.max(1, animation.durationMs ?? 720))) : 1;
      const actor = current.pieces.find(piece=>piece.id===animation?.actorId);
      const motion = actor && animation ? sampleBattleMotion({type:actor.type,from:animation.from,to:animation.to,progress,capture:!!animation.capture,reducedMotion}) : null;
      for (const piece of current.pieces) {
        const model = models.get(piece.id)!;
        const point = boardPointToWorld(piece.position);
        model.position.set(point.x, .035, point.z);model.scale.setScalar(1);
        model.rotation.set(0,piece.side === "red"?Math.PI:0,0);
        resetPiecePose(model);
        if(animation?.actorId===piece.id && motion) {
          model.position.set(motion.x-4,.035,motion.y-4.5);
          if(progress<1)model.rotation.y=motion.facing;
          animatePiecePose(model,piece,motion);
        }
        if(animation?.capture?.targetId===piece.id && motion) {
          model.scale.setScalar(motion.victimScale);model.rotation.z=motion.victimTilt;
        }
      }
      effects.update(animation,actor,motion,reducedMotion);
      canvas.dataset.animationProgress=String(Number(progress.toFixed(3)));
      canvas.dataset.animationPhase=motion?.phase??"idle";
      canvas.dataset.animationActor=actor?.type??"";
      canvas.dataset.projectileVisible=String(motion?.projectile.visible??false);
      canvas.dataset.impactVisible=String(motion?.impact.visible??false);
      const selected = current.selectedPieceId ? models.get(current.selectedPieceId) : null;
      selection.visible = !!selected;
      if (selected) { selection.position.x = selected.position.x; selection.position.z = selected.position.z; }
      if (animation && progress < 1) { dirty = true; renderer.shadowMap.needsUpdate = true; }
      return !!animation && progress < 1;
    };

    const raycaster = new THREE.Raycaster();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.035);
    const intersection = new THREE.Vector3();
    let pointerStart: { x: number; y: number; id: number } | null = null;
    const pointers = new Set<number>();
    let multiTouch = false;
    const down = (event: PointerEvent) => {
      pointers.add(event.pointerId);
      if (pointers.size > 1) { multiTouch = true; pointerStart = null; }
      else if (event.button === 0) { multiTouch = false; pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId }; }
    };
    const up = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      const start = pointerStart; pointerStart = null;
      if (!start || multiTouch || start.id !== event.pointerId || !isClickGesture(start, { x: event.clientX, y: event.clientY }) || propsRef.current.animation) return;
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
      const hit = raycaster.intersectObjects([...models.values()], true)[0];
      let object: THREE.Object3D | undefined = hit?.object;
      while (object && !object.userData.pieceId) object = object.parent ?? undefined;
      const piece = object ? propsRef.current.pieces.find((p) => p.id === object!.userData.pieceId) : null;
      const point = piece?.position ?? (raycaster.ray.intersectPlane(floorPlane, intersection) ? worldPointToBoard(intersection) : null);
      if (point) { keyboardPoint = point; propsRef.current.onPointSelect?.(point); }
    };
    const cancel = (event: PointerEvent) => { pointers.delete(event.pointerId); pointerStart = null; };
    const keydown = (event: KeyboardEvent) => {
      const delta: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (delta[event.key]) {
        event.preventDefault(); const [dx, dy] = delta[event.key];
        keyboardPoint = { x: Math.max(0, Math.min(8, keyboardPoint.x + dx)), y: Math.max(0, Math.min(9, keyboardPoint.y + dy)) };
        const point = boardPointToWorld(keyboardPoint); focus.position.set(point.x, 0.07, point.z); focus.visible = true; dirty = true;
        const piece = propsRef.current.pieces.find((p) => p.position.x === keyboardPoint.x && p.position.y === keyboardPoint.y);
        setAnnouncement(`第 ${keyboardPoint.x + 1} 路，第 ${keyboardPoint.y + 1} 列${piece ? `，${piece.side === "red" ? "紅" : "黑"}${pieceLabel(piece)}` : "，空格"}`);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault(); if (!propsRef.current.animation) propsRef.current.onPointSelect?.(keyboardPoint);
      }
    };
    const blur = () => { focus.visible = false; dirty = true; };
    const lost = (event: Event) => { event.preventDefault(); setUnavailable(true); };
    canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", cancel);
    canvas.addEventListener("keydown", keydown); canvas.addEventListener("blur", blur); canvas.addEventListener("webglcontextlost", lost);
    const render = (now: number) => {
      sync(now);
      if (controls.update()) dirty = true;
      if (dirty) { renderer.render(scene, camera); dirty = false; }
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); controls.dispose(); controllerRef.current = null;
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointercancel", cancel);
      canvas.removeEventListener("keydown", keydown); canvas.removeEventListener("blur", blur); canvas.removeEventListener("webglcontextlost", lost);
      disposeObject(scene); renderer.dispose(); canvas.remove();
    };
  }, [unavailable]);

  const fullscreen = async () => {
    try {
      if (document.fullscreenElement === rootRef.current) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen();
    } catch { setAnnouncement("此瀏覽器無法切換全螢幕，仍可使用棋盤上的視角控制。"); }
  };

  if (unavailable) return <div className="xiangqi-3d-fallback"><p role="status">此裝置未能啟用 3D 顯示，已切換為平面棋盤，對局可繼續。</p><XiangqiBoardRenderer {...props} /></div>;

  return <div ref={rootRef} className="xiangqi-3d-shell">
    <div className="xiangqi-3d-toolbar" role="group" aria-label="棋盤視角">
      <span className="xiangqi-3d-title">楚河前線</span>
      <div>
        <button type="button" aria-pressed={view === "perspective"} onClick={() => { setView("perspective"); controllerRef.current?.setView("perspective"); }}>立體</button>
        <button type="button" aria-pressed={view === "top"} onClick={() => { setView("top"); controllerRef.current?.setView("top"); }}>俯視</button>
        <button type="button" onClick={() => controllerRef.current?.flip()}>換邊</button>
        <button type="button" onClick={() => controllerRef.current?.zoom(.85)} aria-label="拉近棋盤" title="拉近棋盤">＋</button>
        <button type="button" onClick={() => controllerRef.current?.zoom(1.18)} aria-label="拉遠棋盤" title="拉遠棋盤">−</button>
        <button type="button" onClick={() => void fullscreen()} aria-label="切換棋盤全螢幕">全螢幕</button>
      </div>
    </div>
    <div ref={hostRef} className="xiangqi-board-renderer xiangqi-board-3d" />
    <p className="xiangqi-3d-help">點選棋子後點落點 · 拖曳旋轉 · 滾輪或雙指縮放</p>
    <span className="xiangqi-visually-hidden" role="status" aria-live="polite">{announcement}</span>
  </div>;
}
