/**
 * Cartoon Top-Down City Definition, Road Graph, and Shortest-Path Engine.
 * Pure ES module shared by the browser runtime and Node.js unit tests.
 */

export const WORLD_WIDTH = 1200;
export const WORLD_HEIGHT = 800;

// Tuned so cross-city trip (~1100 units) takes ~10-12s, nearby hop takes ~3-5s
export const BASE_RIDER_SPEED = 112;

export const ROAD_SPEED_MULT = {
  main: 1.0,
  alley: 0.65
};

const NODES_LIST = [
  // North Avenue (y = 135)
  { id: 'r_nw', x: 140, y: 135, kind: 'road' },
  { id: 'shop_tea', x: 260, y: 135, kind: 'shop' },
  { id: 'r_ncw', x: 445, y: 135, kind: 'road' },
  { id: 'shop_burger', x: 600, y: 135, kind: 'shop' },
  { id: 'r_nce', x: 755, y: 135, kind: 'road' },
  { id: 'r_guihua_gate', x: 908, y: 135, kind: 'road' },
  { id: 'shop_ramen', x: 990, y: 135, kind: 'shop' },
  { id: 'r_ne', x: 1060, y: 135, kind: 'road' },

  // Mid Avenue (y = 415)
  { id: 'r_mw', x: 140, y: 415, kind: 'road' },
  { id: 'r_sun_gate', x: 292, y: 415, kind: 'road' },
  { id: 'r_mcw', x: 445, y: 415, kind: 'road' },
  { id: 'hub', x: 600, y: 415, kind: 'hub' },
  { id: 'r_mce', x: 755, y: 415, kind: 'road' },
  { id: 'r_jinxiu_gate', x: 908, y: 415, kind: 'road' },
  { id: 'r_me', x: 1060, y: 415, kind: 'road' },

  // South Avenue (y = 675)
  { id: 'r_sw', x: 140, y: 675, kind: 'road' },
  { id: 'shop_bbq', x: 218, y: 675, kind: 'shop' },
  { id: 'r_star_gate', x: 292, y: 675, kind: 'road' },
  { id: 'r_scw', x: 445, y: 675, kind: 'road' },
  { id: 'shop_fruit', x: 600, y: 675, kind: 'shop' },
  { id: 'r_sce', x: 755, y: 675, kind: 'road' },
  { id: 'shop_chicken', x: 935, y: 675, kind: 'shop' },
  { id: 'r_se', x: 1060, y: 675, kind: 'road' },

  // Compound 1: 阳光苑 (NW Block, gate on Mid Ave at 292,415)
  { id: 'a_sun_mid', x: 292, y: 326, kind: 'road' },
  { id: 'b_sun_1', x: 228, y: 326, kind: 'building' },
  { id: 'b_sun_2', x: 356, y: 326, kind: 'building' },
  { id: 'b_sun_3', x: 292, y: 248, kind: 'building' },

  // Compound 2: 桂花里 (NE Block, gate on North Ave at 908,135)
  { id: 'a_gui_mid', x: 908, y: 250, kind: 'road' },
  { id: 'b_gui_1', x: 842, y: 250, kind: 'building' },
  { id: 'b_gui_2', x: 972, y: 250, kind: 'building' },
  { id: 'b_gui_3', x: 908, y: 308, kind: 'building' },

  // Compound 3: 星海湾 (SW Block, gate on South Ave at 292,675)
  { id: 'a_star_mid', x: 292, y: 590, kind: 'road' },
  { id: 'b_star_1', x: 228, y: 590, kind: 'building' },
  { id: 'b_star_2', x: 356, y: 590, kind: 'building' },
  { id: 'b_star_3', x: 292, y: 518, kind: 'building' },

  // Compound 4: 梧桐阁 (SC Block, gate on Mid Ave at 600,415 = hub)
  { id: 'a_wu_mid', x: 600, y: 520, kind: 'road' },
  { id: 'b_wu_1', x: 534, y: 520, kind: 'building' },
  { id: 'b_wu_2', x: 666, y: 520, kind: 'building' },
  { id: 'b_wu_3', x: 600, y: 566, kind: 'building' },

  // Compound 5: 锦绣城 (SE Block, gate on Mid Ave at 908,415)
  { id: 'a_jin_mid', x: 908, y: 520, kind: 'road' },
  { id: 'b_jin_1', x: 844, y: 520, kind: 'building' },
  { id: 'b_jin_2', x: 972, y: 520, kind: 'building' },
  { id: 'b_jin_3', x: 908, y: 566, kind: 'building' }
];

const EDGES_LIST = [
  // North Ave
  ['r_nw', 'shop_tea', 'main'],
  ['shop_tea', 'r_ncw', 'main'],
  ['r_ncw', 'shop_burger', 'main'],
  ['shop_burger', 'r_nce', 'main'],
  ['r_nce', 'r_guihua_gate', 'main'],
  ['r_guihua_gate', 'shop_ramen', 'main'],
  ['shop_ramen', 'r_ne', 'main'],

  // Mid Ave
  ['r_mw', 'r_sun_gate', 'main'],
  ['r_sun_gate', 'r_mcw', 'main'],
  ['r_mcw', 'hub', 'main'],
  ['hub', 'r_mce', 'main'],
  ['r_mce', 'r_jinxiu_gate', 'main'],
  ['r_jinxiu_gate', 'r_me', 'main'],

  // South Ave
  ['r_sw', 'shop_bbq', 'main'],
  ['shop_bbq', 'r_star_gate', 'main'],
  ['r_star_gate', 'r_scw', 'main'],
  ['r_scw', 'shop_fruit', 'main'],
  ['shop_fruit', 'r_sce', 'main'],
  ['r_sce', 'shop_chicken', 'main'],
  ['shop_chicken', 'r_se', 'main'],

  // Vertical Avenues
  ['r_nw', 'r_mw', 'main'],
  ['r_mw', 'r_sw', 'main'],
  ['r_ncw', 'r_mcw', 'main'],
  ['r_mcw', 'r_scw', 'main'],
  ['r_nce', 'r_mce', 'main'],
  ['r_mce', 'r_sce', 'main'],
  ['r_ne', 'r_me', 'main'],
  ['r_me', 'r_se', 'main'],

  // Compound 1: 阳光苑 alleys
  ['r_sun_gate', 'a_sun_mid', 'alley'],
  ['a_sun_mid', 'b_sun_1', 'alley'],
  ['a_sun_mid', 'b_sun_2', 'alley'],
  ['a_sun_mid', 'b_sun_3', 'alley'],

  // Compound 2: 桂花里 alleys
  ['r_guihua_gate', 'a_gui_mid', 'alley'],
  ['a_gui_mid', 'b_gui_1', 'alley'],
  ['a_gui_mid', 'b_gui_2', 'alley'],
  ['a_gui_mid', 'b_gui_3', 'alley'],

  // Compound 3: 星海湾 alleys
  ['r_star_gate', 'a_star_mid', 'alley'],
  ['a_star_mid', 'b_star_1', 'alley'],
  ['a_star_mid', 'b_star_2', 'alley'],
  ['a_star_mid', 'b_star_3', 'alley'],

  // Compound 4: 梧桐阁 alleys
  ['hub', 'a_wu_mid', 'alley'],
  ['a_wu_mid', 'b_wu_1', 'alley'],
  ['a_wu_mid', 'b_wu_2', 'alley'],
  ['a_wu_mid', 'b_wu_3', 'alley'],

  // Compound 5: 锦绣城 alleys
  ['r_jinxiu_gate', 'a_jin_mid', 'alley'],
  ['a_jin_mid', 'b_jin_1', 'alley'],
  ['a_jin_mid', 'b_jin_2', 'alley'],
  ['a_jin_mid', 'b_jin_3', 'alley']
];

export const SHOPS = [
  {
    id: 'shop_tea',
    nodeId: 'shop_tea',
    name: '波波奶茶',
    category: '饮品',
    icon: '🧋',
    color: '#ff6b8b',
    awning: ['#ff6b8b', '#fff5f7'],
    x: 260,
    y: 66,
    w: 118,
    h: 54,
    baseFeeBonus: 0
  },
  {
    id: 'shop_burger',
    nodeId: 'shop_burger',
    name: '阿强汉堡',
    category: '快餐',
    icon: '🍔',
    color: '#ff9f1c',
    awning: ['#ff9f1c', '#fff7e6'],
    x: 600,
    y: 66,
    w: 118,
    h: 54,
    baseFeeBonus: 1
  },
  {
    id: 'shop_ramen',
    nodeId: 'shop_ramen',
    name: '一碗拉面',
    category: '面馆',
    icon: '🍜',
    color: '#ef476f',
    awning: ['#ef476f', '#fff0f3'],
    x: 990,
    y: 66,
    w: 114,
    h: 54,
    baseFeeBonus: 1.5
  },
  {
    id: 'shop_bbq',
    nodeId: 'shop_bbq',
    name: '深夜烧烤',
    category: '烧烤',
    icon: '🍢',
    color: '#f3722c',
    awning: ['#f3722c', '#fff2eb'],
    x: 218,
    y: 742,
    w: 114,
    h: 54,
    baseFeeBonus: 2
  },
  {
    id: 'shop_fruit',
    nodeId: 'shop_fruit',
    name: '鲜果切铺',
    category: '生鲜',
    icon: '🍉',
    color: '#2ec4b6',
    awning: ['#2ec4b6', '#e9fbf9'],
    x: 600,
    y: 742,
    w: 118,
    h: 54,
    baseFeeBonus: 0.5
  },
  {
    id: 'shop_chicken',
    nodeId: 'shop_chicken',
    name: '脆皮炸鸡',
    category: '炸物',
    icon: '🍗',
    color: '#e6a800',
    awning: ['#f5b700', '#fffbeb'],
    x: 935,
    y: 742,
    w: 118,
    h: 54,
    baseFeeBonus: 1
  }
];

export const COMPOUNDS = [
  {
    id: 'c_sunshine',
    name: '阳光苑',
    rect: { x: 174, y: 168, w: 238, h: 214 },
    groundColor: '#e9e5d1',
    roofColor: '#e07a5f',
    roofTrim: '#c55f44',
    gateSide: 'bottom',
    gateX: 292,
    gateY: 382,
    buildings: [
      { id: 'b_sun_1', nodeId: 'b_sun_1', label: '1栋', fullName: '阳光苑 1栋', x: 228, y: 280, w: 68, h: 44 },
      { id: 'b_sun_2', nodeId: 'b_sun_2', label: '2栋', fullName: '阳光苑 2栋', x: 356, y: 280, w: 68, h: 44 },
      { id: 'b_sun_3', nodeId: 'b_sun_3', label: '3栋', fullName: '阳光苑 3栋', x: 292, y: 204, w: 76, h: 44 }
    ]
  },
  {
    id: 'c_osmanthus',
    name: '桂花里',
    rect: { x: 788, y: 168, w: 238, h: 214 },
    groundColor: '#e4ead8',
    roofColor: '#6b9080',
    roofTrim: '#4f7363',
    gateSide: 'top',
    gateX: 908,
    gateY: 168,
    buildings: [
      { id: 'b_gui_1', nodeId: 'b_gui_1', label: '1栋', fullName: '桂花里 1栋', x: 842, y: 206, w: 70, h: 44 },
      { id: 'b_gui_2', nodeId: 'b_gui_2', label: '2栋', fullName: '桂花里 2栋', x: 972, y: 206, w: 70, h: 44 },
      { id: 'b_gui_3', nodeId: 'b_gui_3', label: '3栋', fullName: '桂花里 3栋', x: 908, y: 350, w: 74, h: 44 }
    ]
  },
  {
    id: 'c_starbay',
    name: '星海湾',
    rect: { x: 174, y: 448, w: 238, h: 194 },
    groundColor: '#e2ebf0',
    roofColor: '#4ea8de',
    roofTrim: '#3488bd',
    gateSide: 'bottom',
    gateX: 292,
    gateY: 642,
    buildings: [
      { id: 'b_star_1', nodeId: 'b_star_1', label: '1栋', fullName: '星海湾 1栋', x: 228, y: 542, w: 68, h: 44 },
      { id: 'b_star_2', nodeId: 'b_star_2', label: '2栋', fullName: '星海湾 2栋', x: 356, y: 542, w: 68, h: 44 },
      { id: 'b_star_3', nodeId: 'b_star_3', label: '3栋', fullName: '星海湾 3栋', x: 292, y: 476, w: 76, h: 42 }
    ]
  },
  {
    id: 'c_wutong',
    name: '梧桐阁',
    rect: { x: 478, y: 448, w: 244, h: 194 },
    groundColor: '#efe7d6',
    roofColor: '#d99b26',
    roofTrim: '#b57b14',
    gateSide: 'top',
    gateX: 600,
    gateY: 448,
    buildings: [
      { id: 'b_wu_1', nodeId: 'b_wu_1', label: '1栋', fullName: '梧桐阁 1栋', x: 534, y: 478, w: 70, h: 42 },
      { id: 'b_wu_2', nodeId: 'b_wu_2', label: '2栋', fullName: '梧桐阁 2栋', x: 666, y: 478, w: 70, h: 42 },
      { id: 'b_wu_3', nodeId: 'b_wu_3', label: '3栋', fullName: '梧桐阁 3栋', x: 600, y: 608, w: 78, h: 44 }
    ]
  },
  {
    id: 'c_jinxiu',
    name: '锦绣城',
    rect: { x: 788, y: 448, w: 238, h: 194 },
    groundColor: '#f1e4de',
    roofColor: '#d66853',
    roofTrim: '#b34b37',
    gateSide: 'top',
    gateX: 908,
    gateY: 448,
    buildings: [
      { id: 'b_jin_1', nodeId: 'b_jin_1', label: '1栋', fullName: '锦绣城 1栋', x: 844, y: 478, w: 70, h: 42 },
      { id: 'b_jin_2', nodeId: 'b_jin_2', label: '2栋', fullName: '锦绣城 2栋', x: 972, y: 478, w: 70, h: 42 },
      { id: 'b_jin_3', nodeId: 'b_jin_3', label: '3栋', fullName: '锦绣城 3栋', x: 908, y: 608, w: 78, h: 44 }
    ]
  }
];

export const PARK = {
  rect: { x: 478, y: 168, w: 244, h: 214 },
  pond: { x: 600, y: 252, rx: 56, ry: 36 },
  hubPavilion: { x: 600, y: 360, w: 112, h: 32 }
};

export const DECOR_TREES = [
  { x: 56, y: 74, r: 22 }, { x: 86, y: 206, r: 19 }, { x: 58, y: 318, r: 24 },
  { x: 78, y: 495, r: 20 }, { x: 62, y: 612, r: 23 }, { x: 76, y: 746, r: 19 },
  { x: 1138, y: 82, r: 22 }, { x: 1128, y: 224, r: 20 }, { x: 1146, y: 348, r: 24 },
  { x: 1128, y: 492, r: 21 }, { x: 1144, y: 618, r: 23 }, { x: 1134, y: 742, r: 20 },
  { x: 425, y: 68, r: 18 }, { x: 775, y: 68, r: 19 },
  { x: 425, y: 744, r: 19 }, { x: 775, y: 744, r: 18 },
  { x: 512, y: 204, r: 18 }, { x: 688, y: 206, r: 19 },
  { x: 508, y: 322, r: 17 }, { x: 694, y: 320, r: 18 },
  { x: 542, y: 340, r: 12 }, { x: 658, y: 342, r: 13 },
  { x: 205, y: 360, r: 13 }, { x: 378, y: 360, r: 13 },
  { x: 824, y: 348, r: 13 }, { x: 992, y: 348, r: 13 },
  { x: 516, y: 604, r: 13 }, { x: 684, y: 604, r: 13 },
  { x: 826, y: 604, r: 13 }, { x: 992, y: 604, r: 13 }
];

const NODES_MAP = new Map(NODES_LIST.map((n) => [n.id, n]));
const SHOPS_MAP = new Map(SHOPS.map((s) => [s.id, s]));
const BUILDINGS_LIST = COMPOUNDS.flatMap((c) =>
  c.buildings.map((b) => ({
    ...b,
    compoundId: c.id,
    compoundName: c.name,
    roofColor: c.roofColor
  }))
);
const BUILDINGS_MAP = new Map(BUILDINGS_LIST.map((b) => [b.id, b]));

export function euclidean(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function buildAdjacency() {
  const adj = new Map();
  for (const node of NODES_LIST) {
    adj.set(node.id, []);
  }
  for (const [u, v, roadType] of EDGES_LIST) {
    const nu = NODES_MAP.get(u);
    const nv = NODES_MAP.get(v);
    if (!nu || !nv) {
      throw new Error(`Invalid edge referencing missing node: ${u} -> ${v}`);
    }
    const distance = euclidean(nu, nv);
    const speed = BASE_RIDER_SPEED * ROAD_SPEED_MULT[roadType];
    const time = distance / speed;
    adj.get(u).push({ to: v, distance, time, roadType });
    adj.get(v).push({ to: u, distance, time, roadType });
  }
  return adj;
}

const ADJACENCY = buildAdjacency();

function runDijkstra(startId) {
  const dist = new Map();
  const prev = new Map();
  const prevEdge = new Map();
  const visited = new Set();

  for (const node of NODES_LIST) {
    dist.set(node.id, Infinity);
  }
  dist.set(startId, 0);

  while (visited.size < NODES_LIST.length) {
    let bestId = null;
    let bestCost = Infinity;
    for (const [id, cost] of dist.entries()) {
      if (!visited.has(id) && cost < bestCost) {
        bestCost = cost;
        bestId = id;
      }
    }
    if (bestId === null || bestCost === Infinity) break;
    visited.add(bestId);

    for (const edge of ADJACENCY.get(bestId)) {
      if (visited.has(edge.to)) continue;
      const alt = bestCost + edge.time;
      if (alt < dist.get(edge.to)) {
        dist.set(edge.to, alt);
        prev.set(edge.to, bestId);
        prevEdge.set(edge.to, edge);
      }
    }
  }

  return { dist, prev, prevEdge };
}

export function precomputeAllPairs() {
  const table = new Map();
  for (const startNode of NODES_LIST) {
    const { dist, prev, prevEdge } = runDijkstra(startNode.id);
    const inner = new Map();
    for (const endNode of NODES_LIST) {
      const time = dist.get(endNode.id);
      if (time === Infinity) {
        inner.set(endNode.id, null);
        continue;
      }
      const nodeIds = [];
      let totalDistance = 0;
      const roadTypes = [];
      let cur = endNode.id;
      while (cur !== undefined) {
        nodeIds.push(cur);
        const e = prevEdge.get(cur);
        if (e) {
          totalDistance += e.distance;
          roadTypes.push(e.roadType);
        }
        cur = prev.get(cur);
      }
      nodeIds.reverse();
      roadTypes.reverse();
      inner.set(endNode.id, {
        time,
        distance: totalDistance,
        nodeIds,
        roadTypes
      });
    }
    table.set(startNode.id, inner);
  }
  return table;
}

export const ALL_PAIRS = precomputeAllPairs();

export function getShortestPathBetweenNodes(fromNodeId, toNodeId) {
  const row = ALL_PAIRS.get(fromNodeId);
  if (!row) return null;
  return row.get(toNodeId) || null;
}

/**
 * Computes exact continuous travel path from a rider's current state
 * (either parked at a node or smoothly mid-edge between edgeFrom and edgeTo)
 * to any target node, without teleporting.
 */
export function computePathFromRider(riderState, targetNodeId, speedMult = 1) {
  const safeMult = Math.max(0.1, speedMult);
  const targetNode = NODES_MAP.get(targetNodeId);
  if (!targetNode) return null;

  if (riderState.edgeFrom && riderState.edgeTo && riderState.edgeFrom !== riderState.edgeTo) {
    const uNode = NODES_MAP.get(riderState.edgeFrom);
    const vNode = NODES_MAP.get(riderState.edgeTo);
    if (uNode && vNode) {
      const roadType = riderState.edgeRoadType || 'main';
      const edgeBaseSpeed = BASE_RIDER_SPEED * ROAD_SPEED_MULT[roadType];
      const pos = { x: riderState.x, y: riderState.y };

      const distToU = euclidean(pos, uNode);
      const distToV = euclidean(pos, vNode);
      const timeToU = distToU / edgeBaseSpeed;
      const timeToV = distToV / edgeBaseSpeed;

      const pathU = getShortestPathBetweenNodes(riderState.edgeFrom, targetNodeId);
      const pathV = getShortestPathBetweenNodes(riderState.edgeTo, targetNodeId);

      const totalViaU = pathU ? timeToU + pathU.time : Infinity;
      const totalViaV = pathV ? timeToV + pathV.time : Infinity;

      const useU = totalViaU <= totalViaV;
      const chosenPath = useU ? pathU : pathV;
      const firstDist = useU ? distToU : distToV;
      const firstTime = useU ? timeToU : timeToV;
      if (!chosenPath) return null;

      const waypoints = [{ x: pos.x, y: pos.y, nodeId: null, roadType }];
      for (let i = 0; i < chosenPath.nodeIds.length; i++) {
        const nid = chosenPath.nodeIds[i];
        const node = NODES_MAP.get(nid);
        const segRoadType = i === 0 ? roadType : chosenPath.roadTypes[i - 1];
        if (i === 0 && firstDist < 0.5) {
          waypoints[0].nodeId = nid;
        } else {
          waypoints.push({ x: node.x, y: node.y, nodeId: nid, roadType: segRoadType });
        }
      }

      return {
        travelTime: (firstTime + chosenPath.time) / safeMult,
        baseTime: firstTime + chosenPath.time,
        distance: firstDist + chosenPath.distance,
        waypoints
      };
    }
  }

  const startNodeId = riderState.currentNodeId || 'hub';
  const path = getShortestPathBetweenNodes(startNodeId, targetNodeId);
  if (!path) return null;

  const waypoints = path.nodeIds.map((nid, idx) => {
    const node = NODES_MAP.get(nid);
    return {
      x: node.x,
      y: node.y,
      nodeId: nid,
      roadType: idx === 0 ? 'main' : path.roadTypes[idx - 1]
    };
  });

  return {
    travelTime: path.time / safeMult,
    baseTime: path.time,
    distance: path.distance,
    waypoints
  };
}

export const CITY = {
  width: WORLD_WIDTH,
  height: WORLD_HEIGHT,
  hubNodeId: 'hub',
  nodes: NODES_LIST,
  nodesMap: NODES_MAP,
  edges: EDGES_LIST,
  adjacency: ADJACENCY,
  shops: SHOPS,
  shopsMap: SHOPS_MAP,
  compounds: COMPOUNDS,
  buildings: BUILDINGS_LIST,
  buildingsMap: BUILDINGS_MAP,
  park: PARK,
  trees: DECOR_TREES
};
