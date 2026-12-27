/**
 * Main Game Loop, Simulation State, Easter Eggs, Leaderboard API, and Stable DOM Updates.
 * Important: offer list cards are ONLY rebuilt when offer IDs / active order count / selection change,
 * so live countdown updates never drop user click events!
 */

import { CITY, ROAD_SPEED_MULT, BASE_RIDER_SPEED, PX_PER_KM, regenerateCity } from './city.js';
import { planRoute, evaluateOfferPreview } from './routing.js';
import { SoundEffects } from './audio.js';
import { CityRenderer } from './renderer.js';

const ROUND_DURATION = 180; // 3 minutes = 11:00 -> 14:00 (1s real = 1 min in game)
const MAX_BAG_SIZE = 3;
const TURBO_DURATION = 5.0;
const TURBO_COOLDOWN = 25.0;
const TURBO_SPEED_MULT = 1.65;
const RAIN_SPEED_MULT = 0.82;
const RAIN_FEE_MULT = 1.5;
const ORDER_COLORS = ['#ef476f', '#118ab2', '#ff9f1c', '#8b5cf6', '#10b981'];
const BEST_SCORE_KEY = 'riderrush_best_score_v1';

const STRATEGY_NAMES = {
  greedy: '最近贪心',
  optimal: '全局最短',
  urgent: '急单优先'
};

const STRATEGY_INFO = {
  greedy: {
    name: '最近贪心',
    shortTip: '去当下最近点，顺路拿货',
    desc: '每步选离小哥当下耗时最近的合法取/送点；支持顺路取餐，手感直觉，偶有回头路。'
  },
  optimal: {
    name: '全局最短',
    shortTip: '枚举顺序，总耗时最短',
    desc: '精确搜索手头全部订单的「先取后送」顺序，算出总耗时最短路线；拼 2–3 单最省路。'
  },
  urgent: {
    name: '急单优先',
    shortTip: '先保不超时，再取最短',
    desc: '优先让全部订单累计超时最少（尽量全准时），再选最短路；快超时保连击救场神器。'
  }
};

export class RiderRushGame {
  constructor(dom) {
    this.dom = dom;
    this.audio = new SoundEffects();
    this.renderer = new CityRenderer(dom.canvas);

    this.rafId = null;
    this.lastFrameTime = 0;
    this.lastOfferSignature = '';
    this.lastBagSignature = '';
    this.orderSeq = 1;
    this.colorIdx = 0;
    this.uiTickAcc = 0;
    this.roundToken = 0;
    this.autoPausedForBoard = false;
    this.latestRunId = null;
    this.latestClaimToken = null;
    this.latestRank = null;
    this.cachedLeaderboard = null;

    this.resetState('intro');
    this.bindEvents();
    this.renderAllDOM(true);
    this.startLoop();
  }

  resetState(nextMode = 'playing', { newCity = false } = {}) {
    if (newCity) {
      regenerateCity();
    }
    this.roundToken += 1;
    const myRoundToken = this.roundToken;
    this.autoPausedForBoard = false;
    this.latestRunId = null;
    this.latestClaimToken = null;
    this.latestRank = null;

    const hub = CITY.nodesMap.get(CITY.hubNodeId);
    this.state = {
      mode: nextMode, // 'intro' | 'playing' | 'summary'
      paused: false,
      elapsed: 0,
      strategy: 'greedy',
      sessionId: null,

      money: 0,
      tipTotal: 0,
      delivered: 0,
      onTimeCount: 0,
      lateCount: 0,
      specialCount: 0,
      combo: 0,
      maxCombo: 0,
      distancePx: 0,

      offers: [],
      activeOrders: [],
      selectedOfferId: null,
      selectedOfferPreview: null,
      activePlan: null,

      nextSpawnTimer: 3.5,

      // Easter eggs
      turboActive: false,
      turboRemaining: 0,
      turboCooldown: 0,
      rainActive: false,
      rainRemaining: 0,
      rainBannerRemaining: 0,
      rainSchedule: [56, 122],
      rainTriggered: new Set(),

      rider: {
        x: hub.x,
        y: hub.y,
        heading: 0,
        currentNodeId: CITY.hubNodeId,
        edgeFrom: null,
        edgeTo: null,
        edgeRoadType: 'main',
        moving: false
      },

      toasts: [],
      travelWaypoints: []
    };

    this.travelWaypoints = this.state.travelWaypoints;

    this.spawnOffer({ forceNormal: true });
    this.spawnOffer({ forceNormal: true });
    this.spawnOffer({ forceNormal: true });
    this.state.selectedOfferId = this.state.offers[0]?.id ?? null;
    this.recomputePlans();

    this.lastOfferSignature = '';
    this.lastBagSignature = '';
    this.dom.claimNameBox.classList.add('is-hidden');
    this.dom.leaderboardOverlay.classList.add('is-hidden');
    this.closeStrategyInfo();
    this.updateOverlayVisibility();
    this.syncStrategyButtons();
    this.renderAllDOM(true);

    if (nextMode === 'playing') {
      this.startServerSession(myRoundToken);
    }
  }

  async startServerSession(myRoundToken) {
    try {
      const res = await fetch('/api/runs/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (this.roundToken === myRoundToken && data.sessionId) {
        this.state.sessionId = data.sessionId;
      }
    } catch {
      // Offline / network issue: game stays fully playable locally
    }
  }

  bindEvents() {
    this.dom.btnStart.addEventListener('click', () => {
      this.audio.ensureContext();
      this.resetState('playing', { newCity: false });
      const hub = CITY.nodesMap.get(CITY.hubNodeId);
      this.addToast(hub.x, hub.y - 28, '午高峰开跑！', '#ffd166');
    });

    this.dom.btnPlayAgain.addEventListener('click', () => {
      this.audio.ensureContext();
      this.resetState('playing', { newCity: true });
      const hub = CITY.nodesMap.get(CITY.hubNodeId);
      this.addToast(hub.x, hub.y - 28, '🗺️ 新城市开跑！', '#ffd166');
    });

    this.dom.btnRestart.addEventListener('click', () => {
      this.audio.ensureContext();
      this.resetState('playing', { newCity: true });
      const hub = CITY.nodesMap.get(CITY.hubNodeId);
      this.addToast(hub.x, hub.y - 28, '🗺️ 新城市开跑！', '#ffd166');
    });

    this.dom.btnPauseRestart.addEventListener('click', () => {
      this.audio.ensureContext();
      this.resetState('playing', { newCity: true });
      const hub = CITY.nodesMap.get(CITY.hubNodeId);
      this.addToast(hub.x, hub.y - 28, '🗺️ 新城市开跑！', '#ffd166');
    });

    this.dom.btnPause.addEventListener('click', () => this.togglePause());
    this.dom.btnResume.addEventListener('click', () => this.togglePause(false));

    this.dom.btnMute.addEventListener('click', () => {
      const muted = this.audio.toggleMute();
      this.dom.btnMute.textContent = muted ? '🔇' : '🔊';
    });

    this.dom.btnTurbo.addEventListener('click', () => this.activateTurbo());
    if (this.dom.btnMobileAccept) {
      this.dom.btnMobileAccept.addEventListener('click', () => {
        if (this.state.selectedOfferId && this.state.activeOrders.length < MAX_BAG_SIZE) {
          this.acceptOffer(this.state.selectedOfferId);
        }
      });
    }

    this.dom.btnLeaderboard.addEventListener('click', () => this.openLeaderboard());
    this.dom.btnStartLeaderboard.addEventListener('click', () => this.openLeaderboard());
    this.dom.btnSummaryLeaderboard.addEventListener('click', () => this.openLeaderboard());
    this.dom.btnCloseLeaderboard.addEventListener('click', () => this.closeLeaderboard());
    this.dom.btnRefreshLeaderboard.addEventListener('click', () => this.loadLeaderboard());
    this.dom.leaderboardOverlay.addEventListener('click', (e) => {
      if (e.target === this.dom.leaderboardOverlay) {
        this.closeLeaderboard();
      }
    });

    this.dom.claimNameForm.addEventListener('submit', (e) => this.handleClaimNameSubmit(e));

    this.dom.strategyBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const strat = btn.dataset.strategy;
        this.setStrategy(strat);
      });
    });

    if (this.dom.btnStrategyInfo) {
      this.dom.btnStrategyInfo.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleStrategyInfo();
      });
    }
    if (this.dom.btnCloseStrategyInfo) {
      this.dom.btnCloseStrategyInfo.addEventListener('click', () => this.closeStrategyInfo());
    }
    if (this.dom.strategyInfoItems) {
      this.dom.strategyInfoItems.forEach((item) => {
        item.addEventListener('click', () => {
          const strat = item.dataset.pickStrategy;
          this.setStrategy(strat);
          this.closeStrategyInfo();
        });
      });
    }

    this.dom.canvas.addEventListener('click', (e) => {
      if (this.state.mode !== 'playing') return;
      this.closeStrategyInfo();
      const hitOfferId = this.renderer.hitTestMap(e.clientX, e.clientY);
      if (hitOfferId) {
        this.selectOffer(hitOfferId);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!this.dom.leaderboardOverlay.classList.contains('is-hidden')) {
          this.closeLeaderboard();
          return;
        }
        if (this.dom.strategyInfoCard && !this.dom.strategyInfoCard.classList.contains('is-hidden')) {
          this.closeStrategyInfo();
          return;
        }
      }
      if (!this.dom.leaderboardOverlay.classList.contains('is-hidden')) return;
      if (this.state.mode !== 'playing') return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === '1') {
        this.setStrategy('greedy');
      } else if (e.key === '2') {
        this.setStrategy('optimal');
      } else if (e.key === '3') {
        this.setStrategy('urgent');
      } else if (e.key === 'e' || e.key === 'E' || e.key === 'b' || e.key === 'B') {
        this.activateTurbo();
      } else if (e.key === 'p' || e.key === 'P') {
        this.togglePause();
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (this.state.selectedOfferId && this.state.activeOrders.length < MAX_BAG_SIZE) {
          this.acceptOffer(this.state.selectedOfferId);
        }
      }
    });

    window.addEventListener('resize', () => {
      this.renderer.resize();
    });
  }

  getDistanceKm() {
    return (this.state.distancePx || 0) / PX_PER_KM;
  }

  getIncomePerKm() {
    const km = this.getDistanceKm();
    if (km < 0.02 || this.state.money <= 0) return 0;
    return this.state.money / km;
  }

  toggleStrategyInfo() {
    if (!this.dom.strategyInfoCard) return;
    const isHidden = this.dom.strategyInfoCard.classList.contains('is-hidden');
    this.dom.strategyInfoCard.classList.toggle('is-hidden', !isHidden);
    if (this.dom.btnStrategyInfo) {
      this.dom.btnStrategyInfo.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
    }
    this.syncStrategyButtons();
  }

  closeStrategyInfo() {
    if (!this.dom.strategyInfoCard) return;
    this.dom.strategyInfoCard.classList.add('is-hidden');
    if (this.dom.btnStrategyInfo) {
      this.dom.btnStrategyInfo.setAttribute('aria-expanded', 'false');
    }
  }

  getSpeedMultiplier() {
    let mult = 1.0;
    if (this.state.rainActive) mult *= RAIN_SPEED_MULT;
    if (this.state.turboActive) mult *= TURBO_SPEED_MULT;
    return mult;
  }

  getPhaseInfo() {
    const t = this.state.elapsed;
    if (t < 60) {
      return { name: '热身开张', cls: 'phase-warmup', targetOffers: 4, spawnInterval: 7.5 };
    }
    if (t < 135) {
      return { name: '午高峰爆单', cls: 'phase-peak', targetOffers: 5, spawnInterval: 5.2 };
    }
    return { name: '收尾冲刺', cls: 'phase-sprint', targetOffers: 6, spawnInterval: 4.1 };
  }

  setStrategy(strategy) {
    if (!STRATEGY_NAMES[strategy] || this.state.strategy === strategy) return;
    this.state.strategy = strategy;
    this.audio.playSelect();
    this.syncStrategyButtons();
    this.recomputePlans();
    const info = STRATEGY_INFO[strategy];
    this.addToast(
      this.state.rider.x,
      this.state.rider.y - 30,
      `切换：${info.name} · ${info.shortTip}`,
      '#38bdf8'
    );
    this.renderAllDOM(true);
  }

  syncStrategyButtons() {
    this.dom.strategyBtns.forEach((btn) => {
      const active = btn.dataset.strategy === this.state.strategy;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    if (this.dom.strategyInfoItems) {
      this.dom.strategyInfoItems.forEach((item) => {
        item.classList.toggle('is-active', item.dataset.pickStrategy === this.state.strategy);
      });
    }
  }

  togglePause(forceVal = null) {
    if (this.state.mode !== 'playing') return;
    this.state.paused = forceVal === null ? !this.state.paused : Boolean(forceVal);
    this.updateOverlayVisibility();
  }

  updateOverlayVisibility() {
    this.dom.startOverlay.classList.toggle('is-hidden', this.state.mode !== 'intro');
    this.dom.summaryOverlay.classList.toggle('is-hidden', this.state.mode !== 'summary');
    const showPause = this.state.mode === 'playing' && this.state.paused;
    this.dom.pauseOverlay.classList.toggle('is-hidden', !showPause);
    this.dom.btnPause.textContent = showPause ? '▶' : '⏸';
    this.dom.btnPause.classList.toggle('is-paused', showPause);
    if (showPause && this.dom.pauseTimeLeft) {
      this.dom.pauseTimeLeft.textContent = `剩余 ${this.dom.hudClock.textContent} · 计时已暂停，随时继续跑单！`;
    }
  }

  haptic(ms = 12) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {
      // Ignore unsupported browsers
    }
  }

  activateTurbo() {
    if (this.state.mode !== 'playing' || this.state.paused) return;
    if (this.state.turboActive || this.state.turboCooldown > 0) return;

    this.state.turboActive = true;
    this.state.turboRemaining = TURBO_DURATION;
    this.state.turboCooldown = TURBO_COOLDOWN;
    this.audio.playTurbo();
    this.haptic(24);
    this.addToast(this.state.rider.x, this.state.rider.y - 34, '⚡ 氮气冲刺！', '#fde047');
    this.recomputePlans();
    this.renderTurboButton();
  }

  selectOffer(offerId) {
    if (this.state.selectedOfferId === offerId) return;
    const exists = this.state.offers.some((o) => o.id === offerId);
    if (!exists) return;
    this.state.selectedOfferId = offerId;
    this.audio.playSelect();
    this.recomputePlans();
    this.renderAllDOM(true);
  }

  acceptOffer(offerId) {
    if (this.state.mode !== 'playing' || this.state.paused) return;
    if (this.state.activeOrders.length >= MAX_BAG_SIZE) return;

    const idx = this.state.offers.findIndex((o) => o.id === offerId);
    if (idx === -1) return;

    const offer = this.state.offers.splice(idx, 1)[0];
    const order = {
      ...offer,
      status: 'to_pickup',
      timeLeft: offer.deliveryLimit,
      acceptedAtElapsed: this.state.elapsed,
      acceptedInRain: this.state.rainActive
    };

    this.state.activeOrders.push(order);
    this.audio.playAccept();
    this.haptic(12);
    this.addToast(this.state.rider.x, this.state.rider.y - 26, `已接单：${order.shopName}`, '#ffffff');

    if (this.state.rider.currentNodeId === order.shopNodeId) {
      this.handleStopArrival(order.shopNodeId);
    }

    if (this.state.selectedOfferId === offerId) {
      this.state.selectedOfferId = this.state.offers[0]?.id ?? null;
    }

    this.recomputePlans();
    this.renderAllDOM(true);
  }

  spawnOffer({ forceNormal = false } = {}) {
    const shop = CITY.shops[Math.floor(Math.random() * CITY.shops.length)];
    const building = CITY.buildings[Math.floor(Math.random() * CITY.buildings.length)];

    const standalone = planRoute(
      {
        x: CITY.nodesMap.get(shop.nodeId).x,
        y: CITY.nodesMap.get(shop.nodeId).y,
        currentNodeId: shop.nodeId,
        edgeFrom: null,
        edgeTo: null
      },
      [
        {
          id: 'tmp',
          shopNodeId: shop.nodeId,
          destNodeId: building.nodeId,
          status: 'picked_up',
          timeLeft: 999
        }
      ],
      'optimal',
      1
    );

    const tripSeconds = Math.max(3.5, standalone.totalTime);
    const isVip = !forceNormal && this.state.elapsed > 24 && Math.random() < 0.16;
    const isSprint = this.state.elapsed >= 135;

    const basePay = 6.5 + tripSeconds * 0.95 + shop.baseFeeBonus;
    let payout = Math.round((isVip ? basePay * 1.65 : basePay) * (isSprint ? 1.15 : 1) * 2) / 2;
    if (isVip) {
      payout = Math.max(22, Math.min(28, Math.round(payout)));
    }

    const deliveryLimit = isVip
      ? Math.round(tripSeconds * 2.1 + 10)
      : Math.round(tripSeconds * 2.4 + 16);

    const grabTime = isVip ? 18 : 22 + Math.floor(Math.random() * 10);
    const color = isVip ? '#f59e0b' : ORDER_COLORS[this.colorIdx % ORDER_COLORS.length];
    this.colorIdx += 1;

    const offer = {
      id: `ord_${this.orderSeq++}`,
      shopId: shop.id,
      shopNodeId: shop.nodeId,
      shopName: shop.name,
      shopIcon: shop.icon,
      shopColor: shop.color,
      destNodeId: building.nodeId,
      destName: building.fullName,
      compoundName: building.compoundName,
      buildingLabel: building.label,
      color,
      payout,
      deliveryLimit,
      grabTimeLeft: grabTime,
      grabMaxTime: grabTime,
      isVip
    };

    this.state.offers.push(offer);

    if (this.state.mode === 'playing') {
      if (isVip) {
        this.audio.playVipOrder();
        const sn = CITY.nodesMap.get(shop.nodeId);
        this.addToast(sn.x, sn.y - 24, `🌟 豪客大单 ¥${payout}!`, '#fde047');
      } else {
        this.audio.playNewOrder();
      }
    }

    if (!this.state.selectedOfferId) {
      this.state.selectedOfferId = offer.id;
    }
  }

  recomputePlans() {
    const speedMult = this.getSpeedMultiplier();
    this.state.activePlan = planRoute(
      this.state.rider,
      this.state.activeOrders,
      this.state.strategy,
      speedMult
    );

    this.travelWaypoints = this.state.activePlan.waypoints.slice(1).map((wp) => ({ ...wp }));
    this.state.travelWaypoints = this.travelWaypoints;

    if (this.state.selectedOfferId) {
      const offer = this.state.offers.find((o) => o.id === this.state.selectedOfferId);
      if (offer) {
        this.state.selectedOfferPreview = evaluateOfferPreview(
          this.state.rider,
          this.state.activeOrders,
          offer,
          this.state.strategy,
          speedMult
        );
      } else {
        this.state.selectedOfferPreview = null;
      }
    } else {
      this.state.selectedOfferPreview = null;
    }
  }

  addToast(x, y, text, color = '#ffd166', duration = 1.45) {
    this.state.toasts.push({ x, y, text, color, age: 0, duration });
  }

  startLoop() {
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(0.05, Math.max(0, rawDt));

      this.update(dt);
      this.renderer.render(this.state, dt);

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt) {
    for (let i = this.state.toasts.length - 1; i >= 0; i--) {
      const t = this.state.toasts[i];
      t.age += dt;
      if (t.age >= t.duration) this.state.toasts.splice(i, 1);
    }

    if (this.state.mode !== 'playing' || this.state.paused) return;

    this.state.elapsed += dt;
    if (this.state.elapsed >= ROUND_DURATION) {
      this.finishRound();
      return;
    }

    if (this.state.turboActive) {
      this.state.turboRemaining -= dt;
      if (this.state.turboRemaining <= 0) {
        this.state.turboActive = false;
        this.state.turboRemaining = 0;
        this.recomputePlans();
      }
    } else if (this.state.turboCooldown > 0) {
      this.state.turboCooldown = Math.max(0, this.state.turboCooldown - dt);
    }

    for (const startAt of this.state.rainSchedule) {
      if (!this.state.rainTriggered.has(startAt) && this.state.elapsed >= startAt) {
        this.state.rainTriggered.add(startAt);
        this.state.rainActive = true;
        this.state.rainRemaining = 28;
        this.state.rainBannerRemaining = 3.0;
        this.audio.playRain();
        this.recomputePlans();
      }
    }
    if (this.state.rainBannerRemaining > 0) {
      this.state.rainBannerRemaining = Math.max(0, this.state.rainBannerRemaining - dt);
    }
    if (this.state.rainActive) {
      this.state.rainRemaining -= dt;
      if (this.state.rainRemaining <= 0) {
        this.state.rainActive = false;
        this.state.rainRemaining = 0;
        this.state.rainBannerRemaining = 0;
        this.recomputePlans();
      }
    }

    for (const ord of this.state.activeOrders) {
      ord.timeLeft -= dt;
    }

    let offersChanged = false;
    for (let i = this.state.offers.length - 1; i >= 0; i--) {
      this.state.offers[i].grabTimeLeft -= dt;
      if (this.state.offers[i].grabTimeLeft <= 0) {
        const removed = this.state.offers.splice(i, 1)[0];
        if (this.state.selectedOfferId === removed.id) {
          this.state.selectedOfferId = this.state.offers[0]?.id ?? null;
        }
        offersChanged = true;
      }
    }

    const phase = this.getPhaseInfo();
    this.state.nextSpawnTimer -= dt;
    if (this.state.nextSpawnTimer <= 0 && this.state.offers.length < phase.targetOffers) {
      this.spawnOffer();
      this.state.nextSpawnTimer = phase.spawnInterval * (0.75 + Math.random() * 0.5);
      offersChanged = true;
    } else if (this.state.offers.length < 2 && this.state.nextSpawnTimer > 1.8) {
      this.state.nextSpawnTimer = 1.6;
    }

    const arrivedNodeId = this.advanceRider(dt);
    if (arrivedNodeId) {
      const hadEvents = this.handleStopArrival(arrivedNodeId);
      if (hadEvents || this.travelWaypoints.length === 0) {
        this.recomputePlans();
        offersChanged = true;
      } else {
        this.recomputePreviewOnly();
      }
    }

    this.uiTickAcc += dt;
    if (offersChanged) {
      this.recomputePlans();
      this.renderAllDOM(true);
      this.uiTickAcc = 0;
    } else if (this.uiTickAcc >= 0.12) {
      this.recomputePreviewOnly();
      this.renderAllDOM(false);
      this.uiTickAcc = 0;
    }
  }

  recomputePreviewOnly() {
    if (!this.state.selectedOfferId) {
      this.state.selectedOfferPreview = null;
      return;
    }
    const offer = this.state.offers.find((o) => o.id === this.state.selectedOfferId);
    if (!offer) {
      this.state.selectedOfferPreview = null;
      return;
    }
    this.state.selectedOfferPreview = evaluateOfferPreview(
      this.state.rider,
      this.state.activeOrders,
      offer,
      this.state.strategy,
      this.getSpeedMultiplier()
    );
  }

  advanceRider(dt) {
    const r = this.state.rider;
    if (!this.travelWaypoints || this.travelWaypoints.length === 0) {
      r.moving = false;
      return null;
    }

    r.moving = true;
    const target = this.travelWaypoints[0];
    const roadType = target.roadType || 'main';
    const speed = BASE_RIDER_SPEED * ROAD_SPEED_MULT[roadType] * this.getSpeedMultiplier();

    const dx = target.x - r.x;
    const dy = target.y - r.y;
    const dist = Math.hypot(dx, dy);
    const step = speed * dt;

    if (dist > 0.5) {
      r.heading = Math.atan2(dy, dx);
    }

    if (dist <= step) {
      this.state.distancePx += dist;
      r.x = target.x;
      r.y = target.y;
      if (target.nodeId) {
        r.currentNodeId = target.nodeId;
        r.edgeFrom = null;
        r.edgeTo = null;
        r.edgeRoadType = 'main';
      }
      this.travelWaypoints.shift();
      return target.nodeId || null;
    } else {
      this.state.distancePx += step;
      const prevNode = r.currentNodeId;
      r.x += (dx / dist) * step;
      r.y += (dy / dist) * step;
      if (prevNode && target.nodeId && prevNode !== target.nodeId) {
        r.edgeFrom = prevNode;
        r.edgeTo = target.nodeId;
        r.edgeRoadType = roadType;
        r.currentNodeId = null;
      }
      return null;
    }
  }

  handleStopArrival(nodeId) {
    let triggered = false;
    for (let i = this.state.activeOrders.length - 1; i >= 0; i--) {
      const ord = this.state.activeOrders[i];
      if (ord.status === 'picked_up' && ord.destNodeId === nodeId) {
        this.completeOrder(ord, i);
        triggered = true;
      }
    }
    for (const ord of this.state.activeOrders) {
      if (ord.status === 'to_pickup' && ord.shopNodeId === nodeId) {
        ord.status = 'picked_up';
        this.audio.playPickup();
        this.haptic(10);
        const n = CITY.nodesMap.get(nodeId);
        this.addToast(n.x, n.y - 24, `取餐：${ord.shopName}`, '#ffd166');
        triggered = true;
      }
    }
    return triggered;
  }

  completeOrder(ord, index) {
    this.state.activeOrders.splice(index, 1);
    this.state.delivered += 1;

    const isOnTime = ord.timeLeft >= 0;
    const rainApplies = this.state.rainActive || ord.acceptedInRain;
    const rainMult = rainApplies ? RAIN_FEE_MULT : 1.0;

    if (ord.isVip || rainApplies) {
      this.state.specialCount += 1;
    }

    const n = CITY.nodesMap.get(ord.destNodeId);
    if (isOnTime) {
      this.state.onTimeCount += 1;
      this.state.combo += 1;
      if (this.state.combo > this.state.maxCombo) {
        this.state.maxCombo = this.state.combo;
      }
      const comboMult = Math.min(1.8, 1 + (this.state.combo - 1) * 0.1);
      const earlyRatio = Math.max(0, ord.timeLeft / ord.deliveryLimit);
      const tip = earlyRatio > 0.35 ? Math.round(earlyRatio * 4.5 * 2) / 2 : 0;
      const earned = Math.round((ord.payout * rainMult * comboMult + tip) * 10) / 10;
      this.state.money = Math.round((this.state.money + earned) * 10) / 10;
      this.state.tipTotal = Math.round((this.state.tipTotal + tip) * 10) / 10;
      this.audio.playDeliver(this.state.combo);
      this.haptic(18);
      const comboText = this.state.combo >= 3 ? ` 🔥${this.state.combo}连击` : '';
      this.addToast(n.x, n.y - 28, `+¥${earned.toFixed(1)}${comboText}`, '#4ade80', 1.65);
    } else {
      this.state.lateCount += 1;
      this.state.combo = 0;
      const penaltyEarned = Math.round(ord.payout * rainMult * 0.55 * 10) / 10;
      this.state.money = Math.round((this.state.money + penaltyEarned) * 10) / 10;
      this.audio.playLate();
      this.addToast(n.x, n.y - 28, `超时 +¥${penaltyEarned.toFixed(1)}`, '#fb7185', 1.65);
    }
  }

  finishRound() {
    this.state.mode = 'summary';
    this.state.paused = false;
    this.audio.playGameOver();

    const onTimeRate =
      this.state.delivered === 0
        ? 100
        : Math.round((this.state.onTimeCount / this.state.delivered) * 100);

    let rank = 'C';
    let title = '佛系漫游骑手';
    let subtitle = '下局试试多看顺路预览，连着拼单收入翻倍！';

    if (this.state.money >= 240 && onTimeRate >= 85) {
      rank = 'S';
      title = '外卖活地图 · 午高峰传奇！';
      subtitle = '顺路拼单眼光毒辣，全城商家都在抢着喊你大神！';
    } else if (this.state.money >= 165) {
      rank = 'A';
      title = '金牌飞毛腿骑手';
      subtitle = '节奏丝滑、准时率拉满，差一点就冲上全城榜首！';
    } else if (this.state.money >= 100) {
      rank = 'B';
      title = '靠谱街区小哥';
      subtitle = '基本路线很稳，试试在高峰期切换「全局最短」拼三单！';
    }

    let best = 0;
    try {
      best = Number(localStorage.getItem(BEST_SCORE_KEY) || 0);
      if (this.state.money > best) {
        best = this.state.money;
        localStorage.setItem(BEST_SCORE_KEY, String(best));
      }
    } catch {
      best = this.state.money;
    }

    this.dom.summaryRank.textContent = rank;
    this.dom.summaryTitle.textContent = title;
    this.dom.summarySubtitle.textContent = subtitle;
    const km = this.getDistanceKm();
    const perKm = this.getIncomePerKm();
    this.dom.sumMoney.textContent = `¥${this.state.money.toFixed(1)}`;
    if (this.dom.sumPerKm) {
      this.dom.sumPerKm.textContent = `¥${perKm.toFixed(1)}/km`;
    }
    if (this.dom.sumDistance) {
      this.dom.sumDistance.textContent = `${km.toFixed(2)} km`;
    }
    this.dom.sumDelivered.textContent = `${this.state.delivered} 单`;
    this.dom.sumOntime.textContent = `${onTimeRate}%`;
    this.dom.sumCombo.textContent = `${this.state.maxCombo} 连击`;
    this.dom.sumTips.textContent = `¥${this.state.tipTotal.toFixed(1)}`;
    this.dom.sumSpecial.textContent = `${this.state.specialCount} 单`;
    this.dom.sumBest.textContent = `本机最高收入：¥${Number(best).toFixed(1)}`;

    // Prepare global ranking state
    this.dom.sumRankBanner.classList.remove('is-top30');
    this.dom.sumRankText.textContent = '正在计算本局全服排名…';
    this.dom.sumRankDetail.textContent = '';
    this.dom.claimNameBox.classList.add('is-hidden');
    this.dom.claimFeedback.classList.add('is-hidden');
    this.dom.claimFeedback.classList.remove('is-error');
    this.dom.claimNameForm.classList.remove('is-hidden');
    this.dom.claimNameInput.value = '';
    this.dom.btnClaimName.disabled = false;

    this.updateOverlayVisibility();

    this.submitFinishedRun(this.roundToken, {
      sessionId: this.state.sessionId,
      money: this.state.money,
      delivered: this.state.delivered,
      onTimeRate,
      maxCombo: this.state.maxCombo,
      strategy: this.state.strategy
    });
  }

  async submitFinishedRun(myRoundToken, payload) {
    if (!payload.sessionId) {
      this.dom.sumRankText.textContent = '未连接上全服榜单';
      this.dom.sumRankDetail.textContent = '本局成绩已保存在当前浏览器';
      return;
    }

    try {
      const res = await fetch('/api/runs/finish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (this.roundToken !== myRoundToken) return;

      if (!res.ok) {
        this.dom.sumRankText.textContent = '暂未计入全服榜';
        this.dom.sumRankDetail.textContent = data.error || '请稍后重试';
        return;
      }

      this.latestRunId = data.runId;
      this.latestClaimToken = data.claimToken;
      this.latestRank = data.rank;
      if (data.leaderboard) {
        this.cachedLeaderboard = data.leaderboard;
      }

      this.dom.sumRankBanner.classList.toggle('is-top30', Boolean(data.canSubmitName));
      this.dom.sumRankText.textContent = data.canSubmitName
        ? `🎉 本局全服第 ${data.rank} 名（进入前 ${data.topLimit} 榜！）`
        : `本局全服第 ${data.rank} 名`;

      if (data.canSubmitName) {
        this.dom.sumRankDetail.textContent = `共 ${data.totalRuns} 局完赛 · 击败 ${data.beatPercent}% 骑手`;
        this.dom.claimNameBox.classList.remove('is-hidden');
      } else {
        const extra =
          payload.money <= 0
            ? '完成至少 1 单即可冲刺留名榜'
            : data.gapToTop30 > 0
              ? `距前 ${data.topLimit} 留名线还差 ¥${Number(data.gapToTop30).toFixed(1)}`
              : `再拼一单就冲进前 ${data.topLimit} 啦`;
        this.dom.sumRankDetail.textContent = `共 ${data.totalRuns} 局完赛 · 击败 ${data.beatPercent}% 骑手 · ${extra}`;
      }
    } catch {
      if (this.roundToken !== myRoundToken) return;
      this.dom.sumRankText.textContent = '排行榜连接失败';
      this.dom.sumRankDetail.textContent = '本局成绩已保存在当前浏览器';
    }
  }

  async handleClaimNameSubmit(e) {
    e.preventDefault();
    const rawName = this.dom.claimNameInput.value.trim();
    if (!rawName || Array.from(rawName).length > 16) {
      this.dom.claimFeedback.textContent = '请输入 1–16 个字的骑手昵称';
      this.dom.claimFeedback.classList.remove('is-hidden');
      this.dom.claimFeedback.classList.add('is-error');
      return;
    }
    if (!this.latestRunId || !this.latestClaimToken) return;

    this.dom.btnClaimName.disabled = true;
    this.dom.claimFeedback.classList.add('is-hidden');

    try {
      const res = await fetch('/api/runs/claim-name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: this.latestRunId,
          claimToken: this.latestClaimToken,
          playerName: rawName
        })
      });
      const data = await res.json();
      if (!res.ok) {
        this.dom.btnClaimName.disabled = false;
        this.dom.claimFeedback.textContent = data.error || '留名失败，请重试';
        this.dom.claimFeedback.classList.remove('is-hidden');
        this.dom.claimFeedback.classList.add('is-error');
        return;
      }

      if (data.leaderboard) {
        this.cachedLeaderboard = data.leaderboard;
      }
      this.dom.claimNameForm.classList.add('is-hidden');
      this.dom.claimFeedback.textContent = `✅ 已以「${data.playerName}」荣登全服第 ${this.latestRank} 名！`;
      this.dom.claimFeedback.classList.remove('is-hidden', 'is-error');
    } catch {
      this.dom.btnClaimName.disabled = false;
      this.dom.claimFeedback.textContent = '网络开小差了，请再试一次';
      this.dom.claimFeedback.classList.remove('is-hidden');
      this.dom.claimFeedback.classList.add('is-error');
    }
  }

  openLeaderboard() {
    if (this.state.mode === 'playing' && !this.state.paused) {
      this.state.paused = true;
      this.autoPausedForBoard = true;
      this.updateOverlayVisibility();
    }
    this.dom.leaderboardOverlay.classList.remove('is-hidden');
    if (this.cachedLeaderboard) {
      this.renderLeaderboard(this.cachedLeaderboard);
    }
    this.loadLeaderboard();
  }

  closeLeaderboard() {
    this.dom.leaderboardOverlay.classList.add('is-hidden');
    if (this.autoPausedForBoard && this.state.mode === 'playing') {
      this.autoPausedForBoard = false;
      this.state.paused = false;
      this.updateOverlayVisibility();
    }
  }

  async loadLeaderboard() {
    this.dom.leaderboardMeta.textContent = '正在刷新全服榜单…';
    try {
      const res = await fetch('/api/leaderboard', { cache: 'no-store' });
      if (!res.ok) throw new Error('bad status');
      const board = await res.json();
      this.cachedLeaderboard = board;
      this.renderLeaderboard(board);
    } catch {
      this.dom.leaderboardMeta.textContent = '暂时无法读取排行榜，请稍后点击右上角刷新';
      if (!this.cachedLeaderboard) {
        this.dom.leaderboardList.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'leaderboard-empty';
        empty.textContent = '网络连接失败，请稍后重试。';
        this.dom.leaderboardList.appendChild(empty);
      }
    }
  }

  renderLeaderboard(board) {
    const entries = board?.entries || [];
    const totalRuns = board?.totalRuns ?? 0;
    const cutoffText =
      entries.length >= (board?.topLimit || 30)
        ? ` · 上榜门槛 ¥${Number(board.cutoffMoney || 0).toFixed(1)}`
        : '';
    this.dom.leaderboardMeta.textContent = `共 ${totalRuns} 局完赛记录 · 按 3 分钟总收入排名${cutoffText}`;

    const frag = document.createDocumentFragment();
    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'leaderboard-empty';
      empty.textContent = '榜单虚位以待，成为第一位冲上全服榜首的骑手吧！';
      frag.appendChild(empty);
      this.dom.leaderboardList.replaceChildren(frag);
      return;
    }

    for (const entry of entries) {
      const row = document.createElement('div');
      const classes = ['leaderboard-row'];
      if (entry.rank === 1) classes.push('is-top1');
      else if (entry.rank === 2) classes.push('is-top2');
      else if (entry.rank === 3) classes.push('is-top3');
      if (this.latestRunId && entry.runId === this.latestRunId) classes.push('is-me');
      row.className = classes.join(' ');
      row.setAttribute('role', 'listitem');

      const rankEl = document.createElement('span');
      rankEl.className = 'lb-rank';
      rankEl.textContent =
        entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : `#${entry.rank}`;

      const nameEl = document.createElement('span');
      nameEl.className = `lb-name${entry.isUnnamed ? ' is-unnamed' : ''}`;
      nameEl.textContent = entry.playerName || '神秘小哥';

      const moneyEl = document.createElement('span');
      moneyEl.className = 'lb-money';
      moneyEl.textContent = `¥${Number(entry.money).toFixed(1)}`;

      const deliveredEl = document.createElement('span');
      deliveredEl.className = 'lb-num';
      deliveredEl.textContent = `${entry.delivered}单`;

      const onTimeEl = document.createElement('span');
      onTimeEl.className = 'lb-num lb-ontime';
      onTimeEl.textContent = `${entry.onTimeRate}%`;

      const stratEl = document.createElement('span');
      stratEl.className = 'lb-strat';
      stratEl.textContent = STRATEGY_NAMES[entry.strategy] || '最近贪心';

      row.append(rankEl, nameEl, moneyEl, deliveredEl, onTimeEl, stratEl);
      frag.appendChild(row);
    }

    this.dom.leaderboardList.replaceChildren(frag);
  }

  // ---- DOM Rendering (Stable, click-safe!) ----

  renderAllDOM(forceRebuild = false) {
    this.renderHUD();
    this.renderTurboButton();
    this.renderBagSlots(forceRebuild);
    this.renderOfferList(forceRebuild);
  }

  renderHUD() {
    const remainingSec = Math.max(0, Math.ceil(ROUND_DURATION - this.state.elapsed));
    const mins = Math.floor(remainingSec / 60);
    const secs = remainingSec % 60;
    this.dom.hudClock.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this.dom.hudClock.classList.toggle(
      'is-final-countdown',
      this.state.mode === 'playing' && remainingSec <= 15
    );
    this.dom.hudClockBar.style.width = `${Math.min(100, (this.state.elapsed / ROUND_DURATION) * 100)}%`;

    const phase = this.getPhaseInfo();
    this.dom.hudPhase.textContent = phase.name;
    this.dom.hudPhase.className = `phase-tag ${phase.cls}`;

    this.dom.hudMoney.textContent = `¥${this.state.money.toFixed(1)}`;
    if (this.dom.hudPerKm) {
      const km = this.getDistanceKm();
      const perKm = this.getIncomePerKm();
      this.dom.hudPerKm.textContent = `¥${perKm.toFixed(1)}`;
      this.dom.hudPerKm.parentElement?.setAttribute(
        'title',
        `已跑 ${km.toFixed(2)} km · 平均 ¥${perKm.toFixed(1)}/km`
      );
    }
    this.dom.hudDelivered.textContent = `${this.state.delivered}单`;
    const onTimeRate =
      this.state.delivered === 0
        ? 100
        : Math.round((this.state.onTimeCount / this.state.delivered) * 100);
    this.dom.hudOntime.textContent = `${onTimeRate}%`;

    const comboMult = Math.min(1.8, 1 + Math.max(0, this.state.combo - 1) * 0.1);
    this.dom.hudCombo.textContent = `×${comboMult.toFixed(1)}`;
    this.dom.hudComboChip.classList.toggle('is-hot', this.state.combo >= 3);

    const showRainBanner = this.state.rainActive && this.state.rainBannerRemaining > 0;
    this.dom.weatherBanner.classList.toggle('is-hidden', !showRainBanner);
    if (this.state.rainActive) {
      const rainSec = Math.ceil(this.state.rainRemaining);
      this.dom.weatherTimer.textContent = `${rainSec}s`;
      if (this.dom.hudRainChip) {
        this.dom.hudRainChip.classList.remove('is-hidden');
        this.dom.hudRainChip.textContent = `🌧️ ${rainSec}s`;
      }
    } else if (this.dom.hudRainChip) {
      this.dom.hudRainChip.classList.add('is-hidden');
    }
    if (this.dom.clockTop) {
      this.dom.clockTop.classList.toggle('is-raining', this.state.rainActive);
    }

    const nextStop = this.state.activePlan?.stops?.[0];
    if (!nextStop) {
      this.dom.riderStatusText.textContent = '待命中 · 点选订单查看顺路预览';
    } else {
      const strat = STRATEGY_NAMES[this.state.strategy];
      this.dom.riderStatusText.textContent = `[${strat}] 下一站：${nextStop.label}（约 ${Math.max(1, Math.round(nextStop.eta))}s）`;
    }
  }

  renderTurboButton() {
    const btn = this.dom.btnTurbo;
    if (this.state.turboActive) {
      btn.disabled = false;
      btn.classList.add('is-active');
      btn.classList.remove('is-cooldown');
      this.dom.turboLabel.textContent = `冲${this.state.turboRemaining.toFixed(1)}s`;
      this.dom.turboSub.textContent = '电驴全速狂飙 +65%';
      this.dom.turboBar.style.width = `${(this.state.turboRemaining / TURBO_DURATION) * 100}%`;
    } else if (this.state.turboCooldown > 0) {
      btn.disabled = true;
      btn.classList.remove('is-active');
      btn.classList.add('is-cooldown');
      this.dom.turboLabel.textContent = `${Math.ceil(this.state.turboCooldown)}s`;
      this.dom.turboSub.textContent = '电驴电池冷却中';
      this.dom.turboBar.style.width = `${((TURBO_COOLDOWN - this.state.turboCooldown) / TURBO_COOLDOWN) * 100}%`;
    } else {
      btn.disabled = false;
      btn.classList.remove('is-active', 'is-cooldown');
      this.dom.turboLabel.textContent = '冲刺';
      this.dom.turboSub.textContent = '快捷键 E · +65%车速';
      this.dom.turboBar.style.width = '100%';
    }
  }

  renderBagSlots(forceRebuild) {
    const count = this.state.activeOrders.length;
    this.dom.bagCount.textContent = `${count} / ${MAX_BAG_SIZE}`;
    this.dom.bagCount.classList.toggle('is-full', count >= MAX_BAG_SIZE);

    const sig = `${this.state.rainActive}|` + this.state.activeOrders.map((o) => `${o.id}:${o.status}`).join('|');
    if (forceRebuild || sig !== this.lastBagSignature) {
      this.lastBagSignature = sig;
      const frag = document.createDocumentFragment();
      for (let i = 0; i < MAX_BAG_SIZE; i++) {
        const ord = this.state.activeOrders[i];
        const el = document.createElement('div');
        if (!ord) {
          el.className = 'bag-slot';
          el.innerHTML = `<span class="slot-full-route">空外卖格 ${i + 1} · 可再接顺路单</span><span class="slot-short-route">空位 ${i + 1}</span>`;
        } else {
          el.className = 'bag-slot is-filled';
          el.dataset.orderId = ord.id;
          const statusLabel = ord.status === 'to_pickup' ? '去取货' : '配送中';
          const statusCls = ord.status === 'to_pickup' ? 'status-pickup' : 'status-dropoff';
          const rainFull = ord.acceptedInRain || this.state.rainActive ? ' · 雨天×1.5' : '';
          const rainShort = ord.acceptedInRain || this.state.rainActive ? '🌧' : '';
          const shortDest = `${ord.compoundName.slice(0, 2)}${ord.buildingLabel}`;
          el.innerHTML = `
            <div class="slot-row">
              <div class="slot-route">
                <span class="order-dot" style="background:${ord.color}"></span>
                <span class="slot-full-route">${ord.shopIcon} ${ord.shopName} → ${ord.destName}</span>
                <span class="slot-short-route">${ord.shopIcon}→${shortDest}</span>
              </div>
              <span class="status-pill ${statusCls}">${statusLabel}</span>
            </div>
            <div class="slot-meta">
              <span>${ord.isVip ? '🌟' : ''}${rainShort}¥${ord.payout.toFixed(1)}<span class="slot-full-route">${rainFull}</span></span>
              <span class="slot-timer-text" data-timer-for="${ord.id}">--s</span>
            </div>
            <div class="timer-bar"><div class="timer-fill" data-bar-for="${ord.id}"></div></div>
          `;
        }
        frag.appendChild(el);
      }
      this.dom.bagSlots.replaceChildren(frag);
    }

    for (const ord of this.state.activeOrders) {
      const slotEl = this.dom.bagSlots.querySelector(`[data-order-id="${ord.id}"]`);
      const timerEl = this.dom.bagSlots.querySelector(`[data-timer-for="${ord.id}"]`);
      const barEl = this.dom.bagSlots.querySelector(`[data-bar-for="${ord.id}"]`);
      if (!slotEl || !timerEl || !barEl) continue;

      const pct = Math.max(0, Math.min(100, (ord.timeLeft / ord.deliveryLimit) * 100));
      const isLate = ord.timeLeft < 0;
      const isUrgent = ord.timeLeft >= 0 && ord.timeLeft < 12;

      slotEl.classList.toggle('is-late', isLate);
      slotEl.classList.toggle('is-urgent', isUrgent);
      timerEl.classList.toggle('is-danger', isLate || isUrgent);
      timerEl.textContent = isLate ? `-${Math.abs(Math.floor(ord.timeLeft))}s` : `${Math.ceil(ord.timeLeft)}s`;

      barEl.style.width = `${pct}%`;
      barEl.className = `timer-fill ${isLate || pct < 25 ? 'is-danger' : pct < 50 ? 'is-warn' : ''}`;
    }
  }

  renderOfferList(forceRebuild) {
    const bagFull = this.state.activeOrders.length >= MAX_BAG_SIZE;
    const sig =
      `${this.state.selectedOfferId}|${bagFull}|${this.state.rainActive}|${this.state.strategy}|` +
      this.state.offers.map((o) => o.id).join(',');

    if (forceRebuild || sig !== this.lastOfferSignature) {
      this.lastOfferSignature = sig;
      if (this.state.offers.length === 0) {
        this.dom.offerList.innerHTML = `<div class="offer-empty">正在等街坊下单，新单马上叮咚～</div>`;
      } else {
        const frag = document.createDocumentFragment();
        for (const offer of this.state.offers) {
          const isSelected = offer.id === this.state.selectedOfferId;
          const card = document.createElement('div');
          card.className = `offer-card${isSelected ? ' is-selected' : ''}${offer.isVip ? ' is-vip' : ''}`;
          card.dataset.offerId = offer.id;

          const rainBonus = this.state.rainActive
            ? `<span class="tag-mini tag-rain">雨天×1.5</span>`
            : '';
          const vipBadge = offer.isVip ? `<span class="tag-mini tag-vip">🌟豪客</span>` : '';
          const badgesRow =
            vipBadge || rainBonus ? `<div class="offer-badges">${vipBadge}${rainBonus}</div>` : '';
          const displayPay = (offer.payout * (this.state.rainActive ? RAIN_FEE_MULT : 1)).toFixed(1);

          let previewHtml = '';
          if (isSelected) {
            previewHtml = `
              <div class="offer-preview-box">
                <div class="preview-metrics" data-preview-metrics="${offer.id}"></div>
                <button type="button" class="accept-btn" data-accept-id="${offer.id}" ${bagFull ? 'disabled' : ''}>
                  ${bagFull ? '外卖箱已满 (3/3)' : '立即接单 (Space)'}
                </button>
              </div>
            `;
          }

          card.innerHTML = `
            <div class="offer-head">
              <div class="offer-shop">
                <span class="shop-icon-pill" style="background:${offer.shopColor}22">${offer.shopIcon}</span>
                <span>${offer.shopName}</span>
              </div>
              <div class="offer-payout">¥${displayPay}</div>
            </div>
            ${badgesRow}
            <div class="offer-dest">
              <span>送 <strong>${offer.destName}</strong></span>
              <span>${offer.deliveryLimit}s</span>
            </div>
            ${previewHtml}
            <div class="offer-expire-track"><div class="offer-expire-fill" data-expire-bar="${offer.id}"></div></div>
          `;

          card.addEventListener('click', (e) => {
            const acceptBtn = e.target.closest('[data-accept-id]');
            if (acceptBtn) {
              e.stopPropagation();
              this.acceptOffer(offer.id);
              return;
            }
            this.selectOffer(offer.id);
          });

          card.addEventListener('dblclick', () => {
            if (this.state.activeOrders.length < MAX_BAG_SIZE) {
              this.acceptOffer(offer.id);
            }
          });

          frag.appendChild(card);
        }
        this.dom.offerList.replaceChildren(frag);
      }
    }

    for (const offer of this.state.offers) {
      const expireEl = this.dom.offerList.querySelector(`[data-expire-bar="${offer.id}"]`);
      if (expireEl) {
        const pct = Math.max(0, Math.min(100, (offer.grabTimeLeft / offer.grabMaxTime) * 100));
        expireEl.style.width = `${pct}%`;
      }
    }

    const selectedOffer = this.state.offers.find((o) => o.id === this.state.selectedOfferId);

    if (selectedOffer && this.state.selectedOfferPreview) {
      const metricsEl = this.dom.offerList.querySelector(
        `[data-preview-metrics="${selectedOffer.id}"]`
      );
      if (metricsEl) {
        const pv = this.state.selectedOfferPreview;
        const riskHtml =
          pv.lateCount > 0
            ? `<span class="risk-warn">⚠️ 预计 ${pv.lateCount} 单超时</span>`
            : `<span class="risk-ok">✅ 预计全准时</span>`;
        metricsEl.innerHTML = `
          <span class="preview-legend-tag">🗺️ 玫红延长线预览</span>
          <span class="synergy-pill synergy-${pv.synergyLevel}">${pv.synergyTag}</span>
          <span>增加约 +${pv.addedTime.toFixed(1)}s</span>
          ${riskHtml}
        `;
      }
    }

    // Sync fixed bottom thumb action bar (mobile WeChat mini-game mode)
    if (this.dom.mobileActionBar && this.dom.btnMobileAccept) {
      if (selectedOffer) {
        const displayPay = (selectedOffer.payout * (this.state.rainActive ? RAIN_FEE_MULT : 1)).toFixed(1);
        this.dom.mobilePreviewTitle.textContent = `${selectedOffer.shopIcon} ${selectedOffer.shopName} → ${selectedOffer.destName}`;
        if (this.state.selectedOfferPreview) {
          const pv = this.state.selectedOfferPreview;
          const riskHtml =
            pv.lateCount > 0
              ? `<span class="risk-warn">⚠️ ${pv.lateCount}单超时</span>`
              : `<span class="risk-ok">✅ 全准时</span>`;
          this.dom.mobilePreviewMetrics.innerHTML = `
            <span class="synergy-pill synergy-${pv.synergyLevel}">${pv.synergyTag}</span>
            <span>+${pv.addedTime.toFixed(1)}s</span>
            ${riskHtml}
          `;
        } else {
          this.dom.mobilePreviewMetrics.innerHTML = '';
        }
        this.dom.btnMobileAccept.disabled = bagFull;
        this.dom.btnMobileAccept.textContent = bagFull ? '满载 3/3' : `接单 ¥${displayPay}`;
      } else {
        this.dom.mobilePreviewTitle.textContent = '等待新订单叮咚…';
        this.dom.mobilePreviewMetrics.innerHTML = '';
        this.dom.btnMobileAccept.disabled = true;
        this.dom.btnMobileAccept.textContent = '暂无新单';
      }
    }
  }
}
