// Architectural 2D floor plan preview and export (SVG, high-DPI PNG, A4 print/PDF).
// Renders Ground Floor and 1st Floor + Terraces side by side at a shared metric scale
// for both room-by-room planned variants (`v.plan`) and massing/custom variants.

(function () {
  const SVG_W = 1600, SVG_H = 980;
  const PAD_X = 32, PANEL_Y = 76, PANEL_W = 752, PANEL_H = 720, GAP_X = 32;
  const CARTOUCHE_Y = 816, CARTOUCHE_H = 134;

  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num = (n, d = 1) => Number(n).toLocaleString(currentLang() === 'el' ? 'el-GR' : 'fr-FR', {
    minimumFractionDigits: d, maximumFractionDigits: d,
  });

  // Area-weighted centroid of a simple polygon (falls back to vertex average if degenerate).
  function polyCentroid(pts) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      const cross = x0 * y1 - x1 * y0;
      a += cross; cx += (x0 + x1) * cross; cy += (y0 + y1) * cross;
    }
    if (Math.abs(a) < 1e-6) {
      const sx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const sy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      return [sx, sy];
    }
    return [cx / (3 * a), cy / (3 * a)];
  }

  // Minimum distance from a point to a polygon's edges.
  function pointToPolyDist(p, pts) {
    let md = Infinity;
    for (let k = 0; k < pts.length; k++) {
      md = Math.min(md, pointToSegDist(p, pts[k], pts[(k + 1) % pts.length]));
    }
    return md;
  }

  // Pick a label anchor guaranteed to lie inside non-convex L-shaped polygons.
  function labelPoint(pts) {
    const c = polyCentroid(pts);
    if (typeof inPoly === 'function' && inPoly(c, pts)) return c;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    let best = c, bestDist = -1;
    for (let i = 1; i <= 7; i++) for (let j = 1; j <= 7; j++) {
      const p = [x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * j / 8];
      if (!inPoly(p, pts)) continue;
      const md = pointToPolyDist(p, pts);
      if (md > bestDist) { bestDist = md; best = p; }
    }
    return best;
  }

  // Pole-of-inaccessibility anchor inside a room polygon that avoids stair flights on the same sheet.
  function roomLabelPoint(room, flights) {
    const pts = room.poly;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const flightBoxes = (flights || []).map(f => {
      const poly = [
        flightPoint(f, 0, -f.w / 2), flightPoint(f, f.run, -f.w / 2),
        flightPoint(f, f.run, f.w / 2), flightPoint(f, 0, f.w / 2),
      ];
      let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity;
      for (const [x, y] of poly) { fx0 = Math.min(fx0, x); fy0 = Math.min(fy0, y); fx1 = Math.max(fx1, x); fy1 = Math.max(fy1, y); }
      return {poly, x0: fx0 - 0.35, y0: fy0 - 0.35, x1: fx1 + 0.35, y1: fy1 + 0.35};
    });
    const scorePoint = p => {
      let score = pointToPolyDist(p, pts);
      for (const fb of flightBoxes) {
        if (p[0] < fb.x0 || p[0] > fb.x1 || p[1] < fb.y0 || p[1] > fb.y1) continue;
        if (inPoly(p, fb.poly)) {
          score = Math.min(score, 0.05) - 1.0;
        } else {
          const fd = pointToPolyDist(p, fb.poly);
          if (fd < 0.35) score = Math.min(score, fd * 0.55);
        }
      }
      return score;
    };
    let best = labelPoint(pts);
    let bestScore = inPoly(best, pts) ? scorePoint(best) : -Infinity;
    const c = polyCentroid(pts);
    if (inPoly(c, pts)) {
      const cs = scorePoint(c) + 0.005;
      if (cs > bestScore) { bestScore = cs; best = c; }
    }
    const N = 13;
    for (let i = 1; i <= N; i++) {
      for (let j = 1; j <= N; j++) {
        const p = [x0 + (x1 - x0) * i / (N + 1), y0 + (y1 - y0) * j / (N + 1)];
        if (!inPoly(p, pts)) continue;
        const s = scorePoint(p);
        if (s > bestScore) { bestScore = s; best = p; }
      }
    }
    return best;
  }

  // Ray-cast horizontal and vertical clear span (in SVG pixels) around an anchor inside a polygon.
  function polyClearSpan(pt, poly, S) {
    const [px, py] = pt;
    let leftD = Infinity, rightD = Infinity, downD = Infinity, upD = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
      if ((ay <= py && by > py) || (by <= py && ay > py)) {
        const ix = ax + (py - ay) * (bx - ax) / (by - ay);
        if (ix <= px) leftD = Math.min(leftD, px - ix);
        if (ix >= px) rightD = Math.min(rightD, ix - px);
      }
      if ((ax <= px && bx > px) || (bx <= px && ax > px)) {
        const iy = ay + (px - ax) * (by - ay) / (bx - ax);
        if (iy <= py) downD = Math.min(downD, py - iy);
        if (iy >= py) upD = Math.min(upD, iy - py);
      }
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const clearW = (isFinite(leftD) && isFinite(rightD) ? 2 * Math.min(leftD, rightD) : (x1 - x0)) * S;
    const clearH = (isFinite(downD) && isFinite(upD) ? 2 * Math.min(downD, upD) : (y1 - y0)) * S;
    return {clearW, clearH};
  }

  // Clean architectural room name compacting for narrow/tiny rooms (preserves Salon + kitchenette).
  function compactRoomName(name, clearW, area) {
    if (/salon/i.test(name) && /kitchenette/i.test(name)) return name;
    if (clearW >= 52 && area >= 4.0) return name;
    if (clearW < 46 && /^Salle d['’]eau\b/i.test(name)) return 'SDE';
    if (/^Salle de bains?\s+de\s+la\s+suite$/i.test(name)) return 'SDB suite';
    if (/^Salle de bains?\b/i.test(name)) return name.replace(/^Salle de bains?\b/i, 'SDB');
    if (/^Salle d['’]eau\b/i.test(name)) return 'Salle d\'eau';
    if (/^WC\s+et\s+douche\b/i.test(name)) return 'WC / douche';
    if (/^Couloir\s+central$/i.test(name)) return 'Couloir';
    if (clearW < 44 && /^Dégagement\b/i.test(name)) return 'Dégag.';
    if (/^WC\s+και\s+ντους\b/i.test(name)) return 'WC / ντους';
    if (/^Μπάνιο\s+σουίτας$/i.test(name)) return 'Μπάνιο';
    if (/^Κεντρικός\s+διάδρομος$/i.test(name)) return 'Διάδρομος';
    return name;
  }

  // Greedy word-wrap into 1..maxLines lines within maxChars per line.
  function wrapRoomLines(text, maxChars, maxLines = 3) {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length <= 1 || text.length <= maxChars) return [text];
    const lines = [];
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const w = words[i];
      if (lines.length < maxLines - 1 && cur.length + 1 + w.length > maxChars) {
        lines.push(cur);
        cur = w;
      } else {
        cur += ' ' + w;
      }
    }
    lines.push(cur);
    return lines;
  }

  // Ray-casting point-in-polygon check in SVG pixel coordinates.
  function inPolyPx(pt, poly) {
    const [x, y] = pt;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  // Estimate pixel dimensions of a room label block.
  function measureRoomLabel(lines, subText, fs, subFs) {
    const maxLineChars = Math.max(1, ...lines.map(l => l.length));
    const nameW = maxLineChars * fs * 0.58;
    const subW = subText ? subText.length * subFs * 0.62 : 0;
    const w = Math.max(nameW, subW);
    const h = lines.length * (fs + 1.4) + (subText ? subFs + 1.8 : 0);
    return {w, h};
  }

  // Resolve all pairwise label overlaps on a sheet deterministically while staying inside room polygons.
  function resolveRoomLabelCollisions(labels) {
    const PAD = 3;
    for (let iter = 0; iter < 32; iter++) {
      let hadOverlap = false;
      for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) {
          const a = labels[i], b = labels[j];
          const ox = (a.w / 2 + b.w / 2 + PAD) - Math.abs(b.x - a.x);
          const oy = (a.h / 2 + b.h / 2 + PAD) - Math.abs(b.y - a.y);
          if (ox <= 0 || oy <= 0) continue;
          hadOverlap = true;
          const dx = b.x - a.x, dy = b.y - a.y;
          let px = 0, py = 0;
          if (ox < oy) {
            px = (dx >= 0 ? 1 : -1) * (ox / 2 + 0.6);
          } else {
            py = (dy >= 0 ? 1 : -1) * (oy / 2 + 0.6);
          }
          const tryMove = (lbl, mx, my) => {
            for (const f of [1, 0.5, 0.25]) {
              const nx = lbl.x + mx * f, ny = lbl.y + my * f;
              if (inPolyPx([nx, ny], lbl.polyPx)) { lbl.x = nx; lbl.y = ny; return f; }
            }
            return 0;
          };
          const fa = tryMove(a, -px, -py);
          const fb = tryMove(b, px, py);
          if (fa < 1 && fb === 1) tryMove(b, px * (1 - fa), py * (1 - fa));
          if (fb < 1 && fa === 1) tryMove(a, -px * (1 - fb), -py * (1 - fb));
          const ox2 = (a.w / 2 + b.w / 2 + PAD) - Math.abs(b.x - a.x);
          const oy2 = (a.h / 2 + b.h / 2 + PAD) - Math.abs(b.y - a.y);
          if (ox2 > 0 && oy2 > 0) {
            for (const lbl of [a, b]) {
              if (lbl.fs > 5.5) {
                lbl.fs = Math.max(5.5, +(lbl.fs - 0.5).toFixed(2));
                lbl.subFs = Math.max(5.2, +(lbl.subFs - 0.4).toFixed(2));
                const m = measureRoomLabel(lbl.lines, lbl.subText, lbl.fs, lbl.subFs);
                lbl.w = m.w; lbl.h = m.h;
              }
            }
          }
        }
      }
      if (!hadOverlap) break;
    }
  }

  function polyArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      a += x0 * y1 - x1 * y0;
    }
    return Math.abs(a) / 2;
  }

  function polySignedArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      a += x0 * y1 - x1 * y0;
    }
    return a / 2;
  }

  function pointToSegDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }

  // Extract only true exterior boundary segments across touching/overlapping blocks
  // so adjacent blocks merge seamlessly into one clean building mass with no internal seams.
  // Every polygon is normalized CCW so outer contours run CCW and interior holes run CW.
  function exteriorSegments(blocks) {
    const polys = blocks.map(b => polySignedArea(b.poly) >= 0 ? b.poly : [...b.poly].reverse());
    const segs = [];
    for (let bi = 0; bi < polys.length; bi++) {
      const poly = polys[bi];
      const others = polys.filter((_, oi) => oi !== bi);
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
        if (len2 < 1e-6) continue;
        const len = Math.sqrt(len2);
        const nx = dy / len, ny = -dx / len;
        // Split edge wherever another block's vertex touches it or edge crosses it.
        const ts = [0, 1];
        const addT = v => { if (v > 1e-3 && v < 1 - 1e-3) ts.push(v); };
        for (const op of others) {
          for (let j = 0; j < op.length; j++) {
            const c = op[j], d = op[(j + 1) % op.length];
            const tc = ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / len2;
            if (tc > 1e-3 && tc < 1 - 1e-3) {
              const px = a[0] + tc * dx, py = a[1] + tc * dy;
              if (Math.hypot(c[0] - px, c[1] - py) <= 0.06) addT(tc);
            }
            const ex = d[0] - c[0], ey = d[1] - c[1];
            const denom = dx * ey - dy * ex;
            if (Math.abs(denom) > 1e-8) {
              const tv = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / denom;
              const uv = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / denom;
              if (tv > 1e-3 && tv < 1 - 1e-3 && uv >= -1e-3 && uv <= 1 + 1e-3) addT(tv);
            }
          }
        }
        ts.sort((u, v) => u - v);
        const uniq = [ts[0]];
        for (let k = 1; k < ts.length; k++) if (ts[k] - uniq[uniq.length - 1] > 0.01 / len) uniq.push(ts[k]);
        for (let k = 0; k < uniq.length - 1; k++) {
          const t0 = uniq[k], t1 = uniq[k + 1];
          const p0 = [a[0] + dx * t0, a[1] + dy * t0];
          const p1 = [a[0] + dx * t1, a[1] + dy * t1];
          const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
          const probe = [mid[0] + nx * 0.06, mid[1] + ny * 0.06];
          const hidden = others.some(op => inPoly(probe, op) || inPoly(mid, op));
          if (!hidden) segs.push([p0, p1]);
        }
      }
    }
    return segs;
  }

  // Stitch oriented exterior segments into closed continuous rings and drop collinear
  // seam vertices so SVG renders crisp mitered exterior walls with zero jagged corners.
  function stitchContours(segs) {
    const used = new Array(segs.length).fill(false);
    const rings = [];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      const ring = [segs[i][0], segs[i][1]];
      let closed = false;
      for (let guard = 0; guard <= segs.length; guard++) {
        const cur = ring[ring.length - 1];
        if (ring.length > 2 && dist(cur, ring[0]) <= 0.06) {
          ring.pop();
          closed = true;
          break;
        }
        let bestIdx = -1, bestD = 0.08;
        for (let j = 0; j < segs.length; j++) {
          if (used[j]) continue;
          const d = dist(cur, segs[j][0]);
          if (d < bestD) { bestD = d; bestIdx = j; }
        }
        if (bestIdx < 0) break;
        used[bestIdx] = true;
        ring.push(segs[bestIdx][1]);
      }
      if (!closed && ring.length > 2 && dist(ring[ring.length - 1], ring[0]) <= 0.08) ring.pop();
      // Drop collinear intermediate vertices left over from merged touching blocks.
      let pts = ring;
      for (let pass = 0; pass < 3 && pts.length > 3; pass++) {
        const next = [];
        for (let k = 0; k < pts.length; k++) {
          const prev = pts[(k - 1 + pts.length) % pts.length];
          const p = pts[k];
          const nxt = pts[(k + 1) % pts.length];
          if (pointToSegDist(p, prev, nxt) > 0.015) next.push(p);
        }
        if (next.length === pts.length) break;
        pts = next;
      }
      if (pts.length >= 3) rings.push(pts);
    }
    return rings;
  }

  function metricGridLines(P) {
    const grid = [];
    for (let gx = -4; gx <= 24; gx++) {
      const [x0, y0] = P([gx, -4]), [x1, y1] = P([gx, 24]);
      grid.push(`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`);
    }
    for (let gy = -4; gy <= 24; gy++) {
      const [x0, y0] = P([-4, gy]), [x1, y1] = P([24, gy]);
      grid.push(`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`);
    }
    return grid.join('');
  }

  function ringsToPathD(rings, P) {
    return rings.map(ring => {
      const cmds = ring.map((pt, idx) => {
        const [x, y] = P(pt);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      });
      return cmds.join(' ') + ' Z';
    }).join(' ');
  }

  const WALL_T = 0.50; // exterior stone + clay, same as interiors.js
  const PART_T = 0.14; // interior partition

  function distToRings(pt, rings) {
    let d = Infinity;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        d = Math.min(d, pointToSegDist(pt, ring[i], ring[(i + 1) % ring.length]));
      }
    }
    return d;
  }

  // Mitred inset of a CCW ring by `d` metres; null if a corner folds over.
  function insetRing(pts, d) {
    if (!pts || pts.length < 3) return null;
    const ring = polySignedArea(pts) >= 0 ? pts : [...pts].reverse();
    const n = ring.length, edges = [];
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 1e-9) return null;
      edges.push({dx: dx / len, dy: dy / len, nx: -dy / len, ny: dx / len, a});
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      const e0 = edges[(i - 1 + n) % n], e1 = edges[i];
      const p0 = [e0.a[0] + e0.nx * d, e0.a[1] + e0.ny * d];
      const p1 = [e1.a[0] + e1.nx * d, e1.a[1] + e1.ny * d];
      const cross = e0.dx * e1.dy - e0.dy * e1.dx;
      if (Math.abs(cross) < 1e-6) { out.push(p1); continue; }
      const s = ((p1[0] - p0[0]) * e1.dy - (p1[1] - p0[1]) * e1.dx) / cross;
      out.push([p0[0] + e0.dx * s, p0[1] + e0.dy * s]);
    }
    return Math.abs(polySignedArea(out)) >= 0.4 ? out : null;
  }

  function wallPocheD(rings, P, d) {
    const parts = [];
    for (const ring of rings) {
      parts.push(ringsToPathD([ring], P));
      const inner = insetRing(ring, d);
      if (inner) parts.push(ringsToPathD([inner], P));
    }
    return parts.join(' ');
  }

  function drawPartitionEdge(a, b, room, P) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 0.25) return '';
    const ux = dx / len, uy = dy / len;
    let nx = -uy, ny = ux;
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const c = polyCentroid(room);
    if ((c[0] - mid[0]) * nx + (c[1] - mid[1]) * ny > 0) { nx = -nx; ny = -ny; }
    const quad = [
      a, b,
      [b[0] + nx * PART_T, b[1] + ny * PART_T],
      [a[0] + nx * PART_T, a[1] + ny * PART_T],
    ];
    return `<polygon points="${ptsAttr(quad, P)}" fill="#3d3d38" stroke="none"/>`;
  }

  // Group touching or overlapping blocks into connected building masses.
  function blockComponents(blocks) {
    const touch = (pa, pb) => {
      for (const p of pa) if (inPoly(p, pb)) return true;
      for (const p of pb) if (inPoly(p, pa)) return true;
      for (let i = 0; i < pa.length; i++) {
        const a0 = pa[i], a1 = pa[(i + 1) % pa.length], am = [(a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2];
        for (let j = 0; j < pb.length; j++) {
          const b0 = pb[j], b1 = pb[(j + 1) % pb.length];
          if (pointToSegDist(a0, b0, b1) <= 0.08 || pointToSegDist(am, b0, b1) <= 0.08) return true;
        }
      }
      for (let i = 0; i < pb.length; i++) {
        const b0 = pb[i], b1 = pb[(i + 1) % pb.length], bm = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2];
        for (let j = 0; j < pa.length; j++) {
          const a0 = pa[j], a1 = pa[(j + 1) % pa.length];
          if (pointToSegDist(b0, a0, a1) <= 0.08 || pointToSegDist(bm, a0, a1) <= 0.08) return true;
        }
      }
      return false;
    };
    const seen = new Array(blocks.length).fill(false);
    const comps = [];
    for (let i = 0; i < blocks.length; i++) {
      if (seen[i]) continue;
      const q = [i], comp = [];
      seen[i] = true;
      while (q.length) {
        const cur = q.shift();
        comp.push(blocks[cur]);
        for (let j = 0; j < blocks.length; j++) {
          if (!seen[j] && touch(blocks[cur].poly, blocks[j].poly)) { seen[j] = true; q.push(j); }
        }
      }
      comps.push(comp);
    }
    return comps;
  }

  // Exact union area (uses exact polygon sum when blocks touch without overlapping,
  // falling back to fine grid integration if custom blocks overlap).
  function componentArea(comp) {
    if (comp.length === 1) return polyArea(comp[0].poly);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of comp) for (const [x, y] of b.poly) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const step = 0.08;
    let unionCells = 0, overlap = false;
    for (let x = x0 + step / 2; x < x1; x += step) {
      for (let y = y0 + step / 2; y < y1; y += step) {
        let hits = 0;
        for (const b of comp) if (inPoly([x, y], b.poly)) hits++;
        if (hits > 0) unionCells++;
        if (hits > 1) overlap = true;
      }
    }
    if (!overlap) return comp.reduce((s, b) => s + polyArea(b.poly), 0);
    return unionCells * step * step;
  }

  // Interior label anchor furthest from the exterior walls of a building mass
  // (works cleanly for convex, L-shaped and C-shaped single or multi-block masses).
  function componentLabelPoint(comp, extSegs) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of comp) for (const [x, y] of b.poly) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    let best = labelPoint(comp[0].poly), bestDist = -1;
    for (let i = 1; i <= 15; i++) for (let j = 1; j <= 15; j++) {
      const p = [x0 + (x1 - x0) * i / 16, y0 + (y1 - y0) * j / 16];
      if (!comp.some(b => inPoly(p, b.poly))) continue;
      let md = Infinity;
      for (const [a, b] of extSegs) md = Math.min(md, pointToSegDist(p, a, b));
      if (md > bestDist) { bestDist = md; best = p; }
    }
    return best;
  }

  function ptsAttr(pts, P) {
    return pts.map(p => { const [x, y] = P(p); return `${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ');
  }

  // Architectural furniture linework in survey coordinates (matches PLAN_PIECES frames).
  function drawFurniturePiece(q, P, S) {
    const a = q.angle * Math.PI / 180, ax = Math.cos(a), ay = Math.sin(a), nx = -ay, ny = ax;
    const [ox, oy] = q.at;
    // Transform local (u along wall, v inward from wall) to SVG pixel coordinates.
    const L = (u, v) => P([ox + ax * u + nx * v, oy + ay * u + ny * v]);
    const poly = (coords, fill, stroke = '#9a9385', sw = 0.75) =>
      `<polygon points="${coords.map(([u, v]) => { const [x, y] = L(u, v); return `${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    const line = (u0, v0, u1, v1, stroke = '#9a9385', sw = 0.7) => {
      const [x0, y0] = L(u0, v0), [x1, y1] = L(u1, v1);
      return `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${stroke}" stroke-width="${sw}"/>`;
    };
    const rect = (u0, v0, u1, v1, fill, stroke = '#9a9385', sw = 0.75) =>
      poly([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], fill, stroke, sw);

    const k = q.piece, args = q.args || [];
    if (k === 'bed' || k === 'bunk') {
      const w = k === 'bunk' ? 0.9 : (args[0] || 1.4), len = 1.95;
      const out = [rect(-w / 2, 0.03, w / 2, len, '#faf8f2', '#9a9385', 0.75)];
      const pw = w > 1.2 ? w * 0.42 : w * 0.72;
      if (w > 1.2) {
        out.push(rect(-w / 2 + 0.07, 0.10, -w / 2 + 0.07 + pw, 0.46, '#ffffff', '#aba496', 0.65));
        out.push(rect(w / 2 - 0.07 - pw, 0.10, w / 2 - 0.07, 0.46, '#ffffff', '#aba496', 0.65));
      } else {
        out.push(rect(-pw / 2, 0.10, pw / 2, 0.46, '#ffffff', '#aba496', 0.65));
      }
      out.push(line(-w / 2, 0.68, w / 2, 0.68, '#aba496', 0.65));
      if (k === 'bunk') out.push(line(-w / 2, 0.68, w / 2, len, '#c2bcb0', 0.6));
      return out.join('');
    }
    if (k === 'nightstand') return rect(-0.18, 0.04, 0.18, 0.40, '#faf8f2', '#9a9385', 0.75);
    if (k === 'sofa') {
      const w = args[0] || 1.8;
      return rect(-w / 2, 0, w / 2, 0.85, '#faf8f2', '#9a9385', 0.75) +
        rect(-w / 2, 0, w / 2, 0.22, '#f3efe5', '#9a9385', 0.65);
    }
    if (k === 'armchair') return rect(-0.36, 0.05, 0.36, 0.78, '#faf8f2', '#9a9385', 0.75);
    if (k === 'low') return rect(-0.5, -0.28, 0.5, 0.28, '#faf8f2', '#9a9385', 0.75);
    if (k === 'table') {
      const w = args[0] || 1.8, d = args[1] || 0.85;
      return rect(-w / 2, -d / 2, w / 2, d / 2, '#faf8f2', '#9a9385', 0.75);
    }
    if (k === 'counter') {
      const w = args[0] || 2.0;
      const [sx, sy] = L(-w * 0.22, 0.32);
      return rect(-w / 2, 0, w / 2, 0.62, '#faf8f2', '#9a9385', 0.75) +
        `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${(0.14 * S).toFixed(1)}" fill="#ffffff" stroke="#9a9385" stroke-width="0.7"/>`;
    }
    if (k === 'shower') {
      const [cx, cy] = L(0, 0);
      return rect(-0.4, -0.4, 0.4, 0.4, '#f4f8fa', '#8aa1ad', 0.75) +
        line(-0.4, -0.4, 0.4, 0.4, '#b5c6cf', 0.6) + line(-0.4, 0.4, 0.4, -0.4, '#b5c6cf', 0.6) +
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="1.8" fill="#8aa1ad"/>`;
    }
    if (k === 'toilet') {
      const [bx, by] = L(0, 0.42);
      return rect(-0.20, 0, 0.20, 0.20, '#ffffff', '#8aa1ad', 0.75) +
        `<ellipse cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" rx="${(0.17 * S).toFixed(1)}" ry="${(0.22 * S).toFixed(1)}" fill="#ffffff" stroke="#8aa1ad" stroke-width="0.75"/>`;
    }
    if (k === 'basin') return rect(-(args[0] || 0.7) / 2, 0, (args[0] || 0.7) / 2, 0.46, '#f4f8fa', '#8aa1ad', 0.75);
    if (k === 'wardrobe' || k === 'shelf' || k === 'store' || k === 'desk') {
      const w = args[0] || 1.2, d = k === 'wardrobe' ? 0.56 : 0.48;
      return rect(-w / 2, 0, w / 2, d, '#faf8f2', '#9a9385', 0.75);
    }
    return '';
  }

  function drawOutdoorPiece(o, P, S) {
    if (o.kind === 'shower') return '';
    const [x, y] = o.at;
    const rectXY = (x0, y0, x1, y1, fill, stroke = '#8f7250', sw = 1) => {
      const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      return `<polygon points="${ptsAttr(pts, P)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    };
    if (o.kind === 'lounger') {
      const hw = o.along === 'x' ? 0.92 : 0.31, hd = o.along === 'x' ? 0.31 : 0.92;
      return rectXY(x - hw, y - hd, x + hw, y + hd, '#faf5ea', '#8f7250', 1);
    }
    if (o.kind === 'armchair') return rectXY(x - 0.35, y - 0.35, x + 0.35, y + 0.35, '#faf5ea', '#8f7250', 1);
    if (o.kind === 'table') {
      const hw = (o.along === 'x' ? o.len : o.wid) / 2, hd = (o.along === 'x' ? o.wid : o.len) / 2;
      const out = [rectXY(x - hw, y - hd, x + hw, y + hd, '#f7efe0', '#806241', 1.1)];
      if (o.along === 'x') {
        out.push(rectXY(x - hw + 0.1, y - hd - 0.48, x + hw - 0.1, y - hd - 0.16, '#efe5d2', '#9b7e5c', 0.8));
        out.push(rectXY(x - hw + 0.1, y + hd + 0.16, x + hw - 0.1, y + hd + 0.48, '#efe5d2', '#9b7e5c', 0.8));
      } else {
        out.push(rectXY(x - hw - 0.48, y - hd + 0.1, x - hw - 0.16, y + hd - 0.1, '#efe5d2', '#9b7e5c', 0.8));
        out.push(rectXY(x + hw + 0.16, y - hd + 0.1, x + hw + 0.48, y + hd - 0.1, '#efe5d2', '#9b7e5c', 0.8));
      }
      return out.join('');
    }
    return '';
  }

  function drawFlight(f, P) {
    const corners = [
      flightPoint(f, 0, -f.w / 2), flightPoint(f, f.run, -f.w / 2),
      flightPoint(f, f.run, f.w / 2), flightPoint(f, 0, f.w / 2),
    ];
    const parts = [`<polygon points="${ptsAttr(corners, P)}" fill="${f.outdoor ? '#e9dec8' : '#efe7d8'}" stroke="#7c6343" stroke-width="1"/>`];
    for (let i = 1; i < f.count; i++) {
      const t = f.run * i / f.count;
      const [x0, y0] = P(flightPoint(f, t, -f.w / 2)), [x1, y1] = P(flightPoint(f, t, f.w / 2));
      parts.push(`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#8c7454" stroke-width="0.75"/>`);
    }
    // Direction-of-climb arrow along the centreline with subtle white halo and origin dot.
    const [ax0, ay0] = P(flightPoint(f, f.run * 0.16, 0));
    const [ax1, ay1] = P(flightPoint(f, f.run * 0.84, 0));
    const [hlx, hly] = P(flightPoint(f, f.run * 0.67, -f.w * 0.22));
    const [hrx, hry] = P(flightPoint(f, f.run * 0.67, f.w * 0.22));
    parts.push(`<line x1="${ax0.toFixed(1)}" y1="${ay0.toFixed(1)}" x2="${ax1.toFixed(1)}" y2="${ay1.toFixed(1)}" stroke="#ffffff" stroke-width="3.2" stroke-opacity="0.82" stroke-linecap="round"/>`);
    parts.push(`<polyline points="${hlx.toFixed(1)},${hly.toFixed(1)} ${ax1.toFixed(1)},${ay1.toFixed(1)} ${hrx.toFixed(1)},${hry.toFixed(1)}" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-opacity="0.82" stroke-linecap="round" stroke-linejoin="round"/>`);
    parts.push(`<circle cx="${ax0.toFixed(1)}" cy="${ay0.toFixed(1)}" r="2" fill="#5c462b"/>`);
    parts.push(`<line x1="${ax0.toFixed(1)}" y1="${ay0.toFixed(1)}" x2="${ax1.toFixed(1)}" y2="${ay1.toFixed(1)}" stroke="#5c462b" stroke-width="1.2" stroke-linecap="round"/>`);
    parts.push(`<polyline points="${hlx.toFixed(1)},${hly.toFixed(1)} ${ax1.toFixed(1)},${ay1.toFixed(1)} ${hrx.toFixed(1)},${hry.toFixed(1)}" fill="none" stroke="#5c462b" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`);
    return parts.join('');
  }

  function drawAperture(o, P, S) {
    const poly = o.poly || (o.rect ? rectCorners(o.rect) : null);
    if (!poly) return '';
    const [cx, cy] = polyCentroid(poly);
    const nLen = Math.hypot(o.n[0], o.n[1]) || 1;
    const nx = o.n[0] / nLen, ny = o.n[1] / nLen;
    const ux = -ny, uy = nx;
    let uMin = Infinity, uMax = -Infinity, nMin = Infinity, nMax = -Infinity;
    for (const [px, py] of poly) {
      const du = (px - cx) * ux + (py - cy) * uy;
      const dn = (px - cx) * nx + (py - cy) * ny;
      if (du < uMin) uMin = du;
      if (du > uMax) uMax = du;
      if (dn < nMin) nMin = dn;
      if (dn > nMax) nMax = dn;
    }
    const at = (u, n) => P([cx + ux * u + nx * n, cy + uy * u + ny * n]);
    const seg = (u0, n0, u1, n1, stroke, sw, extra = '') => {
      const [x0, y0] = at(u0, n0), [x1, y1] = at(u1, n1);
      return `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`;
    };
    const glazeOff = 1.1 / Math.max(S, 1);

    if (o.kind === 'window') {
      return `<polygon points="${ptsAttr(poly, P)}" fill="#ffffff" stroke="#262622" stroke-width="0.7"/>` +
        seg(uMin, -glazeOff, uMax, -glazeOff, '#2b6cb0', 0.95) +
        seg(uMin, glazeOff, uMax, glazeOff, '#2b6cb0', 0.95);
    }
    if (o.kind === 'open') {
      const span = uMax - uMin;
      return `<polygon points="${ptsAttr(poly, P)}" fill="#ffffff" stroke="none"/>` +
        seg(uMin, nMin, uMin, nMax, '#262622', 0.8) +
        seg(uMax, nMin, uMax, nMax, '#262622', 0.8) +
        seg(uMin, 0, uMax, 0, '#2b6cb0', 0.75, ' stroke-dasharray="4,2.5"') +
        seg(uMin, -glazeOff, uMin + span * 0.56, -glazeOff, '#2b6cb0', 0.95) +
        seg(uMax - span * 0.56, glazeOff, uMax, glazeOff, '#2b6cb0', 0.95);
    }
    // Exterior door: white cut + jamb ticks + 90 deg quarter-circle swing arc + crisp door leaf.
    const w = uMax - uMin;
    const [hx, hy] = at(uMin, nMin);
    const [lx, ly] = at(uMax, nMin);
    const [tx, ty] = at(uMin, nMin - w);
    const r = Math.hypot(lx - hx, ly - hy);
    const cross = (lx - hx) * (ty - hy) - (ly - hy) * (tx - hx);
    const sweep = cross > 0 ? 1 : 0;
    return `<polygon points="${ptsAttr(poly, P)}" fill="#ffffff" stroke="none"/>` +
      seg(uMin, nMin, uMin, nMax, '#262622', 0.8) +
      seg(uMax, nMin, uMax, nMax, '#262622', 0.8) +
      `<path d="M ${lx.toFixed(1)},${ly.toFixed(1)} A ${r.toFixed(1)},${r.toFixed(1)} 0 0,${sweep} ${tx.toFixed(1)},${ty.toFixed(1)}" fill="none" stroke="#6e685c" stroke-width="0.85"/>` +
      `<line x1="${hx.toFixed(1)}" y1="${hy.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#3d3d38" stroke-width="1.2" stroke-linecap="round"/>`;
  }

  function drawSiteBackdrop(P, S) {
    const out = [];
    // Neighbouring houses in light warm grey so flush boundaries vs 2.50 m setbacks are immediately visible.
    const neighs = typeof houseNeighbours === 'function' ? houseNeighbours() : [];
    for (const poly of neighs) if (poly.length > 2) {
      out.push(`<polygon points="${ptsAttr(poly, P)}" fill="#e5e1d7" stroke="#bab3a5" stroke-width="1"/>`);
    }
    // Existing dry-stone retaining walls.
    if (site.retaining && site.retaining.length > 1) {
      const pts = site.retaining.map(p => { const [x, y] = P(p); return `${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ');
      out.push(`<polyline points="${pts}" fill="none" stroke="#9d7b52" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    // Existing bread oven.
    if (site.oven && site.oven.length > 2) {
      const [ox, oy] = P(polyCentroid(site.oven));
      out.push(`<polygon points="${ptsAttr(site.oven, P)}" fill="#dccdb2" stroke="#8a7250" stroke-width="1.2"/>`);
      out.push(`<text x="${ox.toFixed(1)}" y="${(oy + 3).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="600" fill="#635035">${esc(t('p2dOven'))}</text>`);
    }
    // Existing well (kerb + water circle).
    if (site.well) {
      const [wx, wy] = P(site.well);
      out.push(`<circle cx="${wx.toFixed(1)}" cy="${wy.toFixed(1)}" r="${(0.95 * S).toFixed(1)}" fill="#e9e4d6" stroke="#7d7668" stroke-width="1.2"/>`);
      out.push(`<circle cx="${wx.toFixed(1)}" cy="${wy.toFixed(1)}" r="${(0.55 * S).toFixed(1)}" fill="#8cc0d6" stroke="#2d6f8f" stroke-width="1"/>`);
      out.push(`<text x="${wx.toFixed(1)}" y="${(wy + 0.95 * S + 11).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="600" fill="#2d6f8f">${esc(t('p2dWell'))}</text>`);
    }
    // Plot boundary with edge length labels (m) on segments >= 2.2 m.
    out.push(`<polygon points="${ptsAttr(site.plot, P)}" fill="none" stroke="#c48200" stroke-width="1.8" stroke-dasharray="7,4"/>`);
    for (let i = 0; i < site.plot.length; i++) {
      const a = site.plot[i], b = site.plot[(i + 1) % site.plot.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 2.2) continue;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      // Push label slightly outward (left of CCW boundary? compute normal away from plot centroid).
      const pc = polyCentroid(site.plot);
      let nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      if ((mx - pc[0]) * nx + (my - pc[1]) * ny < 0) { nx = -nx; ny = -ny; }
      const [lx, ly] = P([mx + nx * 0.55, my + ny * 0.55]);
      out.push(`<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="9" fill="#9a6700">${esc(num(len, 1))} m</text>`);
    }
    // Beach gate marker.
    if (site.gate) {
      const [gx, gy] = P(site.gate);
      out.push(`<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="3.5" fill="#2f7d4f" stroke="#ffffff" stroke-width="1"/>`);
    }
    return out.join('');
  }

  // Exact inward offset polygon and inner polyline for the 2.50 m neighbour setback band
  // along west (Π-Α, idx 15), north (Α-Β-Γ-Δ, idx 0..2) and all east edges (Δ-Ε-Ζ-Η-Θ-Ι-Κ, idx 3..8).
  // The south public path (Κ-Λ-Μ-Ν-Ξ-Ο-Π, idx 9..14) carries no setback.
  function neighbourSetbackGeometry(plot, dist = 2.5) {
    if (!plot || plot.length < 16) return null;
    const chain = [plot[15], ...plot.slice(0, 10)];
    const sign = polySignedArea(plot) > 0 ? 1 : -1;
    const lines = [];
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i], b = chain[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      const nx = -sign * dy / len, ny = sign * dx / len;
      lines.push({
        a, b, len,
        u: [dx / len, dy / len],
        n: [nx, ny],
        p: [a[0] + nx * dist, a[1] + ny * dist],
      });
    }
    const intersect = (l1, l2) => {
      const det = l1.u[0] * l2.u[1] - l1.u[1] * l2.u[0];
      if (Math.abs(det) < 1e-6) return [(l1.p[0] + l2.p[0]) / 2, (l1.p[1] + l2.p[1]) / 2];
      const t = ((l2.p[0] - l1.p[0]) * l2.u[1] - (l2.p[1] - l1.p[1]) * l2.u[0]) / det;
      return [l1.p[0] + t * l1.u[0], l1.p[1] + t * l1.u[1]];
    };
    const ext = 3.5;
    const first = lines[0], last = lines[lines.length - 1];
    const lastEnd = [last.b[0] + last.n[0] * dist, last.b[1] + last.n[1] * dist];
    const inner = [[first.p[0] - first.u[0] * ext, first.p[1] - first.u[1] * ext]];
    for (let i = 0; i < lines.length - 1; i++) inner.push(intersect(lines[i], lines[i + 1]));
    inner.push([lastEnd[0] + last.u[0] * ext, lastEnd[1] + last.u[1] * ext]);
    const outer = [
      [first.a[0] - first.u[0] * ext, first.a[1] - first.u[1] * ext],
      ...chain,
      [last.b[0] + last.u[0] * ext, last.b[1] + last.u[1] * ext],
    ];
    const bandPoly = [...outer, ...[...inner].reverse()];
    // Representative 2.50 m cross-band dimension ticks on West (Π-Α), North (Α-Β), East (Ε-Ζ, Ι-Κ).
    const tickSpecs = [[0, 0.87], [1, 0.5], [5, 0.5], [9, 0.48]];
    const ticks = tickSpecs.map(([k, frac]) => {
      const ln = lines[k];
      const p0 = [ln.a[0] + (ln.b[0] - ln.a[0]) * frac, ln.a[1] + (ln.b[1] - ln.a[1]) * frac];
      const p1 = [p0[0] + ln.n[0] * dist, p0[1] + ln.n[1] * dist];
      return {p0, p1};
    });
    return {bandPoly, inner, ticks};
  }

  function drawSetbackFill(P, plotClipId, geom) {
    if (!geom) return '';
    return `<g class="p2d-setback" data-layer="setback-250" clip-path="url(#${plotClipId})">` +
      `<polygon points="${ptsAttr(geom.bandPoly, P)}" fill="url(#p2dSetbackHatch)" stroke="none"/>` +
      `</g>`;
  }

  function drawSetbackOverlay(P, plotClipId, geom) {
    if (!geom) return '';
    const out = [`<g class="p2d-setback-line" clip-path="url(#${plotClipId})">`];
    out.push(`<polyline points="${ptsAttr(geom.inner, P)}" fill="none" stroke="#c94130" stroke-width="1.5" stroke-dasharray="6,3.5" stroke-opacity="0.9"/>`);
    for (const {p0, p1} of geom.ticks) {
      const [x0, y0] = P(p0), [x1, y1] = P(p1);
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
      const px = -dy / len * 3.5, py = dx / len * 3.5;
      let ang = Math.atan2(dy, dx) * 180 / Math.PI;
      if (ang > 90) ang -= 180;
      if (ang < -90) ang += 180;
      out.push(`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#c94130" stroke-width="1" stroke-opacity="0.8"/>`);
      out.push(`<line x1="${(x0 - px).toFixed(1)}" y1="${(y0 - py).toFixed(1)}" x2="${(x0 + px).toFixed(1)}" y2="${(y0 + py).toFixed(1)}" stroke="#c94130" stroke-width="1.1"/>`);
      out.push(`<line x1="${(x1 - px).toFixed(1)}" y1="${(y1 - py).toFixed(1)}" x2="${(x1 + px).toFixed(1)}" y2="${(y1 + py).toFixed(1)}" stroke="#c94130" stroke-width="1.1"/>`);
      out.push(`<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" transform="rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})" text-anchor="middle" dominant-baseline="central" font-family="IBM Plex Mono,monospace" font-size="8" font-weight="700" fill="#a82d1e" paint-order="stroke" stroke="#fbf9f3" stroke-width="3">${esc(num(2.5, 2))} m</text>`);
    }
    out.push('</g>');
    return out.join('');
  }

  function drawPanel(v, floorIdx, boxX, boxY, boxW, boxH, P, S, clipId, plotClipId, opts) {
    const massOnly = Boolean(opts && opts.massOnly);
    const setbackGeom = opts && opts.showSetback ? opts.setbackGeom : null;
    const upper = floorIdx === 1;
    const groundBlocks = v.blocks.filter(b => !b.level);
    const upperBlocks = v.blocks.filter(b => b.level > 0);
    const activeBlocks = upper ? upperBlocks : groundBlocks;
    const comps = massOnly ? blockComponents(activeBlocks) : null;
    const levelArea = massOnly ? comps.reduce((s, c) => s + componentArea(c), 0) : 0;
    const baseTitle = upper ? t(massOnly ? 'p2dUpperMass' : 'p2dUpper') : t('p2dGround');
    const title = massOnly ? `${baseTitle} · ${num(levelArea, 1)} ${t('colArea')}` : baseTitle;
    const out = [
      `<rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="8" fill="#fbf9f3" stroke="#d8d0be" stroke-width="1.2"/>`,
      `<text x="${boxX + 16}" y="${boxY + 26}" font-size="14" font-weight="700" fill="#1f2a2e">${esc(title)}</text>`,
      `<g clip-path="url(#${clipId})">`,
    ];

    // Faint 1 m metric grid.
    out.push(`<g stroke="#efeae0" stroke-width="0.7">${metricGridLines(P)}</g>`);
    out.push(drawSiteBackdrop(P, S));
    if (setbackGeom) out.push(drawSetbackFill(P, plotClipId, setbackGeom));

    const hasPlan = Boolean(v.plan && v.plan.rooms && v.plan.rooms.length);

    if (upper) {
      // Exposed ground-floor roofs / open 1st-floor terraces, merged by roof elevation so
      // co-planar extensions read as one seamless terrace on the same 1 m sheet grid.
      const terraceClip = `clipTerr${floorIdx}`;
      const byRoofZ = new Map();
      for (const b of groundBlocks) {
        const key = (Math.round((b.z0 + b.h) * 20) / 20).toFixed(2);
        if (!byRoofZ.has(key)) byRoofZ.set(key, []);
        byRoofZ.get(key).push(b);
      }
      const clipPaths = [];
      const fillPaths = [];
      for (const group of byRoofZ.values()) {
        const gd = ringsToPathD(stitchContours(exteriorSegments(group)), P);
        if (!gd) continue;
        clipPaths.push(`<path d="${gd}" fill-rule="evenodd"/>`);
        fillPaths.push(`<path d="${gd}" fill="#f3e6d1" fill-rule="evenodd" stroke="#b89f7d" stroke-width="${massOnly ? '1.3' : '1.4'}" stroke-linejoin="miter"/>`);
      }
      if (clipPaths.length) {
        out.push(`<clipPath id="${terraceClip}">${clipPaths.join('')}</clipPath>`);
        out.push(fillPaths.join(''));
        out.push(`<g class="p2d-terrace-grid" clip-path="url(#${terraceClip})" stroke="#e2d0b3" stroke-width="0.7">${metricGridLines(P)}</g>`);
      }
    }

    if (massOnly) {
      // Banalised massing view: continuous closed exterior-wall contours, wall lengths and
      // surface area per connected mass, with zero rooms, partitions, apertures or furniture.
      const extSegs = exteriorSegments(activeBlocks);
      const rings = stitchContours(extSegs);
      const pathD = ringsToPathD(rings, P);
      const massFill = upper ? '#ffffff' : '#f4efe4';
      if (pathD) {
        out.push(`<path class="p2d-mass" d="${pathD}" fill="${massFill}" fill-rule="evenodd" stroke="#2c3336" stroke-width="2.8" stroke-linejoin="miter" stroke-miterlimit="4"/>`);
      }
      // Draw exterior wall lengths cleanly outside the building contour unless another
      // active block sits within 0.8 m on the outward side (in which case place inside).
      // Outer rings run CCW and interior holes run CW, so (-uy, ux) points into the mass.
      const areaAnchors = comps.map(comp => componentLabelPoint(comp, exteriorSegments(comp)));
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 0.95) continue;
          const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
          const inx = -uy, iny = ux;
          const outx = uy, outy = -ux;
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          const nearWell = site.well && Math.hypot(mx + outx * 0.42 - site.well[0], my + outy * 0.42 - site.well[1]) < 1.25;
          const onPlotEdge = distToRings([mx, my], [site.plot]) < 0.18;
          const blockedOutside = nearWell || onPlotEdge || [0.20, 0.42, 0.65, 0.80].some(d => {
            const pr = [mx + outx * d, my + outy * d];
            return activeBlocks.some(blk => inPoly(pr, blk.poly));
          });
          let pt = [mx + outx * 0.42, my + outy * 0.42];
          let halo = upper && groundBlocks.some(gb => inPoly(pt, gb.poly)) ? '#f3e6d1' : '#fbf9f3';
          if (blockedOutside) {
            const inPt = [mx + inx * 0.40, my + iny * 0.40];
            if (activeBlocks.some(blk => inPoly(inPt, blk.poly))) {
              pt = inPt;
              halo = massFill;
            }
          }
          const [lx, ly] = P(pt);
          let ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180 / Math.PI;
          if (ang > 90) ang -= 180;
          if (ang < -90) ang += 180;
          const lbl = len >= 1.80 ? `${num(len, 2)} m` : `${num(len, 1)} m`;
          const fs = len >= 2.4 ? 8.8 : 7.8;
          out.push(`<text class="p2d-wall-dim" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" transform="rotate(${ang.toFixed(1)} ${lx.toFixed(1)} ${ly.toFixed(1)})" text-anchor="middle" dominant-baseline="central" font-family="IBM Plex Mono,monospace" font-size="${fs}" font-weight="600" fill="#2c3336" paint-order="stroke" stroke="${halo}" stroke-width="3.5">${esc(lbl)}</text>`);
        }
      }
      for (let ci = 0; ci < comps.length; ci++) {
        const area = componentArea(comps[ci]);
        const [lx, ly] = P(areaAnchors[ci]);
        out.push(`<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="13" font-weight="700" fill="#1f2a2e" paint-order="stroke" stroke="${massFill}" stroke-width="4">${esc(num(area, 1))} ${esc(t('colArea'))}</text>`);
      }
    } else if (hasPlan) {
      const activeBlocks = upper ? upperBlocks : groundBlocks;
      // Classify each room by the level of the block whose floor matches its altitude (works on sloped multi-level plots).
      const isUpperZ = (pt, z) => {
        const hitUp = upperBlocks.some(b => Math.abs(b.z0 - z) < 0.35 && inPoly(pt, b.poly));
        if (hitUp) return true;
        const hitGr = groundBlocks.some(b => Math.abs(b.z0 - z) < 0.35 && inPoly(pt, b.poly));
        if (hitGr) return false;
        return z > UPPER_Z;
      };
      const roomIsUpper = new Map(v.plan.rooms.map(r => [r.id, isUpperZ(labelPoint(r.poly), r.z)]));
      const roomHere = r => roomIsUpper.get(r.id) === upper;
      const passHere = o => {
        if (o.rooms && o.rooms.length) {
          const ups = o.rooms.filter(id => id !== 'escalier').map(id => roomIsUpper.get(id)).filter(x => x !== undefined);
          if (ups.length) return ups.some(x => x === upper);
        }
        const [x0, y0, x1, y1] = o.rect;
        return isUpperZ([(x0 + x1) / 2, (y0 + y1) / 2], o.z0) === upper;
      };

      // Outdoor landings visible on this sheet.
      for (const l of v.plan.landings) {
        const isUp = l.z > 5.0;
        if (l.outdoor && isUp === upper) {
          out.push(`<polygon points="${ptsAttr(rectCorners(l.rect), P)}" fill="#e9dec8" stroke="#8d724e" stroke-width="1"/>`);
        }
      }

      // Terrace outdoor furniture on the upper sheet.
      if (upper && v.plan.outdoor) {
        for (const o of v.plan.outdoor) out.push(drawOutdoorPiece(o, P, S));
      }

      // Solid masonry poché first, then carve rooms, interior passages and exterior openings
      // as clean white voids so walls never split into hollow double lines or floating stubs.
      const rings = stitchContours(exteriorSegments(activeBlocks));
      const floorD = ringsToPathD(rings, P);
      if (floorD) {
        out.push(`<path class="p2d-wall" d="${floorD}" fill="#3d3d38" fill-rule="evenodd" stroke="#262622" stroke-width="1.1" stroke-linejoin="miter"/>`);
      } else {
        for (const b of activeBlocks) {
          out.push(`<polygon class="p2d-wall" points="${ptsAttr(b.poly, P)}" fill="#3d3d38" stroke="#262622" stroke-width="1.1"/>`);
        }
      }
      for (const r of v.plan.rooms) if (roomHere(r) || (upper && r.id === 'escalier')) {
        out.push(`<polygon points="${ptsAttr(r.poly, P)}" fill="#ffffff" stroke="#262622" stroke-width="0.65" stroke-linejoin="miter"/>`);
      }
      for (const o of v.plan.passages) if (passHere(o)) {
        out.push(`<polygon points="${ptsAttr(rectCorners(o.rect), P)}" fill="#ffffff" stroke="none"/>`);
      }
      for (const b of activeBlocks) for (const o of (b.apertures || [])) {
        out.push(drawAperture(o, P, S));
      }

      // Interior furniture symbols.
      const activeRoomIds = new Set(v.plan.rooms.filter(roomHere).map(r => r.id));
      for (const q of v.plan.furniture) if (activeRoomIds.has(q.room)) {
        out.push(drawFurniturePiece(q, P, S));
      }

      // Stairs (treads + direction arrow).
      const sheetFlights = [];
      for (const f of v.plan.flights) {
        const show = upper ? (f.z1 > 5.0) : (!f.outdoor ? f.z0 <= UPPER_Z : f.z0 <= 5.0);
        if (show) {
          sheetFlights.push(f);
          out.push(drawFlight(f, P));
        }
      }

      // Terrace labels on the upper sheet (grouped by roof elevation & connectivity so co-planar
      // blocks such as R1 + SE carry a single unified terrace badge).
      if (upper) {
        const upperUnionPts = upperBlocks;
        const byRoofZ = new Map();
        for (const b of groundBlocks) {
          const key = (Math.round((b.z0 + b.h) * 20) / 20).toFixed(2);
          if (!byRoofZ.has(key)) byRoofZ.set(key, []);
          byRoofZ.get(key).push(b);
        }
        for (const group of byRoofZ.values()) {
          for (const comp of blockComponents(group)) {
            const roofZ = comp[0].z0 + comp[0].h;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const b of comp) for (const [x, y] of b.poly) {
              x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
            }
            const compRings = stitchContours(exteriorSegments(comp));
            const boundaryPolys = [...compRings, ...upperUnionPts.map(ub => ub.poly)];
            const steps = 14;
            let best = null, bestScore = -1, freeCount = 0, totalCount = 0;
            for (let i = 1; i < steps; i++) for (let j = 1; j < steps; j++) {
              const pt = [x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * j / steps];
              if (!comp.some(b => inPoly(pt, b.poly))) continue;
              totalCount++;
              if (upperUnionPts.some(ub => inPoly(pt, ub.poly))) continue;
              freeCount++;
              let md = Infinity;
              for (const poly of boundaryPolys) {
                for (let k = 0; k < poly.length; k++) {
                  const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % poly.length];
                  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
                  const tt = Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / l2));
                  md = Math.min(md, Math.hypot(pt[0] - (ax + tt * dx), pt[1] - (ay + tt * dy)));
                }
              }
              if (md > bestScore) { bestScore = md; best = pt; }
            }
            const totalArea = componentArea(comp);
            const freeArea = totalCount ? totalArea * freeCount / totalCount : 0;
            if (best && freeArea >= 3.5) {
              const [lx, ly] = P(best);
              out.push(`<rect x="${(lx - 42).toFixed(1)}" y="${(ly - 14).toFixed(1)}" width="84" height="26" rx="4" fill="rgba(255,253,248,0.86)" stroke="#cbb999" stroke-width="0.8"/>`);
              out.push(`<text x="${lx.toFixed(1)}" y="${(ly - 3).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#705434">${esc(t('p2dTerrace'))}</text>`);
              out.push(`<text x="${lx.toFixed(1)}" y="${(ly + 9).toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="8.5" fill="#705434">~${esc(num(freeArea, 0))} ${esc(t('colArea'))} · +${esc(num(roofZ, 2))}</text>`);
            }
          }
        }
      }

      // Adaptive zero-overlap room name + area + elevation labels (skip 'escalier').
      const labelItems = [];
      for (const r of v.plan.rooms) if (roomHere(r) && r.id !== 'escalier') {
        const anchor = roomLabelPoint(r, sheetFlights);
        const [lx, ly] = P(anchor);
        const {clearW, clearH} = polyClearSpan(anchor, r.poly, S);
        const displayName = compactRoomName(tRoom(r.name), clearW, r.area);
        const areaOnly = clearW < 58;
        const subText = areaOnly
          ? `${num(r.area, 1)} ${t('colArea')}`
          : `${num(r.area, 1)} ${t('colArea')} · +${num(r.z, 2)}`;
        const targetW = Math.max(28, clearW - 4);
        const targetH = Math.max(18, clearH - 4);
        const startFs = r.area < 4.0 ? 7.2 : (r.area < 6.5 ? 8.2 : 9.0);
        let chosen = null;
        for (let fs = startFs; fs >= 5.79; fs = +(fs - 0.4).toFixed(2)) {
          const maxChars = Math.max(6, Math.floor(targetW / (fs * 0.58)));
          const lines = wrapRoomLines(displayName, maxChars, 3);
          const subFs = Math.max(5.5, Math.min(7.8, +(fs - 0.9).toFixed(2)));
          const m = measureRoomLabel(lines, subText, fs, subFs);
          chosen = {lines, subText, fs, subFs, w: m.w, h: m.h};
          if (m.w <= targetW && m.h <= targetH) break;
        }
        labelItems.push({
          room: r,
          x: lx,
          y: ly,
          polyPx: r.poly.map(P),
          ...chosen,
        });
      }
      resolveRoomLabelCollisions(labelItems);
      for (const lbl of labelItems) {
        const lineStep = lbl.fs + 1.4;
        const topY = lbl.y - lbl.h / 2 + lbl.fs * 0.85;
        const parts = [`<g class="p2d-room-label" data-room="${esc(lbl.room.id)}">`];
        lbl.lines.forEach((ln, idx) => {
          parts.push(`<text x="${lbl.x.toFixed(1)}" y="${(topY + idx * lineStep).toFixed(1)}" text-anchor="middle" font-size="${lbl.fs}" font-weight="700" fill="#1f2a2e" paint-order="stroke" stroke="#ffffff" stroke-width="3.2" stroke-linejoin="round">${esc(ln)}</text>`);
        });
        const ySub = topY + lbl.lines.length * lineStep + 0.4;
        parts.push(`<text x="${lbl.x.toFixed(1)}" y="${ySub.toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="${lbl.subFs}" fill="#4d5a5c" paint-order="stroke" stroke="#ffffff" stroke-width="3.2" stroke-linejoin="round">${esc(lbl.subText)}</text>`);
        parts.push('</g>');
        out.push(parts.join(''));
      }
    } else {
      // Massing / custom-edited variant: draw blocks cleanly with wall thickness, labels and elevations.
      const activeBlocks = upper ? upperBlocks : groundBlocks;
      const wallW = Math.max(3, (typeof WALL === 'number' ? WALL : 0.4) * S);
      for (const b of activeBlocks) {
        const fill = b.group === 'guest' ? '#edf4f8' : '#ffffff';
        out.push(`<polygon points="${ptsAttr(b.poly, P)}" fill="${fill}" stroke="#3d3d38" stroke-width="${wallW.toFixed(1)}" stroke-linejoin="miter"/>`);
      }
      if (typeof walkModel === 'function') {
        try {
          const m = walkModel(v);
          const onActive = b => (b.level > 0) === upper;
          for (const d of m.doors || []) if (onActive(d.b)) {
            const half = d.half + 0.25;
            const [x0, y0] = P([d.c[0] - d.u[0] * half, d.c[1] - d.u[1] * half]);
            const [x1, y1] = P([d.c[0] + d.u[0] * half, d.c[1] + d.u[1] * half]);
            out.push(`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#ffffff" stroke-width="${(wallW + 2).toFixed(1)}"/>`);
          }
        } catch (e) {}
      }
      for (const b of activeBlocks) {
        const [lx, ly] = P(labelPoint(b.poly));
        const area = b.area || polyArea(b.poly);
        const roof = b.z0 + b.h;
        const shortUse = tUse((b.use || b.id).split(/[,;]/)[0]).slice(0, 26);
        out.push(`<text x="${lx.toFixed(1)}" y="${(ly - 8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1f2a2e" paint-order="stroke" stroke="#ffffff" stroke-width="3">${esc(b.id)} · ${esc(num(area, 0))} ${esc(t('colArea'))}</text>`);
        out.push(`<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#4d5a5c" paint-order="stroke" stroke="#ffffff" stroke-width="2.5">${esc(shortUse)}</text>`);
        out.push(`<text x="${lx.toFixed(1)}" y="${(ly + 15).toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="8" fill="#6b7475" paint-order="stroke" stroke="#ffffff" stroke-width="2.5">+${esc(num(b.z0, 2))} → +${esc(num(roof, 2))} m</text>`);
      }
    }

    if (setbackGeom) out.push(drawSetbackOverlay(P, plotClipId, setbackGeom));
    out.push('</g>');
    return out.join('');
  }

  function buildPlan2DSvg(v, opts = {}) {
    const massOnly = Boolean(opts && opts.massOnly);
    const showSetback = Boolean(opts && opts.showSetback);
    const setbackGeom = showSetback ? neighbourSetbackGeometry(site.plot, 2.5) : null;
    // Fit plot + 2.4 m margin identically inside both panels at a single shared metric scale.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of site.plot) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    for (const b of v.blocks) for (const [x, y] of b.poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const margin = 2.4;
    x0 -= margin; x1 += margin; y0 -= margin; y1 += margin;
    const innerTop = 38, innerPad = 14;
    const availW = PANEL_W - 2 * innerPad, availH = PANEL_H - innerTop - innerPad;
    const S = Math.min(availW / (x1 - x0), availH / (y1 - y0));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;

    const makeProj = bx => ([x, y]) => [
      bx + PANEL_W / 2 + (x - cx) * S,
      PANEL_Y + innerTop + availH / 2 - (y - cy) * S,
    ];
    const P0 = makeProj(PAD_X);
    const P1 = makeProj(PAD_X + PANEL_W + GAP_X);

    const unit = t('colArea');
    const title = `${v.key} · ${tVariantName(v)}`;
    const maxRoof = Math.max(...v.blocks.map(b => b.z0 + b.h));
    const stats = [
      `${t('p2dCover')}: ${num(v.coverage, 1)} ${unit} / 140 ${unit} (${t('p2dCoverLegal')} ${num(site.maxCover, 0)} ${unit})`,
      `${t('p2dFloor')}: ${num(v.floor, 1)} ${unit}`,
      !massOnly && v.physics && v.physics.net ? `${t('p2dNet')}: ${num(v.physics.net, 0)} ${unit}` : null,
      `${t('p2dRoofMax')}: +${num(maxRoof, 2)} m`,
    ].filter(Boolean).join('   ·   ');

    // Metric scale bar (0 — 1 — 2 — 5 m) at the exact shared pixel scale S.
    const sbX = 1230, sbY = CARTOUCHE_Y + 92;
    const scaleBar = [
      `<rect x="${sbX}" y="${sbY}" width="${(1 * S).toFixed(1)}" height="7" fill="#1f2a2e"/>`,
      `<rect x="${(sbX + 1 * S).toFixed(1)}" y="${sbY}" width="${(1 * S).toFixed(1)}" height="7" fill="#ffffff" stroke="#1f2a2e" stroke-width="1"/>`,
      `<rect x="${(sbX + 2 * S).toFixed(1)}" y="${sbY}" width="${(3 * S).toFixed(1)}" height="7" fill="#1f2a2e"/>`,
      `<rect x="${sbX}" y="${sbY}" width="${(5 * S).toFixed(1)}" height="7" fill="none" stroke="#1f2a2e" stroke-width="1"/>`,
      `<text x="${sbX}" y="${sbY - 5}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="10" fill="#1f2a2e">0</text>`,
      `<text x="${(sbX + 1 * S).toFixed(1)}" y="${sbY - 5}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="10" fill="#1f2a2e">1</text>`,
      `<text x="${(sbX + 2 * S).toFixed(1)}" y="${sbY - 5}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="10" fill="#1f2a2e">2</text>`,
      `<text x="${(sbX + 5 * S).toFixed(1)}" y="${sbY - 5}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="10" fill="#1f2a2e">5 m</text>`,
    ].join('');

    // North arrow + sea direction.
    const nX = 1510, nY = CARTOUCHE_Y + 62;
    const compass = [
      `<circle cx="${nX}" cy="${nY}" r="24" fill="#fbf9f3" stroke="#cfc6b4" stroke-width="1.2"/>`,
      `<polygon points="${nX},${nY - 18} ${nX + 5},${nY} ${nX},${nY - 4} ${nX - 5},${nY}" fill="#b3412e"/>`,
      `<polygon points="${nX},${nY + 18} ${nX + 5},${nY} ${nX},${nY + 4} ${nX - 5},${nY}" fill="#8a9192"/>`,
      `<text x="${nX}" y="${nY - 28}" text-anchor="middle" font-size="11" font-weight="700" fill="#1f2a2e">${esc(t('compassN'))}</text>`,
      `<text x="${nX}" y="${nY + 38}" text-anchor="middle" font-size="9.5" fill="#2d6f8f">↙ ${esc(t('p2dSea'))}</text>`,
    ].join('');

    // Legend swatches.
    const legX = 60, legY = CARTOUCHE_Y + 92;
    const setbackSwatch = x => showSetback
      ? `<rect x="${x}" y="${legY - 9}" width="14" height="10" fill="url(#p2dSetbackHatch)" stroke="#c94130" stroke-width="1.2" stroke-dasharray="3,2"/><text x="${x + 20}" y="${legY}" font-size="11" fill="#8f291c">${esc(t('p2dLegSetback'))}</text>`
      : '';
    const legend = massOnly ? [
      `<rect x="${legX}" y="${legY - 9}" width="14" height="10" fill="#f4efe4" stroke="#2c3336" stroke-width="2"/><text x="${legX + 20}" y="${legY}" font-size="11" fill="#465254">${esc(t('p2dLegExtWall'))}</text>`,
      `<rect x="${legX + 155}" y="${legY - 9}" width="14" height="10" fill="#f3e6d1" stroke="#b89f7d"/><text x="${legX + 175}" y="${legY}" font-size="11" fill="#465254">${esc(t('p2dLegTerrace'))}</text>`,
      `<line x1="${legX + 285}" y1="${legY - 4}" x2="${legX + 303}" y2="${legY - 4}" stroke="#c48200" stroke-width="2" stroke-dasharray="5,3"/><text x="${legX + 309}" y="${legY}" font-size="11" fill="#465254">${esc(t('p2dLegPlot'))}</text>`,
      setbackSwatch(legX + 395),
    ].join('') : [
      `<rect x="${legX}" y="${legY - 9}" width="14" height="10" fill="#3d3d38"/><text x="${legX + 20}" y="${legY}" font-size="11" fill="#465254">${esc(t('p2dLegWall'))}</text>`,
      `<line x1="${legX + 100}" y1="${legY - 4}" x2="${legX + 116}" y2="${legY - 4}" stroke="#2d6ea5" stroke-width="3.5"/><text x="${legX + 122}" y="${legY}" font-size="11" fill="#465254">${esc(t('p2dLegWin'))}</text>`,
      `<line x1="${legX + 215}" y1="${legY - 4}" x2="${legX + 231}" y2="${legY - 4}" stroke="#2d6ea5" stroke-width="2.2" stroke-dasharray="5,2"/><text x="${legX + 237}" y="${legY}" font-size="11" fill="#465254">${esc(t('p2dLegDoor'))}</text>`,
      `<rect x="${legX + 355}" y="${legY - 9}" width="14" height="10" fill="#f3e6d1" stroke="#b89f7d"/><text x="${legX + 375}" y="${legY}" font-size="11" fill="#465254">${esc(t('p2dLegTerrace'))}</text>`,
      `<line x1="${legX + 475}" y1="${legY - 4}" x2="${legX + 493}" y2="${legY - 4}" stroke="#c48200" stroke-width="2" stroke-dasharray="5,3"/><text x="${legX + 499}" y="${legY}" font-size="11" fill="#465254">${esc(t('p2dLegPlot'))}</text>`,
      setbackSwatch(legX + 585),
    ].join('');

    const panelOpts = {massOnly, showSetback, setbackGeom};
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}" font-family="Manrope,system-ui,-apple-system,sans-serif">
  <defs>
    <pattern id="p2dSetbackHatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="9" height="9" fill="#c94130" fill-opacity="0.07"/>
      <line x1="0" y1="0" x2="0" y2="9" stroke="#c94130" stroke-width="1.35" stroke-opacity="0.34"/>
    </pattern>
    <clipPath id="clipGround"><rect x="${PAD_X + 1}" y="${PANEL_Y + 34}" width="${PANEL_W - 2}" height="${PANEL_H - 35}" rx="6"/></clipPath>
    <clipPath id="clipUpper"><rect x="${PAD_X + PANEL_W + GAP_X + 1}" y="${PANEL_Y + 34}" width="${PANEL_W - 2}" height="${PANEL_H - 35}" rx="6"/></clipPath>
    <clipPath id="clipPlotGround"><polygon points="${ptsAttr(site.plot, P0)}"/></clipPath>
    <clipPath id="clipPlotUpper"><polygon points="${ptsAttr(site.plot, P1)}"/></clipPath>
  </defs>
  <rect width="${SVG_W}" height="${SVG_H}" fill="#f6f3eb"/>
  <rect x="14" y="14" width="${SVG_W - 28}" height="${SVG_H - 28}" rx="10" fill="#ffffff" stroke="#d8d0be" stroke-width="1.4"/>
  <text x="${PAD_X}" y="48" font-size="22" font-weight="700" fill="#1f2a2e">${esc(title)}</text>
  <text x="${SVG_W - PAD_X}" y="48" text-anchor="end" font-size="12" font-family="IBM Plex Mono,monospace" fill="#5f6b6c">${esc(t(massOnly ? 'p2dSheetSubMass' : 'p2dSheetSub'))}</text>
  ${drawPanel(v, 0, PAD_X, PANEL_Y, PANEL_W, PANEL_H, P0, S, 'clipGround', 'clipPlotGround', panelOpts)}
  ${drawPanel(v, 1, PAD_X + PANEL_W + GAP_X, PANEL_Y, PANEL_W, PANEL_H, P1, S, 'clipUpper', 'clipPlotUpper', panelOpts)}
  <rect x="${PAD_X}" y="${CARTOUCHE_Y}" width="${SVG_W - 2 * PAD_X}" height="${CARTOUCHE_H}" rx="8" fill="#fbf9f3" stroke="#d8d0be" stroke-width="1.2"/>
  <text x="60" y="${CARTOUCHE_Y + 34}" font-size="15" font-weight="700" fill="#1f2a2e">${esc(title)}</text>
  <text x="60" y="${CARTOUCHE_Y + 58}" font-family="IBM Plex Mono,monospace" font-size="12.5" fill="#465254">${esc(stats)}</text>
  ${legend}
  ${scaleBar}
  ${compass}
</svg>`;
  }

  let plan2dMassOnly = false;
  let plan2dShowSetback = false;

  function activeVariant() {
    return DATA.variants.find(x => x.key === currentKey) || DATA.variants[0];
  }

  function currentPlan2DOpts() {
    return {massOnly: plan2dMassOnly, showSetback: plan2dShowSetback};
  }

  function exportSuffix() {
    return `${plan2dMassOnly ? '-masse' : ''}${plan2dShowSetback ? '-bande250' : ''}`;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadPlan2DSvg() {
    const v = activeVariant();
    const svg = buildPlan2DSvg(v, currentPlan2DOpts());
    triggerDownload(new Blob([svg], {type: 'image/svg+xml;charset=utf-8'}), `plan-2d-${v.key}${exportSuffix()}.svg`);
  }

  function downloadPlan2DPng() {
    const v = activeVariant();
    const svg = buildPlan2DSvg(v, currentPlan2DOpts());
    const blob = new Blob([svg], {type: 'image/svg+xml;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = 1.5; // 2400 x 1470 px crisp PNG
      const c = document.createElement('canvas');
      c.width = Math.round(SVG_W * scale);
      c.height = Math.round(SVG_H * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(png => { if (png) triggerDownload(png, `plan-2d-${v.key}${exportSuffix()}.png`); }, 'image/png');
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }

  function printPlan2D() {
    const v = activeVariant();
    const svg = buildPlan2DSvg(v, currentPlan2DOpts());
    const w = window.open('', '_blank', 'width=1200,height=780');
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Plan 2D · ${esc(v.key)}</title>
      <style>@page{size:A4 landscape;margin:6mm}body{margin:0;display:grid;place-items:center;background:#fff}svg{width:100%;height:auto;max-height:98vh}</style>
      </head><body>${svg}<script>window.onload=()=>setTimeout(()=>window.print(),150);</script></body></html>`);
    w.document.close();
  }

  function syncPlan2DModeButtons() {
    const dBtn = document.getElementById('p2dModeDetail');
    const mBtn = document.getElementById('p2dModeMass');
    const sBtn = document.getElementById('p2dSetbackBtn');
    if (dBtn) dBtn.setAttribute('aria-pressed', String(!plan2dMassOnly));
    if (mBtn) mBtn.setAttribute('aria-pressed', String(plan2dMassOnly));
    if (sBtn) sBtn.setAttribute('aria-pressed', String(plan2dShowSetback));
  }

  function renderPlan2DPreview() {
    const body = document.getElementById('p2dBody');
    const titleEl = document.getElementById('p2dTitle');
    if (!body) return;
    const v = activeVariant();
    if (titleEl) titleEl.textContent = `${t('p2dTitle')} · ${v.key}`;
    syncPlan2DModeButtons();
    body.innerHTML = buildPlan2DSvg(v, currentPlan2DOpts());
  }

  function setPlan2DMassOnly(massOnly) {
    plan2dMassOnly = Boolean(massOnly);
    renderPlan2DPreview();
  }

  function setPlan2DShowSetback(show) {
    plan2dShowSetback = Boolean(show);
    renderPlan2DPreview();
  }

  function openPlan2D() {
    const modal = document.getElementById('plan2dModal');
    if (!modal) return;
    renderPlan2DPreview();
    modal.hidden = false;
  }

  function closePlan2D() {
    const modal = document.getElementById('plan2dModal');
    if (modal) modal.hidden = true;
  }

  // Wire buttons & Escape shortcut.
  for (const id of ['plan2dBtn', 'plan2dHudBtn', 'pePlan2dBtn']) {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', openPlan2D);
  }
  document.getElementById('p2dModeDetail')?.addEventListener('click', () => setPlan2DMassOnly(false));
  document.getElementById('p2dModeMass')?.addEventListener('click', () => setPlan2DMassOnly(true));
  document.getElementById('p2dSetbackBtn')?.addEventListener('click', () => setPlan2DShowSetback(!plan2dShowSetback));
  document.getElementById('p2dSvg')?.addEventListener('click', downloadPlan2DSvg);
  document.getElementById('p2dPng')?.addEventListener('click', downloadPlan2DPng);
  document.getElementById('p2dPrint')?.addEventListener('click', printPlan2D);
  document.getElementById('p2dClose')?.addEventListener('click', closePlan2D);
  document.getElementById('plan2dModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closePlan2D();
  });
  addEventListener('keydown', e => {
    const m = document.getElementById('plan2dModal');
    if (e.key === 'Escape' && m && !m.hidden) closePlan2D();
  });

  window.buildPlan2DSvg = buildPlan2DSvg;
  window.setPlan2DMassOnly = setPlan2DMassOnly;
  window.setPlan2DShowSetback = setPlan2DShowSetback;
  window.openPlan2D = openPlan2D;
  window.closePlan2D = closePlan2D;
  window.downloadPlan2DSvg = downloadPlan2DSvg;
  window.downloadPlan2DPng = downloadPlan2DPng;
})();
