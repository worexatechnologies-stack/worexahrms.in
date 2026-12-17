'use client';

import React, { useEffect, useRef } from 'react';

interface CharacterRigState {
  x: number;
  y: number;
}

interface LoginCharactersProps {
  focusTarget?: 'none' | 'email' | 'password';
  isPasswordVisible?: boolean;
}

const LERP = 0.14;

function clampUnit(dx: number, dy: number, radius = 210): { nx: number; ny: number } {
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return { nx: 0, ny: 0 };
  const strength = Math.min(1, dist / radius);
  return {
    nx: (dx / dist) * strength,
    ny: (dy / dist) * strength,
  };
}

export default function LoginCharacters({
  focusTarget = 'none',
  isPasswordVisible = false,
}: LoginCharactersProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const purpleBodyRef = useRef<SVGGElement | null>(null);
  const purpleFaceRef = useRef<SVGGElement | null>(null);
  const purplePupilLeftRef = useRef<SVGCircleElement | null>(null);
  const purplePupilRightRef = useRef<SVGCircleElement | null>(null);

  const blackBodyRef = useRef<SVGGElement | null>(null);
  const blackFaceRef = useRef<SVGGElement | null>(null);
  const blackPupilLeftRef = useRef<SVGCircleElement | null>(null);
  const blackPupilRightRef = useRef<SVGCircleElement | null>(null);

  const orangeBodyRef = useRef<SVGGElement | null>(null);
  const orangeFaceRef = useRef<SVGGElement | null>(null);

  const yellowBodyRef = useRef<SVGGElement | null>(null);
  const yellowFaceRef = useRef<SVGGElement | null>(null);

  // Target pointer in SVG viewBox coordinates (460 x 440)
  const pointerTargetRef = useRef<CharacterRigState>({ x: 380, y: 210 });
  const hasMouseMovedRef = useRef(false);

  const stateRef = useRef({
    purple: { x: 0, y: 0 },
    black: { x: 0, y: 0 },
    orange: { x: 0, y: 0 },
    yellow: { x: 0, y: 0 },
  });

  useEffect(() => {
    if (hasMouseMovedRef.current) return;
    if (focusTarget === 'email') {
      pointerTargetRef.current = { x: 520, y: 185 };
    } else if (focusTarget === 'password') {
      pointerTargetRef.current = isPasswordVisible
        ? { x: 60, y: 120 }
        : { x: 520, y: 245 };
    } else {
      pointerTargetRef.current = { x: 350, y: 215 };
    }
  }, [focusTarget, isPasswordVisible]);

  useEffect(() => {
    let rafId = 0;

    const updateTargetFromClient = (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const svgX = ((clientX - rect.left) / rect.width) * 460;
      const svgY = ((clientY - rect.top) / rect.height) * 440;
      pointerTargetRef.current = { x: svgX, y: svgY };
      hasMouseMovedRef.current = true;
    };

    const onMouseMove = (e: MouseEvent) => {
      updateTargetFromClient(e.clientX, e.clientY);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) {
        updateTargetFromClient(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const onMouseLeave = () => {
      hasMouseMovedRef.current = false;
      pointerTargetRef.current = { x: 350, y: 215 };
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);

    const tick = () => {
      const target = pointerTargetRef.current;
      const s = stateRef.current;

      // 1. Purple character (anchor: 226, 126)
      const pVec = clampUnit(target.x - 226, target.y - 126, 220);
      s.purple.x += (pVec.nx - s.purple.x) * LERP;
      s.purple.y += (pVec.ny - s.purple.y) * LERP;
      if (purpleBodyRef.current && purpleFaceRef.current) {
        const tilt = s.purple.x * 2.2;
        const tx = s.purple.x * 4.5;
        const ty = s.purple.y * 2.5;
        purpleBodyRef.current.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) rotate(${tilt.toFixed(2)}deg)`;
        purpleFaceRef.current.style.transform = `translate(${(s.purple.x * 7).toFixed(2)}px, ${(s.purple.y * 5.5).toFixed(2)}px)`;
      }
      if (purplePupilLeftRef.current && purplePupilRightRef.current) {
        const px = (s.purple.x * 2.3).toFixed(2);
        const py = (s.purple.y * 2.3).toFixed(2);
        purplePupilLeftRef.current.setAttribute('transform', `translate(${px}, ${py})`);
        purplePupilRightRef.current.setAttribute('transform', `translate(${px}, ${py})`);
      }

      // 2. Black character (anchor: 292, 207)
      const bVec = clampUnit(target.x - 292, target.y - 207, 200);
      s.black.x += (bVec.nx - s.black.x) * LERP;
      s.black.y += (bVec.ny - s.black.y) * LERP;
      if (blackBodyRef.current && blackFaceRef.current) {
        const tilt = s.black.x * 2.6;
        const tx = s.black.x * 4;
        const ty = s.black.y * 2.2;
        blackBodyRef.current.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) rotate(${tilt.toFixed(2)}deg)`;
        blackFaceRef.current.style.transform = `translate(${(s.black.x * 6).toFixed(2)}px, ${(s.black.y * 5).toFixed(2)}px)`;
      }
      if (blackPupilLeftRef.current && blackPupilRightRef.current) {
        const px = (s.black.x * 3).toFixed(2);
        const py = (s.black.y * 3).toFixed(2);
        blackPupilLeftRef.current.setAttribute('transform', `translate(${px}, ${py})`);
        blackPupilRightRef.current.setAttribute('transform', `translate(${px}, ${py})`);
      }

      // 3. Orange semicircle (anchor: 191, 324)
      const oVec = clampUnit(target.x - 191, target.y - 324, 210);
      s.orange.x += (oVec.nx - s.orange.x) * LERP;
      s.orange.y += (oVec.ny - s.orange.y) * LERP;
      if (orangeBodyRef.current && orangeFaceRef.current) {
        const tilt = s.orange.x * 1.8;
        const tx = s.orange.x * 4;
        const ty = s.orange.y * 2;
        orangeBodyRef.current.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) rotate(${tilt.toFixed(2)}deg)`;
        orangeFaceRef.current.style.transform = `translate(${(s.orange.x * 11).toFixed(2)}px, ${(s.orange.y * 6.5).toFixed(2)}px)`;
      }

      // 4. Yellow arch (anchor: 336, 274)
      const yVec = clampUnit(target.x - 336, target.y - 274, 200);
      s.yellow.x += (yVec.nx - s.yellow.x) * LERP;
      s.yellow.y += (yVec.ny - s.yellow.y) * LERP;
      if (yellowBodyRef.current && yellowFaceRef.current) {
        const tilt = s.yellow.x * 2.4;
        const tx = s.yellow.x * 4.2;
        const ty = s.yellow.y * 2.2;
        yellowBodyRef.current.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) rotate(${tilt.toFixed(2)}deg)`;
        yellowFaceRef.current.style.transform = `translate(${(s.yellow.x * 7.5).toFixed(2)}px, ${(s.yellow.y * 5.5).toFixed(2)}px)`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('mouseleave', onMouseLeave);
    };
  }, []);

  return (
    <div className="relative flex h-full w-full items-center justify-center select-none">
      <svg
        ref={svgRef}
        viewBox="0 0 460 440"
        className="w-full max-w-[440px] h-auto overflow-visible"
        role="img"
        aria-label="Playful geometric characters following your cursor"
      >
        {/* 1. Back-left: Tall Purple Rectangle */}
        <g
          ref={purpleBodyRef}
          style={{ transformOrigin: '211px 370px', willChange: 'transform' }}
        >
          <rect x="148" y="104" width="126" height="266" fill="#6C38FF" />
          <g ref={purpleFaceRef} style={{ willChange: 'transform' }}>
            {/* Left Eye */}
            <circle cx="207" cy="124" r="5.5" fill="#FFFFFF" />
            <circle ref={purplePupilLeftRef} cx="207" cy="124" r="2.6" fill="#141519" />
            {/* Right Eye */}
            <circle cx="245" cy="124" r="5.5" fill="#FFFFFF" />
            <circle ref={purplePupilRightRef} cx="245" cy="124" r="2.6" fill="#141519" />
            {/* Vertical Mouth / Nose Bar */}
            <rect x="223" y="126" width="6.2" height="23" fill="#141519" />
          </g>
        </g>

        {/* 2. Middle: Black Vertical Rectangle */}
        <g
          ref={blackBodyRef}
          style={{ transformOrigin: '275px 370px', willChange: 'transform' }}
        >
          <rect x="238" y="188" width="74" height="182" fill="#1B1C20" />
          <g ref={blackFaceRef} style={{ willChange: 'transform' }}>
            {/* Left Eye */}
            <circle cx="285" cy="207" r="7.2" fill="#FFFFFF" />
            <circle ref={blackPupilLeftRef} cx="286" cy="207" r="3.4" fill="#141519" />
            {/* Right Eye (slightly overlapping right edge like reference) */}
            <circle cx="307" cy="207" r="7.2" fill="#FFFFFF" />
            <circle ref={blackPupilRightRef} cx="308" cy="207" r="3.4" fill="#141519" />
          </g>
        </g>

        {/* 3. Front-left: Orange Semicircle */}
        <g
          ref={orangeBodyRef}
          style={{ transformOrigin: '174px 370px', willChange: 'transform' }}
        >
          <path d="M 70 370 A 104 104 0 0 1 278 370 Z" fill="#FF7629" />
          <g ref={orangeFaceRef} style={{ willChange: 'transform' }}>
            <circle cx="166" cy="322" r="5.5" fill="#141519" />
            <circle cx="216" cy="322" r="5.5" fill="#141519" />
            <path d="M 180.5 333 A 10.5 10.5 0 0 0 201.5 333 Z" fill="#141519" />
          </g>
        </g>

        {/* 4. Front-right: Yellow Arch */}
        <g
          ref={yellowBodyRef}
          style={{ transformOrigin: '338px 370px', willChange: 'transform' }}
        >
          <path
            d="M 290 370 L 290 270 A 48 48 0 0 1 386 270 L 386 370 Z"
            fill="#E8CE14"
          />
          <g ref={yellowFaceRef} style={{ willChange: 'transform' }}>
            <circle cx="328" cy="266" r="3.6" fill="#141519" />
            <rect x="330" y="285" width="76" height="3.8" fill="#141519" />
          </g>
        </g>
      </svg>
    </div>
  );
}
