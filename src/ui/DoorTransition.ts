import { GAME_CONFIG } from '../config/gameConfig';

interface Point2D {
  readonly x: number;
  readonly y: number;
}

/**
 * Computes exact mitered parallel offset vertices for a vertical/diagonal polyline.
 * Positive `offset` shifts to the right (+X); negative `offset` shifts to the left (-X).
 */
function offsetSeamPolyline(
  points: readonly Point2D[],
  offset: number
): Point2D[] {
  const count = points.length;
  if (count < 2) {
    return [...points];
  }

  // Build shifted infinite lines for each segment (right-hand normal for downward path = (+dy/L, -dx/L))
  const lines: Array<{ p: Point2D; d: Point2D }> = [];
  for (let i = 0; i < count - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Downward segment (dy > 0): right-hand normal points toward +X
    const nx = dy / len;
    const ny = -dx / len;
    lines.push({
      p: { x: a.x + nx * offset, y: a.y + ny * offset },
      d: { x: dx, y: dy },
    });
  }

  const result: Point2D[] = [];
  // First point: start of first shifted segment
  result.push(lines[0].p);

  // Interior vertices: exact intersection of adjacent shifted lines
  for (let i = 0; i < lines.length - 1; i++) {
    const l1 = lines[i];
    const l2 = lines[i + 1];
    const det = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
    if (Math.abs(det) < 1e-4) {
      result.push({ x: points[i + 1].x + offset, y: points[i + 1].y });
      continue;
    }
    const rx = l2.p.x - l1.p.x;
    const ry = l2.p.y - l1.p.y;
    const t = (rx * l2.d.y - ry * l2.d.x) / det;
    result.push({
      x: l1.p.x + l1.d.x * t,
      y: l1.p.y + l1.d.y * t,
    });
  }

  // Last point: end of last shifted segment
  const lastLine = lines[lines.length - 1];
  result.push({
    x: lastLine.p.x + lastLine.d.x,
    y: lastLine.p.y + lastLine.d.y,
  });

  return result;
}

function toSvgPoints(points: readonly Point2D[]): string {
  return points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
}

function buildRivetSVG(
  cx: number,
  cy: number,
  radius: number,
  gradId: string
): string {
  const r = radius.toFixed(2);
  const shadowR = (radius * 1.24).toFixed(2);
  const specR = (radius * 0.34).toFixed(2);
  const x = cx.toFixed(2);
  const y = cy.toFixed(2);
  const sx = (cx + radius * 0.16).toFixed(2);
  const sy = (cy + radius * 0.24).toFixed(2);
  const hx = (cx - radius * 0.28).toFixed(2);
  const hy = (cy - radius * 0.28).toFixed(2);
  return `
    <circle cx="${sx}" cy="${sy}" r="${shadowR}" fill="rgba(5, 9, 14, 0.78)" />
    <circle cx="${x}" cy="${y}" r="${r}" fill="url(#${gradId})" stroke="#0f1722" stroke-width="1.2" />
    <circle cx="${hx}" cy="${hy}" r="${specR}" fill="rgba(226, 238, 248, 0.65)" />
  `;
}

function sampleRivetsAlongCenterline(
  centerline: readonly Point2D[],
  viewportHeight: number,
  rivetRadius: number,
  gradId: string
): string {
  const rivets: Point2D[] = [];
  const minY = -rivetRadius * 2;
  const maxY = viewportHeight + rivetRadius * 2;

  for (let i = 0; i < centerline.length - 1; i++) {
    const a = centerline[i];
    const b = centerline[i + 1];
    const isTopSeg = i === 0;
    const isBottomSeg = i === centerline.length - 2;
    const segStart = isTopSeg
      ? { x: a.x, y: Math.max(a.y, rivetRadius * 2.2) }
      : a;
    const segEnd = isBottomSeg
      ? { x: b.x, y: Math.min(b.y, viewportHeight - rivetRadius * 2.2) }
      : b;

    const segLen = Math.hypot(segEnd.x - segStart.x, segEnd.y - segStart.y);
    const desiredSpacing = Math.max(46, Math.min(viewportHeight * 0.095, 76));
    const steps = Math.max(2, Math.round(segLen / desiredSpacing));

    const startIdx = i === 0 ? 0 : 1;
    for (let s = startIdx; s <= steps; s++) {
      const t = s / steps;
      const px = segStart.x + (segEnd.x - segStart.x) * t;
      const py = segStart.y + (segEnd.y - segStart.y) * t;
      if (py >= minY && py <= maxY) {
        rivets.push({ x: px, y: py });
      }
    }
  }

  return rivets
    .map((pt) => buildRivetSVG(pt.x, pt.y, rivetRadius, gradId))
    .join('');
}

/**
 * Fullscreen Heavy Armored Blast Door Transition (`MENU -> GARAGE` and `GARAGE -> PLAYING`).
 * - Pure Visual/UI overlay with strict input locking (blocks clicks & hotkeys during transit).
 * - Renders two interlocking gunmetal-steel blast door leaves in viewport-matched SVG geometry
 *   so the trapezoidal seam locks 100% airtight with zero gap at any screen ratio, while rivets
 *   and the 3-spoke locking wheel remain perfectly circular.
 * - Sequence (all timings/easings from `GAME_CONFIG.transitions.blastDoor`):
 *   Close slam -> single heavy impact screen shake + wheel lock + `onClosed()` scene swap ->
 *   Hold closed -> Open reveal -> Hide overlay & restore input -> `onComplete()`.
 */
export class DoorTransition {
  private readonly root: HTMLDivElement;
  private readonly stageEl: HTMLDivElement;
  private readonly leftLeafEl: HTMLDivElement;
  private readonly rightLeafEl: HTMLDivElement;
  private readonly loadingBadgeEl: HTMLDivElement;
  private wheelGroupEl: SVGGElement | null = null;

  private readonly timers: number[] = [];
  private active = false;
  private disposed = false;
  private playSeq = 0;

  private builtWidth = 0;
  private builtHeight = 0;
  private leftTravelPx = 900;
  private rightTravelPx = 900;

  private readonly blockKeyBound: (e: KeyboardEvent) => void;
  private readonly blockPointerBound: (e: Event) => void;
  private readonly onResizeBound: () => void;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'blast-door-root hidden';
    this.root.dataset.transition = 'blast-door';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = `
      <div class="blast-door-stage" data-door="stage">
        <div class="blast-door-leaf blast-door-leaf-right" data-door="leaf-right"></div>
        <div class="blast-door-leaf blast-door-leaf-left" data-door="leaf-left"></div>
      </div>
      <div class="blast-door-loading-badge hidden" data-door="loading-badge">
        <span class="blast-door-loading-dot" aria-hidden="true"></span>
        <span class="blast-door-loading-text">ĐANG TẢI ĐỊA HÌNH...</span>
      </div>
    `;
    container.appendChild(this.root);

    this.stageEl = this.root.querySelector<HTMLDivElement>('[data-door="stage"]')!;
    this.leftLeafEl = this.root.querySelector<HTMLDivElement>(
      '[data-door="leaf-left"]'
    )!;
    this.rightLeafEl = this.root.querySelector<HTMLDivElement>(
      '[data-door="leaf-right"]'
    )!;
    this.loadingBadgeEl = this.root.querySelector<HTMLDivElement>(
      '[data-door="loading-badge"]'
    )!;

    this.blockKeyBound = (e: KeyboardEvent) => {
      if (this.active) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    this.blockPointerBound = (e: Event) => {
      if (this.active) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    this.onResizeBound = () => {
      if (!this.active && !this.disposed) {
        this.rebuildDoorGeometry();
      }
    };
    window.addEventListener('resize', this.onResizeBound);

    this.rebuildDoorGeometry();
  }

  public get isTransitioning(): boolean {
    return this.active;
  }

  /**
   * Plays the full heavy Blast Door Close -> Impact Shake + Hold (`onClosed`) -> Open sequence.
   * Supports asynchronous `onClosed` callbacks (Promise): keeps both doors tightly sealed
   * until BOTH the minimum hold beat AND `onClosed()` finish resolving, then opens cleanly.
   * Ignores re-entrant calls while already active.
   */
  public play(
    onClosed: () => void | Promise<void>,
    onComplete?: () => void
  ): boolean {
    if (this.active || this.disposed) {
      return false;
    }

    const cfg = GAME_CONFIG.transitions.blastDoor;
    const token = ++this.playSeq;
    this.beginLock();

    // Ensure pixel-accurate geometry matches current viewport size before closing
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    if (vw !== this.builtWidth || vh !== this.builtHeight) {
      this.rebuildDoorGeometry();
    }

    this.root.style.setProperty('--door-shake-ms', `${cfg.shakeDurationMs}ms`);
    this.root.style.setProperty('--door-shake-amp', `${cfg.shakeAmplitudePx}px`);
    this.root.style.setProperty(
      '--door-wheel-lock-deg',
      `${cfg.wheelLockAngleDeg}deg`
    );

    // Prepare starting open position outside left/right screen edges
    this.root.classList.remove('hidden');
    this.stageEl.classList.remove('is-shaking');
    this.loadingBadgeEl.classList.add('hidden');
    this.wheelGroupEl?.classList.remove('is-locked');

    this.leftLeafEl.style.transition = 'none';
    this.rightLeafEl.style.transition = 'none';
    this.leftLeafEl.style.transform = `translate3d(${-this.leftTravelPx}px, 0, 0)`;
    this.rightLeafEl.style.transform = `translate3d(${this.rightTravelPx}px, 0, 0)`;

    // Force layout flush so the closing transition starts cleanly from off-screen
    void this.stageEl.offsetWidth;

    // Phase 1: Heavy accelerated slam shut
    const closeTransition = `transform ${cfg.closeDurationMs}ms ${cfg.closeEasing}`;
    this.leftLeafEl.style.transition = closeTransition;
    this.rightLeafEl.style.transition = closeTransition;
    this.leftLeafEl.style.transform = 'translate3d(0, 0, 0)';
    this.rightLeafEl.style.transform = 'translate3d(0, 0, 0)';

    // Phase 2: Impact lock -> single screen shake + mechanical wheel turn + await async scene/map load
    this.schedule(() => {
      if (this.disposed || token !== this.playSeq) {
        return;
      }
      this.stageEl.classList.add('is-shaking');
      this.wheelGroupEl?.classList.add('is-locked');

      let readyToOpen = false;
      // Show subtle loading indicator ONLY if async loading takes noticeably longer than hold beat
      this.schedule(() => {
        if (!this.disposed && token === this.playSeq && !readyToOpen) {
          this.loadingBadgeEl.classList.remove('hidden');
        }
      }, cfg.holdDurationMs + 180);

      const minHoldPromise = new Promise<void>((resolve) => {
        this.schedule(resolve, cfg.holdDurationMs);
      });

      const workPromise = Promise.resolve()
        .then(() => onClosed())
        .catch((err) => {
          console.error('[DoorTransition] onClosed async error:', err);
        });

      void Promise.all([minHoldPromise, workPromise]).then(() => {
        if (this.disposed || token !== this.playSeq) {
          return;
        }
        readyToOpen = true;
        this.loadingBadgeEl.classList.add('hidden');

        // Give WebGL/DOM 1 clean frame behind the closed steel doors before sliding apart
        window.requestAnimationFrame(() => {
          if (this.disposed || token !== this.playSeq) {
            return;
          }

          // Phase 3: Unlock wheel & slide both heavy doors back apart to reveal new scene
          this.stageEl.classList.remove('is-shaking');
          this.wheelGroupEl?.classList.remove('is-locked');

          const openTransition = `transform ${cfg.openDurationMs}ms ${cfg.openEasing}`;
          this.leftLeafEl.style.transition = openTransition;
          this.rightLeafEl.style.transition = openTransition;
          this.leftLeafEl.style.transform = `translate3d(${-this.leftTravelPx}px, 0, 0)`;
          this.rightLeafEl.style.transform = `translate3d(${this.rightTravelPx}px, 0, 0)`;

          // Phase 4: Hide overlay & re-enable player input
          this.schedule(() => {
            if (this.disposed || token !== this.playSeq) {
              return;
            }
            this.finishLock();
            onComplete?.();
          }, cfg.openDurationMs + 24);
        });
      });
    }, cfg.closeDurationMs);

    return true;
  }

  /**
   * Builds crisp viewport-exact SVGs for both interlocking blast door leaves:
   * - Exact trapezoidal convex/concave interlocking center seam with zero subpixel gap.
   * - Raised beveled flange strips lined with 3D domed metallic rivets along the seam.
   * - Horizontal reinforcement crossbar & vertical welded steel plate grooves.
   * - Circular 3-spoke locking handwheel mounted on the left door leaf.
   */
  private rebuildDoorGeometry(): void {
    const cfg = GAME_CONFIG.transitions.blastDoor;
    const W = Math.max(320, Math.round(window.innerWidth || 1280));
    const H = Math.max(240, Math.round(window.innerHeight || 720));
    const ov = cfg.overscanPx;

    this.builtWidth = W;
    this.builtHeight = H;

    const unit = Math.min(W, H);
    const notchDepth = Math.round(
      Math.max(72, Math.min(W * cfg.notchDepthRatio, H * 0.21))
    );
    const seamX0 = Math.round(W * 0.5 - notchDepth * 0.48);
    const seamX1 = seamX0 + notchDepth;

    const yTop = -ov - 6;
    const y1 = Math.round(H * cfg.notchTopYRatio);
    const y2 = Math.round(H * cfg.notchInnerTopYRatio);
    const y3 = Math.round(H * cfg.notchInnerBottomYRatio);
    const y4 = Math.round(H * cfg.notchBottomYRatio);
    const yBot = H + ov + 6;

    const seamPoints: Point2D[] = [
      { x: seamX0, y: yTop },
      { x: seamX0, y: y1 },
      { x: seamX1, y: y2 },
      { x: seamX1, y: y3 },
      { x: seamX0, y: y4 },
      { x: seamX0, y: yBot },
    ];

    const bandW = Math.round(Math.max(40, Math.min(unit * cfg.flangeWidthRatio, 84)));
    const rivetR = Math.max(5.5, Math.min(bandW * 0.145, 9.5));
    const barH = Math.round(Math.max(36, Math.min(H * cfg.crossbarHeightRatio, 74)));
    const barY = Math.round(H * 0.5 - barH * 0.5);

    const leftInnerEdge = offsetSeamPolyline(seamPoints, -bandW);
    const leftCenterline = offsetSeamPolyline(seamPoints, -bandW * 0.5);
    const rightInnerEdge = offsetSeamPolyline(seamPoints, bandW);
    const rightCenterline = offsetSeamPolyline(seamPoints, bandW * 0.5);

    // Extra 1.8px subpixel overlap tucked cleanly behind the closed seam guarantees zero gap
    const rightTuckEdge = seamPoints.map((p) => ({ x: p.x - 1.8, y: p.y }));

    // Full door leaf outer polygons
    const leftDoorPoly: Point2D[] = [
      { x: -ov - 8, y: yTop },
      ...seamPoints,
      { x: -ov - 8, y: yBot },
    ];
    const rightDoorPoly: Point2D[] = [
      ...rightTuckEdge,
      { x: W + ov + 8, y: yBot },
      { x: W + ov + 8, y: yTop },
    ];

    // Raised beveled flange band polygons tracing the interlocking seam
    const leftFlangePoly: Point2D[] = [
      ...seamPoints,
      ...[...leftInnerEdge].reverse(),
    ];
    const rightFlangePoly: Point2D[] = [
      ...seamPoints,
      ...[...rightInnerEdge].reverse(),
    ];

    // Exact travel distances so both doors completely exit viewport edges when open
    this.leftTravelPx = Math.ceil(seamX1 + ov + 32);
    this.rightTravelPx = Math.ceil(W - seamX0 + ov + 32);

    const vbX = -ov;
    const vbY = -ov;
    const vbW = W + ov * 2;
    const vbH = H + ov * 2;

    // Vertical structural panel groove positions matching reference image proportions
    const leftGrooveX = Math.round(Math.max(24, seamX0 - bandW - unit * 0.24));
    const rightGrooveX = Math.round(
      Math.min(W - 24, seamX1 + bandW + unit * 0.18)
    );

    // 3-Spoke locking handwheel geometry mounted on the left door leaf
    const wheelR = Math.round(
      Math.max(40, Math.min(unit * cfg.wheelRadiusRatio, 78))
    );
    const wheelX = Math.round(seamX0 - bandW - wheelR * 0.88);
    const wheelY = Math.round(H * 0.5);

    // Horizontal crossbar rivets (left of wheel on left leaf; right of flange on right leaf)
    const leftBarRivets: string[] = [];
    const leftBarLimitX = wheelX - wheelR - rivetR * 2.6;
    for (
      let rx = leftBarLimitX;
      rx > -ov + rivetR * 2;
      rx -= Math.max(58, unit * 0.1)
    ) {
      if (Math.abs(rx - leftGrooveX) > rivetR * 2.4) {
        leftBarRivets.push(buildRivetSVG(rx, wheelY, rivetR, 'bd-rivet-l'));
      }
    }

    const rightBarRivets: string[] = [];
    const rightBarStartX = seamX1 + bandW + Math.max(38, unit * 0.065);
    for (
      let rx = rightBarStartX;
      rx < W + ov - rivetR * 2;
      rx += Math.max(66, unit * 0.115)
    ) {
      if (Math.abs(rx - rightGrooveX) > rivetR * 2.4) {
        rightBarRivets.push(buildRivetSVG(rx, wheelY, rivetR, 'bd-rivet-r'));
      }
    }

    const leftSeamRivets = sampleRivetsAlongCenterline(
      leftCenterline,
      H,
      rivetR,
      'bd-rivet-l'
    );
    const rightSeamRivets = sampleRivetsAlongCenterline(
      rightCenterline,
      H,
      rivetR,
      'bd-rivet-r'
    );

    const wheelSVG = this.buildLockingWheelSVG(wheelX, wheelY, wheelR);

    // Left Leaf SVG (z-index 2, carries convex interlocking tongue & 3-spoke locking wheel)
    this.leftLeafEl.style.left = `${-ov}px`;
    this.leftLeafEl.style.top = `${-ov}px`;
    this.leftLeafEl.style.width = `${vbW}px`;
    this.leftLeafEl.style.height = `${vbH}px`;
    this.leftLeafEl.innerHTML = `
      <svg class="blast-door-svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="bd-steel-l" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#2c3a49" />
            <stop offset="32%" stop-color="#45586b" />
            <stop offset="68%" stop-color="#2f3f50" />
            <stop offset="100%" stop-color="#1b2632" />
          </linearGradient>
          <radialGradient id="bd-sheen-l" cx="55%" cy="18%" r="65%">
            <stop offset="0%" stop-color="rgba(186, 214, 240, 0.22)" />
            <stop offset="55%" stop-color="rgba(120, 152, 182, 0.06)" />
            <stop offset="100%" stop-color="rgba(8, 13, 20, 0.34)" />
          </radialGradient>
          <linearGradient id="bd-flange-l" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#293645" />
            <stop offset="28%" stop-color="#495d72" />
            <stop offset="76%" stop-color="#354658" />
            <stop offset="100%" stop-color="#1e2a36" />
          </linearGradient>
          <linearGradient id="bd-bar-l" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#53687e" />
            <stop offset="18%" stop-color="#3c4e61" />
            <stop offset="82%" stop-color="#273443" />
            <stop offset="100%" stop-color="#151e28" />
          </linearGradient>
          <radialGradient id="bd-rivet-l" cx="34%" cy="30%" r="68%">
            <stop offset="0%" stop-color="#8da5bc" />
            <stop offset="45%" stop-color="#4b5f73" />
            <stop offset="100%" stop-color="#19232e" />
          </radialGradient>
          <linearGradient id="bd-wheel-metal" x1="15%" y1="10%" x2="85%" y2="90%">
            <stop offset="0%" stop-color="#7c93aa" />
            <stop offset="42%" stop-color="#45586b" />
            <stop offset="78%" stop-color="#283544" />
            <stop offset="100%" stop-color="#17202b" />
          </linearGradient>
          <clipPath id="bd-clip-left">
            <polygon points="${toSvgPoints(leftDoorPoly)}" />
          </clipPath>
        </defs>

        <g clip-path="url(#bd-clip-left)">
          <!-- Heavy Gunmetal Base Steel Plate -->
          <polygon points="${toSvgPoints(leftDoorPoly)}" fill="url(#bd-steel-l)" />
          <polygon points="${toSvgPoints(leftDoorPoly)}" fill="url(#bd-sheen-l)" />

          <!-- Subtle dark vertical welded steel plate groove -->
          <line x1="${leftGrooveX}" y1="${yTop}" x2="${leftGrooveX}" y2="${yBot}" stroke="#121a23" stroke-width="3" />
          <line x1="${leftGrooveX + 2.5}" y1="${yTop}" x2="${leftGrooveX + 2.5}" y2="${yBot}" stroke="rgba(155, 184, 212, 0.24)" stroke-width="1.2" />

          <!-- Horizontal Center Crossbar -->
          <rect x="${-ov - 8}" y="${barY}" width="${seamX1 + ov + 16}" height="${barH}" fill="url(#bd-bar-l)" />
          <line x1="${-ov - 8}" y1="${barY}" x2="${seamX1}" y2="${barY}" stroke="#101720" stroke-width="2.5" />
          <line x1="${-ov - 8}" y1="${barY + 2.2}" x2="${seamX1}" y2="${barY + 2.2}" stroke="rgba(176, 206, 232, 0.34)" stroke-width="1.4" />
          <line x1="${-ov - 8}" y1="${barY + barH}" x2="${seamX1}" y2="${barY + barH}" stroke="#0b1017" stroke-width="3" />
          ${leftBarRivets.join('')}

          <!-- Raised Interlocking Flange Band Shadow + Beveled Body -->
          <polyline points="${toSvgPoints(leftInnerEdge)}" fill="none" stroke="rgba(6, 10, 16, 0.72)" stroke-width="8" stroke-linejoin="miter" />
          <polygon points="${toSvgPoints(leftFlangePoly)}" fill="url(#bd-flange-l)" />
          <polyline points="${toSvgPoints(leftInnerEdge)}" fill="none" stroke="rgba(164, 194, 222, 0.36)" stroke-width="2" stroke-linejoin="miter" />
          <polyline points="${toSvgPoints(leftInnerEdge)}" fill="none" stroke="#111923" stroke-width="1.8" stroke-linejoin="miter" transform="translate(-2.2, 0)" />

          <!-- Flange Domed Rivets -->
          ${leftSeamRivets}

          <!-- Outer seam bevel highlight & crisp dark locking edge -->
          <polyline points="${toSvgPoints(seamPoints)}" fill="none" stroke="rgba(170, 200, 228, 0.28)" stroke-width="4" stroke-linejoin="miter" transform="translate(-3, 0)" />
          <polyline points="${toSvgPoints(seamPoints)}" fill="none" stroke="#080c12" stroke-width="3.6" stroke-linejoin="miter" />

          <!-- 3-Spoke Locking Handwheel (Left Leaf) -->
          ${wheelSVG}
        </g>
      </svg>
    `;

    // Right Leaf SVG (z-index 1, carries exact concave mirror interlock & tucked seam overlap)
    this.rightLeafEl.style.left = `${-ov}px`;
    this.rightLeafEl.style.top = `${-ov}px`;
    this.rightLeafEl.style.width = `${vbW}px`;
    this.rightLeafEl.style.height = `${vbH}px`;
    this.rightLeafEl.innerHTML = `
      <svg class="blast-door-svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="bd-steel-r" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#273544" />
            <stop offset="34%" stop-color="#435669" />
            <stop offset="70%" stop-color="#2c3b4c" />
            <stop offset="100%" stop-color="#19232e" />
          </linearGradient>
          <radialGradient id="bd-sheen-r" cx="42%" cy="18%" r="65%">
            <stop offset="0%" stop-color="rgba(186, 214, 240, 0.22)" />
            <stop offset="55%" stop-color="rgba(120, 152, 182, 0.06)" />
            <stop offset="100%" stop-color="rgba(8, 13, 20, 0.36)" />
          </radialGradient>
          <linearGradient id="bd-flange-r" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#1e2a36" />
            <stop offset="26%" stop-color="#4b6075" />
            <stop offset="74%" stop-color="#354658" />
            <stop offset="100%" stop-color="#273443" />
          </linearGradient>
          <linearGradient id="bd-bar-r" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#53687e" />
            <stop offset="18%" stop-color="#3c4e61" />
            <stop offset="82%" stop-color="#273443" />
            <stop offset="100%" stop-color="#151e28" />
          </linearGradient>
          <radialGradient id="bd-rivet-r" cx="34%" cy="30%" r="68%">
            <stop offset="0%" stop-color="#8da5bc" />
            <stop offset="45%" stop-color="#4b5f73" />
            <stop offset="100%" stop-color="#19232e" />
          </radialGradient>
          <clipPath id="bd-clip-right">
            <polygon points="${toSvgPoints(rightDoorPoly)}" />
          </clipPath>
        </defs>

        <g clip-path="url(#bd-clip-right)">
          <!-- Heavy Gunmetal Base Steel Plate -->
          <polygon points="${toSvgPoints(rightDoorPoly)}" fill="url(#bd-steel-r)" />
          <polygon points="${toSvgPoints(rightDoorPoly)}" fill="url(#bd-sheen-r)" />

          <!-- Subtle dark vertical welded steel plate groove -->
          <line x1="${rightGrooveX}" y1="${yTop}" x2="${rightGrooveX}" y2="${yBot}" stroke="#121a23" stroke-width="3" />
          <line x1="${rightGrooveX + 2.5}" y1="${yTop}" x2="${rightGrooveX + 2.5}" y2="${yBot}" stroke="rgba(155, 184, 212, 0.24)" stroke-width="1.2" />

          <!-- Horizontal Center Crossbar -->
          <rect x="${seamX0 - 4}" y="${barY}" width="${W - seamX0 + ov + 16}" height="${barH}" fill="url(#bd-bar-r)" />
          <line x1="${seamX0}" y1="${barY}" x2="${W + ov + 8}" y2="${barY}" stroke="#101720" stroke-width="2.5" />
          <line x1="${seamX0}" y1="${barY + 2.2}" x2="${W + ov + 8}" y2="${barY + 2.2}" stroke="rgba(176, 206, 232, 0.34)" stroke-width="1.4" />
          <line x1="${seamX0}" y1="${barY + barH}" x2="${W + ov + 8}" y2="${barY + barH}" stroke="#0b1017" stroke-width="3" />
          ${rightBarRivets.join('')}

          <!-- Raised Interlocking Flange Band Shadow + Beveled Body -->
          <polyline points="${toSvgPoints(rightInnerEdge)}" fill="none" stroke="rgba(6, 10, 16, 0.72)" stroke-width="8" stroke-linejoin="miter" />
          <polygon points="${toSvgPoints(rightFlangePoly)}" fill="url(#bd-flange-r)" />
          <polyline points="${toSvgPoints(rightInnerEdge)}" fill="none" stroke="rgba(164, 194, 222, 0.34)" stroke-width="2" stroke-linejoin="miter" transform="translate(-1.5, 0)" />
          <polyline points="${toSvgPoints(rightInnerEdge)}" fill="none" stroke="#111923" stroke-width="1.8" stroke-linejoin="miter" transform="translate(2.2, 0)" />

          <!-- Flange Domed Rivets -->
          ${rightSeamRivets}

          <!-- Concave seam bevel highlight & crisp dark locking edge -->
          <polyline points="${toSvgPoints(seamPoints)}" fill="none" stroke="rgba(170, 200, 228, 0.28)" stroke-width="4" stroke-linejoin="miter" transform="translate(3, 0)" />
          <polyline points="${toSvgPoints(seamPoints)}" fill="none" stroke="#080c12" stroke-width="3.2" stroke-linejoin="miter" />
        </g>
      </svg>
    `;

    this.wheelGroupEl = this.leftLeafEl.querySelector<SVGGElement>(
      '[data-door="wheel"]'
    );
  }

  private buildLockingWheelSVG(cx: number, cy: number, radius: number): string {
    const rimStroke = Math.max(8, radius * 0.19);
    const spokeAnglesDeg = [-172, -52, 68];
    const hubR = radius * 0.24;

    const spokesShadow = spokeAnglesDeg
      .map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const x2 = cx + Math.cos(rad) * (radius - rimStroke * 0.35);
        const y2 = cy + Math.sin(rad) * (radius - rimStroke * 0.35);
        return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(4, 8, 13, 0.78)" stroke-width="${(rimStroke * 0.92).toFixed(1)}" stroke-linecap="round" />`;
      })
      .join('');

    const spokesBody = spokeAnglesDeg
      .map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const x2 = cx + Math.cos(rad) * (radius - rimStroke * 0.35);
        const y2 = cy + Math.sin(rad) * (radius - rimStroke * 0.35);
        return `
          <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#0c121a" stroke-width="${(rimStroke * 0.94).toFixed(1)}" stroke-linecap="round" />
          <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="url(#bd-wheel-metal)" stroke-width="${(rimStroke * 0.7).toFixed(1)}" stroke-linecap="round" />
          <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(186, 214, 240, 0.35)" stroke-width="${(rimStroke * 0.18).toFixed(1)}" stroke-linecap="round" transform="translate(-1, -1)" />
        `;
      })
      .join('');

    return `
      <g class="blast-door-wheel" data-door="wheel" style="transform-origin: ${cx}px ${cy}px;">
        <!-- Heavy Cast Drop Shadow onto Door Plate -->
        <g transform="translate(${(radius * 0.12).toFixed(1)}, ${(radius * 0.16).toFixed(1)})">
          <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="rgba(4, 8, 13, 0.72)" stroke-width="${(rimStroke * 1.18).toFixed(1)}" />
          ${spokesShadow}
          <circle cx="${cx}" cy="${cy}" r="${(hubR * 1.15).toFixed(1)}" fill="rgba(4, 8, 13, 0.75)" />
        </g>

        <!-- 3 Tapered Spokes -->
        ${spokesBody}

        <!-- Outer Heavy Tubular Steel Wheel Rim -->
        <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#0c121a" stroke-width="${(rimStroke * 1.16).toFixed(1)}" />
        <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="url(#bd-wheel-metal)" stroke-width="${rimStroke.toFixed(1)}" />
        <circle cx="${cx}" cy="${cy}" r="${(radius + rimStroke * 0.22).toFixed(1)}" fill="none" stroke="rgba(196, 220, 244, 0.42)" stroke-width="1.6" />
        <circle cx="${cx}" cy="${cy}" r="${(radius - rimStroke * 0.36).toFixed(1)}" fill="none" stroke="rgba(10, 16, 24, 0.75)" stroke-width="2" />

        <!-- Center Locking Hub Boss -->
        <circle cx="${cx}" cy="${cy}" r="${hubR.toFixed(1)}" fill="url(#bd-wheel-metal)" stroke="#0c121a" stroke-width="2.4" />
        <circle cx="${cx}" cy="${cy}" r="${(hubR * 0.56).toFixed(1)}" fill="url(#bd-rivet-l)" stroke="#0e1620" stroke-width="1.5" />
        <circle cx="${(cx - hubR * 0.18).toFixed(1)}" cy="${(cy - hubR * 0.18).toFixed(1)}" r="${(hubR * 0.18).toFixed(1)}" fill="rgba(226, 240, 252, 0.72)" />
      </g>
    `;
  }

  private beginLock(): void {
    this.clearTimers();
    this.active = true;
    window.addEventListener('keydown', this.blockKeyBound, true);
    window.addEventListener('keyup', this.blockKeyBound, true);
    window.addEventListener('pointerdown', this.blockPointerBound, true);
    window.addEventListener('mousedown', this.blockPointerBound, true);
    window.addEventListener('click', this.blockPointerBound, true);
    window.addEventListener('wheel', this.blockPointerBound, {
      capture: true,
      passive: false,
    });
  }

  private finishLock(): void {
    this.clearTimers();
    this.active = false;
    window.removeEventListener('keydown', this.blockKeyBound, true);
    window.removeEventListener('keyup', this.blockKeyBound, true);
    window.removeEventListener('pointerdown', this.blockPointerBound, true);
    window.removeEventListener('mousedown', this.blockPointerBound, true);
    window.removeEventListener('click', this.blockPointerBound, true);
    window.removeEventListener('wheel', this.blockPointerBound, true);

    this.stageEl.classList.remove('is-shaking');
    this.loadingBadgeEl.classList.add('hidden');
    this.wheelGroupEl?.classList.remove('is-locked');
    this.leftLeafEl.style.transition = 'none';
    this.rightLeafEl.style.transition = 'none';
    this.root.classList.add('hidden');
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(fn, ms);
    this.timers.push(id);
  }

  private clearTimers(): void {
    for (let i = 0; i < this.timers.length; i++) {
      window.clearTimeout(this.timers[i]);
    }
    this.timers.length = 0;
  }

  public dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.onResizeBound);
    this.finishLock();
    this.root.remove();
  }
}
