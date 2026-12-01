import { useEffect, useRef } from "react";

interface RingSpec {
  x: number;
  y: number;
  z: number;
  radius: number;
  thickness: number;
  rotX: number;
  rotY: number;
  speedX: number;
  speedY: number;
  redRim: boolean;
}

const RINGS: RingSpec[] = [
  {
    x: -340,
    y: -130,
    z: 420,
    radius: 175,
    thickness: 14,
    rotX: 0.75,
    rotY: 0.4,
    speedX: 0.00018,
    speedY: 0.00024,
    redRim: true,
  },
  {
    x: 370,
    y: 95,
    z: 520,
    radius: 215,
    thickness: 16,
    rotX: 1.05,
    rotY: -0.55,
    speedX: -0.00014,
    speedY: 0.0002,
    redRim: true,
  },
  {
    x: 40,
    y: -250,
    z: 680,
    radius: 135,
    thickness: 10,
    rotX: 0.52,
    rotY: 0.9,
    speedX: 0.00012,
    speedY: -0.00016,
    redRim: false,
  },
];

export default function AmbientCanvas3D() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pointer = { targetX: 0, targetY: 0, x: 0, y: 0 };
    let rafId = 0;

    function resize() {
      if (!canvas || !ctx) return;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function project(
      px: number,
      py: number,
      pz: number,
      camX: number,
      camY: number
    ) {
      const fov = 720;
      const depth = Math.max(80, pz + 240);
      const scale = fov / depth;
      return {
        x: width * 0.5 + (px - camX) * scale,
        y: height * 0.5 + (py - camY) * scale,
        scale,
      };
    }

    function drawPerspectiveGrid(camX: number, camY: number, time: number) {
      if (!ctx) return;
      const floorY = 230;
      const cols = 14;
      const rows = 10;
      const spacingX = 125;
      const spacingZ = 95;
      const driftZ = reducedMotion ? 0 : (time * 0.015) % spacingZ;

      ctx.save();
      ctx.lineWidth = 1;

      // Longitudinal receding lines
      for (let i = -cols / 2; i <= cols / 2; i++) {
        const wx = i * spacingX;
        const pNear = project(wx, floorY, 60, camX, camY);
        const pFar = project(wx, floorY, rows * spacingZ + 60, camX, camY);

        const grad = ctx.createLinearGradient(pNear.x, pNear.y, pFar.x, pFar.y);
        const isCenter = i === 0;
        if (isCenter) {
          grad.addColorStop(0, "rgba(229, 43, 37, 0.22)");
          grad.addColorStop(0.55, "rgba(229, 43, 37, 0.08)");
          grad.addColorStop(1, "rgba(229, 43, 37, 0)");
        } else {
          grad.addColorStop(0, "rgba(255, 255, 255, 0.08)");
          grad.addColorStop(0.6, "rgba(255, 255, 255, 0.03)");
          grad.addColorStop(1, "rgba(255, 255, 255, 0)");
        }
        ctx.strokeStyle = grad;
        ctx.beginPath();
        ctx.moveTo(pNear.x, pNear.y);
        ctx.lineTo(pFar.x, pFar.y);
        ctx.stroke();
      }

      // Horizontal depth lines
      for (let r = 0; r < rows; r++) {
        const wz = r * spacingZ + 70 - driftZ;
        if (wz < 40) continue;
        const fade = Math.max(0, 1 - wz / (rows * spacingZ + 90));
        const pLeft = project(-(cols / 2) * spacingX, floorY, wz, camX, camY);
        const pRight = project((cols / 2) * spacingX, floorY, wz, camX, camY);

        const grad = ctx.createLinearGradient(pLeft.x, pLeft.y, pRight.x, pRight.y);
        grad.addColorStop(0, "rgba(255, 255, 255, 0)");
        grad.addColorStop(0.32, `rgba(255, 255, 255, ${(fade * 0.065).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(229, 43, 37, ${(fade * 0.14).toFixed(3)})`);
        grad.addColorStop(0.68, `rgba(255, 255, 255, ${(fade * 0.065).toFixed(3)})`);
        grad.addColorStop(1, "rgba(255, 255, 255, 0)");

        ctx.strokeStyle = grad;
        ctx.beginPath();
        ctx.moveTo(pLeft.x, pLeft.y);
        ctx.lineTo(pRight.x, pRight.y);
        ctx.stroke();
      }

      ctx.restore();
    }

    function drawRing(ring: RingSpec, camX: number, camY: number, time: number) {
      if (!ctx) return;
      const segments = 56;
      const rx = ring.rotX + (reducedMotion ? 0 : time * ring.speedX) + pointer.y * 0.16;
      const ry = ring.rotY + (reducedMotion ? 0 : time * ring.speedY) + pointer.x * 0.22;
      const cosX = Math.cos(rx);
      const sinX = Math.sin(rx);
      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);

      const floatY = reducedMotion ? 0 : Math.sin(time * 0.00055 + ring.x) * 10;

      const pts: Array<{ x: number; y: number; z: number; scale: number }> = [];
      for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        const lx = Math.cos(theta) * ring.radius;
        const ly = Math.sin(theta) * ring.radius;
        const lz = 0;

        // Rotate around X
        const y1 = ly * cosX - lz * sinX;
        const z1 = ly * sinX + lz * cosX;
        // Rotate around Y
        const x2 = lx * cosY + z1 * sinY;
        const z2 = -lx * sinY + z1 * cosY;

        const p = project(ring.x + x2, ring.y + floatY + y1, ring.z + z2, camX, camY);
        pts.push({ x: p.x, y: p.y, z: z2, scale: p.scale });
      }

      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Pass 1: Matte obsidian body stroke
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
        else ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.lineWidth = Math.max(6, ring.thickness * pts[0].scale);
      ctx.strokeStyle = "rgba(18, 18, 20, 0.72)";
      ctx.stroke();

      // Pass 2: Specular & faint athletic-red rim lighting segments
      for (let i = 0; i < segments; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const depthFactor = (a.z + ring.radius) / (ring.radius * 2); // 0 back -> 1 front
        const rimAlpha = Math.max(0.03, depthFactor * 0.24);

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);

        if (ring.redRim && depthFactor > 0.52) {
          ctx.lineWidth = Math.max(1.2, 2.2 * a.scale);
          ctx.strokeStyle = `rgba(229, 43, 37, ${(rimAlpha * 1.35).toFixed(3)})`;
        } else {
          ctx.lineWidth = Math.max(0.8, 1.3 * a.scale);
          ctx.strokeStyle = `rgba(255, 255, 255, ${(rimAlpha * 0.55).toFixed(3)})`;
        }
        ctx.stroke();
      }

      ctx.restore();
    }

    function renderFrame(time: number) {
      if (!ctx) return;

      // Smooth exponential parallax damping
      pointer.x += (pointer.targetX - pointer.x) * 0.06;
      pointer.y += (pointer.targetY - pointer.y) * 0.06;

      ctx.clearRect(0, 0, width, height);

      // Subtle smoky charcoal spotlight & faint crimson halo behind center console
      const spotlight = ctx.createRadialGradient(
        width * 0.5 + pointer.x * 28,
        height * 0.42 + pointer.y * 20,
        20,
        width * 0.5,
        height * 0.45,
        Math.max(width, height) * 0.62
      );
      spotlight.addColorStop(0, "rgba(28, 24, 24, 0.78)");
      spotlight.addColorStop(0.35, "rgba(18, 18, 18, 0.45)");
      spotlight.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = spotlight;
      ctx.fillRect(0, 0, width, height);

      const camX = pointer.x * 54;
      const camY = pointer.y * 32;

      drawPerspectiveGrid(camX, camY, time);

      // Sort back-to-front by Z
      const ordered = [...RINGS].sort((a, b) => b.z - a.z);
      for (const ring of ordered) {
        drawRing(ring, camX, camY, time);
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    }

    function handlePointerMove(e: PointerEvent) {
      if (reducedMotion) return;
      pointer.targetX = (e.clientX / Math.max(1, width) - 0.5) * 2;
      pointer.targetY = (e.clientY / Math.max(1, height) - 0.5) * 2;
    }

    function handleMotionChange(e: MediaQueryListEvent) {
      reducedMotion = e.matches;
      window.cancelAnimationFrame(rafId);
      if (reducedMotion) {
        pointer.targetX = 0;
        pointer.targetY = 0;
        pointer.x = 0;
        pointer.y = 0;
        renderFrame(0);
      } else {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    }

    resize();
    renderFrame(0);

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    motionQuery.addEventListener("change", handleMotionChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", handlePointerMove);
      motionQuery.removeEventListener("change", handleMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="ambient-3d-canvas"
      aria-hidden="true"
    />
  );
}
