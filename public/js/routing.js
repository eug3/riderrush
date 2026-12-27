/**
 * Auto-Routing Engine & Offer Synergy Preview for Rider Rush.
 * Supports 3 live-switchable strategies:
 *   - 'greedy'  (最近点贪心 — default)
 *   - 'optimal' (全局最短路线 — exact DFS over all valid precedence sequences)
 *   - 'urgent'  (急单优先 — exact DFS minimizing total lateness, ties broken by shortest time)
 */

import {
  CITY,
  computePathFromRider,
  getShortestPathBetweenNodes
} from './city.js';

export const STRATEGIES = ['greedy', 'optimal', 'urgent'];

function travelTimeBetween(origin, targetNodeId, speedMult) {
  if (origin.isRiderState) {
    const path = computePathFromRider(origin.riderState, targetNodeId, speedMult);
    return path ? path.travelTime : Infinity;
  }
  const path = getShortestPathBetweenNodes(origin.nodeId, targetNodeId);
  return path ? path.time / Math.max(0.1, speedMult) : Infinity;
}

function buildInitialStopsState(orders) {
  return orders.map((o) => ({
    orderId: o.id,
    shopNodeId: o.shopNodeId,
    destNodeId: o.destNodeId,
    shopName: o.shopName,
    destName: o.destName,
    color: o.color,
    timeLeft: o.timeLeft,
    pickedUp: o.status === 'picked_up'
  }));
}

function solveGreedySequence(riderState, orderStates, speedMult) {
  const states = orderStates.map((s) => ({ ...s, delivered: false }));
  const chosenStops = [];
  let origin = { isRiderState: true, riderState };
  let elapsed = 0;

  while (true) {
    const candidates = [];
    for (const st of states) {
      if (st.delivered) continue;
      if (!st.pickedUp) {
        candidates.push({
          type: 'pickup',
          orderId: st.orderId,
          nodeId: st.shopNodeId,
          label: `取 · ${st.shopName}`,
          color: st.color,
          stateRef: st
        });
      } else {
        candidates.push({
          type: 'dropoff',
          orderId: st.orderId,
          nodeId: st.destNodeId,
          label: `送 · ${st.destName}`,
          color: st.color,
          stateRef: st
        });
      }
    }

    if (candidates.length === 0) break;

    let best = null;
    let bestLegTime = Infinity;
    for (const c of candidates) {
      const leg = travelTimeBetween(origin, c.nodeId, speedMult);
      if (
        leg < bestLegTime - 1e-6 ||
        (Math.abs(leg - bestLegTime) <= 1e-6 &&
          best &&
          c.stateRef.timeLeft < best.stateRef.timeLeft)
      ) {
        bestLegTime = leg;
        best = c;
      }
    }

    elapsed += bestLegTime;
    chosenStops.push({
      type: best.type,
      orderId: best.orderId,
      nodeId: best.nodeId,
      eta: elapsed,
      label: best.label,
      color: best.color
    });

    if (best.type === 'pickup') {
      best.stateRef.pickedUp = true;
    } else {
      best.stateRef.delivered = true;
    }
    origin = { isRiderState: false, nodeId: best.nodeId };
  }

  return chosenStops;
}

function solveExactSequence(riderState, orderStates, mode, speedMult) {
  const n = orderStates.length;
  const status = orderStates.map((s) => (s.pickedUp ? 1 : 0));
  const totalStops = status.reduce((acc, st) => acc + (st === 0 ? 2 : st === 1 ? 1 : 0), 0);

  let bestSeq = null;
  let bestPrimary = Infinity;
  let bestSecondary = Infinity;

  const currentSeq = [];

  function dfs(origin, elapsed, totalLateness, depth) {
    if (mode === 'optimal' && elapsed >= bestPrimary - 1e-6) return;
    if (mode === 'urgent') {
      if (totalLateness > bestPrimary + 1e-6) return;
      if (Math.abs(totalLateness - bestPrimary) <= 1e-6 && elapsed >= bestSecondary - 1e-6) return;
    }

    if (depth === totalStops) {
      const primary = mode === 'urgent' ? totalLateness : elapsed;
      const secondary = mode === 'urgent' ? elapsed : totalLateness;
      if (
        primary < bestPrimary - 1e-6 ||
        (Math.abs(primary - bestPrimary) <= 1e-6 && secondary < bestSecondary - 1e-6)
      ) {
        bestPrimary = primary;
        bestSecondary = secondary;
        bestSeq = currentSeq.map((item) => ({ ...item }));
      }
      return;
    }

    for (let i = 0; i < n; i++) {
      if (status[i] === 2) continue;
      const st = orderStates[i];
      const isPickup = status[i] === 0;
      const nodeId = isPickup ? st.shopNodeId : st.destNodeId;
      const leg = travelTimeBetween(origin, nodeId, speedMult);
      const nextElapsed = elapsed + leg;
      const addedLate = isPickup ? 0 : Math.max(0, nextElapsed - st.timeLeft);

      status[i] = isPickup ? 1 : 2;
      currentSeq.push({
        type: isPickup ? 'pickup' : 'dropoff',
        orderId: st.orderId,
        nodeId,
        eta: nextElapsed,
        label: isPickup ? `取 · ${st.shopName}` : `送 · ${st.destName}`,
        color: st.color
      });

      dfs(
        { isRiderState: false, nodeId },
        nextElapsed,
        totalLateness + addedLate,
        depth + 1
      );

      currentSeq.pop();
      status[i] = isPickup ? 0 : 1;
    }
  }

  dfs({ isRiderState: true, riderState }, 0, 0, 0);
  return bestSeq || [];
}

function buildPlanDetails(riderState, orders, stops, speedMult) {
  const safeMult = Math.max(0.1, speedMult);
  const waypoints = [];
  const segments = [];
  let totalTime = 0;
  let totalDistance = 0;
  const arrivalByOrderId = {};
  const lateOrderIds = [];

  const orderMap = new Map(orders.map((o) => [o.id, o]));

  let prevOrigin = { isRiderState: true, riderState };
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    let pathInfo;
    if (prevOrigin.isRiderState) {
      pathInfo = computePathFromRider(prevOrigin.riderState, stop.nodeId, safeMult);
    } else {
      const p = getShortestPathBetweenNodes(prevOrigin.nodeId, stop.nodeId);
      if (p) {
        const segWps = p.nodeIds.map((nid, idx) => {
          const node = CITY.nodesMap.get(nid);
          return {
            x: node.x,
            y: node.y,
            nodeId: nid,
            roadType: idx === 0 ? 'main' : p.roadTypes[idx - 1]
          };
        });
        pathInfo = {
          travelTime: p.time / safeMult,
          baseTime: p.time,
          distance: p.distance,
          waypoints: segWps
        };
      }
    }

    if (!pathInfo) continue;

    totalTime += pathInfo.travelTime;
    totalDistance += pathInfo.distance;
    stop.eta = totalTime;

    segments.push({
      stop,
      travelTime: pathInfo.travelTime,
      distance: pathInfo.distance,
      waypoints: pathInfo.waypoints
    });

    for (let w = 0; w < pathInfo.waypoints.length; w++) {
      const wp = pathInfo.waypoints[w];
      const last = waypoints[waypoints.length - 1];
      if (!last || Math.hypot(wp.x - last.x, wp.y - last.y) > 0.5) {
        waypoints.push({ ...wp });
      } else if (wp.nodeId && !last.nodeId) {
        last.nodeId = wp.nodeId;
      }
    }

    if (stop.type === 'dropoff') {
      arrivalByOrderId[stop.orderId] = totalTime;
      const ord = orderMap.get(stop.orderId);
      if (ord && totalTime > ord.timeLeft + 0.05) {
        lateOrderIds.push(stop.orderId);
      }
    }

    prevOrigin = { isRiderState: false, nodeId: stop.nodeId };
  }

  return {
    stops,
    segments,
    waypoints,
    totalTime,
    totalDistance,
    arrivalByOrderId,
    lateOrderIds
  };
}

export function planRoute(riderState, orders, strategy = 'greedy', speedMult = 1) {
  if (!orders || orders.length === 0) {
    return {
      stops: [],
      segments: [],
      waypoints: [],
      totalTime: 0,
      totalDistance: 0,
      arrivalByOrderId: {},
      lateOrderIds: []
    };
  }

  const orderStates = buildInitialStopsState(orders);
  let stops;
  if (strategy === 'optimal') {
    stops = solveExactSequence(riderState, orderStates, 'optimal', speedMult);
  } else if (strategy === 'urgent') {
    stops = solveExactSequence(riderState, orderStates, 'urgent', speedMult);
  } else {
    stops = solveGreedySequence(riderState, orderStates, speedMult);
  }

  return buildPlanDetails(riderState, orders, stops, speedMult);
}

function sameWaypoint(a, b) {
  if (!a || !b) return false;
  if (a.nodeId && b.nodeId) return a.nodeId === b.nodeId;
  return Math.hypot(a.x - b.x, a.y - b.y) <= 1.0;
}

export function computePreviewRouteDiff(currentWaypoints, previewWaypoints) {
  if (!previewWaypoints || previewWaypoints.length < 2) {
    return {
      mode: 'empty',
      sharedPrefixIndex: -1,
      activeKeptWaypoints: currentWaypoints || [],
      activeReplacedWaypoints: [],
      extensionWaypoints: [],
      junctionPoint: null,
      startsFromRider: false
    };
  }

  if (!currentWaypoints || currentWaypoints.length < 2) {
    return {
      mode: 'standalone',
      sharedPrefixIndex: 0,
      activeKeptWaypoints: [],
      activeReplacedWaypoints: [],
      extensionWaypoints: previewWaypoints,
      junctionPoint: null,
      startsFromRider: true
    };
  }

  const maxLen = Math.min(currentWaypoints.length, previewWaypoints.length);
  let matchedLen = 0;
  while (matchedLen < maxLen && sameWaypoint(currentWaypoints[matchedLen], previewWaypoints[matchedLen])) {
    matchedLen += 1;
  }
  const prefixEnd = matchedLen > 0 ? matchedLen - 1 : 0;

  if (prefixEnd === currentWaypoints.length - 1 && prefixEnd === previewWaypoints.length - 1) {
    return {
      mode: 'fully_covered',
      sharedPrefixIndex: prefixEnd,
      activeKeptWaypoints: currentWaypoints,
      activeReplacedWaypoints: [],
      extensionWaypoints: [],
      junctionPoint: null,
      startsFromRider: false
    };
  }

  if (prefixEnd === currentWaypoints.length - 1) {
    return {
      mode: 'append',
      sharedPrefixIndex: prefixEnd,
      activeKeptWaypoints: currentWaypoints,
      activeReplacedWaypoints: [],
      extensionWaypoints: previewWaypoints.slice(prefixEnd),
      junctionPoint: previewWaypoints[prefixEnd],
      startsFromRider: false
    };
  }

  if (prefixEnd > 0) {
    return {
      mode: 'branch',
      sharedPrefixIndex: prefixEnd,
      activeKeptWaypoints: currentWaypoints.slice(0, prefixEnd + 1),
      activeReplacedWaypoints: currentWaypoints.slice(prefixEnd),
      extensionWaypoints: previewWaypoints.slice(prefixEnd),
      junctionPoint: previewWaypoints[prefixEnd],
      startsFromRider: false
    };
  }

  return {
    mode: 'reroute',
    sharedPrefixIndex: 0,
    activeKeptWaypoints: [],
    activeReplacedWaypoints: currentWaypoints,
    extensionWaypoints: previewWaypoints,
    junctionPoint: previewWaypoints[0],
    startsFromRider: true
  };
}

export function evaluateOfferPreview(
  riderState,
  activeOrders,
  candidateOffer,
  strategy = 'greedy',
  speedMult = 1
) {
  const currentPlan = planRoute(riderState, activeOrders, strategy, speedMult);
  const candidateAsOrder = {
    ...candidateOffer,
    status: 'to_pickup',
    timeLeft: candidateOffer.deliveryLimit
  };

  const standalonePlan = planRoute(riderState, [candidateAsOrder], strategy, speedMult);
  const previewPlan = planRoute(
    riderState,
    [...activeOrders, candidateAsOrder],
    strategy,
    speedMult
  );
  const routeDiff = computePreviewRouteDiff(currentPlan.waypoints, previewPlan.waypoints);

  const addedTime = Math.max(0, previewPlan.totalTime - currentPlan.totalTime);
  const standaloneTime = Math.max(0.1, standalonePlan.totalTime);
  const efficiencyRatio = addedTime / standaloneTime;

  let synergyTag;
  let synergyLevel;
  if (activeOrders.length === 0) {
    synergyTag = '首单直达';
    synergyLevel = 'good';
  } else if (efficiencyRatio <= 0.48) {
    synergyTag = '超顺路';
    synergyLevel = 'great';
  } else if (efficiencyRatio <= 0.85) {
    synergyTag = '顺路';
    synergyLevel = 'good';
  } else if (efficiencyRatio <= 1.18) {
    synergyTag = '略绕路';
    synergyLevel = 'meh';
  } else {
    synergyTag = '大绕路';
    synergyLevel = 'bad';
  }

  return {
    currentPlan,
    previewPlan,
    routeDiff,
    addedTime,
    standaloneTime,
    efficiencyRatio,
    synergyTag,
    synergyLevel,
    lateCount: previewPlan.lateOrderIds.length,
    lateOrderIds: previewPlan.lateOrderIds
  };
}
