/**
 * Procedural Cartoon Top-Down City Generator, Road Graph, and Shortest-Path Engine.
 * Every round generates a fresh city layout with 6 shops, 6 residential compounds
 * (strictly 3 walled single-gate compounds + 3 open 4-way compounds), 18 buildings,
 * and precomputed all-pairs shortest travel times.
 *
 * Pure ES module shared by the browser runtime and Node.js unit tests.
 */

export const WORLD_WIDTH = 1200;
export const WORLD_HEIGHT = 800;

// Tuned so cross-city trip (~1100 units) takes ~10-12s, nearby hop takes ~3-5s
export const BASE_RIDER_SPEED = 112;
export const PX_PER_KM = 1000;

export const ROAD_SPEED_MULT = {
  main: 1.0,
  alley: 0.65
};

const CITY_THEMES = [
  { name: '晴朗草坪', grassStops: ['#a8d879', '#9cd06e', '#91c665'] },
  { name: '暖阳初夏', grassStops: ['#b3dc81', '#a0cf6e', '#8ec262'] },
  { name: '清新公园', grassStops: ['#9ed685', '#8fca78', '#83be6f'] }
];

const SHOP_TEMPLATES = [
  {
    id: 'shop_tea',
    name: '波波奶茶',
    category: '饮品',
    icon: '🧋',
    color: '#ff6b8b',
    awning: ['#ff6b8b', '#fff5f7'],
    baseFeeBonus: 0
  },
  {
    id: 'shop_burger',
    name: '阿强汉堡',
    category: '快餐',
    icon: '🍔',
    color: '#ff9f1c',
    awning: ['#ff9f1c', '#fff7e6'],
    baseFeeBonus: 1
  },
  {
    id: 'shop_ramen',
    name: '一碗拉面',
    category: '面馆',
    icon: '🍜',
    color: '#ef476f',
    awning: ['#ef476f', '#fff0f3'],
    baseFeeBonus: 1.5
  },
  {
    id: 'shop_bbq',
    name: '深夜烧烤',
    category: '烧烤',
    icon: '🍢',
    color: '#f3722c',
    awning: ['#f3722c', '#fff2eb'],
    baseFeeBonus: 2
  },
  {
    id: 'shop_fruit',
    name: '鲜果切铺',
    category: '生鲜',
    icon: '🍉',
    color: '#2ec4b6',
    awning: ['#2ec4b6', '#e9fbf9'],
    baseFeeBonus: 0.5
  },
  {
    id: 'shop_chicken',
    name: '脆皮炸鸡',
    category: '炸物',
    icon: '🍗',
    color: '#e6a800',
    awning: ['#f5b700', '#fffbeb'],
    baseFeeBonus: 1
  },
  {
    id: 'shop_panfried',
    name: '老街生煎',
    category: '点心',
    icon: '🥟',
    color: '#e07a5f',
    awning: ['#e07a5f', '#fff4f0'],
    baseFeeBonus: 1
  },
  {
    id: 'shop_lobster',
    name: '香辣小龙虾',
    category: '夜宵',
    icon: '🦞',
    color: '#d90429',
    awning: ['#ef233c', '#fff0f2'],
    baseFeeBonus: 2
  }
];

const COMPOUND_TEMPLATES = [
  { slug: 'sun', name: '阳光苑', groundColor: '#e9e5d1', roofColor: '#e07a5f', roofTrim: '#c55f44' },
  { slug: 'gui', name: '桂花里', groundColor: '#e4ead8', roofColor: '#6b9080', roofTrim: '#4f7363' },
  { slug: 'star', name: '星海湾', groundColor: '#e2ebf0', roofColor: '#4ea8de', roofTrim: '#3488bd' },
  { slug: 'wu', name: '梧桐阁', groundColor: '#efe7d6', roofColor: '#d99b26', roofTrim: '#b57b14' },
  { slug: 'jin', name: '锦绣城', groundColor: '#f1e4de', roofColor: '#d66853', roofTrim: '#b34b37' },
  { slug: 'cui', name: '翠竹轩', groundColor: '#e3eee0', roofColor: '#52b788', roofTrim: '#3b8c66' },
  { slug: 'yun', name: '云溪府', groundColor: '#e6e8f2', roofColor: '#5e60ce', roofTrim: '#4446a3' },
  { slug: 'hai', name: '海棠居', groundColor: '#f4e6eb', roofColor: '#c95d84', roofTrim: '#9e4364' },
  { slug: 'qing', name: '青枫里', groundColor: '#e8ecd8', roofColor: '#8d99ae', roofTrim: '#647085' },
  { slug: 'lang', name: '朗月湾', groundColor: '#e4eef0', roofColor: '#2a9d8f', roofTrim: '#1f776c' }
];

function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function createRng(seed) {
  let state = seed >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));
  const shuffle = (arr) => {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return { rand, randInt, shuffle };
}

export function euclidean(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function buildAdjacency(nodesMap, edges) {
  const adj = new Map();
  for (const nodeId of nodesMap.keys()) {
    adj.set(nodeId, []);
  }
  for (const [u, v, roadType] of edges) {
    const nu = nodesMap.get(u);
    const nv = nodesMap.get(v);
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

function runDijkstra(nodes, adjacency, startId) {
  const dist = new Map();
  const prev = new Map();
  const prevEdge = new Map();
  const visited = new Set();

  for (const node of nodes) {
    dist.set(node.id, Infinity);
  }
  dist.set(startId, 0);

  while (visited.size < nodes.length) {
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

    for (const edge of adjacency.get(bestId)) {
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

export function precomputeAllPairs(nodes, adjacency) {
  const table = new Map();
  for (const startNode of nodes) {
    const { dist, prev, prevEdge } = runDijkstra(nodes, adjacency, startNode.id);
    const inner = new Map();
    for (const endNode of nodes) {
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

export function createCity(seed) {
  const normalizedSeed = normalizeSeed(seed);
  const { rand, randInt, shuffle } = createRng(normalizedSeed);
  const theme = CITY_THEMES[randInt(0, CITY_THEMES.length - 1)];

  // 1. Randomized main road grid (kept safely within mobile cropX=70, cropY=16)
  const xs = [
    138 + randInt(-6, 8),
    445 + randInt(-28, 28),
    755 + randInt(-28, 28),
    1062 + randInt(-8, 6)
  ];
  const ys = [
    135 + randInt(-6, 6),
    408 + randInt(-22, 22),
    675 + randInt(-6, 6)
  ];

  const nodes = [];
  const nodesMap = new Map();
  const edges = [];

  const addNode = (node) => {
    if (nodesMap.has(node.id)) return nodesMap.get(node.id);
    nodes.push(node);
    nodesMap.set(node.id, node);
    return node;
  };

  const intIds = [
    ['r_nw', 'r_ncw', 'r_nce', 'r_ne'],
    ['r_mw', 'r_mcw', 'r_mce', 'r_me'],
    ['r_sw', 'r_scw', 'r_sce', 'r_se']
  ];
  const intersections = [];
  const crosswalkIntersections = ['r_ncw', 'r_nce', 'r_mcw', 'r_mce', 'r_scw', 'r_sce'];

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const id = intIds[r][c];
      addNode({ id, x: xs[c], y: ys[r], kind: 'road' });
      intersections.push(id);
    }
  }

  // Register 17 straight main-road segments so gates, hub, and shops merge cleanly
  const segments = new Map();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const key = `h_${r}_${c}`;
      segments.set(key, {
        axis: 'x',
        fixed: ys[r],
        min: xs[c],
        max: xs[c + 1],
        entries: [
          { nodeId: intIds[r][c], coord: xs[c], isEndpoint: true },
          { nodeId: intIds[r][c + 1], coord: xs[c + 1], isEndpoint: true }
        ]
      });
    }
  }
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 2; r++) {
      const key = `v_${c}_${r}`;
      segments.set(key, {
        axis: 'y',
        fixed: xs[c],
        min: ys[r],
        max: ys[r + 1],
        entries: [
          { nodeId: intIds[r][c], coord: ys[r], isEndpoint: true },
          { nodeId: intIds[r + 1][c], coord: ys[r + 1], isEndpoint: true }
        ]
      });
    }
  }

  const attachRoadNode = (segKey, rawCoord, preferredId, kind = 'road') => {
    const seg = segments.get(segKey);
    const coord = Math.round(Math.max(seg.min, Math.min(seg.max, rawCoord)));
    for (const entry of seg.entries) {
      if (Math.abs(entry.coord - coord) <= 6) {
        return entry.nodeId;
      }
    }
    const x = seg.axis === 'x' ? coord : seg.fixed;
    const y = seg.axis === 'x' ? seg.fixed : coord;
    let finalId = preferredId;
    let suffix = 2;
    while (nodesMap.has(finalId)) {
      finalId = `${preferredId}_${suffix++}`;
    }
    addNode({ id: finalId, x, y, kind });
    seg.entries.push({ nodeId: finalId, coord, isEndpoint: false });
    return finalId;
  };

  // 2. Attach central hub on Mid Ave middle segment
  const hubX = Math.round((xs[1] + xs[2]) / 2);
  const hubNodeId = attachRoadNode('h_1_1', hubX, 'hub', 'hub');

  // 3. Assign strictly 3 walled + 3 open compounds across the 2x3 city blocks
  const row0Flags = shuffle([true, true, false]);
  const row1Flags = shuffle([true, false, false]);
  const walledGrid = rand() < 0.5 ? [row0Flags, row1Flags] : [row1Flags, row0Flags];

  const chosenCompoundTpls = shuffle(COMPOUND_TEMPLATES).slice(0, 6);
  const compounds = [];
  const buildingsList = [];
  const openCompoundIndices = [];

  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const idx = row * 3 + col;
      const tpl = chosenCompoundTpls[idx];
      const walled = walledGrid[row][col];
      if (!walled) openCompoundIndices.push(idx);

      const colLeft = xs[col];
      const colRight = xs[col + 1];
      const rowTop = ys[row];
      const rowBottom = ys[row + 1];

      const rect = {
        x: colLeft + 34,
        y: rowTop + 33,
        w: colRight - colLeft - 68,
        h: rowBottom - rowTop - 66
      };
      const cx = Math.round(rect.x + rect.w / 2);
      const cy = Math.round(rect.y + rect.h / 2);
      const compoundId = `c_${tpl.slug}`;
      const midNodeId = `a_${tpl.slug}_mid`;

      if (walled) {
        const bw = 56;
        const bh = 36;
        const gateSide = ['top', 'bottom', 'left', 'right'][randInt(0, 3)];
        let gateNodeId;
        let gateX;
        let gateY;
        let midPos;
        let bSpecs;
        let badgePos;

        if (gateSide === 'bottom') {
          gateNodeId = attachRoadNode(`h_${row + 1}_${col}`, cx, `g_${tpl.slug}_b`);
          gateX = nodesMap.get(gateNodeId).x;
          gateY = rect.y + rect.h;
          const midY = Math.round(cy + rect.h * 0.24);
          midPos = { x: gateX, y: midY };
          bSpecs = [
            { bx: Math.round(cx - rect.w * 0.30), by: Math.round(cy + rect.h * 0.02), nx: Math.round(cx - rect.w * 0.30), ny: midY },
            { bx: Math.round(cx + rect.w * 0.30), by: Math.round(cy + rect.h * 0.02), nx: Math.round(cx + rect.w * 0.30), ny: midY },
            { bx: gateX, by: Math.round(cy - rect.h * 0.28), nx: gateX, ny: Math.round(cy - rect.h * 0.06) }
          ];
          badgePos = { x: rect.x + 8, y: rect.y + rect.h - 24 };
        } else if (gateSide === 'top') {
          gateNodeId = attachRoadNode(`h_${row}_${col}`, cx, `g_${tpl.slug}_t`);
          gateX = nodesMap.get(gateNodeId).x;
          gateY = rect.y;
          const midY = Math.round(cy - rect.h * 0.24);
          midPos = { x: gateX, y: midY };
          bSpecs = [
            { bx: Math.round(cx - rect.w * 0.30), by: Math.round(cy - rect.h * 0.02), nx: Math.round(cx - rect.w * 0.30), ny: midY },
            { bx: Math.round(cx + rect.w * 0.30), by: Math.round(cy - rect.h * 0.02), nx: Math.round(cx + rect.w * 0.30), ny: midY },
            { bx: gateX, by: Math.round(cy + rect.h * 0.28), nx: gateX, ny: Math.round(cy + rect.h * 0.06) }
          ];
          badgePos = { x: rect.x + 8, y: rect.y + 6 };
        } else if (gateSide === 'left') {
          gateNodeId = attachRoadNode(`v_${col}_${row}`, cy, `g_${tpl.slug}_l`);
          gateX = rect.x;
          gateY = nodesMap.get(gateNodeId).y;
          const midX = Math.round(cx - rect.w * 0.20);
          midPos = { x: midX, y: gateY };
          const b12x = Math.round(cx - rect.w * 0.12);
          bSpecs = [
            { bx: b12x, by: Math.round(cy - rect.h * 0.29), nx: midX, ny: Math.round(cy - rect.h * 0.29) },
            { bx: b12x, by: Math.round(cy + rect.h * 0.29), nx: midX, ny: Math.round(cy + rect.h * 0.29) },
            { bx: Math.round(cx + rect.w * 0.28), by: gateY, nx: Math.round(cx + rect.w * 0.09), ny: gateY }
          ];
          badgePos = { x: rect.x + rect.w - 78, y: rect.y + rect.h - 24 };
        } else {
          gateNodeId = attachRoadNode(`v_${col + 1}_${row}`, cy, `g_${tpl.slug}_r`);
          gateX = rect.x + rect.w;
          gateY = nodesMap.get(gateNodeId).y;
          const midX = Math.round(cx + rect.w * 0.20);
          midPos = { x: midX, y: gateY };
          const b12x = Math.round(cx + rect.w * 0.12);
          bSpecs = [
            { bx: b12x, by: Math.round(cy - rect.h * 0.29), nx: midX, ny: Math.round(cy - rect.h * 0.29) },
            { bx: b12x, by: Math.round(cy + rect.h * 0.29), nx: midX, ny: Math.round(cy + rect.h * 0.29) },
            { bx: Math.round(cx - rect.w * 0.28), by: gateY, nx: Math.round(cx - rect.w * 0.09), ny: gateY }
          ];
          badgePos = { x: rect.x + 8, y: rect.y + rect.h - 24 };
        }

        addNode({ id: midNodeId, x: midPos.x, y: midPos.y, kind: 'road' });
        edges.push([gateNodeId, midNodeId, 'alley']);

        const cBuildings = bSpecs.map((spec, bIdx) => {
          const bNum = bIdx + 1;
          const bId = `b_${tpl.slug}_${bNum}`;
          addNode({ id: bId, x: spec.nx, y: spec.ny, kind: 'building' });
          edges.push([midNodeId, bId, 'alley']);
          const bObj = {
            id: bId,
            nodeId: bId,
            label: `${bNum}栋`,
            fullName: `${tpl.name} ${bNum}栋`,
            x: spec.bx,
            y: spec.by,
            w: bw,
            h: bh,
            compoundId,
            compoundName: tpl.name,
            roofColor: tpl.roofColor
          };
          buildingsList.push(bObj);
          return bObj;
        });

        compounds.push({
          id: compoundId,
          slug: tpl.slug,
          name: tpl.name,
          row,
          col,
          rect,
          groundColor: tpl.groundColor,
          roofColor: tpl.roofColor,
          roofTrim: tpl.roofTrim,
          walled: true,
          gateSide,
          gateX,
          gateY,
          gateNodeIds: [gateNodeId],
          midNodeId,
          gardenCorner: null,
          gardenCenter: null,
          hasPond: false,
          badgePos,
          openPassages: [],
          openAlleyEdges: [],
          buildings: cBuildings
        });
      } else {
        // Open unwalled compound: 4-way cross-through passages on all 4 sides
        const bw = 54;
        const bh = 34;
        const topGate = attachRoadNode(`h_${row}_${col}`, cx, `g_${tpl.slug}_t`);
        const bottomGate = attachRoadNode(`h_${row + 1}_${col}`, cx, `g_${tpl.slug}_b`);
        const leftGate = attachRoadNode(`v_${col}_${row}`, cy, `g_${tpl.slug}_l`);
        const rightGate = attachRoadNode(`v_${col + 1}_${row}`, cy, `g_${tpl.slug}_r`);

        addNode({ id: midNodeId, x: cx, y: cy, kind: 'road' });

        const qxLeft = Math.round(cx - rect.w * 0.27);
        const qxRight = Math.round(cx + rect.w * 0.27);
        const qyTop = Math.round(cy - rect.h * 0.27);
        const qyBottom = Math.round(cy + rect.h * 0.27);

        const quadSpecs = {
          nw: { bx: qxLeft, by: qyTop, arm: 'left', nx: qxLeft, ny: cy },
          ne: { bx: qxRight, by: qyTop, arm: 'top', nx: cx, ny: qyTop },
          se: { bx: qxRight, by: qyBottom, arm: 'right', nx: qxRight, ny: cy },
          sw: { bx: qxLeft, by: qyBottom, arm: 'bottom', nx: cx, ny: qyBottom }
        };

        const quads = shuffle(['nw', 'ne', 'se', 'sw']);
        const bQuads = quads.slice(0, 3);
        const gardenCorner = quads[3];
        const gSpec = quadSpecs[gardenCorner];
        const isTopGarden = gardenCorner === 'nw' || gardenCorner === 'ne';
        const gardenCenter = {
          x: gSpec.bx,
          y: isTopGarden ? gSpec.by + 8 : gSpec.by - 8
        };
        const badgePos = {
          x: Math.round(Math.max(rect.x + 6, Math.min(rect.x + rect.w - 76, gSpec.bx - 35))),
          y: isTopGarden ? rect.y + 4 : rect.y + rect.h - 23
        };

        const armNode = { top: null, bottom: null, left: null, right: null };
        const cBuildings = bQuads.map((qKey, bIdx) => {
          const bNum = bIdx + 1;
          const bId = `b_${tpl.slug}_${bNum}`;
          const spec = quadSpecs[qKey];
          addNode({ id: bId, x: spec.nx, y: spec.ny, kind: 'building' });
          armNode[spec.arm] = bId;
          const bObj = {
            id: bId,
            nodeId: bId,
            label: `${bNum}栋`,
            fullName: `${tpl.name} ${bNum}栋`,
            x: spec.bx,
            y: spec.by,
            w: bw,
            h: bh,
            compoundId,
            compoundName: tpl.name,
            roofColor: tpl.roofColor
          };
          buildingsList.push(bObj);
          return bObj;
        });

        const openAlleyEdges = [];
        const connectArm = (gateId, viaNodeId) => {
          if (viaNodeId) {
            edges.push([gateId, viaNodeId, 'alley']);
            edges.push([viaNodeId, midNodeId, 'alley']);
            openAlleyEdges.push([gateId, viaNodeId], [viaNodeId, midNodeId]);
          } else {
            edges.push([gateId, midNodeId, 'alley']);
            openAlleyEdges.push([gateId, midNodeId]);
          }
        };
        connectArm(topGate, armNode.top);
        connectArm(bottomGate, armNode.bottom);
        connectArm(leftGate, armNode.left);
        connectArm(rightGate, armNode.right);

        const openPassages = [
          { side: 'top', road: nodesMap.get(topGate), edge: { x: cx, y: rect.y }, mid: { x: cx, y: cy } },
          { side: 'bottom', road: nodesMap.get(bottomGate), edge: { x: cx, y: rect.y + rect.h }, mid: { x: cx, y: cy } },
          { side: 'left', road: nodesMap.get(leftGate), edge: { x: rect.x, y: cy }, mid: { x: cx, y: cy } },
          { side: 'right', road: nodesMap.get(rightGate), edge: { x: rect.x + rect.w, y: cy }, mid: { x: cx, y: cy } }
        ];

        compounds.push({
          id: compoundId,
          slug: tpl.slug,
          name: tpl.name,
          row,
          col,
          rect,
          groundColor: tpl.groundColor,
          roofColor: tpl.roofColor,
          roofTrim: tpl.roofTrim,
          walled: false,
          gateSide: null,
          gateX: null,
          gateY: null,
          gateNodeIds: [topGate, bottomGate, leftGate, rightGate],
          midNodeId,
          gardenCorner,
          gardenCenter,
          hasPond: false,
          badgePos,
          openPassages,
          openAlleyEdges,
          buildings: cBuildings
        });
      }
    }
  }

  // Pick one open compound to feature a shimmering mini-pond
  if (openCompoundIndices.length > 0) {
    const pondIdx = openCompoundIndices[randInt(0, openCompoundIndices.length - 1)];
    compounds[pondIdx].hasPond = true;
  }

  // 4. Place 6 shuffled shops along North (row 0) & South (row 2) avenues avoiding gates
  const chosenShops = shuffle(SHOP_TEMPLATES).slice(0, 6);
  const shops = [];
  const shopSlots = [
    { rowIdx: 0, col: 0 },
    { rowIdx: 0, col: 1 },
    { rowIdx: 0, col: 2 },
    { rowIdx: 2, col: 0 },
    { rowIdx: 2, col: 1 },
    { rowIdx: 2, col: 2 }
  ];

  shopSlots.forEach((slot, idx) => {
    const tpl = chosenShops[idx];
    const segKey = `h_${slot.rowIdx}_${slot.col}`;
    const seg = segments.get(segKey);
    const leftBound = Math.round(Math.max(seg.min + 60, 194));
    const rightBound = Math.round(Math.min(seg.max - 60, 1006));
    const gateCoords = seg.entries.filter((e) => !e.isEndpoint).map((e) => e.coord);

    let shopX;
    if (gateCoords.length === 0) {
      shopX = randInt(leftBound, rightBound);
    } else {
      const gateX = gateCoords[0];
      const candidates = [];
      if (gateX - 48 >= leftBound) {
        candidates.push([leftBound, Math.round(gateX - 48)]);
      }
      if (gateX + 48 <= rightBound) {
        candidates.push([Math.round(gateX + 48), rightBound]);
      }
      if (candidates.length === 0) {
        shopX = gateX - leftBound >= rightBound - gateX ? leftBound : rightBound;
      } else if (candidates.length === 1) {
        shopX = randInt(candidates[0][0], candidates[0][1]);
      } else {
        const range = candidates[randInt(0, 1)];
        shopX = randInt(range[0], range[1]);
      }
    }

    const nodeId = attachRoadNode(segKey, shopX, tpl.id, 'shop');
    const finalX = nodesMap.get(nodeId).x;
    const shopY = slot.rowIdx === 0 ? ys[0] - 64 : ys[2] + 64;
    shops.push({
      ...tpl,
      nodeId,
      x: finalX,
      y: shopY,
      w: 112,
      h: 52
    });
  });

  // 5. Sort each main-road segment and emit contiguous main-road edges
  for (const seg of segments.values()) {
    const unique = [];
    const seen = new Set();
    for (const entry of seg.entries.sort((a, b) => a.coord - b.coord)) {
      if (seen.has(entry.nodeId)) continue;
      seen.add(entry.nodeId);
      unique.push(entry);
    }
    for (let i = 0; i < unique.length - 1; i++) {
      edges.push([unique[i].nodeId, unique[i + 1].nodeId, 'main']);
    }
  }

  // 6. Scatter ~22 decorative trees in the outer greenbelt avoiding shops and roads
  const trees = [];
  const treeCandidates = [];
  // Left & right side greenbelts
  for (let i = 0; i < 7; i++) {
    treeCandidates.push({ x: randInt(44, Math.max(54, xs[0] - 58)), y: randInt(58, WORLD_HEIGHT - 58), r: randInt(17, 23) });
    treeCandidates.push({ x: randInt(Math.min(WORLD_WIDTH - 54, xs[3] + 58), WORLD_WIDTH - 44), y: randInt(58, WORLD_HEIGHT - 58), r: randInt(17, 23) });
  }
  // Top & bottom outer margins
  for (let i = 0; i < 12; i++) {
    treeCandidates.push({ x: randInt(90, WORLD_WIDTH - 90), y: randInt(32, Math.max(40, ys[0] - 72)), r: randInt(14, 19) });
    treeCandidates.push({ x: randInt(90, WORLD_WIDTH - 90), y: randInt(Math.min(WORLD_HEIGHT - 40, ys[2] + 72), WORLD_HEIGHT - 32), r: randInt(14, 19) });
  }
  for (const cand of treeCandidates) {
    if (trees.length >= 22) break;
    const hitsShop = shops.some(
      (s) => Math.abs(cand.x - s.x) < s.w / 2 + cand.r + 14 && Math.abs(cand.y - s.y) < s.h / 2 + cand.r + 10
    );
    const hitsRoad =
      Math.abs(cand.y - ys[0]) < 36 + cand.r ||
      Math.abs(cand.y - ys[1]) < 36 + cand.r ||
      Math.abs(cand.y - ys[2]) < 36 + cand.r ||
      Math.abs(cand.x - xs[0]) < 36 + cand.r ||
      Math.abs(cand.x - xs[3]) < 36 + cand.r;
    const hitsTree = trees.some((t) => euclidean(t, cand) < t.r + cand.r + 18);
    if (!hitsShop && !hitsRoad && !hitsTree) {
      trees.push(cand);
    }
  }

  const shopsMap = new Map(shops.map((s) => [s.nodeId, s]));
  const buildingsMap = new Map(buildingsList.map((b) => [b.id, b]));
  const adjacency = buildAdjacency(nodesMap, edges);
  const allPairs = precomputeAllPairs(nodes, adjacency);

  return {
    seed: normalizedSeed,
    theme,
    grid: { xs, ys },
    intersections,
    crosswalkIntersections,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    hubNodeId,
    nodes,
    nodesMap,
    edges,
    adjacency,
    allPairs,
    shops,
    shopsMap,
    compounds,
    buildings: buildingsList,
    buildingsMap,
    trees
  };
}

export const CITY = {};
export let ALL_PAIRS = null;

export function regenerateCity(seed) {
  const fresh = createCity(seed);
  Object.assign(CITY, fresh);
  ALL_PAIRS = fresh.allPairs;
  return CITY;
}

// Generate an initial fresh random city when module loads
regenerateCity();

export function getShortestPathBetweenNodes(fromNodeId, toNodeId) {
  const table = CITY.allPairs;
  if (!table) return null;
  const row = table.get(fromNodeId);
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
  const targetNode = CITY.nodesMap.get(targetNodeId);
  if (!targetNode) return null;

  if (riderState.edgeFrom && riderState.edgeTo && riderState.edgeFrom !== riderState.edgeTo) {
    const uNode = CITY.nodesMap.get(riderState.edgeFrom);
    const vNode = CITY.nodesMap.get(riderState.edgeTo);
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
        const node = CITY.nodesMap.get(nid);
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

  const startNodeId = riderState.currentNodeId || CITY.hubNodeId;
  const path = getShortestPathBetweenNodes(startNodeId, targetNodeId);
  if (!path) return null;

  const waypoints = path.nodeIds.map((nid, idx) => {
    const node = CITY.nodesMap.get(nid);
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
