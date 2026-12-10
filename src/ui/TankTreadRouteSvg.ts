/**
 * Crisp pure-vector SVG military tank-tread route generator (inspired by heavy
 * interlocking chevron & block armored lugs).
 *
 * Renders twin parallel tank track bands rotated accurately along straight or
 * quadratic Bezier paths with smooth soft-fade SVG masks at both endpoints so
 * tracks blend naturally into map cards and hexagonal stage nodes at any DPI.
 */

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface TankTreadSegmentOptions {
  /** Unique DOM id suffix for the segment's end-fade SVG linearGradient & mask */
  readonly id: string;
  /** CSS class string placed on the segment `<g>` wrapper (e.g. `is-unlocked`, `is-locked`) */
  readonly className: string;
  /** Distance between left and right parallel track centerlines (in SVG user units) */
  readonly trackSeparation: number;
  /** Width of each individual tread band (in SVG user units) */
  readonly treadWidth: number;
  /** Center-to-center pitch between consecutive tread lugs along the path */
  readonly treadPitch: number;
  /** Normalized fade fraction at start and end of segment (0..0.45) */
  readonly endFadeRatio: number;
  /** Fill color for the tread lugs (supports CSS colors or `var(--...)`) */
  readonly fillColor: string;
  /** Subtle dark drop-shadow fill beneath lugs for contrast over grid/contours */
  readonly shadowColor: string;
  /** Overall segment opacity (0..1) */
  readonly opacity: number;
}

interface SampledPose {
  readonly x: number;
  readonly y: number;
  readonly angleDeg: number;
  readonly nx: number;
  readonly ny: number;
}

/**
 * Builds a single interlocking heavy military tread lug `<path>` centered at `(0, 0)`
 * facing along `+X` (length ~pitch, width `w`), combining bold outer shoulder blocks
 * with an angled central chevron/diamond lug (matching armored military track geometry).
 */
function buildSingleLugLocalPath(halfLen: number, halfW: number): string {
  const xL = halfLen;
  const xM = halfLen * 0.24;
  const wOut = halfW;
  const wMid = halfW * 0.42;
  const wCore = halfW * 0.34;
  const f = (n: number): string => n.toFixed(2);

  // 1. Top heavy angled shoulder block
  const topBlock = `M ${f(-xL * 0.86)},${f(-wOut)} L ${f(xL * 0.56)},${f(-wOut)} L ${f(xL * 0.88)},${f(-wMid)} L ${f(-xL * 0.46)},${f(-wMid)} Z`;
  // 2. Bottom staggered heavy angled shoulder block
  const botBlock = `M ${f(-xL * 0.56)},${f(wMid)} L ${f(xL * 0.86)},${f(wMid)} L ${f(xL * 0.46)},${f(wOut)} L ${f(-xL * 0.88)},${f(wOut)} Z`;
  // 3. Bold interlocking central military chevron/diamond cleat
  const coreBlock = `M ${f(-xL * 0.72)},${f(-wCore)} L ${f(xM)},${f(-wCore)} L ${f(xL * 0.82)},0 L ${f(xM)},${f(wCore)} L ${f(-xL * 0.72)},${f(wCore)} L ${f(-xM * 0.45)},0 Z`;

  return `${topBlock} ${botBlock} ${coreBlock}`;
}

function sampleStraightPoses(
  start: Point2D,
  end: Point2D,
  pitch: number,
  trimEnds: number
): { poses: SampledPose[]; p0: Point2D; p1: Point2D } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const totalLen = Math.hypot(dx, dy);
  if (totalLen <= trimEnds * 2 + pitch * 0.5) {
    return { poses: [], p0: start, p1: end };
  }

  const ux = dx / totalLen;
  const uy = dy / totalLen;
  const nx = -uy;
  const ny = ux;
  const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;

  const p0 = { x: start.x + ux * trimEnds, y: start.y + uy * trimEnds };
  const p1 = { x: end.x - ux * trimEnds, y: end.y - uy * trimEnds };
  const usableLen = totalLen - trimEnds * 2;
  const steps = Math.max(2, Math.floor(usableLen / pitch));
  const actualPitch = usableLen / steps;

  const poses: SampledPose[] = [];
  for (let i = 0; i <= steps; i++) {
    const d = i * actualPitch;
    poses.push({
      x: p0.x + ux * d,
      y: p0.y + uy * d,
      angleDeg,
      nx,
      ny,
    });
  }
  return { poses, p0, p1 };
}

function sampleQuadraticPoses(
  p0: Point2D,
  ctrl: Point2D,
  p2: Point2D,
  pitch: number
): SampledPose[] {
  // Build arc-length lookup table along the quadratic Bezier curve
  const lutCount = 72;
  const pts: Point2D[] = [];
  const cumLen: number[] = [0];

  for (let i = 0; i <= lutCount; i++) {
    const t = i / lutCount;
    const inv = 1 - t;
    const x = inv * inv * p0.x + 2 * inv * t * ctrl.x + t * t * p2.x;
    const y = inv * inv * p0.y + 2 * inv * t * ctrl.y + t * t * p2.y;
    pts.push({ x, y });
    if (i > 0) {
      const prev = pts[i - 1];
      cumLen.push(cumLen[i - 1] + Math.hypot(x - prev.x, y - prev.y));
    }
  }

  const totalLen = cumLen[lutCount];
  if (totalLen < pitch) {
    return [];
  }

  const steps = Math.max(3, Math.floor(totalLen / pitch));
  const actualPitch = totalLen / steps;
  const poses: SampledPose[] = [];
  let lutIdx = 0;

  for (let i = 0; i <= steps; i++) {
    const targetDist = i * actualPitch;
    while (lutIdx < lutCount - 1 && cumLen[lutIdx + 1] < targetDist) {
      lutIdx++;
    }
    const segStart = cumLen[lutIdx];
    const segEnd = cumLen[lutIdx + 1];
    const localAlpha =
      segEnd > segStart ? (targetDist - segStart) / (segEnd - segStart) : 0;
    const t = (lutIdx + localAlpha) / lutCount;
    const inv = 1 - t;

    const x = inv * inv * p0.x + 2 * inv * t * ctrl.x + t * t * p2.x;
    const y = inv * inv * p0.y + 2 * inv * t * ctrl.y + t * t * p2.y;

    // Exact analytic tangent derivative of quadratic Bezier
    const tx = 2 * inv * (ctrl.x - p0.x) + 2 * t * (p2.x - ctrl.x);
    const ty = 2 * inv * (ctrl.y - p0.y) + 2 * t * (p2.y - ctrl.y);
    const tLen = Math.hypot(tx, ty) || 1;
    const ux = tx / tLen;
    const uy = ty / tLen;

    poses.push({
      x,
      y,
      angleDeg: (Math.atan2(uy, ux) * 180) / Math.PI,
      nx: -uy,
      ny: ux,
    });
  }

  return poses;
}

function assembleTwinTrackSvg(
  poses: readonly SampledPose[],
  fadeStart: Point2D,
  fadeEnd: Point2D,
  opts: TankTreadSegmentOptions
): { defs: string; markup: string } {
  if (poses.length === 0) {
    return { defs: '', markup: '' };
  }

  const halfSep = opts.trackSeparation * 0.5;
  const halfW = opts.treadWidth * 0.5;
  const halfLen = opts.treadPitch * 0.36;
  const lugPath = buildSingleLugLocalPath(halfLen, halfW);

  const gradId = `tread-fade-grad-${opts.id}`;
  const maskId = `tread-fade-mask-${opts.id}`;
  const lugDefId = `tread-lug-${opts.id}`;

  const fadePct = Math.round(Math.max(0.05, Math.min(0.42, opts.endFadeRatio)) * 100);
  const fadeEndPct = 100 - fadePct;

  const defs = `
    <path id="${lugDefId}" d="${lugPath}" />
    <linearGradient
      id="${gradId}"
      gradientUnits="userSpaceOnUse"
      x1="${fadeStart.x.toFixed(1)}"
      y1="${fadeStart.y.toFixed(1)}"
      x2="${fadeEnd.x.toFixed(1)}"
      y2="${fadeEnd.y.toFixed(1)}"
    >
      <stop offset="0%" stop-color="#000000" />
      <stop offset="${fadePct}%" stop-color="#ffffff" />
      <stop offset="${fadeEndPct}%" stop-color="#ffffff" />
      <stop offset="100%" stop-color="#000000" />
    </linearGradient>
    <mask id="${maskId}" maskUnits="userSpaceOnUse">
      <rect x="-1000" y="-1000" width="4000" height="4000" fill="url(#${gradId})" />
    </mask>
  `;

  const stamps: string[] = [];
  for (let i = 0; i < poses.length; i++) {
    const pose = poses[i];
    const ang = pose.angleDeg.toFixed(2);

    // Left parallel track band
    const lx = (pose.x - pose.nx * halfSep).toFixed(2);
    const ly = (pose.y - pose.ny * halfSep).toFixed(2);
    stamps.push(
      `<use href="#${lugDefId}" transform="translate(${lx},${ly}) rotate(${ang})" />`
    );

    // Right parallel track band (half-pitch staggered via midpoint interpolation for authentic caterpillar look)
    if (i < poses.length - 1) {
      const next = poses[i + 1];
      const mx = (pose.x + next.x) * 0.5;
      const my = (pose.y + next.y) * 0.5;
      const mnx = (pose.nx + next.nx) * 0.5;
      const mny = (pose.ny + next.ny) * 0.5;
      const rx = (mx + mnx * halfSep).toFixed(2);
      const ry = (my + mny * halfSep).toFixed(2);
      stamps.push(
        `<use href="#${lugDefId}" transform="translate(${rx},${ry}) rotate(${ang})" />`
      );
    }
  }

  const stampsStr = stamps.join('');
  const markup = `
    <g
      class="tank-tread-route-segment ${opts.className}"
      data-tread-segment="${opts.id}"
      mask="url(#${maskId})"
      opacity="${opts.opacity.toFixed(3)}"
    >
      <g class="tank-tread-shadow" fill="${opts.shadowColor}" transform="translate(0, 1.5)">
        ${stampsStr}
      </g>
      <g class="tank-tread-fill" fill="${opts.fillColor}">
        ${stampsStr}
      </g>
    </g>
  `;

  return { defs, markup };
}

/**
 * Generates SVG `<defs>` and `<g>` markup for a straight twin-band military tank tread connector.
 */
export function buildStraightTankTreadSegmentSvg(
  start: Point2D,
  end: Point2D,
  trimEnds: number,
  opts: TankTreadSegmentOptions
): { defs: string; markup: string } {
  const { poses, p0, p1 } = sampleStraightPoses(start, end, opts.treadPitch, trimEnds);
  return assembleTwinTrackSvg(poses, p0, p1, opts);
}

/**
 * Generates SVG `<defs>` and `<g>` markup for a smooth quadratic-curved twin-band tank tread connector.
 */
export function buildCurvedTankTreadSegmentSvg(
  start: Point2D,
  control: Point2D,
  end: Point2D,
  opts: TankTreadSegmentOptions
): { defs: string; markup: string } {
  const poses = sampleQuadraticPoses(start, control, end, opts.treadPitch);
  return assembleTwinTrackSvg(poses, start, end, opts);
}
