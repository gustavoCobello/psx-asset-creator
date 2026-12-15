import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ASPECT_RATIOS,
  BACKGROUND_PRESETS,
  ProjectSettings,
  Slide,
} from '../types/studio';
import { buildDepthGeometry } from '../utils/depthGeometry';
import { getFrameAtTime } from '../utils/mediaLoader';
import { evaluateMotionTransform, resolveTimelineAtTime } from '../utils/motionEngine';
import { createPixelPostMaterial, syncPixelPostUniforms } from '../utils/pixelPostMaterial';
import { createSpinShaderMaterial, syncSpinShaderUniforms } from '../utils/spinShaderMaterial';

export interface SpinViewportHandle {
  resetCamera: () => void;
  renderExportFrame: (
    timeSec: number,
    width: number,
    height: number,
    loopSingleSlideIndex: number | null,
    isTransparent: boolean
  ) => Uint8Array;
}

interface SpinViewportProps {
  slides: Slide[];
  activeSlideIndex: number;
  project: ProjectSettings;
  isPlaying: boolean;
  loopSingleSlide: boolean;
  currentTimeSec: number;
  onTimeUpdate: (timeSec: number, activeSlideIdx: number) => void;
}

interface CachedSlideAssets {
  geoKey: string;
  geometry: THREE.BufferGeometry;
  mediaId: string;
  textures: THREE.CanvasTexture[];
}

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function getDepthGeoKey(slide: Slide): string {
  const d = slide.depth;
  return `${slide.media.id}|${d.mode}|${d.thickness.toFixed(3)}|${d.bevel.toFixed(3)}|${d.reliefStrength.toFixed(3)}|${d.alphaThreshold.toFixed(2)}|${d.cardCount}|${d.crossPlanes}|${d.crossCanopy}|${d.pivotX.toFixed(3)}|${d.pivotY.toFixed(3)}`;
}

function resolveBackgroundHex(project: ProjectSettings): string | null {
  if (project.background === 'transparent') return null;
  if (project.background === 'custom') return project.customBgColor;
  const preset = BACKGROUND_PRESETS.find((b) => b.id === project.background);
  return preset?.color ?? '#0E1015';
}

export const SpinViewport = forwardRef<SpinViewportHandle, SpinViewportProps>(
  ({ slides, activeSlideIndex, project, isPlaying, loopSingleSlide, currentTimeSec, onTimeUpdate }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasMountRef = useRef<HTMLDivElement | null>(null);
    const [contextLost, setContextLost] = useState(false);
    const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });

    const stateRef = useRef({
      slides,
      activeSlideIndex,
      project,
      isPlaying,
      loopSingleSlide,
      currentTimeSec,
      onTimeUpdate,
    });
    stateRef.current = {
      slides,
      activeSlideIndex,
      project,
      isPlaying,
      loopSingleSlide,
      currentTimeSec,
      onTimeUpdate,
    };

    const threeRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      controls: OrbitControls;
      mesh: THREE.Mesh;
      material: THREE.ShaderMaterial;
      assetCache: Map<string, CachedSlideAssets>;
      isSoftwareGl: boolean;
      exportTarget: THREE.WebGLRenderTarget | null;
      exportTargetSize: string;
      pixelTarget: THREE.WebGLRenderTarget | null;
      pixelTargetSize: string;
      postScene: THREE.Scene;
      postCamera: THREE.OrthographicCamera;
      postMaterial: THREE.ShaderMaterial;
      postQuad: THREE.Mesh;
      viewportW: number;
      viewportH: number;
    } | null>(null);

    const ensureSlideAssets = (
      slide: Slide,
      renderer: THREE.WebGLRenderer,
      cache: Map<string, CachedSlideAssets>
    ): CachedSlideAssets => {
      const geoKey = getDepthGeoKey(slide);
      const existing = cache.get(slide.id);

      if (existing && existing.geoKey === geoKey && existing.mediaId === slide.media.id) {
        return existing;
      }

      let textures: THREE.CanvasTexture[];
      if (existing && existing.mediaId === slide.media.id) {
        textures = existing.textures;
      } else {
        if (existing) {
          existing.textures.forEach((t) => t.dispose());
        }
        const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        textures = slide.media.frames.map((frame) => {
          const tex = new THREE.CanvasTexture(frame.canvas);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = maxAniso;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.needsUpdate = true;
          return tex;
        });
      }

      if (existing && existing.geoKey !== geoKey) {
        existing.geometry.dispose();
      }

      const geometry =
        existing && existing.geoKey === geoKey
          ? existing.geometry
          : buildDepthGeometry(slide.media.frames[0].canvas, slide.depth);

      const entry: CachedSlideAssets = {
        geoKey,
        geometry,
        mediaId: slide.media.id,
        textures,
      };
      cache.set(slide.id, entry);
      return entry;
    };

    const renderFramePipeline = (
      target: THREE.WebGLRenderTarget | null,
      outW: number,
      outH: number,
      timeSec: number,
      pixelRatio: number,
      overrideLoopIndex?: number | null,
      forceTransparent?: boolean
    ) => {
      const ctx = threeRef.current;
      if (!ctx) return;

      const {
        slides: curSlides,
        activeSlideIndex: curActive,
        loopSingleSlide: curLoopSingle,
        project: curProj,
      } = stateRef.current;

      const loopIdx = overrideLoopIndex !== undefined ? overrideLoopIndex : curLoopSingle ? curActive : null;
      const frame = resolveTimelineAtTime(curSlides, timeSec, loopIdx);
      const bgHex = forceTransparent ? null : resolveBackgroundHex(curProj);

      if (!frame) {
        ctx.mesh.visible = false;
        ctx.renderer.setRenderTarget(target);
        if (bgHex === null) {
          ctx.renderer.setClearColor(0x000000, 0);
          ctx.scene.background = null;
        } else {
          ctx.renderer.setClearColor(bgHex, 1);
          ctx.scene.background = new THREE.Color(bgHex);
        }
        ctx.renderer.clear();
        ctx.renderer.render(ctx.scene, ctx.camera);
        return;
      }

      ctx.mesh.visible = true;
      const { slide, slideLocalTimeSec, normalizedTime } = frame;
      const assets = ensureSlideAssets(slide, ctx.renderer, ctx.assetCache);

      if (ctx.mesh.geometry !== assets.geometry) {
        ctx.mesh.geometry = assets.geometry;
      }

      let tex = assets.textures[0] ?? null;
      if (slide.media.frames.length > 1) {
        const frameCanvas = getFrameAtTime(slide.media, slideLocalTimeSec * 1000);
        const fIdx = slide.media.frames.findIndex((f) => f.canvas === frameCanvas);
        if (fIdx >= 0 && assets.textures[fIdx]) {
          tex = assets.textures[fIdx];
        }
      }

      const tr = evaluateMotionTransform(slide.motion, normalizedTime, slide.transition, slide.depth.scale);
      ctx.mesh.rotation.set(tr.rotX, tr.rotY, tr.rotZ);
      ctx.mesh.position.set(0, tr.posY, 0);
      ctx.mesh.scale.setScalar(tr.scaleMul);

      const usePixelArt = slide.shaders.pixelate.enabled;

      if (!usePixelArt) {
        syncSpinShaderUniforms(ctx.material, tex, slide.depth, slide.shaders, pixelRatio, timeSec);
        if (bgHex === null) {
          ctx.renderer.setClearColor(0x000000, 0);
          ctx.scene.background = null;
        } else {
          ctx.renderer.setClearColor(bgHex, 1);
          ctx.scene.background = new THREE.Color(bgHex);
        }
        ctx.renderer.setRenderTarget(target);
        ctx.renderer.clear();
        ctx.renderer.render(ctx.scene, ctx.camera);
        return;
      }

      // Full-object Pixel Art pipeline:
      // 1. Render 3D mesh into low-res NearestFilter buffer with alpha=0 background so silhouette edges pixelate cleanly.
      const pxCfg = slide.shaders.pixelate;
      const aspect = outW / Math.max(1, outH);
      const baseRes = Math.max(12, Math.round(pxCfg.resolution));
      const mult = pxCfg.style === 'voronoi' ? 3 : 1;
      const maxRes = baseRes * mult;
      const lowW = aspect >= 1 ? maxRes : Math.max(8, Math.round(maxRes * aspect));
      const lowH = aspect >= 1 ? Math.max(8, Math.round(maxRes / aspect)) : maxRes;
      const key = `${lowW}x${lowH}`;

      if (!ctx.pixelTarget || ctx.pixelTargetSize !== key) {
        ctx.pixelTarget?.dispose();
        ctx.pixelTarget = new THREE.WebGLRenderTarget(lowW, lowH, {
          minFilter: THREE.NearestFilter,
          magFilter: THREE.NearestFilter,
          format: THREE.RGBAFormat,
          type: THREE.UnsignedByteType,
          depthBuffer: true,
          generateMipmaps: false,
        });
        ctx.pixelTargetSize = key;
      }

      // Scale dither down so Bayer matrix fits crisply onto the pixel-art grid
      const ditherScaleInLowRes = pxCfg.style === 'voronoi' ? 1.0 : 0.35;
      syncSpinShaderUniforms(ctx.material, tex, slide.depth, slide.shaders, ditherScaleInLowRes, timeSec);

      ctx.renderer.setRenderTarget(ctx.pixelTarget);
      ctx.renderer.setClearColor(0x000000, 0);
      ctx.scene.background = null;
      ctx.renderer.clear();
      ctx.renderer.render(ctx.scene, ctx.camera);

      // 2. Upscale & apply procedural pixel-art post pass (clean / LED bevel / Voronoi / CRT + 1px outline)
      syncPixelPostUniforms(
        ctx.postMaterial,
        ctx.pixelTarget.texture,
        lowW,
        lowH,
        pxCfg,
        bgHex,
        timeSec
      );

      ctx.renderer.setRenderTarget(target);
      ctx.renderer.setClearColor(0x000000, 0);
      ctx.renderer.clear();
      ctx.renderer.render(ctx.postScene, ctx.postCamera);
    };

    useImperativeHandle(ref, () => ({
      resetCamera: () => {
        const ctx = threeRef.current;
        if (!ctx) return;
        ctx.camera.position.set(0, 0.15, 4.35);
        ctx.controls.target.set(0, 0, 0);
        ctx.controls.update();
      },
      renderExportFrame: (timeSec, width, height, loopSingleSlideIndex, isTransparent) => {
        const ctx = threeRef.current;
        if (!ctx) return new Uint8Array(width * height * 4);

        const sizeKey = `${width}x${height}`;
        if (!ctx.exportTarget || ctx.exportTargetSize !== sizeKey) {
          ctx.exportTarget?.dispose();
          ctx.exportTarget = new THREE.WebGLRenderTarget(width, height, {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            type: THREE.UnsignedByteType,
            depthBuffer: true,
          });
          ctx.exportTargetSize = sizeKey;
        }

        const prevAspect = ctx.camera.aspect;
        const prevTarget = ctx.renderer.getRenderTarget();

        ctx.camera.aspect = width / height;
        ctx.camera.updateProjectionMatrix();

        const ditherRatio = Math.max(1, width / 720);
        renderFramePipeline(
          ctx.exportTarget,
          width,
          height,
          timeSec,
          ditherRatio,
          loopSingleSlideIndex,
          isTransparent
        );

        const raw = new Uint8Array(width * height * 4);
        ctx.renderer.readRenderTargetPixels(ctx.exportTarget, 0, 0, width, height, raw);

        ctx.renderer.setRenderTarget(prevTarget);
        ctx.camera.aspect = prevAspect;
        ctx.camera.updateProjectionMatrix();

        const flipped = new Uint8Array(width * height * 4);
        const rowBytes = width * 4;
        for (let y = 0; y < height; y++) {
          const srcStart = (height - 1 - y) * rowBytes;
          flipped.set(raw.subarray(srcStart, srcStart + rowBytes), y * rowBytes);
        }
        return flipped;
      },
    }));

    useEffect(() => {
      const mountEl = canvasMountRef.current;
      const containerEl = containerRef.current;
      if (!mountEl || !containerEl) return;

      const isSoftwareGl = detectSoftwareWebGL();
      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(pixelRatio);

      const rect = containerEl.getBoundingClientRect();
      const w = Math.max(100, Math.floor(rect.width));
      const h = Math.max(100, Math.floor(rect.height));
      renderer.setSize(w, h);
      setViewportSize({ width: w, height: h });

      mountEl.innerHTML = '';
      mountEl.appendChild(renderer.domElement);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 100);
      camera.position.set(0, 0.15, 4.35);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.07;
      controls.minDistance = 1.6;
      controls.maxDistance = 9.0;
      controls.enablePan = true;

      const material = createSpinShaderMaterial();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.2), material);
      scene.add(mesh);

      const postScene = new THREE.Scene();
      const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const postMaterial = createPixelPostMaterial();
      const postQuadGeo = new THREE.PlaneGeometry(2, 2);
      const postQuad = new THREE.Mesh(postQuadGeo, postMaterial);
      postScene.add(postQuad);

      const assetCache = new Map<string, CachedSlideAssets>();

      threeRef.current = {
        renderer,
        scene,
        camera,
        controls,
        mesh,
        material,
        assetCache,
        isSoftwareGl,
        exportTarget: null,
        exportTargetSize: '',
        pixelTarget: null,
        pixelTargetSize: '',
        postScene,
        postCamera,
        postMaterial,
        postQuad,
        viewportW: w,
        viewportH: h,
      };

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const handleContextRestored = () => {
        setContextLost(false);
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const nw = Math.max(100, Math.floor(entry.contentRect.width));
          const nh = Math.max(100, Math.floor(entry.contentRect.height));
          camera.aspect = nw / nh;
          camera.updateProjectionMatrix();
          renderer.setSize(nw, nh);
          if (threeRef.current) {
            threeRef.current.viewportW = nw;
            threeRef.current.viewportH = nh;
          }
          setViewportSize({ width: nw, height: nh });
        }
      });
      ro.observe(containerEl);

      let frameId = 0;
      let disposed = false;
      let lastNow = performance.now();
      let lastUiReport = 0;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) return;
            const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
            if (status === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
        } else {
          frameId = window.setTimeout(cb, 80);
        }
      }

      function tick() {
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min(0.1, (now - lastNow) / 1000);
        lastNow = now;

        const st = stateRef.current;
        if (st.isPlaying && st.slides.length > 0) {
          const nextTime = st.currentTimeSec + dt;
          st.currentTimeSec = nextTime;
          if (now - lastUiReport > 40) {
            lastUiReport = now;
            const loopIdx = st.loopSingleSlide ? st.activeSlideIndex : null;
            const resolved = resolveTimelineAtTime(st.slides, nextTime, loopIdx);
            st.onTimeUpdate(nextTime, resolved ? resolved.slideIndex : st.activeSlideIndex);
          }
        }

        const liveIds = new Set(st.slides.map((s) => s.id));
        for (const [sid, cached] of assetCache.entries()) {
          if (!liveIds.has(sid)) {
            cached.geometry.dispose();
            cached.textures.forEach((t) => t.dispose());
            assetCache.delete(sid);
          }
        }

        controls.update();
        const vw = threeRef.current?.viewportW ?? w;
        const vh = threeRef.current?.viewportH ?? h;
        renderFramePipeline(null, vw, vh, st.currentTimeSec, pixelRatio);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      }

      tick();

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        ro.disconnect();
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        controls.dispose();
        for (const cached of assetCache.values()) {
          cached.geometry.dispose();
          cached.textures.forEach((t) => t.dispose());
        }
        assetCache.clear();
        threeRef.current?.exportTarget?.dispose();
        threeRef.current?.pixelTarget?.dispose();
        postQuadGeo.dispose();
        postMaterial.dispose();
        material.dispose();
        envTex.dispose();
        renderer.dispose();
        threeRef.current = null;
      };
    }, []);

    const targetRatio = ASPECT_RATIOS[project.aspectRatio].ratio;
    const vw = viewportSize.width;
    const vh = viewportSize.height;
    const pad = 44;
    const availW = Math.max(120, vw - pad * 2);
    const availH = Math.max(120, vh - pad * 2);
    let guideW = availW;
    let guideH = guideW / targetRatio;
    if (guideH > availH) {
      guideH = availH;
      guideW = guideH * targetRatio;
    }

    const isTransparentBg = project.background === 'transparent';

    return (
      <div
        ref={containerRef}
        className={`relative w-full h-full overflow-hidden select-none ${
          isTransparentBg ? 'checkerboard-bg' : ''
        }`}
      >
        <div ref={canvasMountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            style={{ width: `${Math.round(guideW)}px`, height: `${Math.round(guideH)}px` }}
            className="border border-white/28 rounded-none shadow-[0_0_0_9999px_rgba(0,0,0,0.22)] transition-all duration-150"
          >
            <div className="px-2 py-1 text-[11px] font-mono-nums text-white/55 tracking-tight">
              {ASPECT_RATIOS[project.aspectRatio].label}
            </div>
          </div>
        </div>

        {contextLost && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#0A0A0A]/90 text-center p-6">
            <div className="max-w-sm space-y-2">
              <p className="text-sm font-medium text-white">Browser paused WebGL</p>
              <p className="text-xs text-slate-400">
                Waiting for GPU access to resume real-time 3D rendering.
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }
);

SpinViewport.displayName = 'SpinViewport';
