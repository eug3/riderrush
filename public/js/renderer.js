/**
 * HiDPI Canvas 2D Cartoon Top-Down City Renderer for Rider Rush.
 * Renders the sunlit town, animated pond, shops with striped awnings,
 * residential compounds, route overlays, clickable offer bubbles,
 * animated courier scooter, turbo speed trails, rain easter egg, and world toasts.
 */

import { CITY, WORLD_WIDTH, WORLD_HEIGHT } from './city.js';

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

export class CityRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.time = 0;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.bubbleHitboxes = [];
    this.raindrops = this.createRaindrops(95);
    this.ripples = [];
    this.dustPuffs = [];
  }

  createRaindrops(count) {
    const drops = [];
    for (let i = 0; i < count; i++) {
      drops.push({
        x: Math.random() * WORLD_WIDTH,
        y: Math.random() * WORLD_HEIGHT,
        len: 14 + Math.random() * 14,
        speed: 440 + Math.random() * 240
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
    const cropX = width <= 860 ? 70 : 0;
    const cropY = width <= 860 ? 16 : 0;
    const viewW = WORLD_WIDTH - cropX * 2;
    const viewH = WORLD_HEIGHT - cropY * 2;
    const scaleX = width / viewW;
    const scaleY = height / viewH;
    this.scale = Math.min(scaleX, scaleY);
    this.offsetX = (width - WORLD_WIDTH * this.scale) / 2;
    this.offsetY = (height - WORLD_HEIGHT * this.scale) / 2;
    this.cssWidth = width;
    this.cssHeight = height;
  }

  getViewportTransform() {
    return { scale: this.scale, offsetX: this.offsetX, offsetY: this.offsetY };
  }

  clientToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    return {
      x: (cx - this.offsetX) / this.scale,
      y: (cy - this.offsetY) / this.scale
    };
  }

  hitTestMap(clientX, clientY) {
    const pt = this.clientToWorld(clientX, clientY);
    for (let i = this.bubbleHitboxes.length - 1; i >= 0; i--) {
      const box = this.bubbleHitboxes[i];
      if (Math.hypot(pt.x - box.x, pt.y - box.y) <= box.r) {
        return box.offerId;
      }
    }
    return null;
  }

  updateParticles(dt, state) {
    // Dust or turbo particles behind scooter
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
        drop.x -= drop.speed * 0.22 * dt;
        drop.y += drop.speed * dt;
        if (drop.y > WORLD_HEIGHT + 20 || drop.x < -20) {
          drop.x = Math.random() * (WORLD_WIDTH + 180);
          drop.y = -20 - Math.random() * 80;
        }
      }
      if (Math.random() < 0.35) {
        this.ripples.push({
          x: Math.random() * WORLD_WIDTH,
          y: Math.random() * WORLD_HEIGHT,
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
    // Fill outer letterbox seamlessly with lush meadow green
    ctx.fillStyle = '#97ca6d';
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    this.drawGroundAndGrass(ctx);
    this.drawCompoundsGround(ctx);
    this.drawCentralPark(ctx);
    this.drawRoads(ctx);
    this.drawRoutes(ctx, state);
    this.drawTrees(ctx);
    this.drawHubPavilion(ctx);
    this.drawBuildings(ctx, state);
    this.drawShops(ctx, state);
    this.drawDustPuffs(ctx);
    this.drawRider(ctx, state);
    this.drawPendingBubbles(ctx, state);
    this.drawStopMarkers(ctx, state);
    this.drawRainOverlay(ctx, state);
    this.drawToasts(ctx, state);

    ctx.restore();
  }

  drawGroundAndGrass(ctx) {
    const grad = ctx.createLinearGradient(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    grad.addColorStop(0, '#a8d879');
    grad.addColorStop(0.5, '#9cd06e');
    grad.addColorStop(1, '#91c665');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Subtle decorative mowing stripes for sunlit warmth
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 0; x < WORLD_WIDTH; x += 120) {
      ctx.fillRect(x, 0, 60, WORLD_HEIGHT);
    }
  }

  drawCompoundsGround(ctx) {
    for (const c of CITY.compounds) {
      const { x, y, w, h } = c.rect;
      // Soft shadow
      ctx.fillStyle = 'rgba(31, 41, 55, 0.1)';
      roundRectPath(ctx, x + 4, y + 5, w, h, 20);
      ctx.fill();

      // Courtyard ground
      ctx.fillStyle = c.groundColor;
      roundRectPath(ctx, x, y, w, h, 20);
      ctx.fill();

      // Hedge/fence border
      ctx.strokeStyle = '#9bb583';
      ctx.lineWidth = 4;
      roundRectPath(ctx, x + 1, y + 1, w - 2, h - 2, 19);
      ctx.stroke();

      // Compound name badge inside courtyard corner
      ctx.save();
      const labelY = c.gateSide === 'top' ? y + h - 18 : y + 18;
      const badgeW = 68;
      ctx.fillStyle = 'rgba(255, 253, 247, 0.9)';
      roundRectPath(ctx, c.rect.x + 12, labelY - 10, badgeW, 20, 10);
      ctx.fill();
      ctx.strokeStyle = c.roofColor;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.font = '700 11.5px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.name, c.rect.x + 12 + badgeW / 2, labelY + 0.5);
      ctx.restore();
    }
  }

  drawCentralPark(ctx) {
    const { rect, pond } = CITY.park;
    ctx.fillStyle = 'rgba(31, 41, 55, 0.08)';
    roundRectPath(ctx, rect.x + 3, rect.y + 4, rect.w, rect.h, 22);
    ctx.fill();

    ctx.fillStyle = '#bce68c';
    roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 22);
    ctx.fill();
    ctx.strokeStyle = '#8cc266';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Winding sandy park footpath
    ctx.strokeStyle = '#efe0b9';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(rect.x + 28, rect.y + rect.h - 22);
    ctx.quadraticCurveTo(pond.x, rect.y + rect.h - 58, rect.x + rect.w - 28, rect.y + rect.h - 22);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(pond.x, pond.y, pond.rx + 18, pond.ry + 16, 0, 0, Math.PI * 2);
    ctx.lineWidth = 12;
    ctx.stroke();

    // Sparkling cartoon pond
    const pGrad = ctx.createRadialGradient(pond.x - 16, pond.y - 10, 6, pond.x, pond.y, pond.rx + 10);
    pGrad.addColorStop(0, '#7dd3fc');
    pGrad.addColorStop(1, '#38bdf8');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.ellipse(pond.x, pond.y, pond.rx, pond.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Animated water shimmer arcs
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2.4;
    const wave = Math.sin(this.time * 2.2) * 5;
    ctx.beginPath();
    ctx.arc(pond.x - 14 + wave, pond.y - 6, 12, 0.2, 1.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pond.x + 18 - wave, pond.y + 8, 10, 0.4, 1.7);
    ctx.stroke();

    // Tiny park label
    ctx.fillStyle = '#2d6a4f';
    ctx.font = '700 12px "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('中央公园', pond.x, rect.y + 24);
  }

  drawRoads(ctx) {
    // 1. Alley sidewalks & cobblestone base
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [u, v, type] of CITY.edges) {
      if (type !== 'alley') continue;
      const a = CITY.nodesMap.get(u);
      const b = CITY.nodesMap.get(v);
      ctx.strokeStyle = '#c9bca2';
      ctx.lineWidth = 28;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      ctx.strokeStyle = '#efe5cf';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Subtle dashed cobblestone stripe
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

    // 4. Road dashed yellow centerlines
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

    // 5. Crosswalk stripes at main intersections
    const intersections = ['r_ncw', 'r_nce', 'r_mcw', 'r_mce', 'r_scw', 'r_sce', 'hub'];
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    for (const nid of intersections) {
      const n = CITY.nodesMap.get(nid);
      if (nid === 'hub') {
        for (let i = -2; i <= 2; i++) {
          ctx.fillRect(n.x - 28, n.y + i * 7 - 2, 7, 3.5);
          ctx.fillRect(n.x + 21, n.y + i * 7 - 2, 7, 3.5);
        }
        continue;
      }
      for (let i = -2; i <= 2; i++) {
        ctx.fillRect(n.x + i * 7 - 2, n.y - 25, 3.5, 8);
        ctx.fillRect(n.x + i * 7 - 2, n.y + 17, 3.5, 8);
      }
    }
  }

  drawHubPavilion(ctx) {
    const { hubPavilion } = CITY.park;
    const { x, y, w, h } = hubPavilion;
    ctx.fillStyle = 'rgba(31, 41, 55, 0.16)';
    roundRectPath(ctx, x - w / 2 + 3, y - h / 2 + 4, w, h, 12);
    ctx.fill();

    ctx.fillStyle = '#ffb703';
    roundRectPath(ctx, x - w / 2, y - h / 2, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.fillStyle = '#1f2937';
    ctx.font = '900 12.5px "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏁 骑士驿站', x, y + 1);

    // Hub spot circle on Mid Ave
    const hub = CITY.nodesMap.get(CITY.hubNodeId);
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 183, 3, 0.28)';
    ctx.fill();
    ctx.strokeStyle = '#ffb703';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  drawRouteChevrons(ctx, points, spacing = 36, speed = 42, color = '#ffffff') {
    if (!points || points.length < 2) return;
    const offset = (this.time * speed) % spacing;
    let distAcc = 0;
    let nextMark = offset;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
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
      ctx.lineWidth = 13;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10.5;
      ctx.stroke();
      ctx.strokeStyle = '#00d084';
      ctx.lineWidth = 7;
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
      ctx.lineWidth = 6;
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
          ctx.strokeStyle = 'rgba(255, 42, 133, 0.35)';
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

  drawTrees(ctx) {
    const sway = Math.sin(this.time * 1.4) * 1.2;
    for (let i = 0; i < CITY.trees.length; i++) {
      const t = CITY.trees[i];
      const dx = (i % 2 === 0 ? sway : -sway) * 0.6;
      // Drop shadow
      ctx.fillStyle = 'rgba(31, 41, 55, 0.14)';
      ctx.beginPath();
      ctx.arc(t.x + 4, t.y + 5, t.r, 0, Math.PI * 2);
      ctx.fill();

      // Dark green base foliage
      ctx.fillStyle = i % 5 === 0 ? '#5ea351' : '#4a9346';
      ctx.beginPath();
      ctx.arc(t.x + dx, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit highlight canopy
      ctx.fillStyle = i % 5 === 0 ? '#84c96b' : '#70b85a';
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.24 + dx, t.y - t.r * 0.24, t.r * 0.66, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawBuildings(ctx, state) {
    const selectedOffer = state.offers.find((o) => o.id === state.selectedOfferId);
    const activeDestIds = new Set(state.activeOrders.map((o) => o.destNodeId));
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 6.5);

    for (const c of CITY.compounds) {
      for (const b of c.buildings) {
        const isSelectedDest = selectedOffer?.destNodeId === b.nodeId;
        const isActiveDest = activeDestIds.has(b.nodeId);
        const left = b.x - b.w / 2;
        const top = b.y - b.h / 2;

        // Pulsing ring highlight
        if (isSelectedDest || isActiveDest) {
          ctx.save();
          if (isSelectedDest) {
            ctx.setLineDash([7, 5]);
            ctx.strokeStyle = '#ff2a85';
            ctx.lineWidth = 4 + pulse * 2;
          } else {
            ctx.strokeStyle = '#00d084';
            ctx.lineWidth = 3.2;
          }
          ctx.globalAlpha = 0.78 + pulse * 0.22;
          roundRectPath(ctx, left - 6, top - 6, b.w + 12, b.h + 12, 14);
          ctx.stroke();
          ctx.restore();
        }

        // Shadow
        ctx.fillStyle = 'rgba(31, 41, 55, 0.2)';
        roundRectPath(ctx, left + 4, top + 6, b.w, b.h, 10);
        ctx.fill();

        // Building base wall lip
        ctx.fillStyle = '#f8f5ec';
        roundRectPath(ctx, left, top, b.w, b.h, 10);
        ctx.fill();
        ctx.strokeStyle = '#1f2937';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Colored cartoon roof
        ctx.fillStyle = c.roofColor;
        roundRectPath(ctx, left + 3, top + 3, b.w - 6, b.h - 11, 8);
        ctx.fill();

        // Roof ridge highlight
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        roundRectPath(ctx, left + 8, top + 6, b.w - 16, 10, 5);
        ctx.fill();

        // Building label
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 13px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.label, b.x, b.y - 2);

        // Doorstep node dot
        const node = CITY.nodesMap.get(b.nodeId);
        if (node) {
          ctx.fillStyle = isSelectedDest ? '#ff2a85' : isActiveDest ? '#00d084' : '#b8aa8f';
          ctx.beginPath();
          ctx.arc(node.x, node.y, isSelectedDest || isActiveDest ? 6.8 : 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fffdf7';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }
    }
  }

  drawShops(ctx, state) {
    const selectedOffer = state.offers.find((o) => o.id === state.selectedOfferId);
    const activeShopIds = new Set(
      state.activeOrders.filter((o) => o.status === 'to_pickup').map((o) => o.shopNodeId)
    );
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 6.5);

    for (const s of CITY.shops) {
      const left = s.x - s.w / 2;
      const top = s.y - s.h / 2;
      const isSelected = selectedOffer?.shopNodeId === s.nodeId;
      const isActive = activeShopIds.has(s.nodeId);

      if (isSelected || isActive) {
        ctx.save();
        if (isSelected) {
          ctx.setLineDash([7, 5]);
          ctx.strokeStyle = '#ff2a85';
          ctx.lineWidth = 4 + pulse * 2;
        } else {
          ctx.strokeStyle = '#ffb703';
          ctx.lineWidth = 3.4;
        }
        roundRectPath(ctx, left - 6, top - 6, s.w + 12, s.h + 12, 16);
        ctx.stroke();
        ctx.restore();
      }

      // Drop shadow
      ctx.fillStyle = 'rgba(31, 41, 55, 0.2)';
      roundRectPath(ctx, left + 4, top + 5, s.w, s.h, 12);
      ctx.fill();

      // Main shop body
      ctx.fillStyle = '#fffdf7';
      roundRectPath(ctx, left, top, s.w, s.h, 12);
      ctx.fill();
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Striped cartoon awning along top
      const stripeW = s.w / 6;
      ctx.save();
      roundRectPath(ctx, left + 1.5, top + 1.5, s.w - 3, 16, 10);
      ctx.clip();
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i % 2 === 0 ? s.awning[0] : s.awning[1];
        ctx.fillRect(left + i * stripeW, top, stripeW + 1, 18);
      }
      ctx.restore();

      // Icon & shop name
      ctx.font = '20px system-ui, "Apple Color Emoji", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.icon, left + 10, top + 35);

      ctx.fillStyle = '#1f2937';
      ctx.font = '900 13px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(s.name, left + 38, top + 35);

      // Curb pickup dot on the road
      const node = CITY.nodesMap.get(s.nodeId);
      if (node) {
        ctx.fillStyle = isSelected ? '#ff2a85' : isActive ? '#ffb703' : '#f59e0b';
        ctx.beginPath();
        ctx.arc(node.x, node.y, isSelected || isActive ? 7.4 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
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

  drawRider(ctx, state) {
    const r = state.rider;
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.heading);

    // Turbo aura & flame trail
    if (state.turboActive) {
      ctx.save();
      const flicker = Math.sin(this.time * 48) * 5;
      ctx.fillStyle = '#ff6b00';
      ctx.beginPath();
      ctx.moveTo(-16, -6);
      ctx.lineTo(-34 - flicker, 0);
      ctx.lineTo(-16, 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(-15, -3.5);
      ctx.lineTo(-26 - flicker * 0.6, 0);
      ctx.lineTo(-15, 3.5);
      ctx.closePath();
      ctx.fill();

      // Speed glow halo
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.78)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Contact shadow
    ctx.fillStyle = 'rgba(31, 41, 55, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 4, 17, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wheels
    ctx.fillStyle = '#1f2937';
    roundRectPath(ctx, -16, -7.5, 9, 5, 2.5);
    ctx.fill();
    roundRectPath(ctx, -16, 2.5, 9, 5, 2.5);
    ctx.fill();
    roundRectPath(ctx, 8, -3, 10, 6, 3);
    ctx.fill();

    // Scooter chassis
    ctx.fillStyle = '#ff6b35';
    roundRectPath(ctx, -15, -8.5, 28, 17, 8);
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Headlight beam
    ctx.fillStyle = 'rgba(255, 245, 157, 0.55)';
    ctx.beginPath();
    ctx.moveTo(13, -3);
    ctx.lineTo(30, -10);
    ctx.lineTo(30, 10);
    ctx.lineTo(13, 3);
    ctx.closePath();
    ctx.fill();

    // Thermal delivery box on back
    ctx.fillStyle = '#ffb703';
    roundRectPath(ctx, -14, -7.5, 12, 15, 3.5);
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Tiny colored pips on delivery box indicating carried orders
    const carried = state.activeOrders.filter((o) => o.status === 'picked_up');
    carried.slice(0, 3).forEach((ord, idx) => {
      ctx.fillStyle = ord.color;
      ctx.beginPath();
      ctx.arc(-8, -4.5 + idx * 4.5, 2.1, 0, Math.PI * 2);
      ctx.fill();
    });

    // Rider helmet
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(3, 0, 7.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Helmet visor
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(6.8, 0, 4.2, -0.9, 0.9);
    ctx.fill();

    // Handlebar
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(10, -8);
    ctx.lineTo(10, 8);
    ctx.stroke();

    ctx.restore();
  }

  drawPendingBubbles(ctx, state) {
    // Group pending offers by shop node so bubbles stack gracefully
    const byShop = new Map();
    for (const offer of state.offers) {
      if (!byShop.has(offer.shopNodeId)) byShop.set(offer.shopNodeId, []);
      byShop.get(offer.shopNodeId).push(offer);
    }

    const bob = Math.sin(this.time * 4.2) * 3;
    for (const [shopNodeId, list] of byShop.entries()) {
      const shop = CITY.shopsMap.get(shopNodeId);
      if (!shop) continue;
      const isBottomRow = shop.y > 500;

      list.slice(0, 3).forEach((offer, idx) => {
        const bx = shop.x + (idx - (Math.min(list.length, 3) - 1) / 2) * 34;
        const by = (isBottomRow ? shop.y - 46 : shop.y + 42) + bob + (idx % 2) * -3;
        const isSelected = offer.id === state.selectedOfferId;
        const radius = isSelected ? 19 : 16;

        this.bubbleHitboxes.push({
          offerId: offer.id,
          x: bx,
          y: by,
          r: radius + (this.scale < 0.55 ? 14 : 6)
        });

        ctx.save();
        // Pointer stem
        ctx.fillStyle = isSelected ? '#ff6b35' : offer.isVip ? '#f59e0b' : '#ffffff';
        ctx.beginPath();
        ctx.arc(bx, by, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1f2937';
        ctx.lineWidth = isSelected ? 2.8 : 2;
        ctx.stroke();

        // Inner price text
        ctx.fillStyle = isSelected ? '#ffffff' : '#1f2937';
        ctx.font = '700 10.5px "Fredoka", "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(offer.isVip ? `★¥${Math.round(offer.payout)}` : `¥${Math.round(offer.payout)}`, bx, by + 0.5);
        ctx.restore();
      });
    }
  }

  drawStopMarkers(ctx, state) {
    // Draw numbered active stop markers on map
    const stops = state.activePlan?.stops || [];
    const seenAtNode = new Map();

    stops.forEach((stop, index) => {
      const node = CITY.nodesMap.get(stop.nodeId);
      if (!node) return;
      const offsetCount = seenAtNode.get(stop.nodeId) || 0;
      seenAtNode.set(stop.nodeId, offsetCount + 1);

      const mx = node.x + offsetCount * 22;
      const my = node.y - 22 - offsetCount * 4;

      ctx.save();
      ctx.fillStyle = stop.type === 'pickup' ? '#ffb703' : '#00d084';
      ctx.beginPath();
      ctx.arc(mx, my, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = stop.type === 'pickup' ? '#1f2937' : '#ffffff';
      ctx.font = '900 10.5px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${index + 1}${stop.type === 'pickup' ? '取' : '送'}`, mx, my + 0.5);
      ctx.restore();
    });

    // If an offer is selected, highlight BOTH candidate shop ("预取") and target building ("预送")
    if (state.selectedOfferId) {
      const offer = state.offers.find((o) => o.id === state.selectedOfferId);
      if (offer) {
        const bounce = Math.sin(this.time * 7) * 3;
        const drawPreviewPill = (nodeId, text) => {
          const node = CITY.nodesMap.get(nodeId);
          if (!node) return;
          const activeOverlap = seenAtNode.get(nodeId) || 0;
          const px = node.x + (activeOverlap > 0 ? activeOverlap * 24 + 8 : 0);
          const py = node.y - 27 + bounce;
          const pw = 38;
          const ph = 21;

          ctx.save();
          ctx.fillStyle = '#ff2a85';
          roundRectPath(ctx, px - pw / 2, py - ph / 2, pw, ph, 10);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.4;
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = '900 11px "Noto Sans SC", sans-serif';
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
    // Cool atmospheric overcast tint
    ctx.fillStyle = 'rgba(30, 58, 95, 0.14)';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Rain ripples
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
    ctx.lineWidth = 1.6;
    for (const rip of this.ripples) {
      const p = rip.life / rip.maxLife;
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      ctx.ellipse(rip.x, rip.y, 4 + p * 12, 2 + p * 5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Slanted raindrops
    ctx.globalAlpha = 0.65;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const drop of this.raindrops) {
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - drop.len * 0.24, drop.y + drop.len);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawToasts(ctx, state) {
    for (const toast of state.toasts) {
      const p = toast.age / toast.duration;
      const alpha = p < 0.7 ? 1 : (1 - p) / 0.3;
      const y = toast.y - p * 44;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = '900 16px "Fredoka", "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(31, 41, 55, 0.9)';
      ctx.strokeText(toast.text, toast.x, y);
      ctx.fillStyle = toast.color || '#ffd166';
      ctx.fillText(toast.text, toast.x, y);
      ctx.restore();
    }
  }
}
