import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CITY,
  PX_PER_KM,
  createCity,
  regenerateCity,
  getShortestPathBetweenNodes,
  computePathFromRider
} from '../public/js/city.js';
import {
  planRoute,
  evaluateOfferPreview,
  computePreviewRouteDiff
} from '../public/js/routing.js';

function assertPrecedence(plan, orders) {
  const seenPickup = new Set();
  const seenDropoff = new Set();
  const activeMap = new Map(orders.map((o) => [o.id, o]));

  for (const ord of orders) {
    if (ord.status === 'picked_up') {
      seenPickup.add(ord.id);
    }
  }

  for (const stop of plan.stops) {
    assert.ok(activeMap.has(stop.orderId), `Unknown order ${stop.orderId}`);
    if (stop.type === 'pickup') {
      assert.ok(!seenPickup.has(stop.orderId), `Duplicate pickup for ${stop.orderId}`);
      seenPickup.add(stop.orderId);
    } else {
      assert.ok(seenPickup.has(stop.orderId), `Dropoff before pickup for ${stop.orderId}`);
      assert.ok(!seenDropoff.has(stop.orderId), `Duplicate dropoff for ${stop.orderId}`);
      seenDropoff.add(stop.orderId);
    }
  }

  for (const ord of orders) {
    assert.ok(seenDropoff.has(ord.id), `Order ${ord.id} missing dropoff`);
  }
}

function isReachableIgnoringEdge(adjacency, startId, targetId, blockedU, blockedV) {
  const seen = new Set([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur === targetId) return true;
    for (const edge of adjacency.get(cur) || []) {
      const blocked =
        (cur === blockedU && edge.to === blockedV) ||
        (cur === blockedV && edge.to === blockedU);
      if (blocked || seen.has(edge.to)) continue;
      seen.add(edge.to);
      queue.push(edge.to);
    }
  }
  return false;
}

function boxesOverlap(a, b, pad = 0) {
  return (
    a.left - pad < b.right &&
    a.right + pad > b.left &&
    a.top - pad < b.bottom &&
    a.bottom + pad > b.top
  );
}

test('Procedural cities enforce 3 walled + 3 open split, single-gate vs 4-way topology, connectivity, and zero overlaps across 10 seeds', () => {
  const signatures = new Set();

  for (let seed = 1; seed <= 10; seed++) {
    const city = createCity(seed);
    assert.equal(city.shops.length, 6);
    assert.equal(city.compounds.length, 6);
    assert.equal(city.buildings.length, 18);

    const walled = city.compounds.filter((c) => c.walled);
    const open = city.compounds.filter((c) => !c.walled);
    assert.equal(walled.length, 3, `Seed ${seed} must have 3 walled compounds`);
    assert.equal(open.length, 3, `Seed ${seed} must have 3 open compounds`);

    const sig = JSON.stringify({
      xs: city.grid.xs,
      ys: city.grid.ys,
      compounds: city.compounds.map((c) => [c.name, c.walled, c.gateSide]),
      shops: city.shops.map((s) => [s.id, s.x, s.y])
    });
    signatures.add(sig);

    // Full all-pairs connectivity between hub, all 6 shops, and all 18 buildings
    const targets = [
      city.hubNodeId,
      ...city.shops.map((s) => s.nodeId),
      ...city.buildings.map((b) => b.nodeId)
    ];
    for (const u of targets) {
      const row = city.allPairs.get(u);
      assert.ok(row, `Missing allPairs row for ${u}`);
      for (const v of targets) {
        const path = row.get(v);
        assert.ok(path !== null, `Seed ${seed}: missing path from ${u} to ${v}`);
        assert.ok(Number.isFinite(path.time) && path.time >= 0);
        assert.equal(path.nodeIds[0], u);
        assert.equal(path.nodeIds[path.nodeIds.length - 1], v);
      }
    }

    // Walled single-gate invariant: removing the sole entrance edge disconnects all 3 buildings
    assert.ok(PX_PER_KM > 0, 'PX_PER_KM must be positive');
    for (const c of walled) {
      assert.equal(c.gateNodeIds.length, 1, `Walled compound ${c.name} must have 1 gate`);
      assert.equal(c.openPassages.length, 0, `Walled compound ${c.name} must have 0 openPassages`);
      assert.equal(c.openAlleyEdges.length, 0, `Walled compound ${c.name} must have 0 openAlleyEdges`);
      const gateId = c.gateNodeIds[0];
      for (const b of c.buildings) {
        assert.equal(
          isReachableIgnoringEdge(city.adjacency, city.hubNodeId, b.nodeId, gateId, c.midNodeId),
          false,
          `Seed ${seed}: walled ${c.name} building ${b.label} stayed reachable after closing gate`
        );
      }
    }

    // Open 4-way invariant: removing any single entrance edge still keeps all 3 buildings reachable
    for (const c of open) {
      assert.equal(c.gateNodeIds.length, 4, `Open compound ${c.name} must have 4 open passages`);
      assert.equal(c.openPassages.length, 4, `Open compound ${c.name} must expose 4 openPassages`);
      assert.ok(c.openAlleyEdges.length >= 4, `Open compound ${c.name} must expose openAlleyEdges`);
      for (const gateId of c.gateNodeIds) {
        const neighbor = city.adjacency.get(gateId).find((e) => e.roadType === 'alley');
        assert.ok(neighbor, `Open compound ${c.name} gate ${gateId} missing alley edge`);
        for (const b of c.buildings) {
          assert.equal(
            isReachableIgnoringEdge(city.adjacency, city.hubNodeId, b.nodeId, gateId, neighbor.to),
            true,
            `Seed ${seed}: open ${c.name} building ${b.label} lost connectivity when closing 1 of 4 sides`
          );
        }
      }
    }

    // Zero overlap: buildings inside compound rect, non-overlapping buildings, shops outside compounds & apart
    const shopBoxes = city.shops.map((s) => ({
      id: s.id,
      left: s.x - s.w / 2,
      right: s.x + s.w / 2,
      top: s.y - s.h / 2,
      bottom: s.y + s.h / 2
    }));

    for (const c of city.compounds) {
      const cBox = {
        left: c.rect.x,
        right: c.rect.x + c.rect.w,
        top: c.rect.y,
        bottom: c.rect.y + c.rect.h
      };
      const bBoxes = c.buildings.map((b) => ({
        id: b.id,
        left: b.x - b.w / 2,
        right: b.x + b.w / 2,
        top: b.y - b.h / 2,
        bottom: b.y + b.h / 2
      }));

      for (const bb of bBoxes) {
        assert.ok(bb.left >= cBox.left + 2, `Seed ${seed}: ${bb.id} clips left wall of ${c.name}`);
        assert.ok(bb.right <= cBox.right - 2, `Seed ${seed}: ${bb.id} clips right wall of ${c.name}`);
        assert.ok(bb.top >= cBox.top + 2, `Seed ${seed}: ${bb.id} clips top wall of ${c.name}`);
        assert.ok(bb.bottom <= cBox.bottom - 2, `Seed ${seed}: ${bb.id} clips bottom wall of ${c.name}`);
      }
      for (let i = 0; i < bBoxes.length; i++) {
        for (let j = i + 1; j < bBoxes.length; j++) {
          assert.equal(
            boxesOverlap(bBoxes[i], bBoxes[j], 2),
            false,
            `Seed ${seed}: ${bBoxes[i].id} overlaps ${bBoxes[j].id}`
          );
        }
      }
      for (const sb of shopBoxes) {
        assert.equal(
          boxesOverlap(sb, cBox, 0),
          false,
          `Seed ${seed}: shop ${sb.id} overlaps compound ${c.name}`
        );
      }
    }

    for (let i = 0; i < shopBoxes.length; i++) {
      for (let j = i + 1; j < shopBoxes.length; j++) {
        assert.equal(
          boxesOverlap(shopBoxes[i], shopBoxes[j], 1),
          false,
          `Seed ${seed}: shop ${shopBoxes[i].id} overlaps ${shopBoxes[j].id}`
        );
      }
    }
  }

  assert.ok(signatures.size >= 10, 'Each distinct seed should generate a distinct city layout');
});

test('Mid-edge computePathFromRider starts continuously at rider position without teleporting', () => {
  regenerateCity(42);
  const hub = CITY.nodesMap.get(CITY.hubNodeId);
  const mainEdge = CITY.adjacency.get(CITY.hubNodeId).find((e) => e.roadType === 'main');
  assert.ok(mainEdge);
  const neighbor = CITY.nodesMap.get(mainEdge.to);
  const midX = (hub.x + neighbor.x) / 2;
  const midY = (hub.y + neighbor.y) / 2;

  const rider = {
    x: midX,
    y: midY,
    currentNodeId: null,
    edgeFrom: mainEdge.to,
    edgeTo: CITY.hubNodeId,
    edgeRoadType: 'main'
  };

  const targetShop = CITY.shops[0];
  const path = computePathFromRider(rider, targetShop.nodeId, 1);
  assert.ok(path);
  assert.equal(path.waypoints[0].x, midX);
  assert.equal(path.waypoints[0].y, midY);
  assert.equal(path.waypoints[path.waypoints.length - 1].nodeId, targetShop.nodeId);
  assert.ok(path.travelTime > 0 && path.distance > 0);
});

test('All three routing strategies strictly honor pickup-before-dropoff precedence', () => {
  regenerateCity(42);
  const hub = CITY.nodesMap.get(CITY.hubNodeId);
  const rider = { x: hub.x, y: hub.y, currentNodeId: CITY.hubNodeId, edgeFrom: null, edgeTo: null };
  const orders = [
    {
      id: 'o1',
      shopNodeId: CITY.shops[0].nodeId,
      shopName: CITY.shops[0].name,
      destNodeId: CITY.buildings[0].nodeId,
      destName: CITY.buildings[0].fullName,
      status: 'to_pickup',
      timeLeft: 45,
      color: '#ef476f'
    },
    {
      id: 'o2',
      shopNodeId: CITY.shops[2].nodeId,
      shopName: CITY.shops[2].name,
      destNodeId: CITY.buildings[7].nodeId,
      destName: CITY.buildings[7].fullName,
      status: 'picked_up',
      timeLeft: 25,
      color: '#118ab2'
    },
    {
      id: 'o3',
      shopNodeId: CITY.shops[5].nodeId,
      shopName: CITY.shops[5].name,
      destNodeId: CITY.buildings[14].nodeId,
      destName: CITY.buildings[14].fullName,
      status: 'to_pickup',
      timeLeft: 30,
      color: '#ff9f1c'
    }
  ];

  for (const strategy of ['greedy', 'optimal', 'urgent']) {
    const plan = planRoute(rider, orders, strategy, 1);
    assertPrecedence(plan, orders);
    assert.equal(plan.stops.length, 5);
    assert.ok(plan.totalTime > 0);
  }
});

test('Optimal strategy achieves <= greedy travel time across randomized scenarios and strictly beats greedy on backtrack', () => {
  let foundStrictWin = false;
  for (let seed = 1; seed <= 12; seed++) {
    regenerateCity(seed);
    const hub = CITY.nodesMap.get(CITY.hubNodeId);
    const rider = { x: hub.x, y: hub.y, currentNodeId: CITY.hubNodeId, edgeFrom: null, edgeTo: null };
    for (let k = 0; k < 4; k++) {
      const s0 = CITY.shops[(seed + k) % 6];
      const s1 = CITY.shops[(seed + k + 2) % 6];
      const s2 = CITY.shops[(seed + k + 4) % 6];
      const b0 = CITY.buildings[(seed * 3 + k) % 18];
      const b1 = CITY.buildings[(seed * 3 + k + 6) % 18];
      const b2 = CITY.buildings[(seed * 3 + k + 12) % 18];
      const orders = [
        { id: 'a', shopNodeId: s0.nodeId, shopName: s0.name, destNodeId: b0.nodeId, destName: b0.fullName, status: 'picked_up', timeLeft: 60, color: '#111' },
        { id: 'b', shopNodeId: s1.nodeId, shopName: s1.name, destNodeId: b1.nodeId, destName: b1.fullName, status: 'to_pickup', timeLeft: 60, color: '#222' },
        { id: 'c', shopNodeId: s2.nodeId, shopName: s2.name, destNodeId: b2.nodeId, destName: b2.fullName, status: 'to_pickup', timeLeft: 60, color: '#333' }
      ];
      const greedy = planRoute(rider, orders, 'greedy', 1);
      const optimal = planRoute(rider, orders, 'optimal', 1);
      assert.ok(optimal.totalTime <= greedy.totalTime + 1e-6);
      if (optimal.totalTime < greedy.totalTime - 0.1) {
        foundStrictWin = true;
      }
    }
  }
  assert.ok(foundStrictWin, 'Expected at least one scenario where optimal strictly beats greedy');
});

test('Urgent strategy minimizes lateness compared to greedy on tight-deadline orders', () => {
  regenerateCity(42);
  const hub = CITY.nodesMap.get(CITY.hubNodeId);
  const rider = { x: hub.x, y: hub.y, currentNodeId: CITY.hubNodeId, edgeFrom: null, edgeTo: null };
  const sortedByDist = CITY.buildings
    .slice()
    .sort(
      (a, b) =>
        getShortestPathBetweenNodes(CITY.hubNodeId, a.nodeId).time -
        getShortestPathBetweenNodes(CITY.hubNodeId, b.nodeId).time
    );
  const closeB = sortedByDist[0];
  const farB = sortedByDist[sortedByDist.length - 1];

  const orders = [
    { id: 'relaxed', shopNodeId: CITY.shops[0].nodeId, shopName: CITY.shops[0].name, destNodeId: closeB.nodeId, destName: closeB.fullName, status: 'picked_up', timeLeft: 90, color: '#111' },
    { id: 'urgent', shopNodeId: CITY.shops[1].nodeId, shopName: CITY.shops[1].name, destNodeId: farB.nodeId, destName: farB.fullName, status: 'picked_up', timeLeft: 6, color: '#222' }
  ];

  const greedy = planRoute(rider, orders, 'greedy', 1);
  const urgent = planRoute(rider, orders, 'urgent', 1);

  const lateness = (plan) =>
    orders.reduce((sum, o) => sum + Math.max(0, plan.arrivalByOrderId[o.id] - o.timeLeft), 0);

  assert.equal(urgent.stops[0].orderId, 'urgent');
  assert.ok(lateness(urgent) < lateness(greedy));
});

test('evaluateOfferPreview classifies synergy and reports added travel time', () => {
  regenerateCity(42);
  const hub = CITY.nodesMap.get(CITY.hubNodeId);
  const rider = { x: hub.x, y: hub.y, currentNodeId: CITY.hubNodeId, edgeFrom: null, edgeTo: null };
  const shop = CITY.shops[0];
  const compound = CITY.compounds[0];

  const active = [
    {
      id: 'cur1',
      shopNodeId: shop.nodeId,
      shopName: shop.name,
      destNodeId: compound.buildings[0].nodeId,
      destName: compound.buildings[0].fullName,
      status: 'to_pickup',
      timeLeft: 45,
      color: '#10b981'
    }
  ];

  const onTheWayOffer = {
    id: 'cand_good',
    shopNodeId: shop.nodeId,
    shopName: shop.name,
    destNodeId: compound.buildings[1].nodeId,
    destName: compound.buildings[1].fullName,
    deliveryLimit: 40,
    color: '#0ea5e9'
  };

  const pvGood = evaluateOfferPreview(rider, active, onTheWayOffer, 'optimal', 1);
  assert.ok(pvGood.addedTime < pvGood.standaloneTime * 0.5);
  assert.equal(pvGood.synergyTag, '超顺路');
  assert.equal(pvGood.lateCount, 0);

  const firstOrderPv = evaluateOfferPreview(rider, [], onTheWayOffer, 'greedy', 1);
  assert.equal(firstOrderPv.synergyTag, '首单直达');
});

test('computePreviewRouteDiff handles standalone, append, branch, fully_covered, and reroute modes on procedural city', () => {
  regenerateCity(42);
  const hub = CITY.nodesMap.get(CITY.hubNodeId);
  const rider = { x: hub.x, y: hub.y, currentNodeId: CITY.hubNodeId, edgeFrom: null, edgeTo: null };

  // 1. standalone
  const sampleShop = CITY.shops[2];
  const sampleBuilding = CITY.buildings[10];
  const standaloneOffer = {
    id: 'cand_solo',
    shopNodeId: sampleShop.nodeId,
    shopName: sampleShop.name,
    destNodeId: sampleBuilding.nodeId,
    destName: sampleBuilding.fullName,
    deliveryLimit: 45,
    color: '#0ea5e9'
  };
  const pvStandalone = evaluateOfferPreview(rider, [], standaloneOffer, 'greedy', 1);
  assert.equal(pvStandalone.routeDiff.mode, 'standalone');
  assert.equal(pvStandalone.routeDiff.startsFromRider, true);
  assert.deepEqual(pvStandalone.routeDiff.extensionWaypoints, pvStandalone.previewPlan.waypoints);
  assert.equal(pvStandalone.routeDiff.activeKeptWaypoints.length, 0);

  // 2. fully_covered
  const activeSame = [
    {
      id: 'act_same',
      shopNodeId: sampleShop.nodeId,
      shopName: sampleShop.name,
      destNodeId: sampleBuilding.nodeId,
      destName: sampleBuilding.fullName,
      status: 'to_pickup',
      timeLeft: 50,
      color: '#ef476f'
    }
  ];
  const pvCovered = evaluateOfferPreview(rider, activeSame, standaloneOffer, 'greedy', 1);
  assert.equal(pvCovered.routeDiff.mode, 'fully_covered');
  assert.equal(pvCovered.routeDiff.extensionWaypoints.length, 0);
  assert.equal(pvCovered.routeDiff.activeReplacedWaypoints.length, 0);

  // 3. Find genuine append, branch, and reroute cases across generated city combinations
  let foundAppend = null;
  let foundBranch = null;
  let foundReroute = null;

  for (const actB of CITY.buildings) {
    const activeOrder = [
      {
        id: 'act_dyn',
        shopNodeId: CITY.shops[0].nodeId,
        shopName: CITY.shops[0].name,
        destNodeId: actB.nodeId,
        destName: actB.fullName,
        status: 'picked_up',
        timeLeft: 60,
        color: '#10b981'
      }
    ];
    for (const sh of CITY.shops) {
      const offer = {
        id: 'cand_dyn',
        shopNodeId: sh.nodeId,
        shopName: sh.name,
        destNodeId: CITY.buildings[0].nodeId,
        destName: CITY.buildings[0].fullName,
        deliveryLimit: 50,
        color: '#f59e0b'
      };
      const pv = evaluateOfferPreview(rider, activeOrder, offer, 'greedy', 1);
      if (!foundAppend && pv.routeDiff.mode === 'append') foundAppend = { pv, actB };
      if (!foundBranch && pv.routeDiff.mode === 'branch') foundBranch = pv;
      if (!foundReroute && pv.routeDiff.mode === 'reroute') foundReroute = pv;
      if (foundAppend && foundBranch && foundReroute) break;
    }
    if (foundAppend && foundBranch && foundReroute) break;
  }

  assert.ok(foundAppend, 'Expected an append preview case');
  assert.equal(foundAppend.pv.routeDiff.startsFromRider, false);
  assert.equal(foundAppend.pv.routeDiff.extensionWaypoints[0].nodeId, foundAppend.actB.nodeId);
  assert.equal(foundAppend.pv.routeDiff.activeReplacedWaypoints.length, 0);

  assert.ok(foundBranch, 'Expected a branch preview case');
  assert.equal(foundBranch.routeDiff.startsFromRider, false);
  assert.ok(foundBranch.routeDiff.sharedPrefixIndex > 0);
  assert.deepEqual(foundBranch.routeDiff.extensionWaypoints[0], foundBranch.routeDiff.junctionPoint);
  assert.deepEqual(
    foundBranch.routeDiff.activeKeptWaypoints[foundBranch.routeDiff.activeKeptWaypoints.length - 1],
    foundBranch.routeDiff.junctionPoint
  );
  assert.deepEqual(
    foundBranch.routeDiff.activeReplacedWaypoints[0],
    foundBranch.routeDiff.junctionPoint
  );

  assert.ok(foundReroute, 'Expected a reroute preview case');
  assert.equal(foundReroute.routeDiff.startsFromRider, true);
  assert.equal(foundReroute.routeDiff.activeKeptWaypoints.length, 0);
  assert.ok(foundReroute.routeDiff.activeReplacedWaypoints.length >= 2);

  const emptyDiff = computePreviewRouteDiff(foundAppend.pv.currentPlan.waypoints, []);
  assert.equal(emptyDiff.mode, 'empty');
  assert.equal(emptyDiff.extensionWaypoints.length, 0);
});
