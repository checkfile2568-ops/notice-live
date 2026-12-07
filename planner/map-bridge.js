/* Same-origin bridge to the unchanged authenticated map service. */
(() => {
  'use strict';
  const C = window.NoticeRouteCore, channel = 'notice-route-v1';
  let pickHandler = null;
  const rpc = (fn, ...args) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('แผนที่ตอบกลับช้า กรุณาลองใหม่')), 65000);
    google.script.run.withSuccessHandler(r => {clearTimeout(timer); resolve(r);})
      .withFailureHandler(e => {clearTimeout(timer); _needLogin(e); reject(new Error(e.message || 'เชื่อมต่อแผนที่ไม่สำเร็จ'));})[fn](...args);
  });
  async function authenticated() {
    if (!S.authUser || !S.booted) throw new Error('กรุณาเข้าสู่ระบบพิกัดในกรอบแผนที่ก่อน');
    const session = await rpc('getSessionStatus', S.authUser);
    if (!session || !session.ok) {_needLogin(new Error('AUTH_REQUIRED')); throw new Error('กรุณาเข้าสู่ระบบพิกัดอีกครั้ง');}
  }
  async function openMap() {
    await ensureLeaflet(); goPage('map');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!S.map) initMap();
    S.map.invalidateSize();
  }
  function clearPick() {
    if (pickHandler && S.map) S.map.off('click', pickHandler);
    pickHandler = null;
    const hint = document.getElementById('noticePickHint'); if (hint) hint.remove();
  }
  function draw(start, points, result, back) {
    S.routePoints = points; S.routeStart = start;
    S.routePlan = {distanceMeters: result.distanceMeters, durationSeconds: result.durationSeconds || null,
      polyline: result.encodedPolyline ? _decodeGooglePolyline(result.encodedPolyline) : [[start.lat,start.lng], ...points.map(p => [p.lat,p.lng]), ...(back ? [[start.lat,start.lng]] : [])],
      returnToStart: back, originInPoints: false, estimated: !!result.estimated};
    refreshRouteMarkers(); drawRouteLine();
    // Keep the legacy manual-route controls closed; the parent owns these stops.
    closeRoutePanel();
  }
  const actions = {
    async save(payload) {
      const {address: a, point: p} = payload;
      if (!a || !C.complete(a) || !C.coord(p) || p.quality !== 'manual') throw new Error('บันทึกได้เฉพาะพิกัดที่ปักหรือกรอกเองและที่อยู่ครบถ้วน');
      const fresh = await rpc('getBootData', S.authUser, '', true); _applyBoot(fresh);
      if (C.matches(a, S.locs).length) throw new Error('ที่อยู่นี้มีพิกัดเดิมแล้ว กรุณาตรวจหรือแก้ไขผ่านเมนูแผนที่เดิม');
      const result = await rpc('addLocation', {_user: S.authUser, houseNum: a.house, moo: a.moo, tambon: a.tambon, amphoe: a.amphoe,
        lat: Number(p.lat), lng: Number(p.lng), note: 'ผู้ใช้ยืนยันพิกัดตัวบ้านจากเมนูวางแผนส่งหมาย', captureMethod: 'manual', capturedAt: new Date().toISOString(), accuracyM: null});
      if (!result?.id || result?.ok === false || result?.error) throw new Error(result?.message || 'ยังยืนยันผลบันทึกพิกัดไม่ได้ กรุณาตรวจในระบบแผนที่ก่อนลองบันทึกซ้ำ');
      return {saved: true};
    },
    async resolve(payload) {
      if (!Array.isArray(payload.addresses) || payload.addresses.length > 250) throw new Error('เลือกได้ไม่เกิน 250 ที่อยู่ต่อครั้ง');
      const fresh = await rpc('getBootData', S.authUser, '', true); _applyBoot(fresh);
      // ไม่พบพิกัดตรงทุกช่อง → เสนอ "น่าจะใช่" ให้ผู้ใช้ยืนยันเอง (ไม่ยืนยันอัตโนมัติ)
      return payload.addresses.map(address => {const exact = C.matches(address, S.locs); return exact.length ? exact : C.likely(address, S.locs);});
    },
    async search(payload) {
      const a = payload.address;
      if (!a || !C.area(a.tambon) || !C.area(a.amphoe)) throw new Error('ต้องมีตำบลและอำเภอก่อนค้นพื้นที่ใกล้เคียง');
      if (payload.kind === 'longdo') {
        const r = await rpc('longdoSearch', S.authUser, {hn: a.house, moo: a.moo, tb: a.tambon, amp: a.amphoe});
        if (!r || !r.ok) throw new Error(r?.message || 'Longdo ยังไม่พร้อมใช้งานหรือไม่พบพิกัด');
        return (r.results || []).filter(C.coord).slice(0, 10).map(p => ({lat: Number(p.lat), lng: Number(p.lng), label: p.name || p.address || 'ผลค้น Longdo', source: 'Longdo', quality: 'approximate'}));
      }
      await ensureVillages(true);
      return (S.vil?.rows || []).filter(v => C.coord(v) && C.area(v.tambon) === C.area(a.tambon) && C.area(v.amphoe) === C.area(a.amphoe) && (!C.moo(a.moo) || C.moo(v.moo) === C.moo(a.moo)))
        .slice(0, 20).map(v => ({lat: Number(v.lat), lng: Number(v.lng), label: 'จุดหมู่บ้าน ' + v.name + ' ม.' + v.moo, source: 'หมู่บ้าน', quality: 'approximate'}));
    },
    async show(payload) {
      if (!C.coord(payload.point)) throw new Error('พิกัดไม่ถูกต้อง');
      await openMap(); S.map.setView([Number(payload.point.lat), Number(payload.point.lng)], 18); return true;
    },
    async pick() {
      await openMap(); clearPick(); closeRoutePanel(); cancelAddPin();
      const hint = document.createElement('div'); hint.id = 'noticePickHint';
      hint.style.cssText = 'position:fixed;top:54px;left:10px;right:10px;z-index:2500;background:#fff3cd;padding:12px;border-radius:12px;text-align:center';
      hint.textContent = 'แตะตำแหน่งบ้านบนแผนที่หนึ่งครั้ง'; document.body.append(hint);
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {clearPick(); reject(new Error('หมดเวลาปักหมุด กรุณาลองใหม่'));}, 60000);
        pickHandler = e => {clearTimeout(timeout); clearPick(); resolve({lat: e.latlng.lat, lng: e.latlng.lng, label: 'จุดที่เลือกบนแผนที่', source: 'ปักหมุดเอง', quality: 'manual'});};
        S.map.on('click', pickHandler);
      });
    },
    async plan(payload) {
      const {start, points, back, mode} = payload;
      if (!C.coord(start) || !Array.isArray(points) || !points.length || points.length > 10 || !points.every(C.coord)) throw new Error('ต้องมีจุดเริ่มต้นและจุดส่งหมาย 1–10 จุดที่พิกัดถูกต้อง');
      let r;
      if (mode === 'urgent' || mode === 'manual') {
        const order = points.map((_, i) => i);
        if (mode === 'urgent') order.sort((a, b) => (points[a].days ?? Infinity) - (points[b].days ?? Infinity) || C.km(start, points[a]) - C.km(start, points[b]));
        r = {order, estimated: true, distanceMeters: null};
      } else {
        try {
          const road = await rpc('planOptimizedRoute', {start, points: points.map(p => ({lat: p.lat, lng: p.lng})), returnToStart: !!back, _user: S.authUser});
          const order = road?.orderedIndexes?.map(Number);
          if (!road?.ok || !C.permutation(order, points.length)) throw new Error(road?.message || 'ผลเส้นทางไม่ครบทุกจุด');
          r = {...road, order, estimated: false};
        } catch (e) {
          if (/AUTH_REQUIRED/.test(e.message)) throw e;
          r = {...C.approximate(start, points, back), fallbackReason: 'บริการเส้นทางถนนไม่พร้อม ใช้ลำดับประมาณจากระยะเส้นตรง'};
        }
      }
      await openMap(); draw(start, r.order.map(i => points[i]), r, back);
      return {order: r.order, estimated: r.estimated, distanceMeters: r.distanceMeters, durationSeconds: r.durationSeconds || null, fallbackReason: r.fallbackReason || ''};
    }
  };
  window.addEventListener('message', async event => {
    if (event.origin !== location.origin || event.source !== parent || parent === window || event.data?.channel !== channel) return;
    const {id, action, payload} = event.data;
    if (action === 'clear') {clearPick(); clearRoute(); return;}
    if (typeof id !== 'string' || !Object.hasOwn(actions, action)) return;
    const reply = value => parent.postMessage({channel, id, ...value}, location.origin);
    try {await authenticated(); reply({result: await actions[action](payload || {})});}
    catch (e) {reply({error: String(e.message || 'เชื่อมต่อไม่สำเร็จ')});}
  });
  if (parent !== window) parent.postMessage({channel, ready: true}, location.origin);
})();
