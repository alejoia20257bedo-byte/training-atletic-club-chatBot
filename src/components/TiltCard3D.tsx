import React, { useRef, useState } from "react";

interface TiltCard3DProps {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  as?: "div" | "section" | "article" | "form";
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void;
  role?: string;
  "aria-labelledby"?: string;
}

export default function TiltCard3D({
  children,
  className = "",
  maxTilt = 4,
  as = "div",
  onSubmit,
  role,
  "aria-labelledby": ariaLabelledBy,
}: TiltCard3DProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const [styleVars, setStyleVars] = useState<React.CSSProperties>({});

  function handlePointerMove(e: React.PointerEvent<HTMLElement>) {
    if (e.pointerType === "touch") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;

    const rotY = (px - 0.5) * 2 * maxTilt;
    const rotX = (0.5 - py) * 2 * maxTilt;

    setStyleVars({
      "--tilt-rx": `${rotX.toFixed(2)}deg`,
      "--tilt-ry": `${rotY.toFixed(2)}deg`,
      "--spot-x": `${(px * 100).toFixed(1)}%`,
      "--spot-y": `${(py * 100).toFixed(1)}%`,
      "--spot-opacity": "1",
    } as React.CSSProperties);
  }

  function handlePointerLeave() {
    setStyleVars({
      "--tilt-rx": "0deg",
      "--tilt-ry": "0deg",
      "--spot-opacity": "0",
    } as React.CSSProperties);
  }

  const sharedProps = {
    ref: containerRef as React.RefObject<never>,
    className: `tilt-card-3d ${className}`.trim(),
    style: styleVars,
    onPointerMove: handlePointerMove,
    onPointerLeave: handlePointerLeave,
    role,
    "aria-labelledby": ariaLabelledBy,
  };

  if (as === "form") {
    return (
      <form {...sharedProps} onSubmit={onSubmit}>
        <span className="tilt-sheen" aria-hidden="true" />
        {children}
      </form>
    );
  }

  if (as === "section") {
    return (
      <section {...sharedProps}>
        <span className="tilt-sheen" aria-hidden="true" />
        {children}
      </section>
    );
  }

  if (as === "article") {
    return (
      <article {...sharedProps}>
        <span className="tilt-sheen" aria-hidden="true" />
        {children}
      </article>
    );
  }

  return (
    <div {...sharedProps}>
      <span className="tilt-sheen" aria-hidden="true" />
      {children}
    </div>
  );
}
