(() => {
  'use strict';
  const C = window.NoticeRouteCore, channel = 'notice-route-v1';
  const main = document.querySelector('main.main');
  let groups = [], source = null, selectedOfficer = '', frame = null, revision = 0, busy = false, requestID = 0, plan = null, signature = '', deferredSync = false;
  const pending = new Map();
  const make = (tag, text, cls) => {const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e;};
  const button = (text, action) => {const b = make('button', text); b.type = 'button'; b.onclick = action; return b;};
  const node = id => document.getElementById(id);
  const workspace = make('section'); workspace.id = 'routeWorkspace'; workspace.className = 'panel hide';
  workspace.innerHTML = `<div class="route-head"><h2>วางแผนส่งหมาย</h2><button type="button" id="routeBack">กลับหน้ารายการหมาย</button></div>
    <p class="route-note">เลือกเจ้าหน้าที่และหมายที่จะออกส่ง → ค้นพิกัดเดิม → ยืนยันจุด → จัดลำดับ 1 2 3 (สูงสุด 10 จุดต่อเที่ยว)</p>
    <div class="route-controls">
      <label>เจ้าหน้าที่<select id="routeOfficer"></select></label>
      <label>รูปแบบลำดับ<select id="routeMode"><option value="distance">ประหยัดระยะทาง</option><option value="urgent">หมายใกล้ครบกำหนดก่อน</option></select></label>
      <label>จุดเริ่มต้น<select id="routeOrigin"><option value="gps">ตำแหน่งปัจจุบัน</option><option value="custom">กำหนดจุด / พิกัดศาล</option></select></label>
      <label>ละติจูดจุดเริ่มต้น<input id="routeStartLat" inputmode="decimal" placeholder="เช่น 14.80"></label>
      <label>ลองจิจูดจุดเริ่มต้น<input id="routeStartLng" inputmode="decimal" placeholder="เช่น 100.65"></label>
    </div>
    <div class="route-actions"><button type="button" id="routeGPS">ใช้ตำแหน่งมือถือ</button><button type="button" id="routePickStart">เลือกจุดเริ่มบนแผนที่</button><label><input type="checkbox" id="routeReturn">กลับจุดเริ่มต้น</label></div>
    <div id="routeMessage" role="status" aria-live="polite">เข้าสู่ระบบพิกัดในกรอบด้านล่างด้วยบัญชีเดิม แล้วกดค้นพิกัด</div>
    <div class="route-actions"><button type="button" id="routeSelectAll">เลือกทั้งหมด</button><button type="button" id="routeSelectNone">ล้างที่เลือก</button><button type="button" id="routeResolve">ค้นพิกัดจากระบบเดิม</button><button type="button" id="routePlan" class="primary">จัดลำดับการเดินทาง</button></div>
    <div id="routeCount" class="small"></div><div id="routeStops"></div><div id="routeResults" class="route-results"></div>
    <p class="route-note">แผนที่ใช้บัญชีและสิทธิ์ของระบบพิกัดเดิม จุดจาก Longdo / หมู่บ้านเป็นจุดประมาณจนกว่าจะตรวจยืนยัน การวางแผนไม่เปลี่ยนสถานะส่งหมาย</p>
    <div id="routeMapHost"></div>`;
  main.append(workspace);
  const menu = make('div', undefined, 'route-menu');
  menu.append(button('วางแผนส่งหมาย', open));
  document.querySelector('.hero').after(menu);
  function message(text, error = false) {node('routeMessage').textContent = text; node('routeMessage').classList.toggle('error', error);}
  function clearPlan() {
    revision++; plan = null; node('routeResults').replaceChildren();
    if (frame) frame.contentWindow.postMessage({channel, id: String(++requestID), action: 'clear'}, location.origin);
  }
  function selected() {return groups.filter(g => g.selected);}
  function addresses() {return source ? source.rows.filter(r => r.oid === selectedOfficer && (source.role === 'ADMIN' || r.oid === source.oid)) : [];}
  function label(a) {return [a.house ? 'บ้าน ' + a.house : 'ไม่ระบุบ้านเลขที่', a.moo ? 'ม.' + a.moo : '', a.tambon ? 'ต.' + a.tambon : '', a.amphoe ? 'อ.' + a.amphoe : ''].filter(Boolean).join(' ');}
  function call(action, payload) {
    if (!frame) return Promise.reject(new Error('กรุณาเปิดเมนูแผนที่ก่อน'));
    const id = String(++requestID);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {pending.delete(id); reject(new Error('แผนที่ตอบกลับช้า ตรวจการเข้าสู่ระบบแล้วลองใหม่'));}, 90000);
      pending.set(id, {resolve, reject, timer});
      frame.contentWindow.postMessage({channel, id, action, payload}, location.origin);
    });
  }
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow || e.data?.channel !== channel) return;
    const p = pending.get(e.data.id); if (!p) return;
    clearTimeout(p.timer); pending.delete(e.data.id);
    e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.result);
  });
  async function run(task) {
    if (busy) return;
    busy = true;
    workspace.querySelectorAll('button,select,input').forEach(e => {e.disabled = true;});
    try {await task();} catch (e) {message(e.message || 'ดำเนินการไม่สำเร็จ', true);}
    finally {busy = false; workspace.querySelectorAll('button,select,input').forEach(e => {e.disabled = false;}); if (source?.role !== 'ADMIN') node('routeOfficer').disabled = true; if (deferredSync && source) {deferredSync = false; sync(source, selectedOfficer);}}
  }
  function loadGroups() {
    clearPlan(); signature = JSON.stringify(addresses()); groups = C.group(addresses()).map(g => ({...g, selected: false, point: null, candidates: []})); render();
  }
  function sync(fresh, officer) {
    if (!fresh) return;
    source = fresh;
    const options = source.role === 'ADMIN' ? source.officers : source.officers.filter(o => o.oid === source.oid);
    if (source.role !== 'ADMIN') selectedOfficer = source.oid;
    else if (!selectedOfficer || !options.some(o => o.oid === selectedOfficer)) selectedOfficer = officer || options[0]?.oid || '';
    node('routeOfficer').replaceChildren(...options.map(o => new Option(o.name, o.oid))); node('routeOfficer').value = selectedOfficer;
    node('routeOfficer').disabled = source.role !== 'ADMIN';
    const nextSignature = JSON.stringify(addresses());
    if (nextSignature !== signature && busy) {deferredSync = true; revision++; return;}
    if (nextSignature !== signature) {
      signature = nextSignature;
      const previous = new Map(groups.map(g => [g.key, g])); clearPlan();
      groups = C.group(addresses()).map(g => {const old = C.complete(g.address) ? previous.get(g.key) : null; return {...g, selected: old?.selected || false, point: old?.point || null, candidates: old?.candidates || []};}); render();
    }
  }
  function open() {
    if (!data) return;
    sync(data, pageOfficer);
    if (pageOfficer && selectedOfficer !== pageOfficer) {selectedOfficer = pageOfficer; node('routeOfficer').value = pageOfficer; loadGroups();}
    workspace.classList.remove('hide'); main.classList.add('route-open');
    if (!frame) {
      frame = make('iframe'); frame.title = 'ระบบพิกัดเดิมและแผนเส้นทางส่งหมาย'; frame.className = 'route-frame';
      frame.allow = 'geolocation; camera; clipboard-write; fullscreen'; frame.src = 'planner/map-client.html?v=20261205-1';
      node('routeMapHost').append(frame);
    }
    workspace.scrollIntoView({block: 'start'});
  }
  function close() {workspace.classList.add('hide'); main.classList.remove('route-open');}
  function accept(g, p) {clearPlan(); g.point = {...p}; render(); message('ยืนยันจุดแล้ว: ' + label(g.address));}
  async function search(g, kind) {
    await run(async () => {message('กำลังค้น' + (kind === 'longdo' ? ' Longdo…' : 'จุดหมู่บ้าน…'));
      g.candidates = await call('search', {address: g.address, kind}); g.point = null; clearPlan(); render();
      message(g.candidates.length ? 'ตรวจตำแหน่งแล้วกดยืนยันจุดที่ต้องการ' : 'ไม่พบพิกัด กรุณาปักหมุดเอง');});
  }
  function render() {
    const list = node('routeStops'); list.replaceChildren();
    node('routeCount').textContent = `${groups.length} ที่อยู่ / ${addresses().length} หมาย · เลือก ${selected().length} จุด · ยืนยันแล้ว ${selected().filter(g => g.point).length} จุด`;
    if (!groups.length) {list.append(make('p', 'ไม่มีหมายในมือของเจ้าหน้าที่นี้')); return;}
    groups.forEach(g => {
      const card = make('article', undefined, 'route-stop'), title = make('label', undefined, 'stop-title'), check = make('input'); check.type = 'checkbox'; check.checked = g.selected;
      check.onchange = () => {g.selected = check.checked; clearPlan(); render();};
      title.append(check, make('b', label(g.address))); card.append(title);
      card.append(make('div', g.rows.map(r => r.caseNo).join(' · ') + ' (' + g.rows.length + ' หมาย)' + (g.days === null ? ' · ไม่ทราบวันครบกำหนด' : ' · ' + g.days + ' วัน'), 'small'));
      const status = g.point ? 'ยืนยันแล้ว · ' + g.point.source + (g.point.quality === 'approximate' ? ' · จุดประมาณ ไม่ใช่พิกัดตัวบ้าน' : '') : g.candidates.length ? 'รอเลือกและยืนยันพิกัด' : 'ยังไม่ยืนยันพิกัด';
      card.append(make('div', status, 'route-quality' + (g.point ? ' confirmed' : '')));
      if (g.point?.quality === 'manual' && C.complete(g.address)) card.append(button('บันทึกเป็นพิกัดบ้านไว้ใช้ครั้งต่อไป', () => {
        if (!confirm('ยืนยันว่าตรวจสอบแล้วว่าจุดนี้เป็นตำแหน่งบ้านจริง ไม่ใช่จุดหมู่บ้านหรือบริเวณใกล้เคียง?')) return;
        run(async () => {await call('save', {address: g.address, point: g.point}); g.point = {...g.point, source: 'บันทึกในฐานพิกัดแล้ว', quality: 'existing'}; clearPlan(); render(); message('บันทึกพิกัดบ้านแล้ว สถานะส่งหมายคงเดิม');});
      }));
      if (g.selected) {
        const actions = make('div', undefined, 'route-actions');
        actions.append(button('ค้น Longdo', () => search(g, 'longdo')), button('จุดหมู่บ้าน / ใกล้เคียง', () => search(g, 'village')),
          button('ปักหมุดบนแผนที่', () => run(async () => {message('เลื่อนลงไปแตะจุดบ้านบนแผนที่'); frame.scrollIntoView({block: 'start'}); accept(g, await call('pick', {}));})));
        card.append(actions);
        const candidates = make('div', undefined, 'route-candidates');
        g.candidates.forEach(p => {const row = make('div', undefined, 'route-candidate'); row.append(make('span', p.label + ' · ' + p.lat.toFixed(6) + ', ' + p.lng.toFixed(6)), button('ดูจุด', () => run(async () => {await call('show', {point: p}); frame.scrollIntoView({block: 'start'});})), button(p.quality === 'approximate' ? 'ยืนยันใช้จุดประมาณ' : 'ยืนยันจุดนี้', () => accept(g, p))); candidates.append(row);});
        card.append(candidates);
        const manual = make('div', undefined, 'route-manual'), lat = make('input'), lng = make('input');
        lat.placeholder = 'ละติจูด'; lng.placeholder = 'ลองจิจูด'; lat.ariaLabel = 'ละติจูด ' + label(g.address); lng.ariaLabel = 'ลองจิจูด ' + label(g.address); lat.inputMode = lng.inputMode = 'decimal';
        manual.append(lat, lng, button('ใช้พิกัดที่กรอก', () => {const p = {lat: lat.value, lng: lng.value}; if (!C.coord(p)) return message('กรอกละติจูดและลองจิจูดให้ถูกต้อง', true); accept(g, {lat: Number(p.lat), lng: Number(p.lng), source: 'กรอกเอง', quality: 'manual'});})); card.append(manual);
      }
      list.append(card);
    });
  }
  async function gps() {
    if (!navigator.geolocation) throw new Error('อุปกรณ์นี้ไม่รองรับตำแหน่งปัจจุบัน ให้กำหนดจุดเริ่มบนแผนที่');
    const p = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('อ่านตำแหน่งไม่ได้ กรุณาอนุญาตตำแหน่งหรือกำหนดจุดเอง')), {enableHighAccuracy: true, timeout: 15000, maximumAge: 10000}));
    node('routeStartLat').value = p.coords.latitude; node('routeStartLng').value = p.coords.longitude; clearPlan();
    return {lat: p.coords.latitude, lng: p.coords.longitude};
  }
  function directions(point) {
    const u = new URL('https://www.google.com/maps/dir/'); u.searchParams.set('api', '1'); u.searchParams.set('destination', point.lat + ',' + point.lng); u.searchParams.set('travelmode', 'driving'); return u.href;
  }
  function results() {
    node('routeResults').replaceChildren(); if (!plan) return;
    const summary = make('p', (plan.estimated ? 'ลำดับประมาณ' : 'ลำดับตามเส้นทางถนน') + (plan.distanceMeters == null ? '' : ' · ' + (plan.distanceMeters / 1000).toFixed(1) + ' กม.') + (plan.durationSeconds ? ' · ประมาณ ' + Math.round(plan.durationSeconds / 60) + ' นาที' : '') + (plan.back ? ' · กลับจุดเริ่มต้น' : ''));
    node('routeResults').append(summary);
    plan.stops.forEach((g, i) => {
      const article = make('article'), content = make('div'); article.append(make('span', String(i + 1), 'route-number'));
      content.append(make('b', label(g.address)), make('small', g.rows.map(r => r.caseNo).join(' · ') + ' · ' + g.point.source + (g.point.quality === 'approximate' ? ' (จุดประมาณ)' : ''))); article.append(content);
      const link = make('a', 'นำทางจุดนี้'); link.href = directions(g.point); link.target = '_blank'; link.rel = 'noopener noreferrer'; article.append(link);
      if (i) article.append(button('เลื่อนขึ้น', () => reorder(i, -1)));
      if (i < plan.stops.length - 1) article.append(button('เลื่อนลง', () => reorder(i, 1)));
      node('routeResults').append(article);
    });
    if (plan.back) {const link = make('a', 'นำทางกลับจุดเริ่มต้น'); link.href = directions(plan.start); link.target = '_blank'; link.rel = 'noopener noreferrer'; node('routeResults').append(link);}
  }
  function reorder(i, delta) {run(async () => {
    const stops = [...plan.stops]; [stops[i], stops[i + delta]] = [stops[i + delta], stops[i]];
    const r = await call('plan', {start: plan.start, points: stops.map(g => ({...g.point, label: label(g.address), days: g.days})), back: plan.back, mode: 'manual'});
    plan = {...plan, ...r, stops}; results(); message('ปรับลำดับเองแล้ว ระยะทางเดิมถูกล้าง');
  });}
  node('routeBack').onclick = close;
  node('routeOfficer').onchange = () => {selectedOfficer = node('routeOfficer').value; loadGroups(); message('เลือกหมายที่จะออกส่ง แล้วค้นพิกัดเดิม');};
  node('routeSelectAll').onclick = () => {groups.forEach(g => {g.selected = true;}); clearPlan(); render();};
  node('routeSelectNone').onclick = () => {groups.forEach(g => {g.selected = false;}); clearPlan(); render();};
  node('routeGPS').onclick = () => run(async () => {await gps(); node('routeOrigin').value = 'custom'; message('ตั้งจุดเริ่มจากตำแหน่งมือถือแล้ว');});
  node('routePickStart').onclick = () => run(async () => {message('เลื่อนลงไปเลือกจุดเริ่มต้นบนแผนที่'); frame.scrollIntoView({block: 'start'}); const p = await call('pick', {}); node('routeStartLat').value = p.lat; node('routeStartLng').value = p.lng; node('routeOrigin').value = 'custom'; clearPlan(); message('ตั้งจุดเริ่มต้นแล้ว');});
  ['routeMode','routeOrigin','routeStartLat','routeStartLng','routeReturn'].forEach(id => node(id).addEventListener('input', clearPlan));
  node('routeResolve').onclick = () => run(async () => {
    const stops = selected(); if (!stops.length) throw new Error('กรุณาติ๊กเลือกหมายที่จะออกส่ง');
    message('กำลังค้นที่อยู่จากระบบพิกัดเดิม…');
    const resolved = await call('resolve', {addresses: stops.map(g => g.address)});
    if (!Array.isArray(resolved) || resolved.length !== stops.length) throw new Error('ข้อมูลพิกัดตอบกลับไม่ครบ กรุณาลองใหม่');
    clearPlan(); stops.forEach((g, i) => {g.candidates = resolved[i]; g.point = resolved[i].length === 1 ? {...resolved[i][0]} : null;}); render();
    message('พบพิกัดตรงที่อยู่ ' + stops.filter(g => g.point).length + '/' + stops.length + ' จุด · ที่ไม่พบให้ค้น Longdo / หมู่บ้าน / ปักหมุดเอง');
  });
  node('routePlan').onclick = () => run(async () => {
    const stops = selected();
    if (!stops.length || stops.length > 10) throw new Error('เลือก 1–10 จุดต่อเที่ยว โดยเอาเครื่องหมายเลือกออกจากจุดที่เหลือ');
    if (stops.some(g => !g.point)) throw new Error('ยังมีจุดที่ไม่ยืนยันพิกัด กรุณายืนยันให้ครบหรือเอาจุดนั้นออกก่อน');
    const start = node('routeOrigin').value === 'gps' ? await gps() : {lat: node('routeStartLat').value, lng: node('routeStartLng').value};
    if (!C.coord(start)) throw new Error('กรุณาระบุจุดเริ่มต้นให้ถูกต้อง');
    start.lat = Number(start.lat); start.lng = Number(start.lng);
    const back = node('routeReturn').checked, rev = revision;
    message('กำลังจัดลำดับการเดินทาง…');
    const r = await call('plan', {start, points: stops.map(g => ({...g.point, label: label(g.address), days: g.days})), back, mode: node('routeMode').value});
    if (revision !== rev || !C.permutation(r.order, stops.length)) {clearPlan(); throw new Error('รายการเปลี่ยนหรือผลลำดับไม่ครบ กรุณาคำนวณใหม่');}
    plan = {...r, start, back, stops: r.order.map(i => stops[i])}; results();
    message(r.fallbackReason || (r.estimated ? 'จัดลำดับตามเงื่อนไขแล้ว เส้นบนแผนที่เป็นเส้นประมาณ' : 'จัดลำดับตามเส้นทางถนนแล้ว'));
    node('routeResults').scrollIntoView({block: 'start'});
  });
  function reset() {
    close(); clearPlan(); source = null; groups = []; selectedOfficer = ''; signature = ''; deferredSync = false;
    for (const p of pending.values()) {clearTimeout(p.timer); p.reject(new Error('ออกจากระบบแล้ว'));} pending.clear();
    if (frame) {frame.remove(); frame = null;} node('routeStops').replaceChildren();
    ['pm_map_token_v11','pm_map_profile_v11','pm_map_user'].forEach(k => {try {sessionStorage.removeItem(k);} catch {}});
    ['pm_locs_v11','pm_locs_ts_v11','pm_locs_ver_v11','pm_locs_full_v11'].forEach(k => {try {localStorage.removeItem(k);} catch {}});
    node('routeStartLat').value = ''; node('routeStartLng').value = '';
  }
  window.NoticePlanner = {sync, reset};
})();
