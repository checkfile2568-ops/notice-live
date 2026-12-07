/* Pure address matching and planning helpers; no case data is persisted. */
(function (root) {
  'use strict';
  const digits = s => String(s ?? '').replace(/[๐-๙]/g, d => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)));
  const clean = s => digits(s).normalize('NFC').replace(/\s+/g, '').trim();
  const house = s => clean(s).replace(/^(บ้านเลขที่|บ้าน|เลขที่)/, '');
  const moo = s => clean(s).replace(/^(หมู่ที่|หมู่|ม\.)/, '').replace(/^0+(?=\d)/, '');
  const area = s => clean(s).replace(/^(จังหวัด|ตำบล|อำเภอ|แขวง|เขต|ต\.|อ\.|จ\.)/, '');
  const complete = a => [house(a.house), moo(a.moo), area(a.tambon), area(a.amphoe)].every(x => x && !['-', '—', 'ไม่ระบุ'].includes(x));
  const key = a => JSON.stringify([house(a.house), moo(a.moo), area(a.tambon), area(a.amphoe)]);
  const coord = p => p && p.lat !== null && p.lng !== null && String(p.lat).trim() !== '' && String(p.lng).trim() !== '' && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)) && Math.abs(Number(p.lat)) <= 90 && Math.abs(Number(p.lng)) <= 180 && !(Number(p.lat) === 0 && Number(p.lng) === 0);
  function group(rows) {
    const out = new Map();
    rows.forEach((r, i) => {
      // Incomplete addresses must never merge unrelated notices.
      const k = complete(r) ? key(r) : 'incomplete:' + i;
      if (!out.has(k)) out.set(k, {key: k, address: {house: r.house || '', moo: r.moo || '', tambon: r.tambon || '', amphoe: r.amphoe || ''}, rows: [], days: null});
      const g = out.get(k); g.rows.push(r);
      if (typeof r.days === 'number' && Number.isFinite(r.days)) g.days = g.days === null ? r.days : Math.min(g.days, r.days);
    });
    return [...out.values()];
  }
  function matches(a, locations) {
    if (!complete(a)) return [];
    const seen = new Set();
    return locations.filter(l => {
      if (!coord(l) || key(a) !== key({house: l.houseNum, moo: l.moo, tambon: l.tambon, amphoe: l.amphoe})) return false;
      const k = Number(l.lat).toFixed(6) + ',' + Number(l.lng).toFixed(6);
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).map(l => ({lat: Number(l.lat), lng: Number(l.lng), label: 'พิกัดในระบบเดิม', source: l.source || 'เดิม', quality: 'existing'}));
  }
  // === จุดต่อยอด: การจับคู่ขั้นที่ 2 (น่าจะใช่) — ใช้เมื่อไม่พบพิกัดตรงทุกช่อง ต้องให้ผู้ใช้กดยืนยันเองเสมอ ===
  function likely(a, locations) {
    const h = house(a.house), m = moo(a.moo), t = area(a.tambon), d = area(a.amphoe);
    if (!h || !m || ['-', '—', 'ไม่ระบุ'].includes(h) || (!t && !d)) return [];
    const seen = new Set();
    return locations.filter(l => {
      if (!coord(l) || house(l.houseNum) !== h || moo(l.moo) !== m) return false;
      const lt = area(l.tambon), ld = area(l.amphoe);
      if (!((t && lt === t) || (d && ld === d))) return false;
      const k = Number(l.lat).toFixed(6) + ',' + Number(l.lng).toFixed(6);
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 5).map(l => ({lat: Number(l.lat), lng: Number(l.lng), label: 'น่าจะใช่: บ้าน ' + (l.houseNum || '') + ' ม.' + (l.moo || '') + ' ต.' + (l.tambon || '-') + ' อ.' + (l.amphoe || '-'), source: l.source || 'เดิม (ที่อยู่ไม่ตรงทุกช่อง)', quality: 'likely'}));
  }
  function km(a, b) {
    const rad = Math.PI / 180, dlat = (b.lat - a.lat) * rad, dlng = (b.lng - a.lng) * rad;
    const h = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  }
  function approximate(start, points, back) {
    const remaining = points.map((_, i) => i), order = []; let cur = start;
    while (remaining.length) {
      let best = 0;
      remaining.forEach((j, i) => {if (km(cur, points[j]) < km(cur, points[remaining[best]])) best = i;});
      const j = remaining.splice(best, 1)[0]; order.push(j); cur = points[j];
    }
    const distance = ord => {let c = start, n = 0; for (const j of ord) {n += km(c, points[j]); c = points[j];} return n + (back ? km(c, start) : 0);};
    let best = distance(order);
    for (let pass = 0; pass < 50; pass++) {
      let changed = false;
      for (let i = 0; i < order.length - 1; i++) for (let j = i + 1; j < order.length; j++) {
        const next = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)], d = distance(next);
        if (d < best - 1e-9) {order.splice(0, order.length, ...next); best = d; changed = true;}
      }
      if (!changed) break;
    }
    return {order, distanceMeters: best * 1000 * 1.3, estimated: true};
  }
  const permutation = (order, n) => Array.isArray(order) && order.length === n && new Set(order).size === n && order.every(i => Number.isInteger(i) && i >= 0 && i < n);
  const api = {digits, house, moo, area, complete, key, coord, group, matches, likely, km, approximate, permutation};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NoticeRouteCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
