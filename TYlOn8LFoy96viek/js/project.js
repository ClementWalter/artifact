// Courtyard houses, roof terraces and planting in local survey coordinates.
const house = new THREE.Group();
scene.add(house);

// Limewash coats on the half stone, half clay walls; texture placement is in finishes.js.
const plasterMap = canvasTexture(limewashCanvas());
const limewash = (color) => worldMapped(new THREE.MeshLambertMaterial({color, map: plasterMap, side: THREE.DoubleSide}), 1);
const walls = {main: limewash(0xffffff), guest: limewash(0xfdf9f2)};
// Facades carry vertex shading and never the roof paving.
const shadedWalls = Object.fromEntries(Object.entries(walls).map(([group,m]) => {
  const shaded = worldMapped(m.clone(), 0); shaded.vertexColors = true; return [group,shaded];
}));
// Footings in the pointed masonry of the houses around; side UVs are metres.
const foundationMaterial = new THREE.MeshLambertMaterial({map: masonryTex});
const litGlass = new THREE.MeshLambertMaterial({emissive:0xffbd76,emissiveIntensity:0});
function updateWindowLight(elevation) {
  litGlass.emissiveIntensity = .9*(1-THREE.MathUtils.smoothstep(elevation,-.10,.055));
}
const detailMaterial = new THREE.MeshLambertMaterial();
const detailCube = new THREE.BoxGeometry(1, 1, 1);
const detailPose = new THREE.Object3D();
// Convert photo (sRGB) hex to linear hex for InstancedMesh vertex/instance colors.
const srgbHex = hex => new THREE.Color(hex).convertSRGBToLinear().getHex();
// vernacular palette: limewashed stone, warm grey-beige cut-stone quoins & surrounds, sky-blue shutters.
const finish = {lime: srgbHex(0xfbf9f4), sill: srgbHex(0xd2c9bc), stone: srgbHex(0xb0a394),
  quoin: srgbHex(0xa39383), surround: srgbHex(0xb5a697),
  wood: 0x6e5440, reed: 0xbca37a,
  blue: srgbHex(0x78b0d8), sage: 0x3d775c, glass: 0x2b434c, shadow: 0x2c4b62, brass: 0xb09a62};

// One instance batch per block keeps small carpentry pickable with the room it belongs to.
function detailBatch(info, material = detailMaterial) {
  const transforms = [], colors = [];
  return {
    box(x, y, z, width, depth, height, angle, color) {
      detailPose.position.copy(V(x, y, z));
      detailPose.rotation.set(0, angle, 0);
      detailPose.scale.set(width, height, depth);
      detailPose.updateMatrix();
      transforms.push(detailPose.matrix.clone()); colors.push(color);
    },
    add() {
      if (!transforms.length) return;
      const mesh = new THREE.InstancedMesh(detailCube, material, transforms.length);
      transforms.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, new THREE.Color(colors[i])); });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData = info; house.add(mesh);
    }
  };
}
function distanceToSegment(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}
function nearFootprint(x, y, poly, margin) {
  return inPoly([x, y], poly) || poly.some((a, i) => distanceToSegment(x, y, a, poly[(i + 1) % poly.length]) < margin);
}
function facadeEdges(poly) {
  const clockwise = THREE.ShapeUtils.isClockWise(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  return poly.map(([x, y], i) => {
    const [ex, ey] = poly[(i + 1) % poly.length], len = Math.hypot(ex - x, ey - y);
    const dx = (ex - x) / (len || 1), dy = (ey - y) / (len || 1);
    const nx = clockwise ? -dy : dy, ny = clockwise ? dx : -dx;
    return {len, nx, ny, dx, dy, angle: Math.atan2(dy, dx), at: (t, d = 0) => [x + dx*t + nx*d, y + dy*t + ny*d]};
  });
}
const surveyedPartyLines = facadeEdges(site.plot).filter(f => f.ny > .7 || f.nx < -.7);
// Limits shared with a neighbour: north and west, and Δ-Ε along Maison 5. An opening looks at none of them within 2.50 m.
const PARTY_SETBACK = 2.5;
const neighbourLimits = facadeEdges(site.plot).filter((f, i) => surveyedPartyLines.some(s => s.at(0).join() === f.at(0).join()) || site.vertexNames[i] === 'Δ');
function facesNeighbourLimit(edge, t) {
  const [x, y] = edge.at(t), [u, v] = [edge.nx * PARTY_SETBACK, edge.ny * PARTY_SETBACK];
  return neighbourLimits.some(f => {
    const [a, b] = f.at(0), k = u * f.dy - v * f.dx;
    if (Math.abs(k) < 1e-6) return false;
    const along = ((a - x) * f.dy - (b - y) * f.dx) / k, across = ((a - x) * v - (b - y) * u) / k;
    return along >= 0 && along <= 1 && across >= 0 && across <= f.len;
  });
}
function sharesFacade(edge, a, b) {
  const [x,y] = edge.at(0), dx = b[0]-a[0], dy = b[1]-a[1], length = Math.hypot(dx,dy);
  if (length < .15 || Math.abs(dx*edge.nx + dy*edge.ny) > .14*length) return false;
  const offsets = [a,b].map(p => (p[0]-x)*edge.nx+(p[1]-y)*edge.ny);
  if (Math.min(...offsets) > .32 || Math.max(...offsets) < -.32) return false;
  const along = [a,b].map(p => (p[0]-x)*edge.dx+(p[1]-y)*edge.dy);
  return Math.min(edge.len,Math.max(...along))-Math.max(0,Math.min(...along)) > .15;
}
// Walls are 0.50 m (stone outside, clay inside); frames sit 0.30 m behind the plaster face.
const REVEAL = .30;
// Highest garden outside a ground-floor door: one step down into the room.
const GARDEN_STEP = .30;
// Windows and doors of a facade, then the passages cut by the house circulation (links.js).
function facadeOpenings(b, edge, blocks, neighbours, stair) {
  const openings = facadeWindows(b, edge, blocks, neighbours, stair);
  if (typeof linkOpenings !== 'function') return openings;
  return openings.concat(linkOpenings(b, edge, blocks)).sort((p, q) => p.t - q.t);
}
// A window that opens at floor level onto a terrace becomes a French door; onto the garden,
// the first such window of a facade without a door.
function facadeWindows(b, edge, blocks, neighbours, stair) {
  if (b.apertures) return planApertures(b, edge);
  const count = Math.floor(edge.len / 2.45), openings = [];
  // A return at a shared corner may have windows, a facade on the party line stays blind.
  const blind = surveyedPartyLines.some(line => sharesFacade(edge,line.at(0),line.at(line.len))) ||
    neighbours.some(poly => poly.some((a,i) => sharesFacade(edge,a,poly[(i+1)%poly.length])));
  if (!count || blind) return openings;
  for (let i = 0; i < count; i++) {
    const t = edge.len * (i + .5) / count;
    const door = !b.level && i === 0 && (b.group === 'guest' || /entrée|séjour|salon|cuisine/i.test(b.use));
    const width = door ? .94 : .79, sill = door ? .06 : .91, top = door ? 2.18 : 2.25;
    const blocked = facesNeighbourLimit(edge, t) || [-1, -.5, 0, .5, 1].some(k => {
      const [x,y] = edge.at(t + k * (width/2 + .38), .1);
      // No opening where the ground outside rises above its sill (buried, retaining wall);
      // a garden door may sit one step (0.30 m) below the ground outside.
      const [gx,gy] = edge.at(t + k * width/2, .35);
      return walkGround(gx,gy) > b.z0 + Math.max(sill - .05, door ? GARDEN_STEP : 0) || neighbours.some(p => nearFootprint(x,y,p,.36)) ||
        blocks.some(o => o !== b && o.z0 < b.z0 + top && o.z0 + o.h > b.z0 + sill &&
          nearFootprint(x,y,o.poly,.18)) ||
        (stair && (([c, a]) => Math.abs(c) < .7 && a >= Math.min(0, stair.run) - .2 && a <= Math.max(0, stair.run) + .2)(stairLocal(stair, x, y)));
    });
    if (blocked) continue;
    const access = !door && typeof openingAccess === 'function' ? openingAccess(b, edge, t, blocks) : null;
    const french = access === 'terrace' || (access === 'ground' && !openings.some(o => o.door || o.french));
    openings.push(french ? {t, width: 1.1, sill: .04, top: 2.25, door: false, french: true, access} : {t, width, sill, top, door});
  }
  return openings;
}

// Cut-stone surround (μάντωμα) framing an exterior window or door around the plaster reveal.
function addStoneSurround(batch, x, y, ux, uy, nx, ny, angle, w, z0, z1, hasSill) {
  const bw = .11, h = z1 - z0, mid = (z0 + z1) / 2, d = .016, depth = .052;
  const put = (t, dd, z, ww, dp, hh, col = finish.surround) =>
    batch.box(x + ux * t + nx * dd, y + uy * t + ny * dd, z, ww, dp, hh, angle, col);
  // Left & right stone jambs running from sill/threshold up to lintel top.
  for (const s of [-1, 1]) put(s * (w / 2 + bw / 2), d, mid + bw / 2, bw, depth, h + bw);
  // Top stone lintel bridging both jambs.
  put(0, d, z1 + bw / 2, w + 2 * bw, depth, bw);
  if (hasSill) put(0, .035, z0 - .032, w + 2 * bw + .06, .24, .065);
}

// Alternating long/short cut-stone corner quoins (αγκωνάρια) on exposed convex outer corners.
function addQuoins(b, variant, batch, stair = null) {
  const edges = facadeEdges(b.poly), roof = b.z0 + b.h;
  const guard = isTerrace(b, variant) ? 1.0 : .46;
  const others = variant.blocks.filter(o => o !== b);
  const buried = (q, x, y, z) =>
    others.some(o => o.z0 <= z + .22 && o.z0 + o.h > z + .04 && inPoly([x + q.nx * .16, y + q.ny * .16], o.poly)) ||
    (typeof walkGround === 'function' && walkGround(x + q.nx * .12, y + q.ny * .12) > z + .22);
  const hitsAperture = (q, t0, t1, z) => {
    if (!b.apertures) return false;
    return planApertures(b, q).some(a =>
      a.t - a.width / 2 - .14 < t1 && a.t + a.width / 2 + .14 > t0 &&
      b.z0 + a.sill - .08 < z + .30 && b.z0 + a.top + .14 > z);
  };
  edges.forEach((e, i) => {
    const f = edges[(i + 1) % edges.length];
    if (e.len < 1.0 || f.len < 1.0 || e.dx * f.nx + e.dy * f.ny < .5) return;
    const eRuns = parapetRuns(e, b, variant, stair && b.id === stair.id ? stair : null);
    const fRuns = parapetRuns(f, b, variant, stair && b.id === stair.id ? stair : null);
    const ePara = eRuns.some(([, t1]) => t1 > e.len - .15);
    const fPara = fRuns.some(([t0]) => t0 < .15);
    const zTop = roof + (ePara || fPara ? guard - .04 : 0);
    for (let z = b.z0, k = 0; z < zTop - .08; z += .34, k++) {
      const h = Math.min(.30, zTop - z);
      if (h < .12) break;
      const inPara = z >= roof - .05;
      // Only genuinely exposed outer corners get quoins: skip shared seams where either face meets another block.
      const [ex, ey] = e.at(e.len - .18, .014), [fx, fy] = f.at(.18, .014);
      if (buried(e, ex, ey, z) || buried(f, fx, fy, z)) continue;
      for (const [q, isE, hasPara] of [[e, true, ePara], [f, false, fPara]]) {
        if (inPara && !hasPara) continue;
        const l = (k % 2) === (isE ? 0 : 1) ? .62 : .32;
        const t0 = isE ? q.len - l : 0, t1 = isE ? q.len : l;
        const tMid = isE ? q.len - l / 2 + .018 : l / 2 - .018;
        const [mx, my] = q.at(tMid, .014);
        if (buried(q, mx, my, z) || hitsAperture(q, t0, t1, z)) continue;
        batch.box(mx, my, z + h / 2, l + .036, .056, h, q.angle, finish.quoin);
      }
    }
  });
}

// Recessed reveals run from the plaster face to the timber frame.
function buildFacade(b, edge, apertures, details, glazing, surface) {
  const point = (t, z, d = 0) => V(...edge.at(t,d), b.z0 + z);
  const strip = (left,right,low,high) => {
    if (right-left < .001 || high-low < .001) return;
    const cols = Math.ceil((right-left)/.70), rows = [low,...[.50,2.7].filter(z => low < z && z < high),high];
    for (let i=0; i<cols; i++) for (let j=1; j<rows.length; j++) {
      const a = left+(right-left)*i/cols, c = left+(right-left)*(i+1)/cols;
      surface(point(a,rows[j-1]),point(c,rows[j-1]),point(c,rows[j]),point(a,rows[j]));
    }
  };
  const box = (t,d,z,w,depth,h,color) => details.box(...edge.at(t,d), b.z0+z, w,depth,h,edge.angle,color);
  const paint = b.group === 'guest' ? finish.sage : finish.blue;
  let start = 0;
  apertures.forEach(({t,width,sill,top,door,doorway}) => {
    const l = t-width/2, r = t+width/2, h = top-sill, mid = (sill+top)/2;
    strip(start,l,0,b.h); strip(l,r,0,sill); strip(l,r,top,b.h); start = r;
    for (const side of [l,r]) surface(point(side,sill),point(side,top),point(side,top,-REVEAL),point(side,sill,-REVEAL));
    // A doorway between rooms has plastered reveals only, no joinery and no sill.
    for (const z of doorway ? [top] : [sill,top]) surface(point(l,z),point(r,z),point(r,z,-REVEAL),point(l,z,-REVEAL));
    if (doorway) return;
    const [ox, oy] = edge.at(t);
    addStoneSurround(details, ox, oy, edge.dx, edge.dy, edge.nx, edge.ny, edge.angle, width, b.z0 + sill, b.z0 + top, !door);
    box(t,-REVEAL,mid,width,.06,h,paint);
    if (door) {
      const recessed = b.group === 'guest' ? 0x4c6359 : srgbHex(0x5282aa);
      for (const dz of [-.47,.38]) box(t,.042-REVEAL,mid+dz,width-.19,.035,.67,recessed);
      box(t+width*.3,.08-REVEAL,sill+.98,.06,.055,.085,finish.brass);
    } else {
      glazing.box(...edge.at(t,.042-REVEAL),b.z0+mid,width-.1,.038,h-.12,edge.angle,finish.glass);
      box(t,.075-REVEAL,mid,.052,.045,h-.1,paint); box(t,.075-REVEAL,mid+.12,width-.10,.045,.045,paint);
      for (const sign of [-1,1]) {
        const pos = t + sign * (width*.74+.12);
        box(pos,.045,mid,width*.47,.075,h,paint);
        for (const seam of [-1,1]) box(pos+seam*.062,.086,mid,.012,.008,h-.035,finish.shadow);
        for (const dz of [-.36,.36]) box(pos,.09,mid+dz,width*.42,.038,.068,paint);
      }
    }
    if (door) box(t,.015,sill-.022,width+.22,.27,.065,finish.surround);
  });
  strip(start,edge.len,0,b.h);
}
// Exterior stair of each variant (variants.json `stair`, from tools/architect_program.py): top tread on
// the roof edge at (x, y), flight of length |run| along y (or along x when axis is 'x'), foot on the
// garden at height foot.
const roofStairs = Object.fromEntries(DATA.variants.filter(v => v.stair).map(v => [v.key, v.stair]));
// Stair frame: [across, along] of a point, along measured from the top tread towards the foot.
function stairLocal(s, x, y) { return s.axis === 'x' ? [y - s.y, x - s.x] : [x - s.x, y - s.y]; }
function stairPoint(s, across, along) { return s.axis === 'x' ? [s.x + along, s.y + across] : [s.x + across, s.y + along]; }
const stairFoot = s => s.foot ?? site.lowZ;
// Horizontal offsets from each stair axis are shared with pedestrian clearance.
const stairSection = {left:-.52, innerRight:.39, outerRight:.54, maxRise:.18};
// A roof that a room opens onto, or with a pergola or stair, is a terrace: 1.00 m guard.
function isTerrace(block, variant) {
  const z = block.z0 + block.h;
  const shade = [].concat(variant.pergolas || shadeTerraces[variant.key] || []);
  const stair = roofStairs[variant.key];
  const touches = o => o.poly.some(p => nearFootprint(p[0],p[1],block.poly,.1));
  const walked = o => shade.some(s => s.id === o.id) || (stair && stair.id === o.id);
  // A roof is walked on when it has a pergola or the stair, opens onto a room at its level,
  // or sits flush with such a roof (one deck across several blocks).
  return walked(block) ||
    variant.blocks.some(o => o !== block && Math.abs(o.z0 - z) < .15 && touches(o)) ||
    variant.blocks.some(o => o !== block && walked(o) && Math.abs(o.z0 + o.h - z) < .15 && touches(o));
}
// Stretches [t0, t1] of a roof edge that carry a parapet: open to the void, except at the stair.
function parapetRuns(edge, block, variant, stair) {
  const z = block.z0 + block.h, divisions = Math.ceil(edge.len/.1), runs = [];
  let start = null;
  for (let i = 0; i <= divisions; i++) {
    const [x,y] = edge.at((i+.5)*edge.len/divisions,-.1);
    const [ox,oy] = edge.at((i+.5)*edge.len/divisions,.12);
    const exposed = i < divisions && !(variant.plan && variant.plan.gaps.some(g => inRect(x, y, g.rect))) && !(stair && (([c,a]) => Math.abs(c) < .57 && Math.abs(a) < .2)(stairLocal(stair,x,y))) &&
      !variant.blocks.some(o => o !== block && o.z0 <= z+.08 && o.z0+o.h > z-.08 &&
        (inPoly([x,y],o.poly) || inPoly([ox,oy],o.poly)));
    if (exposed && start === null) start = i;
    if (!exposed && start !== null) { runs.push([start*edge.len/divisions, i*edge.len/divisions]); start = null; }
  }
  return runs;
}
function roofParapet(edge, block, variant, stair, batch) {
  const z = block.z0 + block.h, turn = (edge.angle / Math.PI % 1 + 1) % 1;
  // Runs overlap at the corners: a few millimetres by direction keep their tops from coinciding.
  const guard = (isTerrace(block, variant) ? 1.0 : .46) - .004 * turn;
  for (const [t0,t1] of parapetRuns(edge, block, variant, stair)) {
    // A narrow ledge in front of a facade gets a coping, not a guard.
    const [mx,my] = edge.at((t0+t1)/2), h = variant.plan && variant.plan.ledges.some(l => inRect(mx,my,l.rect)) ? .1 : guard;
    batch.box(...edge.at((t0+t1)/2,-.15),z+h/2,t1-t0+.015,.30,h,edge.angle,finish.lime);
  }
}
function terraceStair(stair, roof, batch, info) {
  const {left,innerRight,outerRight,maxRise} = stairSection, alongX = stair.axis === 'x';
  // Profiles are drawn in survey units along the flight: y for a north-south stair, x for an east-west one.
  const top = alongX ? stair.x : stair.y, cross = alongX ? stair.y : stair.x;
  const foot = stairFoot(stair), count = Math.ceil((roof-foot)/maxRise);
  const bottom = top+stair.run, base = foot-.65, tread = Math.abs(stair.run)/count;
  const body = [[bottom,base]];
  // Extruding the whole flight keeps the limewashed flank continuous across the risers.
  function masonry(profile, left, width) {
    const geometry = new THREE.ExtrudeGeometry(shape(profile),{depth:width,bevelEnabled:false});
    if (alongX) geometry.translate(0,0,-(cross+left+width)); else { geometry.rotateY(Math.PI/2); geometry.translate(cross+left,0,0); }
    const m = new THREE.Mesh(geometry,walls.main);
    m.castShadow = m.receiveShadow = true; m.userData = info; house.add(m);
  }
  for (let i=0; i<count; i++) {
    const a0 = bottom-stair.run*i/count, a1 = bottom-stair.run*(i+1)/count;
    const z = foot+(roof-foot)*(i+1)/count, mid = cross+(left+innerRight)/2;
    body.push([a0,z-.045],[a1,z-.045]);
    if (alongX) batch.box((a0+a1)/2,mid,z-.0225,tread,innerRight-left,.045,0,finish.sill);
    else batch.box(mid,(a0+a1)/2,z-.0225,innerRight-left,tread,.045,0,finish.sill);
  }
  body.push([top,base]);
  masonry(body,left,innerRight-left);
  masonry([[bottom,base],[bottom,foot+.58],[top,roof+.58],[top,base]],innerRight,outerRight-innerRight);
}
const shadeTerraces = {
  A:{id:'G1',x:15.75,y:3.26,w:2.55,d:2.48}, B:{id:'N1',x:8.55,y:11,w:3.38,d:1.55},
  C:{id:'G1',x:5.72,y:11.45,w:2.04,d:2.25}
};
function pergola(s, roof, batch) {
  const h = 2.12;
  for (const dx of [-1,1]) for (const dy of [-1,1])
    batch.box(s.x+dx*(s.w/2-.07),s.y+dy*(s.d/2-.08),roof+h/2,.095,.095,h,0,finish.wood);
  for (const dy of [-1,1]) batch.box(s.x,s.y+dy*(s.d/2-.08),roof+h,s.w+.16,.12,.15,0,finish.wood);
  for (let dx = -.5; dx <= .5; dx += .25) batch.box(s.x+dx*s.w,s.y,roof+h+.10,.075,s.d+.2,.09,0,finish.wood);
  const reeds = Math.ceil(s.d/.094);
  for (let i=0; i<reeds; i++)
    batch.box(s.x,s.y+(i+.5)*s.d/reeds-s.d/2,roof+h+.162,s.w+.18,.055,.037,0,i%3 ? finish.reed : 0xa88e68);
}
// Shared branch rings and two-tone leaf sprays keep the olive crowns open against the sky.
function makeOlive() {
  const bark = [], foliage = [], shades = [];
  let seed = 41;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const ring = ([x,y,z], r) => Array.from({length:8}, (_,i) => {
    const a = i * Math.PI / 4;
    return V(x+r*Math.cos(a), y+r*Math.sin(a), z);
  });
  function limb(nodes) {
    const rings = nodes.map(([x,y,z,r]) => ring([x,y,z],r));
    for (let j = 1; j < rings.length; j++) for (let i=0; i<8; i++) {
      const prev = rings[j-1], next = rings[j], k = (i+1)%8;
      bark.push(prev[i],prev[k],next[i],prev[k],next[k],next[i]);
    }
  }
  limb([[0,0,-.12,.28],[-.12,.04,.48,.21],[.02,.08,.92,.17],[-.05,.02,1.18,.13]]);
  const palette = [0x77815a,0x899260,0x69794f,0x99a17a,0x798c68].map(c => new THREE.Color(c).convertSRGBToLinear());
  for (let i=0; i<6; i++) {
    const a = i*2.4, dx = Math.cos(a), dy = Math.sin(a);
    const z = 1.65 + random()*.53;
    limb([[-.06,.04,.69+i*.055,.13],[dx*.38,dy*.4,1.16,.105],[dx*.7,dy*.61,z-.22,.075],[dx*.92,dy*.83,z,.044]]);
    for (let j=0; j<4; j++) {
      const b = a + (j-1.5)*.81, span = .32 + random()*.4;
      const x = .89*dx+Math.cos(b)*span, y = .8*dy+Math.sin(b)*span, top = z+.23+random()*.46;
      limb([[dx*.68,dy*.6,z-.22,.064],[dx*.9,dy*.8,z,.04],[x,y,top,.013]]);
      for (let k=0; k<95; k++) {
        const az = random()*Math.PI*2, u = random()*2-1, r = Math.cbrt(random());
        const spread = .59*r*Math.sqrt(1-u*u), lx = x+spread*Math.cos(az), ly = y+spread*Math.sin(az);
        const lz = top + u*r*.35, angle = random()*Math.PI*2, w = .045+random()*.055;
        const vx = Math.cos(angle)*w*1.7, vy = Math.sin(angle)*w*1.7;
        const tip = V(lx+vx,ly+vy,lz+.045), base = V(lx-vx,ly-vy,lz-.035);
        const left = V(lx-vy*.30,ly+vx*.30,lz), right = V(lx+vy*.30,ly-vx*.30,lz-.012);
        foliage.push(base,left,tip,base,tip,right);
        const tint = palette[Math.floor(random()*palette.length)];
        for (let n=0; n<6; n++) shades.push(tint.r,tint.g,tint.b);
      }
    }
  }
  const template = new THREE.Group();
  for (const [pts,material] of [[bark,new THREE.MeshLambertMaterial({color:new THREE.Color(0x756958).convertSRGBToLinear()})],[foliage,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide})]]) {
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    if (pts === foliage) g.setAttribute('color',new THREE.Float32BufferAttribute(shades,3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g,material); m.castShadow = m.receiveShadow = true; template.add(m);
  }
  return template;
}
const oliveTemplate = makeOlive();
function plantOlives(v) {
  const planted = [], stair = roofStairs[v.key];
  for (const [x,y] of [[3.3,6.45],[8.6,4.5],[9.1,12],[15.5,1.5],[10.9,5.8],[8.9,2.4]]) {
    if (planted.length === 2) break;
    if (!inPoly([x,y],site.plot) || v.blocks.some(b => nearFootprint(x,y,b.poly,1.55)) ||
        Math.hypot(x-site.well[0],y-site.well[1]) < 2.1 || (stair && distanceToSegment(x,y,[stair.x,stair.y],stairPoint(stair,0,stair.run)) < 1.6) ||
        planted.some(p => Math.hypot(x-p[0],y-p[1]) < 3.4)) continue;
    const olive = oliveTemplate.clone();
    olive.rotation.y = x*y;
    olive.scale.setScalar(.85 + .15*Math.abs(Math.sin(x*y)));
    olive.position.copy(V(x,y,inPoly([x,y],site.highZone) ? site.highZ : site.lowZ));
    trees.add(olive); planted.push([x,y]);
  }
}
function plasterShade(p, edge, block, others) {
  const x = p.x + edge.nx*.42, y = -p.z + edge.ny*.42;
  let shade = block.level ? 0 : .08*Math.max(0,1-(p.y-block.z0)/.5);
  for (const o of others) {
    if (p.y < o.z0-.2 || p.y > o.z0+o.h+.48) continue;
    const d = inPoly([x,y],o.poly) ? 0 :
      Math.min(...o.poly.map((a,i) => distanceToSegment(x,y,a,o.poly[(i+1)%o.poly.length])));
    const up = Math.max(0,p.y-o.z0-o.h);
    shade = Math.max(shade,.09*Math.max(0,1-d/.40)*Math.max(0,1-up/.48));
  }
  return 1-shade;
}
function drawVariant(v) {
  for (const m of house.children) {
    if (m.isInstancedMesh) m.dispose(); else m.geometry.dispose();
  }
  house.clear(); trees.clear();
  const neighbours = [...site.neighbours.map(s => s.poly), ...Array.from(shapes.values()).filter(s => s.type === 'house').map(s => s.pts)];
  if (v.plan) drawPlan(v);
  else for (const b of v.blocks) {
    const info = {kind:'block', variant:v.key, id:b.id, use:b.use, level:b.level};
    const material = walls[b.group] || walls.main, roof = b.z0+b.h;
    const body = prism(b.poly,b.z0,roof,material);
    // Lids are bottom then top; a lid cut by a stair or a passage is drawn on its own with its holes.
    const caps = body.geometry.groups[0], half = caps.count/2;
    const holes = typeof floorHoles === 'function' ? floorHoles(b,v.blocks) : [];
    const roofCut = typeof roofHoles === 'function' ? roofHoles(b,v.blocks) : [];
    const lid = (cuts, z) => {
      const s = shape(b.poly);
      cuts.forEach(h => s.holes.push(new THREE.Path(h.map(([x,y]) => new THREE.Vector2(x,y)))));
      const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI/2); g.translate(0,z,0);
      const m = new THREE.Mesh(g,material); m.receiveShadow = true; m.userData = info; house.add(m);
    };
    if (holes.length) lid(holes,b.z0);
    if (roofCut.length) lid(roofCut,roof);
    if (holes.length && roofCut.length) body.geometry.setDrawRange(caps.start,0);
    else if (holes.length) body.geometry.setDrawRange(caps.start+half,half);
    else if (roofCut.length) body.geometry.setDrawRange(caps.start,half);
    else body.geometry.setDrawRange(caps.start,caps.count);
    body.userData = info; house.add(body);
    if (b.level === 0) {
      const base = prism(b.poly,site.lowZ-1.0,b.z0,foundationMaterial); wallUV(base.geometry);
      const sides = base.geometry.groups[1]; base.geometry.setDrawRange(sides.start,sides.count);
      base.userData = info; house.add(base);
    }
    const batch = detailBatch(info);
    const glazing = /séjour|chambre|suite|cuisine|salon/i.test(b.use) ? detailBatch(info,litGlass) : batch;
    const points = [], uvs = [], colors = [], others = v.blocks.filter(o => o !== b);
    function surface(edge,a,q,c,d) {
      const width = a.distanceTo(q), height = q.distanceTo(c);
      for (const p of [a,q,c,a,c,d]) {
        const tint = plasterShade(p,edge,b,others);
        points.push(p.x,p.y,p.z); colors.push(tint,tint,tint*.99);
      }
      uvs.push(0,0,width,0,width,height,0,0,width,height,0,height);
    }
    // The sketches carry their own pergolas and may have no roof stair.
    const stair = roofStairs[v.key] || null, shade = v.pergolas || shadeTerraces[v.key];
    for (const edge of facadeEdges(b.poly)) {
      buildFacade(b,edge,facadeOpenings(b,edge,v.blocks,neighbours,stair),batch,glazing,(...pts) => surface(edge,...pts));
      roofParapet(edge,b,v,stair && b.id === stair.id ? stair : null,batch);
    }
    addQuoins(b,v,batch,stair);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2)); g.computeVertexNormals();
    const facade = new THREE.Mesh(g,shadedWalls[b.group] || shadedWalls.main); facade.castShadow = facade.receiveShadow = true;
    facade.userData = info; house.add(facade);
    if (stair && b.id === stair.id) terraceStair(stair,roof,batch,info);
    for (const s of [].concat(shade)) if (b.id === s.id) pergola(s,roof,batch);
    batch.add();
    if (glazing !== batch) glazing.add();
  }
  plantOlives(v);
  if (typeof updateGarden === 'function') updateGarden(v);
  if (typeof updateFurniture === 'function') updateFurniture(v);
  if (typeof updateNightProps === 'function') updateNightProps(v);
  if (typeof furnishInteriors === 'function') furnishInteriors(v);
  if (typeof resetWalkModels === 'function') resetWalkModels();
}
