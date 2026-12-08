import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Box, Sparkles } from 'lucide-react';
import { AppRuler } from '../ui/AppRuler';

interface BookBoxScrollProps {
  onScrollProgress?: (progress: number) => void;
}

const TOTAL_FRAMES = 60;
const CANVAS_BG_COLOR = '#f5f5f7';

export const BookBoxScroll: React.FC<BookBoxScrollProps> = ({ onScrollProgress }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const imageCanvasRef = useRef<HTMLCanvasElement>(null);
  const threeCanvasRef = useRef<HTMLCanvasElement>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [useProcedural, setUseProcedural] = useState(true);
  const [scrollFraction, setScrollFraction] = useState(0);

  const framesRef = useRef<HTMLImageElement[]>([]);
  const targetFrameRef = useRef<number>(0);
  const currentFrameRef = useRef<number>(0);

  const threeSceneRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    boxGroup: THREE.Group;
    boxLid: THREE.Group;
    booksGroup: THREE.Group;
    particles: THREE.Points;
  } | null>(null);

  // 1. Preload 60-frame WebP sequence for Mode A
  useEffect(() => {
    let loadedCount = 0;
    const loadedImages: HTMLImageElement[] = [];
    let isCancelled = false;

    for (let i = 0; i < TOTAL_FRAMES; i++) {
      const img = new Image();
      const frameNum = String(i).padStart(3, '0');
      img.src = `/box-open-sequence/frame_${frameNum}.webp`;

      img.onload = () => {
        if (isCancelled) return;
        loadedCount++;
        setLoadingProgress(Math.floor((loadedCount / TOTAL_FRAMES) * 100));
        if (loadedCount >= TOTAL_FRAMES - 5) {
          framesRef.current = loadedImages;
          setIsLoading(false);
        }
      };

      img.onerror = () => {
        if (isCancelled) return;
        setIsLoading(false);
      };

      loadedImages[i] = img;
    }

    return () => {
      isCancelled = true;
    };
  }, []);

  // 2. Initialize Premotio-styled Three.js WebGL stage
  useEffect(() => {
    if (!useProcedural || !threeCanvasRef.current) return;

    const canvas = threeCanvasRef.current;
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      console.error('[BookBoxScroll] WebGLRenderer error:', err);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(CANVAS_BG_COLOR);

    const isDesktop = width >= 1024;
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 1000);
    camera.position.set(isDesktop ? -1.05 : 0, 3.05, isDesktop ? 10.6 : 11.4);
    camera.lookAt(isDesktop ? -0.85 : 0, -0.25, 0);

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // Studio light setup for crisp editorial contrast on #f5f5f7
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.85);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(6, 12, 9);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe5e5ea, 1.4);
    rimLight.position.set(-7, -2, -6);
    scene.add(rimLight);

    // Box materials: matte obsidian outer, crisp white interior, brushed silver ribbon
    const boxOuterMat = new THREE.MeshStandardMaterial({
      color: 0x1d1d1f,
      roughness: 0.35,
      metalness: 0.18,
    });
    const boxInnerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.45,
      metalness: 0.05,
    });
    const silverRibbonMat = new THREE.MeshStandardMaterial({
      color: 0xe5e5ea,
      roughness: 0.2,
      metalness: 0.75,
    });

    const boxGroup = new THREE.Group();
    scene.add(boxGroup);

    const baseGeo = new THREE.BoxGeometry(3.8, 1.85, 2.8);
    const boxBase = new THREE.Mesh(baseGeo, [
      boxOuterMat,
      boxOuterMat,
      boxInnerMat,
      boxOuterMat,
      boxOuterMat,
      boxOuterMat,
    ]);
    boxBase.position.y = -0.92;
    boxGroup.add(boxBase);

    const boxLidGroup = new THREE.Group();
    boxLidGroup.position.set(0, 0, -1.4);
    const lidGeo = new THREE.BoxGeometry(3.92, 0.4, 2.92);
    const boxLidMesh = new THREE.Mesh(lidGeo, boxOuterMat);
    boxLidMesh.position.set(0, 0.2, 1.45);
    boxLidGroup.add(boxLidMesh);

    const ribbonGeo = new THREE.BoxGeometry(0.42, 0.42, 2.94);
    const ribbonMesh = new THREE.Mesh(ribbonGeo, silverRibbonMat);
    ribbonMesh.position.set(0, 0.2, 1.45);
    boxLidGroup.add(ribbonMesh);

    boxGroup.add(boxLidGroup);

    // Vibrant editorial books inside monochrome box (matching Premotio's achromatic frame + rich media)
    const booksGroup = new THREE.Group();
    booksGroup.position.set(0, -0.5, 0);
    boxGroup.add(booksGroup);

    const coverPalette = [0xdc2626, 0x2563eb, 0xd97706];
    const spinePalette = [0x1d1d1f, 0xffffff, 0x1d1d1f];

    for (let i = 0; i < 3; i++) {
      const bookSingle = new THREE.Group();

      const coverGeo = new THREE.BoxGeometry(2.45, 0.3, 1.75);
      const coverMat = new THREE.MeshStandardMaterial({
        color: coverPalette[i],
        roughness: 0.28,
        metalness: 0.08,
      });
      bookSingle.add(new THREE.Mesh(coverGeo, coverMat));

      const pagesGeo = new THREE.BoxGeometry(2.35, 0.26, 1.68);
      const pagesMat = new THREE.MeshStandardMaterial({ color: 0xfafaf9, roughness: 0.9 });
      const pagesMesh = new THREE.Mesh(pagesGeo, pagesMat);
      pagesMesh.position.set(0.05, 0, 0);
      bookSingle.add(pagesMesh);

      const spineGeo = new THREE.BoxGeometry(0.32, 0.31, 1.56);
      const spineMat = new THREE.MeshStandardMaterial({ color: spinePalette[i], roughness: 0.4 });
      const spineMesh = new THREE.Mesh(spineGeo, spineMat);
      spineMesh.position.set(-1.12, 0, 0);
      bookSingle.add(spineMesh);

      bookSingle.position.set((i - 1) * 0.14, i * 0.34, 0);
      booksGroup.add(bookSingle);
    }

    // Minimalist charcoal dust motes
    const particleCount = 90;
    const particleGeo = new THREE.BufferGeometry();
    const particlePositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount * 3; i += 3) {
      particlePositions[i] = (Math.random() - 0.5) * 14;
      particlePositions[i + 1] = (Math.random() - 0.5) * 9 + 1.5;
      particlePositions[i + 2] = (Math.random() - 0.5) * 9;
    }
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));

    const particleMat = new THREE.PointsMaterial({
      color: 0x1d1d1f,
      size: 0.055,
      transparent: true,
      opacity: 0.22,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    threeSceneRef.current = {
      scene,
      camera,
      renderer,
      boxGroup,
      boxLid: boxLidGroup,
      booksGroup,
      particles,
    };

    const handleResize = () => {
      if (!threeCanvasRef.current || !threeSceneRef.current) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const desktop = w >= 1024;
      threeSceneRef.current.camera.aspect = w / h;
      threeSceneRef.current.camera.position.x = desktop ? -1.05 : 0;
      threeSceneRef.current.camera.lookAt(desktop ? -0.85 : 0, -0.25, 0);
      threeSceneRef.current.camera.updateProjectionMatrix();
      threeSceneRef.current.renderer.setSize(w, h);
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      renderer.dispose();
      threeSceneRef.current = null;
    };
  }, [useProcedural]);

  // 3. Bi-directional scroll tracking
  useEffect(() => {
    const handleScroll = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const totalScrollableHeight = rect.height - window.innerHeight;
      if (totalScrollableHeight <= 0) return;

      const fraction = Math.min(Math.max(-rect.top / totalScrollableHeight, 0), 1);
      setScrollFraction(fraction);
      targetFrameRef.current = Math.min(
        Math.floor(fraction * (TOTAL_FRAMES - 1)),
        TOTAL_FRAMES - 1
      );
      onScrollProgress?.(fraction);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, [onScrollProgress]);

  // 4. LERP animation loop
  useEffect(() => {
    let animId: number;

    const renderFrame = () => {
      currentFrameRef.current += (targetFrameRef.current - currentFrameRef.current) * 0.15;
      const frameIdx = Math.round(currentFrameRef.current);

      if (!useProcedural && imageCanvasRef.current && framesRef.current.length > 0) {
        const canvas = imageCanvasRef.current;
        const ctx = canvas.getContext('2d');
        const img = framesRef.current[frameIdx] || framesRef.current[0];

        if (ctx && img && img.complete) {
          if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) {
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
          }

          ctx.fillStyle = CANVAS_BG_COLOR;
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          const isDesktop = window.innerWidth >= 1024;
          const hRatio = canvas.width / img.width;
          const vRatio = canvas.height / img.height;
          const ratio = Math.min(hRatio, vRatio) * (isDesktop ? 0.56 : 0.74);

          const centerShiftX = isDesktop
            ? canvas.width * 0.58 - (img.width * ratio) / 2
            : (canvas.width - img.width * ratio) / 2;
          const centerShiftY = isDesktop
            ? canvas.height * 0.48 - (img.height * ratio) / 2
            : (canvas.height - img.height * ratio) / 2;

          ctx.drawImage(
            img,
            0,
            0,
            img.width,
            img.height,
            centerShiftX,
            centerShiftY,
            img.width * ratio,
            img.height * ratio
          );
        }
      }

      if (useProcedural && threeSceneRef.current) {
        const { scene, camera, renderer, boxGroup, boxLid, booksGroup, particles } =
          threeSceneRef.current;
        const progress = currentFrameRef.current / (TOTAL_FRAMES - 1);

        boxGroup.rotation.y = Math.sin(progress * Math.PI) * 0.25 - 0.18;
        boxLid.rotation.x = -progress * Math.PI * 0.8;

        booksGroup.children.forEach((child, index) => {
          child.position.y = index * 0.34 + progress * 2.5 + Math.sin(progress * Math.PI) * 0.3;
          child.rotation.y = (index - 1) * 0.38 + progress * Math.PI * 0.28;
          child.rotation.z = Math.sin(progress * Math.PI + index) * 0.14;
          child.position.z = (index - 1) * 0.32 + progress * 0.55;
        });

        camera.position.y = 3.05 - progress * 0.55;
        camera.position.z = (window.innerWidth >= 1024 ? 10.6 : 11.4) - progress * 1.6;
        particles.rotation.y += 0.0018;

        renderer.render(scene, camera);
      }

      animId = requestAnimationFrame(renderFrame);
    };

    renderFrame();
    return () => cancelAnimationFrame(animId);
  }, [useProcedural]);

  return (
    <div ref={containerRef} className="relative h-[125vh] w-full bg-[#f5f5f7]">
      <div className="sticky top-0 h-screen w-full flex items-center justify-center overflow-hidden z-0">
        {isLoading && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#f5f5f7] text-[#1d1d1f]">
            <Sparkles className="w-6 h-6 text-[#1d1d1f] mb-3 animate-pulse" />
            <p className="font-heading text-sm font-medium tracking-tight">
              Loading box motion ({loadingProgress}%)
            </p>
            <div className="w-40 h-1 bg-[#e5e5ea] rounded-full mt-3 overflow-hidden">
              <div
                className="h-full bg-[#1d1d1f] transition-all duration-300"
                style={{ width: `${loadingProgress}%` }}
              />
            </div>
          </div>
        )}

        {!useProcedural && (
          <canvas
            ref={imageCanvasRef}
            className="w-full h-full object-contain pointer-events-none"
          />
        )}

        {useProcedural && (
          <canvas
            ref={threeCanvasRef}
            className="w-full h-full object-contain pointer-events-none"
          />
        )}

        {/* Right-edge Premotio-style precision scrub ruler */}
        <div className="flex max-lg:hidden fixed right-4 top-1/2 -translate-y-1/2 z-30 pointer-events-none">
          <AppRuler progress={scrollFraction} align="right" />
        </div>

        {/* Frosted-glass Mode Switcher Pill */}
        <button
          onClick={() => setUseProcedural(!useProcedural)}
          className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 h-9 px-4 rounded-full glass-capsule text-[12px] font-heading font-medium text-[#1d1d1f] hover:bg-white transition-all flex items-center gap-2 pointer-events-auto shadow-[0_4px_14px_rgba(0,0,0,0.06)] cursor-pointer"
          title="Switch between 3D WebGL Box and 2D Frame Sequence"
        >
          <Box className="w-3.5 h-3.5" />
          <span>{useProcedural ? 'Stage: 3D WebGL' : 'Stage: 2D Sequence'}</span>
        </button>
      </div>
    </div>
  );
};
