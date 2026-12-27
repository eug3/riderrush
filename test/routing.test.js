import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CITY,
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

test('City graph connects hub, all 6 shops, and all 15 residential buildings', () => {
  assert.equal(CITY.shops.length, 6);
  assert.equal(CITY.buildings.length, 15);

  const targets = [
    CITY.hubNodeId,
    ...CITY.shops.map((s) => s.nodeId),
    ...CITY.buildings.map((b) => b.nodeId)
  ];

  for (const u of targets) {
    for (const v of targets) {
      const path = getShortestPathBetweenNodes(u, v);
      assert.ok(path !== null, `Missing path from ${u} to ${v}`);
      assert.ok(Number.isFinite(path.time) && path.time >= 0);
      assert.equal(path.nodeIds[0], u);
      assert.equal(path.nodeIds[path.nodeIds.length - 1], v);
    }
  }
});

test('Mid-edge computePathFromRider starts continuously at rider position without teleporting', () => {
  // Place rider halfway along Mid Ave between r_mcw (445,415) and hub (600,415)
  const rider = {
    x: 522.5,
    y: 415,
    currentNodeId: null,
    edgeFrom: 'r_mcw',
    edgeTo: 'hub',
    edgeRoadType: 'main'
  };

  const path = computePathFromRider(rider, 'shop_burger', 1);
  assert.ok(path);
  assert.equal(path.waypoints[0].x, 522.5);
  assert.equal(path.waypoints[0].y, 415);
  assert.equal(path.waypoints[path.waypoints.length - 1].nodeId, 'shop_burger');
  assert.ok(path.travelTime > 0 && path.distance > 200);
});

test('All three routing strategies strictly honor pickup-before-dropoff precedence', () => {
  const rider = { x: 600, y: 415, currentNodeId: 'hub', edgeFrom: null, edgeTo: null };
  const orders = [
    {
      id: 'o1',
      shopNodeId: 'shop_tea',
      shopName: '波波奶茶',
      destNodeId: 'b_jin_2',
      destName: '锦绣城 2栋',
      status: 'to_pickup',
      timeLeft: 45,
      color: '#ef476f'
    },
    {
      id: 'o2',
      shopNodeId: 'shop_ramen',
      shopName: '一碗拉面',
      destNodeId: 'b_star_1',
      destName: '星海湾 1栋',
      status: 'picked_up',
      timeLeft: 25,
      color: '#118ab2'
    },
    {
      id: 'o3',
      shopNodeId: 'shop_chicken',
      shopName: '脆皮炸鸡',
      destNodeId: 'b_wu_3',
      destName: '梧桐阁 3栋',
      status: 'to_pickup',
      timeLeft: 30,
      color: '#ff9f1c'
    }
  ];

  for (const strategy of ['greedy', 'optimal', 'urgent']) {
    const plan = planRoute(rider, orders, strategy, 1);
    assertPrecedence(plan, orders);
    assert.equal(plan.stops.length, 5); // o2 already picked up -> 1 stop; o1 & o3 -> 2 each
    assert.ok(plan.totalTime > 0);
  }
});

test('Optimal strategy achieves <= greedy travel time across scenarios and strictly beats greedy on backtrack', () => {
  // Construct a classic greedy trap:
  // Rider sits at r_ncw (445,135).
  // Order A (already picked up): dest = b_gui_1 (far east)
  // Order B (unpicked): pickup = shop_tea (west, very close), dest = b_jin_3 (far east)
  // Order C (picked up): dest = b_wu_1 (mid-south)
  const cases = [
    {
      rider: { x: 445, y: 135, currentNodeId: 'r_ncw', edgeFrom: null, edgeTo: null },
      orders: [
        { id: 'a', shopNodeId: 'shop_burger', shopName: '汉堡', destNodeId: 'b_gui_2', destName: '桂花里2栋', status: 'picked_up', timeLeft: 60, color: '#111' },
        { id: 'b', shopNodeId: 'shop_tea', shopName: '奶茶', destNodeId: 'b_jin_3', destName: '锦绣城3栋', status: 'to_pickup', timeLeft: 60, color: '#222' },
        { id: 'c', shopNodeId: 'shop_bbq', shopName: '烧烤', destNodeId: 'b_wu_1', destName: '梧桐阁1栋', status: 'to_pickup', timeLeft: 60, color: '#333' }
      ]
    },
    {
      rider: { x: 600, y: 415, currentNodeId: 'hub', edgeFrom: null, edgeTo: null },
      orders: [
        { id: 'x', shopNodeId: 'shop_burger', shopName: '汉堡', destNodeId: 'b_star_1', destName: '星海湾1栋', status: 'to_pickup', timeLeft: 50, color: '#111' },
        { id: 'y', shopNodeId: 'shop_fruit', shopName: '果切', destNodeId: 'b_sun_3', destName: '阳光苑3栋', status: 'to_pickup', timeLeft: 50, color: '#222' },
        { id: 'z', shopNodeId: 'shop_ramen', shopName: '拉面', destNodeId: 'b_wu_2', destName: '梧桐阁2栋', status: 'picked_up', timeLeft: 50, color: '#333' }
      ]
    }
  ];

  let foundStrictWin = false;
  for (const tc of cases) {
    const greedy = planRoute(tc.rider, tc.orders, 'greedy', 1);
    const optimal = planRoute(tc.rider, tc.orders, 'optimal', 1);
    assert.ok(optimal.totalTime <= greedy.totalTime + 1e-6);
    if (optimal.totalTime < greedy.totalTime - 0.1) {
      foundStrictWin = true;
    }
  }
  assert.ok(foundStrictWin, 'Expected at least one case where optimal strictly beats greedy');
});

test('Urgent strategy minimizes lateness compared to greedy on tight-deadline orders', () => {
  const rider = { x: 600, y: 415, currentNodeId: 'hub', edgeFrom: null, edgeTo: null };
  const orders = [
    // Close stop, generous deadline
    { id: 'relaxed', shopNodeId: 'shop_fruit', shopName: '果切', destNodeId: 'b_wu_1', destName: '梧桐阁1栋', status: 'picked_up', timeLeft: 90, color: '#111' },
    // Slightly farther stop, VERY tight deadline
    { id: 'urgent', shopNodeId: 'shop_tea', shopName: '奶茶', destNodeId: 'b_gui_2', destName: '桂花里2栋', status: 'picked_up', timeLeft: 8, color: '#222' }
  ];

  const greedy = planRoute(rider, orders, 'greedy', 1);
  const urgent = planRoute(rider, orders, 'urgent', 1);

  const lateness = (plan) =>
    orders.reduce((sum, o) => sum + Math.max(0, plan.arrivalByOrderId[o.id] - o.timeLeft), 0);

  assert.equal(urgent.stops[0].orderId, 'urgent');
  assert.ok(lateness(urgent) < lateness(greedy));
});

test('evaluateOfferPreview classifies synergy and reports added travel time', () => {
  const rider = { x: 600, y: 415, currentNodeId: 'hub', edgeFrom: null, edgeTo: null };
  const active = [
    {
      id: 'cur1',
      shopNodeId: 'shop_fruit',
      shopName: '鲜果切铺',
      destNodeId: 'b_wu_3',
      destName: '梧桐阁 3栋',
      status: 'to_pickup',
      timeLeft: 45,
      color: '#10b981'
    }
  ];

  const onTheWayOffer = {
    id: 'cand_good',
    shopNodeId: 'shop_fruit',
    shopName: '鲜果切铺',
    destNodeId: 'b_wu_2',
    destName: '梧桐阁 2栋',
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

test('computePreviewRouteDiff handles standalone, append, branch, fully_covered, and reroute modes', () => {
  const rider = { x: 600, y: 415, currentNodeId: 'hub', edgeFrom: null, edgeTo: null };

  // 1. standalone (no active orders)
  const standaloneOffer = {
    id: 'cand_solo',
    shopNodeId: 'shop_ramen',
    shopName: '一碗拉面',
    destNodeId: 'b_jin_2',
    destName: '锦绣城 2栋',
    deliveryLimit: 45,
    color: '#0ea5e9'
  };
  const pvStandalone = evaluateOfferPreview(rider, [], standaloneOffer, 'greedy', 1);
  assert.equal(pvStandalone.routeDiff.mode, 'standalone');
  assert.equal(pvStandalone.routeDiff.startsFromRider, true);
  assert.deepEqual(pvStandalone.routeDiff.extensionWaypoints, pvStandalone.previewPlan.waypoints);
  assert.equal(pvStandalone.routeDiff.activeKeptWaypoints.length, 0);

  // 2. append (pure tail extension from last active stop b_wu_1, NOT from rider)
  const activeClose = [
    {
      id: 'act_close',
      shopNodeId: 'shop_fruit',
      shopName: '鲜果切铺',
      destNodeId: 'b_wu_1',
      destName: '梧桐阁 1栋',
      status: 'picked_up',
      timeLeft: 40,
      color: '#10b981'
    }
  ];
  const pvAppend = evaluateOfferPreview(rider, activeClose, standaloneOffer, 'greedy', 1);
  assert.equal(pvAppend.routeDiff.mode, 'append');
  assert.equal(pvAppend.routeDiff.startsFromRider, false);
  assert.equal(pvAppend.routeDiff.extensionWaypoints[0].nodeId, 'b_wu_1');
  assert.equal(pvAppend.routeDiff.junctionPoint.nodeId, 'b_wu_1');
  assert.equal(pvAppend.routeDiff.activeReplacedWaypoints.length, 0);

  // 3. branch (shared prefix from rider up to r_guihua_gate, then forks before b_gui_1)
  const activeGui = [
    {
      id: 'act_gui',
      shopNodeId: 'shop_burger',
      shopName: '阿强汉堡',
      destNodeId: 'b_gui_1',
      destName: '桂花里 1栋',
      status: 'picked_up',
      timeLeft: 60,
      color: '#10b981'
    }
  ];
  const pvBranch = evaluateOfferPreview(rider, activeGui, standaloneOffer, 'greedy', 1);
  assert.equal(pvBranch.routeDiff.mode, 'branch');
  assert.equal(pvBranch.routeDiff.startsFromRider, false);
  assert.ok(pvBranch.routeDiff.sharedPrefixIndex > 0);
  assert.deepEqual(pvBranch.routeDiff.extensionWaypoints[0], pvBranch.routeDiff.junctionPoint);
  assert.deepEqual(
    pvBranch.routeDiff.activeKeptWaypoints[pvBranch.routeDiff.activeKeptWaypoints.length - 1],
    pvBranch.routeDiff.junctionPoint
  );
  assert.deepEqual(
    pvBranch.routeDiff.activeReplacedWaypoints[0],
    pvBranch.routeDiff.junctionPoint
  );

  // 4. fully_covered (exact same shop & destination as active order)
  const activeSame = [
    {
      id: 'act_same',
      shopNodeId: 'shop_tea',
      shopName: '波波奶茶',
      destNodeId: 'b_sun_1',
      destName: '阳光苑 1栋',
      status: 'to_pickup',
      timeLeft: 50,
      color: '#ef476f'
    }
  ];
  const sameOffer = {
    id: 'cand_same',
    shopNodeId: 'shop_tea',
    shopName: '波波奶茶',
    destNodeId: 'b_sun_1',
    destName: '阳光苑 1栋',
    deliveryLimit: 50,
    color: '#118ab2'
  };
  const pvCovered = evaluateOfferPreview(rider, activeSame, sameOffer, 'greedy', 1);
  assert.equal(pvCovered.routeDiff.mode, 'fully_covered');
  assert.equal(pvCovered.routeDiff.extensionWaypoints.length, 0);
  assert.equal(pvCovered.routeDiff.activeReplacedWaypoints.length, 0);

  // 5. reroute (immediate divergence at hub toward closer opposite-side stop)
  const activeWest = [
    {
      id: 'act_west',
      shopNodeId: 'shop_tea',
      shopName: '波波奶茶',
      destNodeId: 'b_star_1',
      destName: '星海湾 1栋',
      status: 'to_pickup',
      timeLeft: 60,
      color: '#ef476f'
    }
  ];
  const eastOffer = {
    id: 'cand_east',
    shopNodeId: 'shop_chicken',
    shopName: '脆皮炸鸡',
    destNodeId: 'b_jin_2',
    destName: '锦绣城 2栋',
    deliveryLimit: 50,
    color: '#f59e0b'
  };
  const pvReroute = evaluateOfferPreview(rider, activeWest, eastOffer, 'greedy', 1);
  assert.equal(pvReroute.routeDiff.mode, 'reroute');
  assert.equal(pvReroute.routeDiff.startsFromRider, true);
  assert.equal(pvReroute.routeDiff.activeKeptWaypoints.length, 0);
  assert.ok(pvReroute.routeDiff.activeReplacedWaypoints.length >= 2);

  // Edge guard: empty preview waypoints
  const emptyDiff = computePreviewRouteDiff(pvAppend.currentPlan.waypoints, []);
  assert.equal(emptyDiff.mode, 'empty');
  assert.equal(emptyDiff.extensionWaypoints.length, 0);
});
