import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { CircleAlert } from 'lucide-react';
import type { ProbeInfo, TerrainPayload, TerrainSurface } from '../types';
import { TerrainScene } from '../lib/threeScene';

export interface TerrainCanvasHandle {
  clearProbe(): void;
  /** Place the 3D probe card again after its content changed height. */
  refreshProbeLabel(): void;
  /** Keep the camera where it is when the next terrain arrives (used after a click in 3D). */
  keepViewOnNextTerrain(): void;
}

interface TerrainCanvasProps {
  terrain: TerrainPayload | null;
  style: TerrainSurface;
  /** Bumped when a surface texture was added to the loaded terrain. */
  textureRev: number;
  /** Official Bodendenkmäler and Naturdenkmäler overlay for the 3D land. */
  monuments: boolean;
  monumentOverlay: HTMLCanvasElement | null;
  exaggeration: number;
  spin: boolean;
  reserveRightPx: number;
  resetSignal: number;
  probeLabelRef: RefObject<HTMLDivElement | null>;
  ariaLabel: string;
  onProbe(probe: ProbeInfo | null): void;
  onRecenter(info: { lat: number; lon: number; height: number }): void;
  onOutsidePick(): void;
  onUserInteract(): void;
  onAzimuth(angle: number): void;
  onToggleSpin(): void;
  onRequestClearProbe(): void;
  onRequestReset(): void;
  /** True while the centre target is on: report the ground under the middle of the view. */
  centerProbe: boolean;
  onCenterSpot(info: { lat: number; lon: number; height: number } | null): void;
}

export const TerrainCanvas = forwardRef<TerrainCanvasHandle, TerrainCanvasProps>(function TerrainCanvas(
  {
    terrain,
    style,
    textureRev,
    monuments,
    monumentOverlay,
    exaggeration,
    spin,
    reserveRightPx,
    resetSignal,
    probeLabelRef,
    ariaLabel,
    onProbe,
    onRecenter,
    onOutsidePick,
    onUserInteract,
    onAzimuth,
    onToggleSpin,
    onRequestClearProbe,
    onRequestReset,
    centerProbe,
    onCenterSpot,
  },
  ref,
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TerrainScene | null>(null);
  const keepNextRef = useRef(0);
  const [failed, setFailed] = useState(false);

  const callbacksRef = useRef({
    onProbe,
    onRecenter,
    onOutsidePick,
    onUserInteract,
    onAzimuth,
    onToggleSpin,
    onRequestClearProbe,
    onRequestReset,
    onCenterSpot,
  });
  callbacksRef.current = {
    onProbe,
    onRecenter,
    onOutsidePick,
    onUserInteract,
    onAzimuth,
    onToggleSpin,
    onRequestClearProbe,
    onRequestReset,
    onCenterSpot,
  };

  const initialRef = useRef({
    terrain,
    style,
    monuments,
    monumentOverlay,
    exaggeration,
    spin,
    reserveRightPx,
    probeLabelRef,
    centerProbe,
  });
  initialRef.current = {
    terrain,
    style,
    monuments,
    monumentOverlay,
    exaggeration,
    spin,
    reserveRightPx,
    probeLabelRef,
    centerProbe,
  };

  useImperativeHandle(
    ref,
    () => ({
      clearProbe: () => sceneRef.current?.clearProbe(),
      refreshProbeLabel: () => sceneRef.current?.refreshProbeLabel(),
      keepViewOnNextTerrain: () => {
        keepNextRef.current = performance.now();
      },
    }),
    [],
  );

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let scene: TerrainScene | null = null;
    try {
      scene = new TerrainScene(mount, {
        onProbe: (probe) => callbacksRef.current.onProbe(probe),
        onRecenter: (info) => callbacksRef.current.onRecenter(info),
        onOutsidePick: () => callbacksRef.current.onOutsidePick(),
        onUserInteract: () => callbacksRef.current.onUserInteract(),
        onAzimuth: (angle) => callbacksRef.current.onAzimuth(angle),
        onCenterSpot: (info) => callbacksRef.current.onCenterSpot(info),
      });
      sceneRef.current = scene;
      const initial = initialRef.current;
      scene.setStyle(initial.style);
      scene.setExaggeration(initial.exaggeration);
      scene.setReserveRight(initial.reserveRightPx);
      scene.setSpin(initial.spin);
      scene.setProbeLabelElement(initial.probeLabelRef.current);
      scene.setMonumentOverlay(initial.monumentOverlay, initial.monuments);
      scene.setCenterProbeEnabled(initial.centerProbe);
      if (initial.terrain) scene.setTerrain(initial.terrain);
    } catch (err) {
      console.error('3D view failed to start', err);
      setFailed(true);
    }
    return () => {
      scene?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!terrain) return;
    const stamped = keepNextRef.current;
    keepNextRef.current = 0;
    // Only honour the request for a moment, so an unrelated later load does not reuse it.
    // A quiet update is a sharper version of the same land: keep the camera and the rise done.
    const keepView = terrain.quiet === true || (stamped > 0 && performance.now() - stamped < 20000);
    sceneRef.current?.setTerrain(terrain, keepView);
  }, [terrain]);

  useEffect(() => {
    if (textureRev > 0) sceneRef.current?.syncTextures();
  }, [textureRev]);

  useEffect(() => {
    sceneRef.current?.setStyle(style);
  }, [style]);

  useEffect(() => {
    sceneRef.current?.setMonumentOverlay(monumentOverlay, monuments);
  }, [monumentOverlay, monuments]);

  useEffect(() => {
    sceneRef.current?.setExaggeration(exaggeration);
  }, [exaggeration]);

  useEffect(() => {
    sceneRef.current?.setSpin(spin);
  }, [spin]);

  useEffect(() => {
    sceneRef.current?.setReserveRight(reserveRightPx);
  }, [reserveRightPx]);

  useEffect(() => {
    sceneRef.current?.setProbeLabelElement(probeLabelRef.current);
  }, [probeLabelRef]);

  useEffect(() => {
    if (resetSignal > 0) sceneRef.current?.resetView(true);
  }, [resetSignal]);

  useEffect(() => {
    sceneRef.current?.setCenterProbeEnabled(centerProbe);
  }, [centerProbe]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const scene = sceneRef.current;
    if (!scene) return;
    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        callbacksRef.current.onUserInteract();
        scene.rotateBy(-0.16);
        break;
      case 'ArrowRight':
        e.preventDefault();
        callbacksRef.current.onUserInteract();
        scene.rotateBy(0.16);
        break;
      case 'ArrowUp':
        e.preventDefault();
        callbacksRef.current.onUserInteract();
        scene.tiltBy(-0.07);
        break;
      case 'ArrowDown':
        e.preventDefault();
        callbacksRef.current.onUserInteract();
        scene.tiltBy(0.07);
        break;
      case '+':
      case '=':
        e.preventDefault();
        callbacksRef.current.onUserInteract();
        scene.zoomBy(0.88);
        break;
      case '-':
      case '_':
        e.preventDefault();
        callbacksRef.current.onUserInteract();
        scene.zoomBy(1.14);
        break;
      case '0':
      case 'Home':
        e.preventDefault();
        callbacksRef.current.onRequestReset();
        break;
      case 'Enter':
        e.preventDefault();
        scene.probeCenter();
        break;
      case ' ':
        e.preventDefault();
        if (!e.repeat) callbacksRef.current.onToggleSpin();
        break;
      case 'Escape':
        callbacksRef.current.onRequestClearProbe();
        break;
      default:
        break;
    }
  };

  const handlePointerDown = (_e: ReactPointerEvent<HTMLDivElement>) => {
    viewportRef.current?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={viewportRef}
      className="terrain-viewport"
      tabIndex={0}
      role="application"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
    >
      <div ref={mountRef} className="terrain-mount" />
      {failed && (
        <div className="terrain-fail" role="alert">
          <CircleAlert size={26} aria-hidden="true" />
          <strong>The 3D view could not start</strong>
          <span>Please try a newer version of Safari, Chrome or Firefox.</span>
        </div>
      )}
    </div>
  );
});
