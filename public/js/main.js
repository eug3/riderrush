import { RiderRushGame } from './game.js';

function init() {
  const dom = {
    canvas: document.getElementById('city-canvas'),
    hudClock: document.getElementById('hud-clock'),
    hudClockBar: document.getElementById('hud-clock-bar'),
    hudPhase: document.getElementById('hud-phase'),
    clockTop: document.querySelector('.clock-top'),
    hudRainChip: document.getElementById('hud-rain-chip'),
    hudMoney: document.getElementById('hud-money'),
    hudDelivered: document.getElementById('hud-delivered'),
    hudOntime: document.getElementById('hud-ontime'),
    hudCombo: document.getElementById('hud-combo'),
    hudComboChip: document.getElementById('hud-combo-chip'),
    strategyBtns: Array.from(document.querySelectorAll('.strategy-btn')),
    btnLeaderboard: document.getElementById('btn-leaderboard'),
    btnStartLeaderboard: document.getElementById('btn-start-leaderboard'),
    btnSummaryLeaderboard: document.getElementById('btn-summary-leaderboard'),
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
    mobileActionBar: document.getElementById('mobile-action-bar'),
    mobilePreviewTitle: document.getElementById('mobile-preview-title'),
    mobilePreviewMetrics: document.getElementById('mobile-preview-metrics'),
    btnMobileAccept: document.getElementById('btn-mobile-accept'),
    startOverlay: document.getElementById('start-overlay'),
    btnStart: document.getElementById('btn-start'),
    pauseOverlay: document.getElementById('pause-overlay'),
    pauseTimeLeft: document.getElementById('pause-time-left'),
    summaryOverlay: document.getElementById('summary-overlay'),
    summaryRank: document.getElementById('summary-rank'),
    summaryTitle: document.getElementById('summary-title'),
    summarySubtitle: document.getElementById('summary-subtitle'),
    sumRankBanner: document.getElementById('sum-rank-banner'),
    sumRankText: document.getElementById('sum-rank-text'),
    sumRankDetail: document.getElementById('sum-rank-detail'),
    claimNameBox: document.getElementById('claim-name-box'),
    claimNameForm: document.getElementById('claim-name-form'),
    claimNameInput: document.getElementById('claim-name-input'),
    btnClaimName: document.getElementById('btn-claim-name'),
    claimFeedback: document.getElementById('claim-feedback'),
    sumMoney: document.getElementById('sum-money'),
    sumDelivered: document.getElementById('sum-delivered'),
    sumOntime: document.getElementById('sum-ontime'),
    sumCombo: document.getElementById('sum-combo'),
    sumTips: document.getElementById('sum-tips'),
    sumSpecial: document.getElementById('sum-special'),
    sumBest: document.getElementById('sum-best'),
    btnPlayAgain: document.getElementById('btn-play-again'),
    leaderboardOverlay: document.getElementById('leaderboard-overlay'),
    leaderboardMeta: document.getElementById('leaderboard-meta'),
    leaderboardList: document.getElementById('leaderboard-list'),
    btnRefreshLeaderboard: document.getElementById('btn-refresh-leaderboard'),
    btnCloseLeaderboard: document.getElementById('btn-close-leaderboard')
  };

  window.riderRushGame = new RiderRushGame(dom);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
