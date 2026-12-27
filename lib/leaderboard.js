import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOP_LIMIT = 30;
export const LEADERBOARD_FETCH_LIMIT = 50;
export const LEADERBOARD_CACHE_TTL_MS = 10_000;
export const DEFAULT_MIN_RUN_MS = 160_000;
const ALLOWED_STRATEGIES = new Set(['greedy', 'optimal', 'urgent']);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_CONFIG_PATH = path.resolve(__dirname, '..', 'firebase-applet-config.json');

export class LeaderboardError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'LeaderboardError';
    this.statusCode = statusCode;
  }
}

export function compareRuns(a, b) {
  if (b.money !== a.money) return b.money - a.money;
  if (b.onTimeRate !== a.onTimeRate) return b.onTimeRate - a.onTimeRate;
  if (b.delivered !== a.delivered) return b.delivered - a.delivered;
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

export function sanitizePlayerName(raw) {
  if (typeof raw !== 'string') return null;
  // Strip ASCII control characters, trim, collapse repeated whitespace
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return null;
  if (Array.from(cleaned).length > 16) return null;
  return cleaned;
}

export function validateFinishPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new LeaderboardError('请求参数无效', 400);
  }
  const { sessionId, money, delivered, onTimeRate, maxCombo, strategy } = payload;

  if (typeof sessionId !== 'string' || sessionId.length < 10 || sessionId.length > 80) {
    throw new LeaderboardError('无效的对局会话 ID', 400);
  }

  const numMoney = Number(money);
  if (!Number.isFinite(numMoney) || numMoney < 0 || numMoney > 1500) {
    throw new LeaderboardError('收入数值超出合理范围', 400);
  }
  const roundedMoney = Math.round(numMoney * 10) / 10;

  if (!Number.isInteger(delivered) || delivered < 0 || delivered > 120) {
    throw new LeaderboardError('送达单数超出合理范围', 400);
  }
  if (!Number.isInteger(onTimeRate) || onTimeRate < 0 || onTimeRate > 100) {
    throw new LeaderboardError('准时率超出合理范围', 400);
  }
  if (!Number.isInteger(maxCombo) || maxCombo < 0 || maxCombo > 120) {
    throw new LeaderboardError('连击数超出合理范围', 400);
  }
  if (delivered === 0 && roundedMoney > 0) {
    throw new LeaderboardError('成绩校验不一致', 400);
  }
  if (maxCombo > delivered) {
    throw new LeaderboardError('连击数不能超过送达单数', 400);
  }

  const cleanStrategy = ALLOWED_STRATEGIES.has(strategy) ? strategy : 'greedy';
  return {
    sessionId,
    money: roundedMoney,
    delivered,
    onTimeRate,
    maxCombo,
    strategy: cleanStrategy
  };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function formatEntry(doc, rank) {
  return {
    rank,
    runId: doc.id,
    playerName: doc.playerName || '神秘小哥',
    isUnnamed: !doc.playerName,
    money: doc.money,
    delivered: doc.delivered,
    onTimeRate: doc.onTimeRate,
    maxCombo: doc.maxCombo,
    strategy: doc.strategy,
    createdAt: doc.createdAt
  };
}

function computeRankSummary(sortedTop, rank, totalRuns, money, canSubmitName) {
  const entries = sortedTop.slice(0, TOP_LIMIT).map((doc, idx) => formatEntry(doc, idx + 1));
  const cutoffMoney = entries.length >= TOP_LIMIT ? entries[TOP_LIMIT - 1].money : 0;
  const gapToTop30 = canSubmitName
    ? 0
    : Math.max(0, Math.round((cutoffMoney - money) * 10) / 10);
  const beatPercent =
    totalRuns <= 1
      ? 100
      : Math.max(0, Math.min(100, Math.round(((totalRuns - rank) / (totalRuns - 1)) * 100)));

  return {
    beatPercent,
    cutoffMoney,
    gapToTop30,
    leaderboard: {
      topLimit: TOP_LIMIT,
      totalRuns,
      cutoffMoney,
      entries
    }
  };
}

export function loadFirebaseAppletConfig(configPath = DEFAULT_CONFIG_PATH) {
  if (!fs.existsSync(configPath)) return null;
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  return {
    projectId: raw.projectId || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT || '',
    firestoreDatabaseId: raw.firestoreDatabaseId || process.env.FIRESTORE_DATABASE_ID || 'riderrush-db'
  };
}

export class FirestoreLeaderboardStore {
  constructor({ projectId, databaseId, cacheTtlMs = LEADERBOARD_CACHE_TTL_MS } = {}) {
    this.projectId = projectId;
    this.databaseId = databaseId || 'riderrush-db';
    this.cacheTtlMs = cacheTtlMs;
    this.cache = null;
    this.cacheExpiresAt = 0;
    this._dbPromise = null;
  }

  async getDb() {
    if (!this._dbPromise) {
      this._dbPromise = (async () => {
        const [{ initializeApp, getApps, getApp }, { getFirestore }] = await Promise.all([
          import('firebase-admin/app'),
          import('firebase-admin/firestore')
        ]);
        const app = getApps().length
          ? getApp()
          : initializeApp(this.projectId ? { projectId: this.projectId } : undefined);
        return getFirestore(app, this.databaseId);
      })();
    }
    return this._dbPromise;
  }

  invalidateCache() {
    this.cache = null;
    this.cacheExpiresAt = 0;
  }

  async _fetchLeaderboardFresh(db) {
    const runsCol = db.collection('runs');
    const [topSnap, totalSnap] = await Promise.all([
      runsCol.orderBy('money', 'desc').limit(LEADERBOARD_FETCH_LIMIT).get(),
      runsCol.count().get()
    ]);

    const docs = topSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    docs.sort(compareRuns);
    const totalRuns = totalSnap.data().count;
    const entries = docs.slice(0, TOP_LIMIT).map((doc, idx) => formatEntry(doc, idx + 1));
    const cutoffMoney = entries.length >= TOP_LIMIT ? entries[TOP_LIMIT - 1].money : 0;

    const result = {
      topLimit: TOP_LIMIT,
      totalRuns,
      cutoffMoney,
      entries
    };
    this.cache = result;
    this.cacheExpiresAt = Date.now() + this.cacheTtlMs;
    return result;
  }

  async getLeaderboard() {
    if (this.cache && Date.now() < this.cacheExpiresAt) {
      return this.cache;
    }
    const db = await this.getDb();
    return this._fetchLeaderboardFresh(db);
  }

  async startSession() {
    const db = await this.getDb();
    const sessionId = crypto.randomUUID();
    const now = Date.now();
    await db.collection('run_sessions').doc(sessionId).set({
      startedAt: now,
      submitted: false,
      claimTokenHash: ''
    });
    return { sessionId };
  }

  async finishRun(payload, { minRunMs = DEFAULT_MIN_RUN_MS } = {}) {
    const clean = validateFinishPayload(payload);
    const db = await this.getDb();
    const sessionRef = db.collection('run_sessions').doc(clean.sessionId);
    const runRef = db.collection('runs').doc(clean.sessionId);

    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) {
      throw new LeaderboardError('对局会话不存在或已过期', 400);
    }
    const sessionData = sessionSnap.data();
    if (sessionData.submitted) {
      throw new LeaderboardError('本局成绩已提交过了', 409);
    }
    const now = Date.now();
    if (now - sessionData.startedAt < minRunMs) {
      throw new LeaderboardError('对局尚未完整结束', 400);
    }

    const runDoc = {
      money: clean.money,
      delivered: clean.delivered,
      onTimeRate: clean.onTimeRate,
      maxCombo: clean.maxCombo,
      strategy: clean.strategy,
      playerName: '',
      qualifiedTop30: false,
      createdAt: now
    };

    // Write run record first, then compute exact rank using single-field queries (no composite index needed)
    await runRef.set(runDoc);
    this.invalidateCache();

    const runsCol = db.collection('runs');
    const [higherSnap, sameSnap, totalSnap] = await Promise.all([
      runsCol.where('money', '>', clean.money).count().get(),
      runsCol.where('money', '==', clean.money).get(),
      runsCol.count().get()
    ]);

    const currentComparable = { id: clean.sessionId, ...runDoc };
    let higherTies = 0;
    for (const d of sameSnap.docs) {
      if (d.id === clean.sessionId) continue;
      const other = { id: d.id, ...d.data() };
      if (compareRuns(other, currentComparable) < 0) {
        higherTies += 1;
      }
    }

    const rank = higherSnap.data().count + higherTies + 1;
    const totalRuns = totalSnap.data().count;
    const canSubmitName = rank <= TOP_LIMIT && clean.money > 0;
    const claimToken = canSubmitName ? crypto.randomBytes(16).toString('hex') : null;

    if (canSubmitName) {
      await Promise.all([
        runRef.update({ qualifiedTop30: true }),
        sessionRef.update({
          submitted: true,
          claimTokenHash: hashToken(claimToken)
        })
      ]);
    } else {
      await sessionRef.update({ submitted: true });
    }

    const leaderboard = await this._fetchLeaderboardFresh(db);
    const cutoffMoney = leaderboard.cutoffMoney;
    const gapToTop30 = canSubmitName
      ? 0
      : Math.max(0, Math.round((cutoffMoney - clean.money) * 10) / 10);
    const beatPercent =
      totalRuns <= 1
        ? 100
        : Math.max(0, Math.min(100, Math.round(((totalRuns - rank) / (totalRuns - 1)) * 100)));

    return {
      runId: clean.sessionId,
      rank,
      totalRuns,
      beatPercent,
      topLimit: TOP_LIMIT,
      canSubmitName,
      claimToken,
      cutoffMoney,
      gapToTop30,
      leaderboard
    };
  }

  async claimName({ runId, claimToken, playerName }) {
    if (typeof runId !== 'string' || typeof claimToken !== 'string') {
      throw new LeaderboardError('留名凭证无效', 400);
    }
    const cleanName = sanitizePlayerName(playerName);
    if (!cleanName) {
      throw new LeaderboardError('请输入 1–16 个字的骑手昵称', 400);
    }

    const db = await this.getDb();
    const sessionRef = db.collection('run_sessions').doc(runId);
    const runRef = db.collection('runs').doc(runId);
    const [sessionSnap, runSnap] = await Promise.all([sessionRef.get(), runRef.get()]);

    if (!sessionSnap.exists || !runSnap.exists) {
      throw new LeaderboardError('找不到对应对局记录', 404);
    }
    const sessionData = sessionSnap.data();
    const runData = runSnap.data();
    if (!runData.qualifiedTop30) {
      throw new LeaderboardError('本局未进入前 30 留名榜', 403);
    }
    if (!safeEqualHex(hashToken(claimToken), sessionData.claimTokenHash)) {
      throw new LeaderboardError('留名凭证校验失败', 403);
    }

    await runRef.update({ playerName: cleanName });
    this.invalidateCache();
    const leaderboard = await this._fetchLeaderboardFresh(db);

    return {
      ok: true,
      runId,
      playerName: cleanName,
      leaderboard
    };
  }
}

/**
 * Deterministic in-memory store with the exact same contract as FirestoreLeaderboardStore.
 * Used strictly by unit tests in test/leaderboard.test.js.
 */
export class MemoryLeaderboardStore {
  constructor({ clock = () => Date.now(), cacheTtlMs = LEADERBOARD_CACHE_TTL_MS } = {}) {
    this.clock = clock;
    this.cacheTtlMs = cacheTtlMs;
    this.sessions = new Map();
    this.runs = new Map();
    this.cache = null;
    this.cacheExpiresAt = 0;
  }

  invalidateCache() {
    this.cache = null;
    this.cacheExpiresAt = 0;
  }

  async getLeaderboard() {
    if (this.cache && this.clock() < this.cacheExpiresAt) {
      return this.cache;
    }
    const all = Array.from(this.runs.values()).sort(compareRuns);
    const entries = all.slice(0, TOP_LIMIT).map((doc, idx) => formatEntry(doc, idx + 1));
    const cutoffMoney = entries.length >= TOP_LIMIT ? entries[TOP_LIMIT - 1].money : 0;
    const result = {
      topLimit: TOP_LIMIT,
      totalRuns: all.length,
      cutoffMoney,
      entries
    };
    this.cache = result;
    this.cacheExpiresAt = this.clock() + this.cacheTtlMs;
    return result;
  }

  async startSession() {
    const sessionId = crypto.randomUUID();
    this.sessions.set(sessionId, {
      startedAt: this.clock(),
      submitted: false,
      claimTokenHash: ''
    });
    return { sessionId };
  }

  async finishRun(payload, { minRunMs = DEFAULT_MIN_RUN_MS } = {}) {
    const clean = validateFinishPayload(payload);
    const session = this.sessions.get(clean.sessionId);
    if (!session) {
      throw new LeaderboardError('对局会话不存在或已过期', 400);
    }
    if (session.submitted) {
      throw new LeaderboardError('本局成绩已提交过了', 409);
    }
    const now = this.clock();
    if (now - session.startedAt < minRunMs) {
      throw new LeaderboardError('对局尚未完整结束', 400);
    }

    const runDoc = {
      id: clean.sessionId,
      money: clean.money,
      delivered: clean.delivered,
      onTimeRate: clean.onTimeRate,
      maxCombo: clean.maxCombo,
      strategy: clean.strategy,
      playerName: '',
      qualifiedTop30: false,
      createdAt: now
    };
    this.runs.set(clean.sessionId, runDoc);

    const allSorted = Array.from(this.runs.values()).sort(compareRuns);
    const rank = allSorted.findIndex((r) => r.id === clean.sessionId) + 1;
    const totalRuns = allSorted.length;
    const canSubmitName = rank <= TOP_LIMIT && clean.money > 0;
    const claimToken = canSubmitName ? crypto.randomBytes(16).toString('hex') : null;

    if (canSubmitName) {
      runDoc.qualifiedTop30 = true;
      session.claimTokenHash = hashToken(claimToken);
    }
    session.submitted = true;
    this.invalidateCache();

    const summary = computeRankSummary(allSorted, rank, totalRuns, clean.money, canSubmitName);
    this.cache = summary.leaderboard;
    this.cacheExpiresAt = this.clock() + this.cacheTtlMs;

    return {
      runId: clean.sessionId,
      rank,
      totalRuns,
      topLimit: TOP_LIMIT,
      canSubmitName,
      claimToken,
      ...summary
    };
  }

  async claimName({ runId, claimToken, playerName }) {
    if (typeof runId !== 'string' || typeof claimToken !== 'string') {
      throw new LeaderboardError('留名凭证无效', 400);
    }
    const cleanName = sanitizePlayerName(playerName);
    if (!cleanName) {
      throw new LeaderboardError('请输入 1–16 个字的骑手昵称', 400);
    }
    const session = this.sessions.get(runId);
    const runDoc = this.runs.get(runId);
    if (!session || !runDoc) {
      throw new LeaderboardError('找不到对应对局记录', 404);
    }
    if (!runDoc.qualifiedTop30) {
      throw new LeaderboardError('本局未进入前 30 留名榜', 403);
    }
    if (!safeEqualHex(hashToken(claimToken), session.claimTokenHash)) {
      throw new LeaderboardError('留名凭证校验失败', 403);
    }

    runDoc.playerName = cleanName;
    this.invalidateCache();
    const leaderboard = await this.getLeaderboard();
    return {
      ok: true,
      runId,
      playerName: cleanName,
      leaderboard
    };
  }
}
