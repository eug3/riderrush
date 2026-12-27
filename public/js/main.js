import { RiderRushGame } from './game.js';

function init() {
  const dom = {
    canvas: document.getElementById('city-canvas'),
    hudClock: document.getElementById('hud-clock'),
    hudClockBar: document.getElementById('hud-clock-bar'),
    hudPhase: document.getElementById('hud-phase'),
    hudMoney: document.getElementById('hud-money'),
    hudDelivered: document.getElementById('hud-delivered'),
    hudOntime: document.getElementById('hud-ontime'),
    hudCombo: document.getElementById('hud-combo'),
    hudComboChip: document.getElementById('hud-combo-chip'),
    strategyBtns: Array.from(document.querySelectorAll('.strategy-btn')),
    btnMute: document.getElementById('btn-mute'),
    btnPause: document.getElementById('btn-pause'),
    btnRestart: document.getElementById('btn-restart'),
    btnPauseRestart: document.getElementById('btn-pause-restart'),
    btnResume: document.getElementById('btn-resume'),
    btnTurbo: document.getElementById('btn-turbo'),
    turboLabel: document.getElementById('turbo-label'),
    turboSub: document.getElementById('turbo-sub'),
    turboBar: document.getElementById('turbo-bar'),
    weatherBanner: document.getElementById('weather-banner'),
    weatherTimer: document.getElementById('weather-timer'),
    riderStatusText: document.getElementById('rider-status-text'),
    bagCount: document.getElementById('bag-count'),
    bagSlots: document.getElementById('bag-slots'),
    offerList: document.getElementById('offer-list'),
    startOverlay: document.getElementById('start-overlay'),
    btnStart: document.getElementById('btn-start'),
    pauseOverlay: document.getElementById('pause-overlay'),
    summaryOverlay: document.getElementById('summary-overlay'),
    summaryRank: document.getElementById('summary-rank'),
    summaryTitle: document.getElementById('summary-title'),
    summarySubtitle: document.getElementById('summary-subtitle'),
    sumMoney: document.getElementById('sum-money'),
    sumDelivered: document.getElementById('sum-delivered'),
    sumOntime: document.getElementById('sum-ontime'),
    sumCombo: document.getElementById('sum-combo'),
    sumTips: document.getElementById('sum-tips'),
    sumSpecial: document.getElementById('sum-special'),
    sumBest: document.getElementById('sum-best'),
    btnPlayAgain: document.getElementById('btn-play-again')
  };

  window.riderRushGame = new RiderRushGame(dom);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
