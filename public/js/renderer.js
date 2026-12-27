/**
 * HiDPI Canvas 2D — 2.5D Pseudo-3D Cartoon Diorama Renderer for Rider Rush.
 * Projects the sunlit procedural city onto a gently rotated, elevated tabletop island
 * with depth-sorted 3D extruded buildings, shops, stone brick walls, trees, and scooter;
 * seamless street-level curb-cut aprons for open compounds; emerald active route vs.
 * vivid magenta dashed extension line; and exact screen-space hit-testing for bubbles.
 */

import { CITY, WORLD_WIDTH, WORLD_HEIGHT } from './city.js';

const TILT_ANGLE = -0.18; // ~ -10.3 deg sideways yaw ("侧过来一点")
const TILT_COS = Math.cos(TILT_ANGLE);
const TILT_SIN = Math.sin(TILT_ANGLE);
const TILT_Y_SCALE = 0.72; // ~ 44 deg elevated 2.5D pitch
const ISLAND_RECT = { x: 48, y: 12, w: 1104, h: 776 };

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function tracePoly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function edgeKey(u, v) {
  return u < v ? `${u}__${v}` : `${v}__${u}`;
}

export class CityRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.time = 0;
    this.scale = 1;
    this.centerX = 0;
    this.centerY = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.cssWidth = 800;
    this.cssHeight = 600;
    this.bubbleHitboxes = [];
    this.raindrops = this.createRaindrops(95);
    this.ripples = [];
    this.dustPuffs = [];
  }

  createRaindrops(count) {
    const drops = [];
    for (let i = 0; i < count; i++) {
      drops.push({
        x: Math.random(),
        y: Math.random(),
        len: 14 + Math.random() * 14,
        speed: 0.75 + Math.random() * 0.45
      });
    }
    return drops;
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));

    if (this.canvas.width !== Math.floor(width * dpr) || this.canvas.height !== Math.floor(height * dpr)) {
      this.canvas.width = Math.floor(width * dpr);
      this.canvas.height = Math.floor(height * dpr);
    }

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const projW = width <= 860 ? 1170 : 1265;
    const projH = width <= 860 ? 740 : 785;
    this.scale = Math.min(width / projW, height / projH);
    this.centerX = width / 2;
    this.centerY = height / 2 + 8 * this.scale;
    this.offsetX = this.centerX;
    this.offsetY = this.centerY;
    this.cssWidth = width;
    this.cssHeight = height;
  }

  getViewportTransform() {
    return {
      scale: this.scale,
      offsetX: this.offsetX,
      offsetY: this.offsetY,
      tiltAngle: TILT_ANGLE,
      tiltYScale: TILT_Y_SCALE
    };
  }

  project(x, y, z = 0) {
    const dx = x - WORLD_WIDTH / 2;
    const dy = y - WORLD_HEIGHT / 2;
    const rx = dx * TILT_COS - dy * TILT_SIN;
    const ry = dx * TILT_SIN + dy * TILT_COS;
    return {
      x: this.centerX + rx * this.scale,
      y: this.centerY + (ry * TILT_Y_SCALE - z) * this.scale
    };
  }

  applyGroundTransform(ctx) {
    ctx.translate(this.centerX, this.centerY);
    ctx.scale(this.scale, this.scale * TILT_Y_SCALE);
    ctx.rotate(TILT_ANGLE);
    ctx.translate(-WORLD_WIDTH / 2, -WORLD_HEIGHT / 2);
  }

  hitTestMap(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    for (let i = this.bubbleHitboxes.length - 1; i >= 0; i--) {
      const box = this.bubbleHitboxes[i];
      if (Math.hypot(cx - box.sx, cy - box.sy) <= box.sr) {
        return box.offerId;
      }
    }
    return null;
  }

  updateParticles(dt, state) {
    if (state.mode === 'playing' && !state.paused && state.rider.moving) {
      const spawnChance = state.turboActive ? 0.95 : 0.35;
      if (Math.random() < spawnChance) {
        const backX = state.rider.x - Math.cos(state.rider.heading) * 16;
        const backY = state.rider.y - Math.sin(state.rider.heading) * 16;
        this.dustPuffs.push({
          x: backX + (Math.random() - 0.5) * 6,
          y: backY + (Math.random() - 0.5) * 6,
          r: state.turboActive ? 5 + Math.random() * 5 : 4 + Math.random() * 3,
          life: 0,
          maxLife: state.turboActive ? 0.35 : 0.45,
          turbo: state.turboActive
        });
      }
    }

    for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
      const p = this.dustPuffs[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.dustPuffs.splice(i, 1);
      }
    }

    if (state.rainActive) {
      for (const drop of this.raindrops) {
        drop.x -= drop.speed * 0.16 * dt;
        drop.y += drop.speed * dt;
        if (drop.y > 1.05 || drop.x < -0.05) {
          drop.x = Math.random() * 1.15;
          drop.y = -0.05 - Math.random() * 0.12;
        }
      }
      if (Math.random() < 0.35) {
        this.ripples.push({
          x: ISLAND_RECT.x + Math.random() * ISLAND_RECT.w,
          y: ISLAND_RECT.y + Math.random() * ISLAND_RECT.h,
          life: 0,
          maxLife: 0.65
        });
      }
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rip = this.ripples[i];
      rip.life += dt;
      if (rip.life >= rip.maxLife) {
        this.ripples.splice(i, 1);
      }
    }
  }

  render(state, dt = 0.016) {
    this.time += dt;
    this.resize();
    this.updateParticles(dt, state);
    this.bubbleHitboxes = [];

    const ctx = this.ctx;
    ctx.save();

    // Tabletop backdrop gradient so the tilted 2.5D island pops cleanly
    const bgGrad = ctx.createLinearGradient(0, 0, 0, this.cssHeight);
    bgGrad.addColorStop(0, '#d8edc4');
    bgGrad.addColorStop(0.5, '#b7df96');
    bgGrad.addColorStop(1, '#96c96c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // Subtle tabletop ambient dots
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(this.centerX, this.centerY - this.cssHeight * 0.36, this.cssWidth * 0.44, this.cssHeight * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pass 1: Floating 3D island slab & cliff thickness
    const slabCorners = this.drawIslandSlab(ctx);

    // Pass 2: Clipped 2.5D tilted ground plane (grass, lawns, roads, open aprons, routes, hub)
    ctx.save();
    tracePoly(ctx, slabCorners);
    ctx.clip();

    ctx.save();
    this.applyGroundTransform(ctx);
    this.drawGroundAndGrass(ctx);
    this.drawCompoundsGroundBase(ctx);
    this.drawRoads(ctx);
    this.drawRoutes(ctx, state);
    this.drawHubMarker(ctx);
    this.drawGroundTargetDots(ctx, state);
    this.drawDustPuffs(ctx);
    this.drawRainRipples(ctx, state);
    ctx.restore();
    ctx.restore();

    // Thin dark rim around top surface edge of the island
    ctx.save();
    tracePoly(ctx, slabCorners);
    ctx.strokeStyle = 'rgba(61, 53, 46, 0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Pass 3: Depth-sorted 3D extruded objects (walls, buildings, shops, trees, scooter)
    const floatingLabels = this.draw3DWorldObjects(ctx, state);

    // Pass 4: Crisp upright screen-space overlays (labels, badges, bubbles, stop pills, rain, toasts)
    this.drawFloatingLabels(ctx, floatingLabels);
    this.drawCompoundBadges(ctx);
    this.drawPendingBubbles(ctx, state);
    this.drawStopMarkers(ctx, state);
    this.drawRainOverlay(ctx, state);
    this.drawToasts(ctx, state);

    ctx.restore();
  }

  drawIslandSlab(ctx) {
    const { x, y, w, h } = ISLAND_RECT;
    const tl = this.project(x, y, 0);
    const tr = this.project(x + w, y, 0);
    const br = this.project(x + w, y + h, 0);
    const bl = this.project(x, y + h, 0);
    const slabH = 26 * this.scale;
    const turfH = 6.5 * this.scale;

    // Soft floating drop shadow under the diorama island
    ctx.save();
    tracePoly(ctx, [
      { x: tl.x, y: tl.y + slabH + 14 * this.scale },
      { x: tr.x, y: tr.y + slabH + 14 * this.scale },
      { x: br.x, y: br.y + slabH + 18 * this.scale },
      { x: bl.x, y: bl.y + slabH + 18 * this.scale }
    ]);
    ctx.fillStyle = 'rgba(28, 52, 24, 0.24)';
    ctx.fill();
    ctx.restore();

    // Shaded West cliff face (TL -> BL)
    tracePoly(ctx, [
      tl,
      bl,
      { x: bl.x, y: bl.y + slabH },
      { x: tl.x, y: tl.y + slabH }
    ]);
    ctx.fillStyle = '#876a4c';
    ctx.fill();
    ctx.strokeStyle = '#3d352e';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    tracePoly(ctx, [
      tl,
      bl,
      { x: bl.x, y: bl.y + turfH },
      { x: tl.x, y: tl.y + turfH }
    ]);
    ctx.fillStyle = '#5d9440';
    ctx.fill();

    // Sunlit South cliff face (BL -> BR)
    tracePoly(ctx, [
      bl,
      br,
      { x: br.x, y: br.y + slabH },
      { x: bl.x, y: bl.y + slabH }
    ]);
    ctx.fillStyle = '#ad8b67';
    ctx.fill();
    ctx.strokeStyle = '#3d352e';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    tracePoly(ctx, [
      bl,
      br,
      { x: br.x, y: br.y + turfH },
      { x: bl.x, y: bl.y + turfH }
    ]);
    ctx.fillStyle = '#76b353';
    ctx.fill();

    return [tl, tr, br, bl];
  }

  drawGroundAndGrass(ctx) {
    const stops = CITY.theme?.grassStops || ['#a8d879', '#9cd06e', '#91c665'];
    const grad = ctx.createLinearGradient(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    grad.addColorStop(0, stops[0]);
    grad.addColorStop(0.5, stops[1]);
    grad.addColorStop(1, stops[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Subtle decorative mowing stripes for sunlit warmth
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 0; x < WORLD_WIDTH; x += 120) {
      ctx.fillRect(x, 0, 60, WORLD_HEIGHT);
    }
  }

  drawCompoundsGroundBase(ctx) {
    for (const c of CITY.compounds) {
      const { x, y, w, h } = c.rect;

      if (c.walled) {
        // Walled courtyard base (3D brick walls draw in Pass 3)
        ctx.fillStyle = c.groundColor;
        ctx.fillRect(x, y, w, h);

        // Subtle stone inner walkway border inside courtyard
        ctx.strokeStyle = 'rgba(140, 120, 96, 0.25)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
      } else {
        // Open unwalled block: 4 separate corner lawn pads with ZERO border across street openings!
        const cx = x + w / 2;
        const cy = y + h / 2;
        const laneHalf = 18;
        const lw = Math.max(20, (w - laneHalf * 2) / 2);
        const lh = Math.max(20, (h - laneHalf * 2) / 2);
        const pads = [
          { px: x, py: y, pw: lw, ph: lh },
          { px: cx + laneHalf, py: y, pw: lw, ph: lh },
          { px: x, py: cy + laneHalf, pw: lw, ph: lh },
          { px: cx + laneHalf, py: cy + laneHalf, pw: lw, ph: lh }
        ];

        for (const pad of pads) {
          ctx.fillStyle = c.groundColor;
          roundRectPath(ctx, pad.px, pad.py, pad.pw, pad.ph, 12);
          ctx.fill();
          ctx.strokeStyle = 'rgba(93, 155, 74, 0.28)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        // Pocket garden or shimmering mini-pond inside unused corner quadrant
        if (c.gardenCenter) {
          const { x: gx, y: gy } = c.gardenCenter;
          if (c.hasPond) {
            ctx.fillStyle = '#e6f4d7';
            ctx.beginPath();
            ctx.ellipse(gx, gy, 28, 19, 0, 0, Math.PI * 2);
            ctx.fill();

            const pGrad = ctx.createRadialGradient(gx - 5, gy - 3, 2, gx, gy, 24);
            pGrad.addColorStop(0, '#7dd3fc');
            pGrad.addColorStop(1, '#38bdf8');
            ctx.fillStyle = pGrad;
            ctx.beginPath();
            ctx.ellipse(gx, gy, 22, 13.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#bae6fd';
            ctx.lineWidth = 2.4;
            ctx.stroke();

            const wave = Math.sin(this.time * 2.4) * 3;
            ctx.strokeStyle = 'rgba(255,255,255,0.72)';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(gx - 5 + wave, gy - 2, 5.5, 0.2, 1.4);
            ctx.stroke();
          } else {
            ctx.fillStyle = 'rgba(150, 214, 118, 0.58)';
            ctx.beginPath();
            ctx.ellipse(gx, gy, 24, 15, 0, 0, Math.PI * 2);
            ctx.fill();

            const bushes = [
              { ox: -11, oy: -3, r: 5.8, flower: '#fb7185' },
              { ox: 10, oy: -4, r: 5.2, flower: '#fde047' },
              { ox: 1, oy: 6, r: 5.6, flower: '#f9a8d4' }
            ];
            for (const b of bushes) {
              ctx.fillStyle = '#5ea351';
              ctx.beginPath();
              ctx.arc(gx + b.ox, gy + b.oy, b.r, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#84c96b';
              ctx.beginPath();
              ctx.arc(gx + b.ox - 1.2, gy + b.oy - 1.2, b.r * 0.65, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = b.flower;
              ctx.beginPath();
              ctx.arc(gx + b.ox + 2, gy + b.oy - 1, 1.9, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    }
  }

  drawRoads(ctx) {
    const openEdgeSet = new Set();
    for (const c of CITY.compounds) {
      if (!c.walled && c.openAlleyEdges) {
        for (const [u, v] of c.openAlleyEdges) {
          openEdgeSet.add(edgeKey(u, v));
        }
      }
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Walled compound cobblestone alleys (under main roads)
    for (const [u, v, type] of CITY.edges) {
      if (type !== 'alley' || openEdgeSet.has(edgeKey(u, v))) continue;
      const a = CITY.nodesMap.get(u);
      const b = CITY.nodesMap.get(v);
      ctx.strokeStyle = '#c9bca2';
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      ctx.strokeStyle = '#efe5cf';
      ctx.lineWidth = 20;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([5, 7]);
      ctx.strokeStyle = 'rgba(155, 137, 107, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Main road sidewalks
    for (const [u, v, type] of CITY.edges) {
      if (type !== 'main') continue;
      const a = CITY.nodesMap.get(u);
      const b = CITY.nodesMap.get(v);
      ctx.strokeStyle = '#f1eadc';
      ctx.lineWidth = 56;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // 3. Main road asphalt
    for (const [u, v, type] of CITY.edges) {
      if (type !== 'main') continue;
      const a = CITY.nodesMap.get(u);
      const b = CITY.nodesMap.get(v);
      ctx.strokeStyle = '#55606e';
      ctx.lineWidth = 42;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // 4. Main road dashed yellow centerlines
    ctx.save();
    ctx.setLineDash([12, 12]);
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.85)';
    ctx.lineWidth = 2.6;
    for (const [u, v, type] of CITY.edges) {
      if (type !== 'main') continue;
      const a = CITY.nodesMap.get(u);
      const b = CITY.nodesMap.get(v);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();

    // 5. Crosswalk stripes at inner main intersections
    const intersections = CITY.crosswalkIntersections || [];
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    for (const nid of intersections) {
      const n = CITY.nodesMap.get(nid);
      if (!n) continue;
      for (let i = -2; i <= 2; i++) {
        ctx.fillRect(n.x + i * 7 - 2, n.y - 25, 3.5, 8);
        ctx.fillRect(n.x + i * 7 - 2, n.y + 17, 3.5, 8);
      }
    }

    // 6. Open unwalled compound seamless street-level connections ON TOP of main-road sidewalks
    for (const c of CITY.compounds) {
      if (c.walled || !c.openPassages) continue;

      // Flared curb-cut aprons erasing the sidewalk curb where open passages meet main asphalt
      for (const p of c.openPassages) {
        ctx.fillStyle = '#5c6876';
        ctx.beginPath();
        if (p.side === 'top') {
          ctx.moveTo(p.edge.x - 12, p.edge.y + 2);
          ctx.lineTo(p.edge.x + 12, p.edge.y + 2);
          ctx.lineTo(p.road.x + 20, p.road.y + 16);
          ctx.lineTo(p.road.x - 20, p.road.y + 16);
        } else if (p.side === 'bottom') {
          ctx.moveTo(p.edge.x - 12, p.edge.y - 2);
          ctx.lineTo(p.edge.x + 12, p.edge.y - 2);
          ctx.lineTo(p.road.x + 20, p.road.y - 16);
          ctx.lineTo(p.road.x - 20, p.road.y - 16);
        } else if (p.side === 'left') {
          ctx.moveTo(p.edge.x + 2, p.edge.y - 12);
          ctx.lineTo(p.edge.x + 2, p.edge.y + 12);
          ctx.lineTo(p.road.x + 16, p.road.y + 20);
          ctx.lineTo(p.road.x + 16, p.road.y - 20);
        } else {
          ctx.moveTo(p.edge.x - 2, p.edge.y - 12);
          ctx.lineTo(p.edge.x - 2, p.edge.y + 12);
          ctx.lineTo(p.road.x - 16, p.road.y + 20);
          ctx.lineTo(p.road.x - 16, p.road.y - 20);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Open cross-streets in smooth public slate asphalt with crisp white curb strips
      for (const [u, v] of c.openAlleyEdges || []) {
        const a = CITY.nodesMap.get(u);
        const b = CITY.nodesMap.get(v);
        ctx.strokeStyle = 'rgba(241, 234, 220, 0.9)';
        ctx.lineWidth = 26;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        ctx.strokeStyle = '#687788';
        ctx.lineWidth = 21;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // Center crossing patch & light dashed lane dividers across the open '+'
      const mid = CITY.nodesMap.get(c.midNodeId);
      if (mid) {
        ctx.fillStyle = '#687788';
        ctx.beginPath();
        ctx.arc(mid.x, mid.y, 12, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.setLineDash([6, 8]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.lineWidth = 1.9;
      for (const [u, v] of c.openAlleyEdges || []) {
        const a = CITY.nodesMap.get(u);
        const b = CITY.nodesMap.get(v);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();

      // White entry zebra stripes across all 4 curb-cut mouths
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      for (const p of c.openPassages) {
        if (p.side === 'top') {
          const my = (p.road.y + 18 + p.edge.y) / 2;
          for (let i = -1; i <= 1; i++) ctx.fillRect(p.edge.x + i * 7 - 1.8, my - 4, 3.6, 8);
        } else if (p.side === 'bottom') {
          const my = (p.road.y - 18 + p.edge.y) / 2;
          for (let i = -1; i <= 1; i++) ctx.fillRect(p.edge.x + i * 7 - 1.8, my - 4, 3.6, 8);
        } else if (p.side === 'left') {
          const mx = (p.road.x + 18 + p.edge.x) / 2;
          for (let i = -1; i <= 1; i++) ctx.fillRect(mx - 4, p.edge.y + i * 7 - 1.8, 8, 3.6);
        } else {
          const mx = (p.road.x - 18 + p.edge.x) / 2;
          for (let i = -1; i <= 1; i++) ctx.fillRect(mx - 4, p.edge.y + i * 7 - 1.8, 8, 3.6);
        }
      }
    }
  }

  drawHubMarker(ctx) {
    const hub = CITY.nodesMap.get(CITY.hubNodeId);
    if (!hub) return;

    ctx.save();
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 183, 3, 0.35)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 12.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb703';
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.font = '12px system-ui, "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏁', hub.x, hub.y + 0.5);
    ctx.restore();
  }

  drawGroundTargetDots(ctx, state) {
    const selectedOffer = state.offers.find((o) => o.id === state.selectedOfferId);
    const activeDestIds = new Set(state.activeOrders.map((o) => o.destNodeId));
    const activeShopIds = new Set(
      state.activeOrders.filter((o) => o.status === 'to_pickup').map((o) => o.shopNodeId)
    );
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 6.5);

    for (const c of CITY.compounds) {
      for (const b of c.buildings) {
        const isSelectedDest = selectedOffer?.destNodeId === b.nodeId;
        const isActiveDest = activeDestIds.has(b.nodeId);
        if (isSelectedDest || isActiveDest) {
          ctx.save();
          if (isSelectedDest) {
            ctx.setLineDash([7, 5]);
            ctx.strokeStyle = '#ff2a85';
            ctx.lineWidth = 4.2 + pulse * 1.8;
          } else {
            ctx.strokeStyle = '#00d084';
            ctx.lineWidth = 3.6;
          }
          roundRectPath(ctx, b.x - b.w / 2 - 7, b.y - b.h / 2 - 7, b.w + 14, b.h + 14, 12);
          ctx.stroke();
          ctx.restore();
        }
        const node = CITY.nodesMap.get(b.nodeId);
        if (node) {
          ctx.fillStyle = isSelectedDest ? '#ff2a85' : isActiveDest ? '#00d084' : '#cbd5e1';
          ctx.beginPath();
          ctx.arc(node.x, node.y, isSelectedDest || isActiveDest ? 7 : 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fffdf7';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }
    }

    for (const s of CITY.shops) {
      const isSelected = selectedOffer?.shopNodeId === s.nodeId;
      const isActive = activeShopIds.has(s.nodeId);
      if (isSelected || isActive) {
        ctx.save();
        if (isSelected) {
          ctx.setLineDash([7, 5]);
          ctx.strokeStyle = '#ff2a85';
          ctx.lineWidth = 4.2 + pulse * 1.8;
        } else {
          ctx.strokeStyle = '#ffb703';
          ctx.lineWidth = 3.8;
        }
        roundRectPath(ctx, s.x - s.w / 2 - 7, s.y - s.h / 2 - 7, s.w + 14, s.h + 14, 14);
        ctx.stroke();
        ctx.restore();
      }
      const node = CITY.nodesMap.get(s.nodeId);
      if (node) {
        ctx.fillStyle = isSelected ? '#ff2a85' : isActive ? '#ffb703' : '#f59e0b';
        ctx.beginPath();
        ctx.arc(node.x, node.y, isSelected || isActive ? 7.6 : 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  drawRouteChevrons(ctx, points, spacing = 36, speed = 42, color = '#ffffff') {
    if (!points || points.length < 2) return;
    const offset = (this.time * speed) % spacing;
    let distAcc = 0;
    let nextMark = offset;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 1) continue;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);

      while (nextMark <= distAcc + segLen) {
        const t = (nextMark - distAcc) / segLen;
        const cx = a.x + (b.x - a.x) * t;
        const cy = a.y + (b.y - a.y) * t;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(-4, -3.5);
        ctx.lineTo(2.5, 0);
        ctx.lineTo(-4, 3.5);
        ctx.stroke();
        ctx.restore();
        nextMark += spacing;
      }
      distAcc += segLen;
    }
    ctx.restore();
  }

  drawRoutes(ctx, state) {
    const r = state.rider;
    let liveActiveWps = [];
    if (state.activeOrders?.length > 0 && state.travelWaypoints?.length > 0) {
      const firstTw = state.travelWaypoints[0];
      const startIdx = Math.hypot(firstTw.x - r.x, firstTw.y - r.y) <= 0.5 ? 1 : 0;
      liveActiveWps = [
        { x: r.x, y: r.y, nodeId: r.currentNodeId || null },
        ...state.travelWaypoints.slice(startIdx)
      ];
    } else {
      liveActiveWps = state.activePlan?.waypoints || [];
    }

    const preview = state.selectedOfferPreview;
    const diff = preview?.routeDiff;

    let activeKeptPts = liveActiveWps;
    let activeReplacedPts = [];
    let extensionPts = [];
    let junctionPoint = null;

    if (preview && diff && diff.mode !== 'empty') {
      if (diff.mode === 'standalone') {
        activeKeptPts = [];
        activeReplacedPts = [];
        extensionPts =
          diff.extensionWaypoints.length >= 2
            ? [
                { x: r.x, y: r.y, nodeId: r.currentNodeId || null },
                ...diff.extensionWaypoints.slice(1)
              ]
            : diff.extensionWaypoints;
        junctionPoint = null;
      } else if (diff.mode === 'fully_covered') {
        activeKeptPts = liveActiveWps;
        activeReplacedPts = [];
        extensionPts = [];
        junctionPoint = null;
      } else if (diff.mode === 'append') {
        activeKeptPts = liveActiveWps;
        activeReplacedPts = [];
        extensionPts = diff.extensionWaypoints;
        junctionPoint = diff.junctionPoint;
      } else if (diff.mode === 'branch') {
        const tailCount = (preview.currentPlan?.waypoints?.length || 0) - 1 - diff.sharedPrefixIndex;
        const cand = liveActiveWps.length - 1 - tailCount;
        const matchesJunction = (wp) =>
          Boolean(
            diff.junctionPoint &&
              ((wp.nodeId && diff.junctionPoint.nodeId && wp.nodeId === diff.junctionPoint.nodeId) ||
                Math.hypot(wp.x - diff.junctionPoint.x, wp.y - diff.junctionPoint.y) <= 2)
          );

        let liveBranchIdx = -1;
        if (cand >= 0 && cand < liveActiveWps.length && matchesJunction(liveActiveWps[cand])) {
          liveBranchIdx = cand;
        } else {
          liveBranchIdx = liveActiveWps.findIndex(matchesJunction);
        }

        if (liveBranchIdx >= 0) {
          activeKeptPts = liveActiveWps.slice(0, liveBranchIdx + 1);
          activeReplacedPts = liveActiveWps.slice(liveBranchIdx);
        } else {
          activeKeptPts = [];
          activeReplacedPts = liveActiveWps;
        }
        extensionPts = diff.extensionWaypoints;
        junctionPoint = diff.junctionPoint;
      } else if (diff.mode === 'reroute') {
        activeKeptPts = [];
        activeReplacedPts = liveActiveWps;
        extensionPts =
          diff.extensionWaypoints.length >= 2
            ? [
                { x: r.x, y: r.y, nodeId: r.currentNodeId || null },
                ...diff.extensionWaypoints.slice(1)
              ]
            : diff.extensionWaypoints;
        junctionPoint = null;
      }
    }

    // 1. Dimmed old active tail that would be replaced by a branch/reroute
    if (activeReplacedPts.length >= 2) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(activeReplacedPts[0].x, activeReplacedPts[0].y);
      for (let i = 1; i < activeReplacedPts.length; i++) {
        ctx.lineTo(activeReplacedPts[i].x, activeReplacedPts[i].y);
      }
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = '#00d084';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();
    }

    // 2. Active kept route (正在跑): solid bright emerald with dark outline & directional chevrons
    if (activeKeptPts.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(activeKeptPts[0].x, activeKeptPts[0].y);
      for (let i = 1; i < activeKeptPts.length; i++) {
        ctx.lineTo(activeKeptPts[i].x, activeKeptPts[i].y);
      }
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 13.5;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 11;
      ctx.stroke();
      ctx.strokeStyle = '#00d084';
      ctx.lineWidth = 7.4;
      ctx.stroke();
      ctx.restore();

      this.drawRouteChevrons(ctx, activeKeptPts, 38, 44, '#ffffff');
    }

    // 3. Magenta dashed extension line (延长线): halo + animated white backing + vivid magenta dashes
    if (extensionPts.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(extensionPts[0].x, extensionPts[0].y);
      for (let i = 1; i < extensionPts.length; i++) {
        ctx.lineTo(extensionPts[i].x, extensionPts[i].y);
      }
      ctx.strokeStyle = 'rgba(255, 42, 133, 0.28)';
      ctx.lineWidth = 14;
      ctx.stroke();

      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -this.time * 54;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10;
      ctx.stroke();

      ctx.strokeStyle = '#ff2a85';
      ctx.lineWidth = 6.2;
      ctx.stroke();
      ctx.restore();
    }

    // 4. Junction handoff marker where emerald route meets magenta extension line
    if (junctionPoint && extensionPts.length >= 2) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 6.5);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 42, 133, 0.35)';
      ctx.beginPath();
      ctx.arc(junctionPoint.x, junctionPoint.y, 11 + pulse * 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(junctionPoint.x, junctionPoint.y, 7.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ff2a85';
      ctx.beginPath();
      ctx.arc(junctionPoint.x, junctionPoint.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 5. Subtle dotted magenta connector between candidate shop & destination building
    if (state.selectedOfferId) {
      const offer = state.offers.find((o) => o.id === state.selectedOfferId);
      if (offer) {
        const shopNode = CITY.nodesMap.get(offer.shopNodeId);
        const destNode = CITY.nodesMap.get(offer.destNodeId);
        if (shopNode && destNode) {
          const midX = (shopNode.x + destNode.x) / 2;
          const midY = (shopNode.y + destNode.y) / 2 - 48;
          ctx.save();
          ctx.setLineDash([4, 6]);
          ctx.strokeStyle = 'rgba(255, 42, 133, 0.32)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(shopNode.x, shopNode.y);
          ctx.quadraticCurveTo(midX, midY, destNode.x, destNode.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  drawDustPuffs(ctx) {
    for (const p of this.dustPuffs) {
      const ratio = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, ratio * 0.72);
      ctx.fillStyle = p.turbo ? (ratio > 0.5 ? '#fde047' : '#ff6b35') : '#f8fafc';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.8 + (1 - ratio) * 0.9), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawRainRipples(ctx, state) {
    if (!state.rainActive) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
    ctx.lineWidth = 1.6;
    for (const rip of this.ripples) {
      const p = rip.life / rip.maxLife;
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      ctx.ellipse(rip.x, rip.y, 4 + p * 12, 2 + p * 5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- Pass 3: Depth-Sorted 3D Extruded World Objects ----

  drawExtrudedBox(ctx, left, top, w, h, height, colors, extras = null) {
    const right = left + w;
    const bottom = top + h;

    const tl = this.project(left, top, 0);
    const bl = this.project(left, bottom, 0);
    const br = this.project(right, bottom, 0);

    const tlt = this.project(left, top, height);
    const trt = this.project(right, top, height);
    const brt = this.project(right, bottom, height);
    const blt = this.project(left, bottom, height);

    // Subtle ground cast shadow toward right-back/southeast
    if (!extras?.noShadow) {
      const sh = this.project(left + 6, top + 6, 0);
      const shB = this.project(left + 6, bottom + 6, 0);
      const shBR = this.project(right + 6, bottom + 6, 0);
      const shTR = this.project(right + 6, top + 6, 0);
      tracePoly(ctx, [sh, shTR, shBR, shB]);
      ctx.fillStyle = 'rgba(28, 36, 44, 0.2)';
      ctx.fill();
    }

    // West shaded face (TL -> BL)
    tracePoly(ctx, [tl, bl, blt, tlt]);
    ctx.fillStyle = colors.side;
    ctx.fill();
    ctx.strokeStyle = colors.stroke || '#2b2d34';
    ctx.lineWidth = Math.max(0.8, (extras?.lineWidth ?? 1.4) * this.scale * 1.4);
    ctx.stroke();

    // South sunlit front face (BL -> BR)
    tracePoly(ctx, [bl, br, brt, blt]);
    ctx.fillStyle = colors.front;
    ctx.fill();
    ctx.stroke();

    // Optional front windows on residential buildings
    if (extras?.windows) {
      const cols = extras.windows;
      for (let i = 0; i < cols; i++) {
        const fx0 = left + w * (0.16 + i * (0.68 / cols));
        const fx1 = fx0 + w * 0.16;
        const wz0 = height * 0.28;
        const wz1 = height * 0.68;
        tracePoly(ctx, [
          this.project(fx0, bottom, wz0),
          this.project(fx1, bottom, wz0),
          this.project(fx1, bottom, wz1),
          this.project(fx0, bottom, wz1)
        ]);
        ctx.fillStyle = '#fde68a';
        ctx.fill();
        ctx.strokeStyle = 'rgba(43, 45, 52, 0.55)';
        ctx.lineWidth = Math.max(0.6, 0.9 * this.scale);
        ctx.stroke();
      }
    }

    // Optional storefront glass window & door on shops
    if (extras?.storefront) {
      tracePoly(ctx, [
        this.project(left + w * 0.12, bottom, height * 0.08),
        this.project(left + w * 0.62, bottom, height * 0.08),
        this.project(left + w * 0.62, bottom, height * 0.62),
        this.project(left + w * 0.12, bottom, height * 0.62)
      ]);
      ctx.fillStyle = '#bae6fd';
      ctx.fill();
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.55)';
      ctx.lineWidth = Math.max(0.6, 0.9 * this.scale);
      ctx.stroke();

      tracePoly(ctx, [
        this.project(left + w * 0.70, bottom, 0),
        this.project(left + w * 0.88, bottom, 0),
        this.project(left + w * 0.88, bottom, height * 0.64),
        this.project(left + w * 0.70, bottom, height * 0.64)
      ]);
      ctx.fillStyle = '#7c2d12';
      ctx.fill();
    }

    // Elevated top roof face
    tracePoly(ctx, [tlt, trt, brt, blt]);
    ctx.fillStyle = colors.roof;
    ctx.fill();
    ctx.strokeStyle = colors.stroke || '#2b2d34';
    ctx.lineWidth = Math.max(0.8, (extras?.lineWidth ?? 1.5) * this.scale * 1.4);
    ctx.stroke();

    // Subtle sunlit ridge highlight along roof back-left
    if (!extras?.noHighlight) {
      tracePoly(ctx, [
        this.project(left + 4, top + 4, height),
        this.project(right - 4, top + 4, height),
        this.project(right - 4, top + Math.min(11, h * 0.34), height),
        this.project(left + 4, top + Math.min(11, h * 0.34), height)
      ]);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fill();
    }

    // Slanted 3D striped awning along front edge of shops
    if (extras?.awning) {
      const stripes = 6;
      const sw = w / stripes;
      for (let i = 0; i < stripes; i++) {
        const ax0 = left + i * sw;
        const ax1 = ax0 + sw;
        tracePoly(ctx, [
          this.project(ax0, bottom + 7, height * 0.72),
          this.project(ax1, bottom + 7, height * 0.72),
          this.project(ax1, bottom - 2, height * 0.96),
          this.project(ax0, bottom - 2, height * 0.96)
        ]);
        ctx.fillStyle = i % 2 === 0 ? extras.awning[0] : extras.awning[1];
        ctx.fill();
        ctx.strokeStyle = 'rgba(31, 41, 55, 0.35)';
        ctx.lineWidth = Math.max(0.5, 0.8 * this.scale);
        ctx.stroke();
      }
    }
  }

  drawRider3D(ctx, state) {
    const r = state.rider;
    const p0 = this.project(r.x, r.y, 0);
    const p1 = this.project(r.x + Math.cos(r.heading) * 14, r.y + Math.sin(r.heading) * 14, 0);
    const screenAngle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const s = this.scale;

    // Ground contact shadow
    ctx.save();
    ctx.translate(p0.x, p0.y + 1 * s);
    ctx.rotate(screenAngle);
    ctx.fillStyle = 'rgba(20, 28, 36, 0.32)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 17 * s, 9.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Turbo aura & flame trail
    if (state.turboActive) {
      const pFlame = this.project(r.x, r.y, 5);
      ctx.save();
      ctx.translate(pFlame.x, pFlame.y);
      ctx.rotate(screenAngle);
      const flicker = Math.sin(this.time * 48) * 5;
      ctx.fillStyle = '#ff6b00';
      ctx.beginPath();
      ctx.moveTo(-14 * s, -6 * s);
      ctx.lineTo((-34 - flicker) * s, 0);
      ctx.lineTo(-14 * s, 6 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(-13 * s, -3.5 * s);
      ctx.lineTo((-25 - flicker * 0.6) * s, 0);
      ctx.lineTo(-13 * s, 3.5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.8)';
      ctx.lineWidth = Math.max(1.4, 3 * s);
      ctx.beginPath();
      ctx.arc(0, 0, 22 * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Elevated scooter body
    const pBody = this.project(r.x, r.y, 5);
    ctx.save();
    ctx.translate(pBody.x, pBody.y);
    ctx.rotate(screenAngle);

    // Wheels
    ctx.fillStyle = '#1f2937';
    roundRectPath(ctx, -15 * s, -7 * s, 9 * s, 4.5 * s, 2 * s);
    ctx.fill();
    roundRectPath(ctx, -15 * s, 2.5 * s, 9 * s, 4.5 * s, 2 * s);
    ctx.fill();
    roundRectPath(ctx, 8 * s, -3 * s, 10 * s, 6 * s, 3 * s);
    ctx.fill();

    // Headlight beam
    ctx.fillStyle = 'rgba(255, 245, 157, 0.52)';
    ctx.beginPath();
    ctx.moveTo(13 * s, -3 * s);
    ctx.lineTo(31 * s, -10 * s);
    ctx.lineTo(31 * s, 10 * s);
    ctx.lineTo(13 * s, 3 * s);
    ctx.closePath();
    ctx.fill();

    // Scooter chassis
    ctx.fillStyle = '#ff6b35';
    roundRectPath(ctx, -14 * s, -8 * s, 27 * s, 16 * s, 7 * s);
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = Math.max(1, 2 * s);
    ctx.stroke();

    // 3D thermal delivery box on back
    ctx.fillStyle = '#d99100';
    roundRectPath(ctx, -14 * s, -5 * s, 12.5 * s, 13 * s, 3 * s);
    ctx.fill();
    ctx.fillStyle = '#ffb703';
    roundRectPath(ctx, -14 * s, -9.5 * s, 12.5 * s, 13 * s, 3 * s);
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = Math.max(0.9, 1.6 * s);
    ctx.stroke();

    const carried = state.activeOrders.filter((o) => o.status === 'picked_up');
    carried.slice(0, 3).forEach((ord, idx) => {
      ctx.fillStyle = ord.color;
      ctx.beginPath();
      ctx.arc(-8 * s, (-6.5 + idx * 3.8) * s, Math.max(1.8, 2.1 * s), 0, Math.PI * 2);
      ctx.fill();
    });

    // Handlebar
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = Math.max(1.2, 2.4 * s);
    ctx.beginPath();
    ctx.moveTo(10 * s, -7.5 * s);
    ctx.lineTo(10 * s, 7.5 * s);
    ctx.stroke();
    ctx.restore();

    // Elevated rider helmet bobbing smoothly
    const bob = state.rider.moving ? Math.abs(Math.sin(this.time * 16)) * 1.4 : 0;
    const pHead = this.project(r.x + Math.cos(r.heading) * 3, r.y + Math.sin(r.heading) * 3, 12 + bob);
    ctx.save();
    ctx.translate(pHead.x, pHead.y);
    ctx.rotate(screenAngle);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(4.5, 7.6 * s), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = Math.max(1.1, 2 * s);
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(3.4 * s, 0, Math.max(2.2, 4 * s), -0.9, 0.9);
    ctx.fill();
    ctx.restore();
  }

  draw3DWorldObjects(ctx, state) {
    const drawList = [];
    const floatingLabels = [];

    const pushWallSeg = (left, top, w, h, height = 12) => {
      if (w <= 1 || h <= 1) return;
      drawList.push({
        depth: this.project(left + w / 2, top + h, 0).y,
        draw: () =>
          this.drawExtrudedBox(
            ctx,
            left,
            top,
            w,
            h,
            height,
            {
              front: '#cfa477',
              side: '#a8805a',
              roof: '#e8ccb0',
              stroke: '#4a3f35'
            },
            { noShadow: true, noHighlight: true, lineWidth: 1.0 }
          )
      });
    };

    // 1. Walled compound 3D stone brick walls, corner pillars, gate pillars, guard booth & barrier arm
    for (const c of CITY.compounds) {
      if (!c.walled) continue;
      const { x, y, w, h } = c.rect;
      const t = 7;
      const gapHalf = 19;

      // Top wall
      if (c.gateSide === 'top') {
        const g1 = Math.max(x + 12, c.gateX - gapHalf);
        const g2 = Math.min(x + w - 12, c.gateX + gapHalf);
        pushWallSeg(x, y - t / 2, g1 - x, t);
        pushWallSeg(g2, y - t / 2, x + w - g2, t);
      } else {
        pushWallSeg(x, y - t / 2, w / 2, t);
        pushWallSeg(x + w / 2, y - t / 2, w / 2, t);
      }

      // Bottom wall
      if (c.gateSide === 'bottom') {
        const g1 = Math.max(x + 12, c.gateX - gapHalf);
        const g2 = Math.min(x + w - 12, c.gateX + gapHalf);
        pushWallSeg(x, y + h - t / 2, g1 - x, t);
        pushWallSeg(g2, y + h - t / 2, x + w - g2, t);
      } else {
        pushWallSeg(x, y + h - t / 2, w / 2, t);
        pushWallSeg(x + w / 2, y + h - t / 2, w / 2, t);
      }

      // Left wall
      if (c.gateSide === 'left') {
        const g1 = Math.max(y + 12, c.gateY - gapHalf);
        const g2 = Math.min(y + h - 12, c.gateY + gapHalf);
        pushWallSeg(x - t / 2, y, t, g1 - y);
        pushWallSeg(x - t / 2, g2, t, y + h - g2);
      } else {
        pushWallSeg(x - t / 2, y, t, h / 2);
        pushWallSeg(x - t / 2, y + h / 2, t, h / 2);
      }

      // Right wall
      if (c.gateSide === 'right') {
        const g1 = Math.max(y + 12, c.gateY - gapHalf);
        const g2 = Math.min(y + h - 12, c.gateY + gapHalf);
        pushWallSeg(x + w - t / 2, y, t, g1 - y);
        pushWallSeg(x + w - t / 2, g2, t, y + h - g2);
      } else {
        pushWallSeg(x + w - t / 2, y, t, h / 2);
        pushWallSeg(x + w - t / 2, y + h / 2, t, h / 2);
      }

      // 4 3D corner stone pillars
      for (const [px, py] of [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h]
      ]) {
        drawList.push({
          depth: this.project(px, py + 4.5, 0).y,
          draw: () =>
            this.drawExtrudedBox(
              ctx,
              px - 4.5,
              py - 4.5,
              9,
              9,
              15,
              { front: '#c29870', side: '#9a734f', roof: '#edd5bc', stroke: '#3d3228' },
              { noShadow: true, noHighlight: true, lineWidth: 1.0 }
            )
        });
      }

      // 2 gate entrance pillars + 3D striped barrier arm + guard booth
      const isHorizGate = c.gateSide === 'top' || c.gateSide === 'bottom';
      const p1 = isHorizGate ? [c.gateX - gapHalf, c.gateY] : [c.gateX, c.gateY - gapHalf];
      const p2 = isHorizGate ? [c.gateX + gapHalf, c.gateY] : [c.gateX, c.gateY + gapHalf];
      for (const [gx, gy] of [p1, p2]) {
        drawList.push({
          depth: this.project(gx, gy + 5, 0).y,
          draw: () =>
            this.drawExtrudedBox(
              ctx,
              gx - 5,
              gy - 5,
              10,
              10,
              17,
              { front: '#d9b08c', side: '#a67d57', roof: '#f6e4cf', stroke: '#3b3026' },
              { noShadow: true, noHighlight: true, lineWidth: 1.1 }
            )
        });
      }

      // Striped security barrier arm (道闸) suspended at z=9..13
      drawList.push({
        depth: this.project((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2 + 2, 0).y + 0.5,
        draw: () => {
          const a = this.project(p1[0], p1[1], 9);
          const bx = isHorizGate ? p1[0] + 27 : p1[0];
          const by = isHorizGate ? p1[1] : p1[1] + 27;
          const b = this.project(bx, by, 13.5);
          ctx.save();
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = Math.max(2.2, 3.6 * this.scale * 1.4);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          ctx.setLineDash([4 * this.scale * 1.3, 5 * this.scale * 1.3]);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.5, 2.5 * this.scale * 1.4);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          ctx.restore();
        }
      });

      // Tiny 3D guard booth beside gate pillar
      const boothLeft = isHorizGate ? p2[0] + 6 : c.gateSide === 'left' ? p2[0] + 4 : p2[0] - 17;
      const boothTop = isHorizGate ? (c.gateSide === 'bottom' ? p2[1] - 13 : p2[1] + 3) : p2[1] + 5;
      drawList.push({
        depth: this.project(boothLeft + 6.5, boothTop + 11, 0).y,
        draw: () =>
          this.drawExtrudedBox(
            ctx,
            boothLeft,
            boothTop,
            13,
            11,
            16,
            { front: '#fffdf7', side: '#dce1e8', roof: '#3b82f6', stroke: '#1e293b' },
            { noShadow: true, noHighlight: true, lineWidth: 1.0 }
          )
      });
    }

    // 2. All 18 3D residential buildings
    for (const c of CITY.compounds) {
      for (const b of c.buildings) {
        const left = b.x - b.w / 2;
        const top = b.y - b.h / 2;
        const h = 23;
        drawList.push({
          depth: this.project(b.x, top + b.h, 0).y,
          draw: () =>
            this.drawExtrudedBox(
              ctx,
              left,
              top,
              b.w,
              b.h,
              h,
              {
                front: '#fbf7ee',
                side: '#dfd6c3',
                roof: c.roofColor,
                stroke: '#1f2937'
              },
              { windows: 2, lineWidth: 1.3 }
            )
        });
        floatingLabels.push({
          kind: 'building',
          x: b.x,
          y: b.y,
          z: h,
          text: b.label
        });
      }
    }

    // 3. All 6 3D shops with slanted striped awnings
    for (const s of CITY.shops) {
      const left = s.x - s.w / 2;
      const top = s.y - s.h / 2;
      const h = 25;
      drawList.push({
        depth: this.project(s.x, top + s.h, 0).y,
        draw: () =>
          this.drawExtrudedBox(
            ctx,
            left,
            top,
            s.w,
            s.h,
            h,
            {
              front: '#fffdf7',
              side: '#e6dfd1',
              roof: '#fff8ec',
              stroke: '#1f2937'
            },
            { storefront: true, awning: s.awning, lineWidth: 1.5 }
          )
      });
      floatingLabels.push({
        kind: 'shop',
        x: s.x,
        y: s.y - 2,
        z: h + 1,
        icon: s.icon,
        text: s.name,
        color: s.color
      });
    }

    // 4. All 3D trees with trunk + layered canopies
    const sway = Math.sin(this.time * 1.4) * 1.2;
    for (let i = 0; i < CITY.trees.length; i++) {
      const t = CITY.trees[i];
      const dx = (i % 2 === 0 ? sway : -sway) * 0.5;
      drawList.push({
        depth: this.project(t.x, t.y, 0).y,
        draw: () => {
          const base = this.project(t.x, t.y, 0);
          const trunkTop = this.project(t.x, t.y, 10);
          const canopy1 = this.project(t.x + dx, t.y, 14);
          const canopy2 = this.project(t.x + dx - t.r * 0.16, t.y - t.r * 0.1, 18.5);
          const s = this.scale;

          ctx.fillStyle = 'rgba(28, 48, 24, 0.2)';
          ctx.beginPath();
          ctx.ellipse(base.x + 3 * s, base.y + 2 * s, t.r * s * 0.92, t.r * s * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#6c4f37';
          ctx.lineWidth = Math.max(2.2, 5.2 * s);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(base.x, base.y);
          ctx.lineTo(trunkTop.x, trunkTop.y);
          ctx.stroke();

          ctx.fillStyle = i % 5 === 0 ? '#5ea351' : '#4a9346';
          ctx.beginPath();
          ctx.arc(canopy1.x, canopy1.y, Math.max(4, t.r * s * 0.95), 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = i % 5 === 0 ? '#84c96b' : '#70b85a';
          ctx.beginPath();
          ctx.arc(canopy2.x, canopy2.y, Math.max(3, t.r * s * 0.72), 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }

    // 5. 3D Courier Scooter
    drawList.push({
      depth: this.project(state.rider.x, state.rider.y, 0).y + 1,
      draw: () => this.drawRider3D(ctx, state)
    });

    // Painter's algorithm sort: back-to-front by projected ground Y
    drawList.sort((a, b) => a.depth - b.depth);
    for (const item of drawList) {
      item.draw();
    }

    return floatingLabels;
  }

  // ---- Pass 4: Crisp Upright Screen-Space Overlays ----

  drawFloatingLabels(ctx, labels) {
    const isTiny = this.cssWidth <= 500;
    for (const lbl of labels) {
      const pt = this.project(lbl.x, lbl.y, lbl.z);
      if (lbl.kind === 'building') {
        ctx.save();
        ctx.font = `900 ${isTiny ? 8.5 : 11.5}px "Noto Sans SC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = isTiny ? 2.4 : 3;
        ctx.strokeStyle = 'rgba(20, 26, 36, 0.75)';
        ctx.strokeText(lbl.text, pt.x, pt.y);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(lbl.text, pt.x, pt.y);
        ctx.restore();
      } else if (lbl.kind === 'shop') {
        ctx.save();
        const fontSize = isTiny ? (lbl.text.length >= 5 ? 7.8 : 8.5) : lbl.text.length >= 5 ? 10.5 : 11.5;
        ctx.font = `900 ${fontSize}px "Noto Sans SC", sans-serif`;
        const textW = ctx.measureText(`${lbl.icon}${lbl.text}`).width;
        const padX = isTiny ? 5 : 8;
        const pillW = textW + padX * 2;
        const pillH = isTiny ? 15 : 21;
        ctx.fillStyle = 'rgba(255, 253, 247, 0.96)';
        roundRectPath(ctx, pt.x - pillW / 2, pt.y - pillH / 2, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.strokeStyle = lbl.color || '#1f2937';
        ctx.lineWidth = isTiny ? 1.5 : 2;
        ctx.stroke();

        ctx.fillStyle = '#1f2937';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${lbl.icon}${lbl.text}`, pt.x, pt.y + 0.5);
        ctx.restore();
      }
    }
  }

  drawCompoundBadges(ctx) {
    const isTiny = this.cssWidth <= 500;
    for (const c of CITY.compounds) {
      if (!c.badgePos) continue;
      const pt = this.project(c.badgePos.x + 35, c.badgePos.y + 9.5, 4);
      ctx.save();
      const text = `${c.walled ? '🧱' : '🌿'}${c.name}`;
      const fontSize = isTiny ? 7.8 : 10.5;
      ctx.font = `800 ${fontSize}px "Noto Sans SC", sans-serif`;
      const pillW = ctx.measureText(text).width + (isTiny ? 8 : 14);
      const pillH = isTiny ? 14 : 19;
      ctx.fillStyle = 'rgba(255, 253, 247, 0.93)';
      roundRectPath(ctx, pt.x - pillW / 2, pt.y - pillH / 2, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.strokeStyle = c.walled ? '#a47e5c' : '#52b788';
      ctx.lineWidth = isTiny ? 1.2 : 1.6;
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, pt.x, pt.y + 0.5);
      ctx.restore();
    }
  }

  drawPendingBubbles(ctx, state) {
    const byShop = new Map();
    for (const offer of state.offers) {
      if (!byShop.has(offer.shopNodeId)) byShop.set(offer.shopNodeId, []);
      byShop.get(offer.shopNodeId).push(offer);
    }

    const bob = Math.sin(this.time * 4.2) * 3;
    const isTiny = this.cssWidth <= 500;
    const spreadBase = isTiny ? 11.5 : 16;
    const spreadWorld = (spreadBase * 2 + 3) / Math.max(0.25, this.scale);
    for (const [shopNodeId, list] of byShop.entries()) {
      const shop = CITY.shopsMap.get(shopNodeId);
      if (!shop) continue;
      const isBottomRow = shop.y > 500;

      list.slice(0, 3).forEach((offer, idx) => {
        const bx = shop.x + (idx - (Math.min(list.length, 3) - 1) / 2) * spreadWorld;
        const by = isBottomRow ? shop.y + 46 : shop.y - 40;
        const bz = (isBottomRow ? -4 : 66) + bob;
        const screenPt = this.project(bx, by, bz);
        const isSelected = offer.id === state.selectedOfferId;
        const radius = isTiny ? (isSelected ? 12 : 10) : isSelected ? 17 : 14.5;

        this.bubbleHitboxes.push({
          offerId: offer.id,
          sx: screenPt.x,
          sy: screenPt.y,
          sr: radius + (this.scale < 0.45 ? 9 : 5)
        });

        ctx.save();
        ctx.fillStyle = isSelected ? '#ff6b35' : offer.isVip ? '#f59e0b' : '#ffffff';
        ctx.beginPath();
        ctx.arc(screenPt.x, screenPt.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1f2937';
        ctx.lineWidth = isSelected ? 2.4 : 1.8;
        ctx.stroke();

        ctx.fillStyle = isSelected ? '#ffffff' : '#1f2937';
        ctx.font = `800 ${isTiny ? 8.0 : 10.2}px "Fredoka", "Noto Sans SC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          offer.isVip ? `★¥${Math.round(offer.payout)}` : `¥${Math.round(offer.payout)}`,
          screenPt.x,
          screenPt.y + 0.5
        );
        ctx.restore();
      });
    }
  }

  drawStopMarkers(ctx, state) {
    const stops = state.activePlan?.stops || [];
    const seenAtNode = new Map();
    const isTiny = this.cssWidth <= 500;

    stops.forEach((stop, index) => {
      const node = CITY.nodesMap.get(stop.nodeId);
      if (!node) return;
      const offsetCount = seenAtNode.get(stop.nodeId) || 0;
      seenAtNode.set(stop.nodeId, offsetCount + 1);

      let markerZ = 26 + offsetCount * 10;
      if (stop.type === 'pickup' && CITY.shopsMap.has(stop.nodeId)) {
        const shop = CITY.shopsMap.get(stop.nodeId);
        markerZ = shop.y > 500 ? 28 : 12;
      }
      const pt = this.project(node.x, node.y, markerZ);
      const mx = pt.x + offsetCount * (isTiny ? 15 : 21);
      const my = pt.y;
      const rad = isTiny ? 8.5 : 11.5;

      ctx.save();
      ctx.fillStyle = stop.type === 'pickup' ? '#ffb703' : '#00d084';
      ctx.beginPath();
      ctx.arc(mx, my, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = isTiny ? 1.5 : 2;
      ctx.stroke();

      ctx.fillStyle = stop.type === 'pickup' ? '#1f2937' : '#ffffff';
      ctx.font = `900 ${isTiny ? 7.8 : 10.5}px "Noto Sans SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${index + 1}${stop.type === 'pickup' ? '取' : '送'}`, mx, my + 0.5);
      ctx.restore();
    });

    if (state.selectedOfferId) {
      const offer = state.offers.find((o) => o.id === state.selectedOfferId);
      if (offer) {
        const bounce = Math.sin(this.time * 7) * 3;
        const drawPreviewPill = (nodeId, text) => {
          const node = CITY.nodesMap.get(nodeId);
          if (!node) return;
          const activeOverlap = seenAtNode.get(nodeId) || 0;
          let pillZ = 32 + bounce;
          if (CITY.shopsMap.has(nodeId)) {
            const shop = CITY.shopsMap.get(nodeId);
            pillZ = (shop.y > 500 ? 28 : 12) + bounce;
          }
          const pt = this.project(node.x, node.y, pillZ);
          const px = pt.x + (activeOverlap > 0 ? activeOverlap * (isTiny ? 18 : 25) + 8 : 0);
          const py = pt.y;
          const pw = isTiny ? 28 : 38;
          const ph = isTiny ? 16 : 21;

          ctx.save();
          ctx.fillStyle = '#ff2a85';
          roundRectPath(ctx, px - pw / 2, py - ph / 2, pw, ph, ph / 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = isTiny ? 1.8 : 2.4;
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = `900 ${isTiny ? 8.2 : 11}px "Noto Sans SC", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, px, py + 0.5);
          ctx.restore();
        };

        drawPreviewPill(offer.shopNodeId, '预取');
        drawPreviewPill(offer.destNodeId, '预送');
      }
    }
  }

  drawRainOverlay(ctx, state) {
    if (!state.rainActive) return;

    ctx.save();
    ctx.fillStyle = 'rgba(30, 58, 95, 0.14)';
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    ctx.globalAlpha = 0.65;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const drop of this.raindrops) {
      const rx = drop.x * this.cssWidth;
      const ry = drop.y * this.cssHeight;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - drop.len * 0.24, ry + drop.len);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawToasts(ctx, state) {
    const isTiny = this.cssWidth <= 500;
    for (const toast of state.toasts) {
      const p = toast.age / toast.duration;
      const alpha = p < 0.7 ? 1 : (1 - p) / 0.3;
      const pt = this.project(toast.x, toast.y, 26 + p * 46);

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `900 ${isTiny ? 12.5 : 15.5}px "Fredoka", "Noto Sans SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = isTiny ? 3 : 4;
      ctx.strokeStyle = 'rgba(31, 41, 55, 0.9)';
      ctx.strokeText(toast.text, pt.x, pt.y);
      ctx.fillStyle = toast.color || '#ffd166';
      ctx.fillText(toast.text, pt.x, pt.y);
      ctx.restore();
    }
  }
}
