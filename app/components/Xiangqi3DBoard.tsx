"use client";

import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { BoardAnimation, BoardPoint, XiangqiBoardRenderer as XiangqiBoardRendererType } from "./XiangqiBoardRenderer";
import { createBoardScene, disposeObject, PieceAssetPool, pieceLabel } from "./xiangqi3dScene";
import { resetPiecePose, animatePiecePose, createBattleEffects } from "./xiangqi3dBattle";
import { sampleBattleMotion } from "../domain/xiangqi3dMotion.js";
import { boardPointToWorld, worldPointToBoard, isClickGesture } from "../domain/xiangqi3dCoordinates.js";

const LazyXiangqiBoardRenderer = lazy(() =>
  import("./XiangqiBoardRenderer").then((module) => ({ default: module.XiangqiBoardRenderer })),
);

type Props = ComponentProps<typeof XiangqiBoardRendererType>;
type View = "perspective" | "top";
type ViewController = { setView: (view: View) => void; flip: () => void; zoom: (factor: number) => void };

function setDatasetIfChanged(canvas: HTMLCanvasElement, key: string, value: string) {
  if (canvas.dataset[key] !== value) canvas.dataset[key] = value;
}

export function Xiangqi3DBoard(props: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  const controllerRef = useRef<ViewController | null>(null);
  const scheduleFrameRef = useRef<(() => void) | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [view, setView] = useState<View>("perspective");
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    propsRef.current = props;
    scheduleFrameRef.current?.();
  }, [props]);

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

    const shadowSize = host.clientWidth < 600 ? 1024 : 2048;
    const scene = createBoardScene(shadowSize);
    const piecePool = new PieceAssetPool();
    const effects = createBattleEffects();
    scene.add(effects.group);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.1;
    controls.enablePan = false; controls.minPolarAngle = 0.015; controls.maxPolarAngle = Math.PI * 0.39;
    controls.rotateSpeed = 0.6; controls.zoomSpeed = 0.7;
    controls.target.set(0, 0.15, 0);

    const models = new Map<string, THREE.Group>();

    // Reusable marker pools (zero per-click Geometry/Material creation or disposal)
    const markerGroup = new THREE.Group();
    scene.add(markerGroup);
    const moveMarkerGeom = new THREE.CircleGeometry(0.115, 24);
    const moveMarkerMat = new THREE.MeshBasicMaterial({ color: 0x248878, side: THREE.DoubleSide, depthWrite: false });
    const captureMarkerGeom = new THREE.RingGeometry(0.36, 0.405, 36);
    const captureMarkerMat = new THREE.MeshBasicMaterial({ color: 0xf18c79, side: THREE.DoubleSide, depthWrite: false });
    const movePool: THREE.Mesh[] = [];
    const capturePool: THREE.Mesh[] = [];
    const getPooledMarker = (capture: boolean, index: number) => {
      const pool = capture ? capturePool : movePool;
      let mesh = pool[index];
      if (!mesh) {
        mesh = new THREE.Mesh(capture ? captureMarkerGeom : moveMarkerGeom, capture ? captureMarkerMat : moveMarkerMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.visible = false;
        markerGroup.add(mesh);
        pool[index] = mesh;
      }
      return mesh;
    };

    const selection = new THREE.Mesh(
      new THREE.RingGeometry(0.375, 0.43, 40),
      new THREE.MeshBasicMaterial({ color: 0xffce67, side: THREE.DoubleSide, depthWrite: false }),
    );
    selection.rotation.x = -Math.PI / 2; selection.position.y = 0.065; selection.visible = false;
    scene.add(selection);

    const focus = new THREE.Mesh(
      new THREE.RingGeometry(0.445, 0.47, 36),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthWrite: false }),
    );
    focus.rotation.x = -Math.PI / 2; focus.position.y = 0.07; focus.visible = false;
    scene.add(focus);

    let keyboardPoint: BoardPoint = { x: 4, y: 9 };
    let dirty = true;
    let frame = 0;
    let disposed = false;

    // Fine-grained diffing trackers
    let lastPieces: Props["pieces"] | null = null;
    let lastLegalActions: Props["legalActions"] | undefined;
    let lastSelectedId: string | null | undefined;
    let lastAnimation: BoardAnimation | null | undefined;
    let hadActiveAnimation = false;
    let animationStarted = 0;
    let currentView: View = "perspective";
    let flipped = false;
    let fitScale = 1;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const stats = { rafCalls: 0, renders: 0, shadowUpdates: 0 };
    (window as unknown as Record<string, unknown>).__xiangqi3dStats = stats;

    const scheduleFrame = () => {
      if (disposed || frame !== 0) return;
      frame = requestAnimationFrame(render);
    };
    scheduleFrameRef.current = scheduleFrame;

    const requestRender = () => {
      dirty = true;
      scheduleFrame();
    };

    const setView = (next: View) => {
      currentView = next;
      const side = flipped ? -1 : 1;
      if (next === "top") camera.position.set(0, 23 * fitScale, 0.025 * side);
      else if (host.clientWidth < 600) camera.position.set(1.8 * side * fitScale, 19 * fitScale, 11.5 * side * fitScale);
      else camera.position.set(7.7 * side * fitScale, 15.2 * fitScale, 16.7 * side * fitScale);
      controls.target.set(0, 0.15, 0);
      controls.update();
      requestRender();
    };

    controllerRef.current = {
      setView,
      flip: () => {
        flipped = !flipped;
        camera.position.x *= -1;
        camera.position.z *= -1;
        controls.update();
        requestRender();
      },
      zoom: (factor) => {
        const offset = camera.position.clone().sub(controls.target);
        offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance));
        camera.position.copy(controls.target).add(offset);
        controls.update();
        requestRender();
      },
    };

    const resize = () => {
      const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight);
      const nextFit = Math.max(1, (width < 600 ? 1 : 1.18) / (width / height));
      if (camera.position.lengthSq() > 0) camera.position.sub(controls.target).multiplyScalar(nextFit / fitScale).add(controls.target);
      fitScale = nextFit;
      renderer.setSize(width, height, false);
      camera.aspect = width / height; camera.updateProjectionMatrix();
      controls.minDistance = 9 * fitScale; controls.maxDistance = 34 * fitScale;
      requestRender();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const placeAllPiecesAtRest = (pieces: Props["pieces"]) => {
      for (const piece of pieces) {
        const model = models.get(piece.id);
        if (!model) continue;
        const point = boardPointToWorld(piece.position);
        model.position.set(point.x, .035, point.z);
        model.scale.setScalar(1);
        model.rotation.set(0, piece.side === "red" ? Math.PI : 0, 0);
        resetPiecePose(model);
      }
    };

    const sync = (now: number): boolean => {
      const current = propsRef.current;
      let piecesChanged = false;

      // 1. Sync piece models ONLY when pieces array changes
      if (current.pieces !== lastPieces) {
        const alive = new Set(current.pieces.map((p) => p.id));
        for (const [id, model] of models) {
          if (!alive.has(id)) {
            scene.remove(model);
            models.delete(id);
          }
        }
        for (const piece of current.pieces) {
          let model = models.get(piece.id);
          if (model && model.userData.identity !== `${piece.side}:${piece.type}`) {
            scene.remove(model);
            models.delete(piece.id);
            model = undefined;
          }
          if (!model) {
            model = piecePool.acquire(piece, true);
            models.set(piece.id, model);
            scene.add(model);
          }
        }
        placeAllPiecesAtRest(current.pieces);
        setDatasetIfChanged(canvas, "pieceCount", String(current.pieces.length));
        lastPieces = current.pieces;
        piecesChanged = true;
        dirty = true;
        renderer.shadowMap.needsUpdate = true;
        stats.shadowUpdates += 1;
      }

      // 2. Sync legal markers ONLY when legalActions changes (NO shadowMap redraw!)
      if (current.legalActions !== lastLegalActions) {
        let moveIdx = 0;
        let capIdx = 0;
        for (const action of current.legalActions ?? []) {
          const capture = action.type === "capture";
          const marker = getPooledMarker(capture, capture ? capIdx++ : moveIdx++);
          const point = boardPointToWorld(action.to);
          marker.position.set(point.x, 0.061, point.z);
          marker.visible = true;
        }
        for (let i = moveIdx; i < movePool.length; i++) movePool[i].visible = false;
        for (let i = capIdx; i < capturePool.length; i++) capturePool[i].visible = false;
        setDatasetIfChanged(canvas, "legalCount", String(current.legalActions?.length ?? 0));
        lastLegalActions = current.legalActions;
        dirty = true;
      }

      // 3. Sync selection ring ONLY when selectedPieceId or pieces changes (NO shadowMap redraw!)
      if (current.selectedPieceId !== lastSelectedId || piecesChanged) {
        const selected = current.selectedPieceId ? models.get(current.selectedPieceId) : null;
        selection.visible = !!selected;
        if (selected) {
          selection.position.x = selected.position.x;
          selection.position.z = selected.position.z;
        }
        setDatasetIfChanged(canvas, "selectedPiece", current.selectedPieceId ?? "");
        lastSelectedId = current.selectedPieceId;
        dirty = true;
      }

      // 4. Sync animation ONLY while active or transitioning to idle
      const animation = current.animation;
      if (animation !== lastAnimation) {
        lastAnimation = animation;
        animationStarted = now;
        dirty = true;
      }

      if (animation) {
        hadActiveAnimation = true;
        const progress = Math.min(1, Math.max(0, animation.progress ?? (now - animationStarted) / Math.max(1, animation.durationMs ?? 720)));
        const actor = current.pieces.find((piece) => piece.id === animation.actorId);
        const motion = actor ? sampleBattleMotion({ type: actor.type, from: animation.from, to: animation.to, progress, capture: !!animation.capture, reducedMotion }) : null;

        if (actor && motion) {
          const actorModel = models.get(actor.id);
          if (actorModel) {
            const rest = boardPointToWorld(actor.position);
            actorModel.position.set(rest.x, .035, rest.z);
            actorModel.scale.setScalar(1);
            actorModel.rotation.set(0, actor.side === "red" ? Math.PI : 0, 0);
            resetPiecePose(actorModel);
            actorModel.position.set(motion.x - 4, .035, motion.y - 4.5);
            if (progress < 1) actorModel.rotation.y = motion.facing;
            animatePiecePose(actorModel, actor, motion);
          }
          if (animation.capture?.targetId) {
            const victimModel = models.get(animation.capture.targetId);
            if (victimModel) {
              victimModel.scale.setScalar(motion.victimScale);
              victimModel.rotation.z = motion.victimTilt;
            }
          }
        }
        effects.update(animation, actor, motion, reducedMotion);
        setDatasetIfChanged(canvas, "animationProgress", String(Number(progress.toFixed(3))));
        setDatasetIfChanged(canvas, "animationPhase", motion?.phase ?? "idle");
        setDatasetIfChanged(canvas, "animationActor", actor?.type ?? "");
        setDatasetIfChanged(canvas, "projectileVisible", String(motion?.projectile.visible ?? false));
        setDatasetIfChanged(canvas, "impactVisible", String(motion?.impact.visible ?? false));

        dirty = true;
        renderer.shadowMap.needsUpdate = true;
        stats.shadowUpdates += 1;
        return progress < 1;
      } else if (hadActiveAnimation) {
        // One settling frame to return animated pieces to rest pose and hide battle FX
        hadActiveAnimation = false;
        placeAllPiecesAtRest(current.pieces);
        effects.update(null, undefined, null, reducedMotion);
        setDatasetIfChanged(canvas, "animationProgress", "1");
        setDatasetIfChanged(canvas, "animationPhase", "idle");
        setDatasetIfChanged(canvas, "animationActor", "");
        setDatasetIfChanged(canvas, "projectileVisible", "false");
        setDatasetIfChanged(canvas, "impactVisible", "false");
        dirty = true;
        renderer.shadowMap.needsUpdate = true;
        stats.shadowUpdates += 1;
      }

      return false;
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
        const point = boardPointToWorld(keyboardPoint);
        focus.position.set(point.x, 0.07, point.z); focus.visible = true;
        requestRender();
        const piece = propsRef.current.pieces.find((p) => p.position.x === keyboardPoint.x && p.position.y === keyboardPoint.y);
        setAnnouncement(`第 ${keyboardPoint.x + 1} 路，第 ${keyboardPoint.y + 1} 列${piece ? `，${piece.side === "red" ? "紅" : "黑"}${pieceLabel(piece)}` : "，空格"}`);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault(); if (!propsRef.current.animation) propsRef.current.onPointSelect?.(keyboardPoint);
      }
    };
    const blur = () => { focus.visible = false; requestRender(); };
    const lost = (event: Event) => { event.preventDefault(); setUnavailable(true); };

    const onControlStart = () => { scheduleFrame(); };
    const onControlChange = () => { dirty = true; scheduleFrame(); };
    controls.addEventListener("start", onControlStart);
    controls.addEventListener("change", onControlChange);

    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", cancel);
    canvas.addEventListener("keydown", keydown);
    canvas.addEventListener("blur", blur);
    canvas.addEventListener("webglcontextlost", lost);

    // Pre-allocated scratch math objects for zero-GC badge billboarding
    const tmpParentQuat = new THREE.Quaternion();
    const tmpInvQuat = new THREE.Quaternion();
    const tmpCamDir = new THREE.Vector3();

    const updateBadgeBillboards = () => {
      camera.updateMatrixWorld();
      for (const model of models.values()) {
        const badge = model.userData.badge as THREE.Mesh | undefined;
        if (!badge) continue;
        model.updateMatrixWorld(false);
        model.getWorldQuaternion(tmpParentQuat);
        tmpInvQuat.copy(tmpParentQuat).invert();
        // World orientation = camera.quaternion (works cleanly for both Red π rotation and animations)
        badge.quaternion.copy(tmpInvQuat).multiply(camera.quaternion);
        // Offset 0.36 units toward camera from piece waist so badge never clips inside body/head
        tmpCamDir.copy(camera.position).sub(model.position).normalize().applyQuaternion(tmpInvQuat);
        badge.position.set(tmpCamDir.x * 0.36, 0.24 + tmpCamDir.y * 0.36, tmpCamDir.z * 0.36);
        badge.updateMatrix();
        badge.matrixWorld.multiplyMatrices(model.matrixWorld, badge.matrix);
      }
    };

    // True demand-driven render loop: 0 rAF calls/sec when idle!
    const render = (now: number) => {
      frame = 0;
      if (disposed) return;
      stats.rafCalls += 1;

      const animating = sync(now);
      const damping = controls.update();
      if (damping) dirty = true;

      if (dirty) {
        updateBadgeBillboards();
        renderer.render(scene, camera);
        stats.renders += 1;
        dirty = false;
      }

      if (animating || damping) {
        scheduleFrame();
      }
    };

    resize();
    setView(currentView);
    scheduleFrame();

    return () => {
      disposed = true;
      if (frame !== 0) cancelAnimationFrame(frame);
      scheduleFrameRef.current = null;
      observer.disconnect();
      controls.removeEventListener("start", onControlStart);
      controls.removeEventListener("change", onControlChange);
      controls.dispose();
      controllerRef.current = null;
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", cancel);
      canvas.removeEventListener("keydown", keydown);
      canvas.removeEventListener("blur", blur);
      canvas.removeEventListener("webglcontextlost", lost);
      disposeObject(scene);
      moveMarkerGeom.dispose();
      moveMarkerMat.dispose();
      captureMarkerGeom.dispose();
      captureMarkerMat.dispose();
      piecePool.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [unavailable]);

  const fullscreen = async () => {
    try {
      if (document.fullscreenElement === rootRef.current) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen();
    } catch { setAnnouncement("此瀏覽器無法切換全螢幕，仍可使用棋盤上的視角控制。"); }
  };

  if (unavailable) {
    return (
      <div className="xiangqi-3d-fallback">
        <p role="status">此裝置未能啟用 3D 顯示，已切換為平面棋盤，對局可繼續。</p>
        <Suspense fallback={<div className="xiangqi-board-renderer" />}>
          <LazyXiangqiBoardRenderer {...props} />
        </Suspense>
      </div>
    );
  }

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
