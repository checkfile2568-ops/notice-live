(() => {
  'use strict';
  const C = window.NoticeRouteCore, channel = 'notice-route-v1';
  const main = document.querySelector('main.main');
  let groups = [], source = null, selectedOfficer = '', frame = null, revision = 0, busy = false, requestID = 0, plan = null, signature = '', deferredSync = false;
  const pending = new Map();
  // === จุดต่อยอด: ค่าตั้งต้นของเมนูวางแผน ===
  const URGENT_DAYS = 3;          // หมายที่เหลือ ≤ 3 วัน ถือเป็นหมายด่วน (โหมดอัตโนมัติ)
  const MAX_STOPS = 10;           // จุดต่อเที่ยว (ตรงกับข้อจำกัดของระบบแผนที่)
  const MAP_LEG_STOPS = 4;        // จุดต่อ 1 ลิงก์ Google Maps (เบราว์เซอร์มือถือรองรับจุดแวะ 3 จุด + ปลายทาง)
  const COURT_DEFAULT = null;     // ใส่พิกัดศาลจริงได้ เช่น {lat: 14.8, lng: 100.6}; ถ้าเป็น null ใช้ค่าที่กด "บันทึกเป็นจุดศาล"
  const COURT_KEY = 'notice_route_court_v1';
  let autoTimer = null, autoBusy = false, autoTries = 0, frameReady = false;
  const make = (tag, text, cls) => {const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e;};
  const button = (text, action) => {const b = make('button', text); b.type = 'button'; b.onclick = action; return b;};
  const node = id => document.getElementById(id);
  const workspace = make('section'); workspace.id = 'routeWorkspace'; workspace.className = 'panel hide';
  workspace.innerHTML = `<div class="route-head"><h2>วางแผนส่งหมาย</h2><button type="button" id="routeBack">กลับหน้ารายการหมาย</button></div>
    <p class="route-note">ระบบเลือกหมายใกล้ครบกำหนดไว้ให้ (สูงสุด 10 จุด) และค้นพิกัดให้อัตโนมัติ → ตรวจจุดที่ยังไม่ยืนยัน → กด “จัดลำดับการเดินทาง” → นำทาง / ส่งเข้า LINE</p>
    <div class="route-controls">
      <label>เจ้าหน้าที่<select id="routeOfficer"></select></label>
      <label>รูปแบบลำดับ<select id="routeMode"><option value="smart" selected>อัตโนมัติ (หมายด่วนก่อน แล้วประหยัดระยะ)</option><option value="distance">ประหยัดระยะทาง</option><option value="urgent">หมายใกล้ครบกำหนดก่อน</option></select></label>
      <label>จุดเริ่มต้น<select id="routeOrigin"><option value="gps">ตำแหน่งปัจจุบัน</option><option value="court">ศาล</option><option value="custom">กำหนดพิกัดเอง</option></select></label>
    </div>
    <details class="route-advanced"><summary>ขั้นสูง: กำหนดพิกัดจุดเริ่มเอง / ตั้งจุดศาล</summary>
      <div class="route-controls">
        <label>ละติจูดจุดเริ่มต้น<input id="routeStartLat" inputmode="decimal" placeholder="เช่น 14.80"></label>
        <label>ลองจิจูดจุดเริ่มต้น<input id="routeStartLng" inputmode="decimal" placeholder="เช่น 100.65"></label>
        <label>&nbsp;<button type="button" id="routeSaveCourt">บันทึกพิกัดนี้เป็นจุดศาล</button></label>
      </div>
    </details>
    <div class="route-actions"><button type="button" id="routeGPS">ใช้ตำแหน่งมือถือ</button><button type="button" id="routePickStart">เลือกจุดเริ่มบนแผนที่</button><label><input type="checkbox" id="routeReturn">กลับจุดเริ่มต้น</label></div>
    <div id="routeMessage" role="status" aria-live="polite">เข้าสู่ระบบพิกัดในกรอบแผนที่ด้านล่างครั้งเดียว ระบบจะค้นพิกัดให้อัตโนมัติ</div>
    <div class="route-actions"><button type="button" id="routeSelectAll">เลือกทั้งหมด</button><button type="button" id="routeSelectNone">ล้างที่เลือก</button><button type="button" id="routeResolve">ค้นพิกัดจากระบบเดิม</button><button type="button" id="routePlan" class="primary">จัดลำดับการเดินทาง</button></div>
    <div id="routeCount" class="small"></div><div id="routeStops"></div><div id="routeResults" class="route-results"></div>
    <p class="route-note">แผนที่ใช้บัญชีและสิทธิ์ของระบบพิกัดเดิม จุดจาก Longdo / หมู่บ้านเป็นจุดประมาณจนกว่าจะตรวจยืนยัน การวางแผนไม่เปลี่ยนสถานะส่งหมาย</p>
    <div id="routeMapHost"></div>`;
  main.append(workspace);
  // แสดงเมนูวางแผนเฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้น
  const menu = make('div', undefined, 'route-menu hide');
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
  function call(action, payload, wait = 90000) {
    if (!frame) return Promise.reject(new Error('กรุณาเปิดเมนูแผนที่ก่อน'));
    const id = String(++requestID);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {pending.delete(id); reject(new Error('แผนที่ตอบกลับช้า ตรวจการเข้าสู่ระบบแล้วลองใหม่'));}, wait);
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
  // เลือกหมายใกล้ครบกำหนดก่อน สูงสุด MAX_STOPS จุด (เมื่อยังไม่ได้เลือกอะไร)
  function autoSelect() {
    if (groups.some(g => g.selected)) return;
    [...groups].sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity)).slice(0, MAX_STOPS).forEach(g => {g.selected = true;});
  }
  function applyResolved(stops, resolved) {
    stops.forEach((g, i) => {g.candidates = resolved[i] || []; g.point = g.candidates.length === 1 && g.candidates[0].quality === 'existing' ? {...g.candidates[0]} : null;});
  }
  function resolveMessage(stops) {
    const likely = stops.filter(g => !g.point && g.candidates.some(p => p.quality === 'likely')).length;
    return 'พบพิกัดตรงที่อยู่ ' + stops.filter(g => g.point).length + '/' + stops.length + ' จุด' + (likely ? ' · มี “น่าจะใช่” ' + likely + ' จุด รอกดยืนยัน' : '') + ' · ที่ไม่พบให้ค้น Longdo / หมู่บ้าน / ปักหมุดเอง';
  }
  // ค้นพิกัดอัตโนมัติ: ลองซ้ำเงียบ ๆ จนกว่าผู้ใช้จะเข้าสู่ระบบในกรอบแผนที่ (สูงสุด ~5 นาที)
  function stopAuto() {if (autoTimer) clearInterval(autoTimer); autoTimer = null;}
  function startAuto() {stopAuto(); autoTries = 0; autoResolve(); autoTimer = setInterval(autoResolve, 6000);}
  async function autoResolve() {
    if (autoBusy || busy || !frame || !frameReady) return;
    if (++autoTries > 50) return stopAuto();
    const stops = selected().filter(g => !g.point && !g.candidates.length);
    if (!stops.length) return stopAuto();
    autoBusy = true;
    try {
      const resolved = await call('resolve', {addresses: stops.map(g => g.address)}, 20000);
      if (!Array.isArray(resolved) || resolved.length !== stops.length) return;
      const live = stops.filter(g => groups.includes(g));
      if (live.length !== stops.length) return;
      clearPlan(); applyResolved(stops, resolved); render(); stopAuto();
      message(resolveMessage(stops));
    } catch (e) {/* ยังไม่ได้เข้าสู่ระบบแผนที่ — ลองใหม่รอบถัดไป */}
    finally {autoBusy = false;}
  }
  function loadGroups() {
    clearPlan(); signature = JSON.stringify(addresses()); groups = C.group(addresses()).map(g => ({...g, selected: false, point: null, candidates: []})); autoSelect(); render();
    if (frame && !workspace.classList.contains('hide')) startAuto();
  }
  function sync(fresh, officer) {
    if (!fresh) return;
    source = fresh;
    menu.classList.toggle('hide', source.role !== 'ADMIN');
    if (source.role !== 'ADMIN') {close(); return;}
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
      groups = C.group(addresses()).map(g => {const old = C.complete(g.address) ? previous.get(g.key) : null; return {...g, selected: old?.selected || false, point: old?.point || null, candidates: old?.candidates || []};}); autoSelect(); render();
    }
  }
  function open() {
    if (!data || data.role !== 'ADMIN') return;
    sync(data, pageOfficer);
    if (pageOfficer && selectedOfficer !== pageOfficer) {selectedOfficer = pageOfficer; node('routeOfficer').value = pageOfficer; loadGroups();}
    workspace.classList.remove('hide'); main.classList.add('route-open');
    if (!frame) {
      frame = make('iframe'); frame.title = 'ระบบพิกัดเดิมและแผนเส้นทางส่งหมาย'; frame.className = 'route-frame';
      frameReady = false; frame.onload = () => {frameReady = true; autoResolve();};
      frame.allow = 'geolocation; camera; clipboard-write; fullscreen'; frame.src = 'planner/map-client.html?v=20261206-1';
      node('routeMapHost').append(frame);
    }
    workspace.scrollIntoView({block: 'start'});
    startAuto();
  }
  function close() {stopAuto(); workspace.classList.add('hide'); main.classList.remove('route-open');}
  function accept(g, p) {clearPlan(); g.point = {...p}; g.expanded = false; render(); message('ยืนยันจุดแล้ว: ' + label(g.address));}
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
      const status = g.point ? 'ยืนยันแล้ว · ' + g.point.source + (g.point.quality === 'approximate' ? ' · จุดประมาณ ไม่ใช่พิกัดตัวบ้าน' : g.point.quality === 'likely' ? ' · ที่อยู่ไม่ตรงทุกช่อง' : '') : g.candidates.some(p => p.quality === 'likely') ? 'พบพิกัดที่น่าจะใช่ — ตรวจแล้วกดยืนยัน' : g.candidates.length ? 'รอเลือกและยืนยันพิกัด' : 'ยังไม่ยืนยันพิกัด';
      card.append(make('div', status, 'route-quality' + (g.point ? ' confirmed' : '')));
      if (g.point?.quality === 'manual' && C.complete(g.address)) card.append(button('บันทึกเป็นพิกัดบ้านไว้ใช้ครั้งต่อไป', () => {
        if (!confirm('ยืนยันว่าตรวจสอบแล้วว่าจุดนี้เป็นตำแหน่งบ้านจริง ไม่ใช่จุดหมู่บ้านหรือบริเวณใกล้เคียง?')) return;
        run(async () => {await call('save', {address: g.address, point: g.point}); g.point = {...g.point, source: 'บันทึกในฐานพิกัดแล้ว', quality: 'existing'}; clearPlan(); render(); message('บันทึกพิกัดบ้านแล้ว สถานะส่งหมายคงเดิม');});
      }));
      // การ์ดที่ยืนยันจุดแล้วพับไว้ เหลือปุ่ม "เปลี่ยนจุด" (ลดการเลื่อนหน้าจอบนมือถือ)
      if (g.selected && g.point && !g.expanded) card.append(button('เปลี่ยนจุด', () => {g.expanded = true; render();}));
      else if (g.selected) {
        const actions = make('div', undefined, 'route-actions');
        actions.append(button('ค้น Longdo', () => search(g, 'longdo')), button('จุดหมู่บ้าน / ใกล้เคียง', () => search(g, 'village')),
          button('ปักหมุดบนแผนที่', () => run(async () => {message('เลื่อนลงไปแตะจุดบ้านบนแผนที่'); frame.scrollIntoView({block: 'start'}); accept(g, await call('pick', {}));})));
        card.append(actions);
        const candidates = make('div', undefined, 'route-candidates');
        g.candidates.forEach(p => {const row = make('div', undefined, 'route-candidate'); row.append(make('span', p.label + ' · ' + p.lat.toFixed(6) + ', ' + p.lng.toFixed(6)), button('ดูจุด', () => run(async () => {await call('show', {point: p}); frame.scrollIntoView({block: 'start'});})), button(p.quality === 'approximate' ? 'ยืนยันใช้จุดประมาณ' : p.quality === 'likely' ? 'ตรวจแล้ว ยืนยันจุดนี้' : 'ยืนยันจุดนี้', () => accept(g, p))); candidates.append(row);});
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
  function court() {
    try {const p = JSON.parse(localStorage.getItem(COURT_KEY) || 'null'); if (C.coord(p)) return {lat: Number(p.lat), lng: Number(p.lng)};} catch {}
    return C.coord(COURT_DEFAULT) ? {lat: Number(COURT_DEFAULT.lat), lng: Number(COURT_DEFAULT.lng)} : null;
  }
  const ll = p => Number(p.lat).toFixed(6) + ',' + Number(p.lng).toFixed(6);
  // ลิงก์นำทางต่อเนื่องหลายจุด แบ่งช่วงละ MAP_LEG_STOPS จุด (ต้นทางของช่วงถัดไป = ปลายทางช่วงก่อน)
  function routeLinks(p) {
    const pts = p.stops.map(g => g.point), all = p.back ? [...pts, p.start] : pts, out = [];
    let origin = p.start;
    for (let i = 0; i < all.length; i += MAP_LEG_STOPS) {
      const leg = all.slice(i, i + MAP_LEG_STOPS), u = new URL('https://www.google.com/maps/dir/');
      u.searchParams.set('api', '1'); u.searchParams.set('origin', ll(origin)); u.searchParams.set('destination', ll(leg[leg.length - 1]));
      if (leg.length > 1) u.searchParams.set('waypoints', leg.slice(0, -1).map(ll).join('|'));
      u.searchParams.set('travelmode', 'driving');
      const last = Math.min(i + leg.length, pts.length), toStart = p.back && i + leg.length === all.length;
      const range = i + 1 > pts.length ? 'กลับจุดเริ่มต้น' : 'จุด ' + (i + 1) + (last > i + 1 ? '–' + last : '') + (toStart ? ' แล้วกลับจุดเริ่มต้น' : '');
      out.push({text: (all.length > MAP_LEG_STOPS ? 'นำทางช่วงที่ ' + (out.length + 1) + ' (' + range + ')' : 'นำทางทั้งเส้นทาง (' + range + ')'), href: u.href});
      origin = leg[leg.length - 1];
    }
    return out;
  }
  function summaryText(p) {
    return (p.estimated ? 'ลำดับประมาณ' : 'ลำดับตามเส้นทางถนน') + (p.distanceMeters == null ? '' : ' · ' + (p.estimated ? 'ประมาณ ' : '') + (p.distanceMeters / 1000).toFixed(1) + ' กม.') + (p.durationSeconds ? ' · ประมาณ ' + Math.round(p.durationSeconds / 60) + ' นาที' : '') + (p.back ? ' · กลับจุดเริ่มต้น' : '');
  }
  // ข้อความสำหรับคัดลอก / ส่งเข้า LINE — ลิงก์ทุกบรรทัดกดนำทางได้ทันทีใน LINE
  function shareText(p) {
    const officer = source?.officers?.find(o => o.oid === selectedOfficer)?.name || '';
    const date = new Date().toLocaleDateString('th-TH', {day: 'numeric', month: 'long', year: 'numeric'});
    const lines = ['🚗 แผนส่งหมาย ' + date, officer ? 'เจ้าหน้าที่: ' + officer : '', summaryText(p) + ' · ' + p.stops.length + ' จุด', ''].filter((x, i) => x || i === 3);
    p.stops.forEach((g, i) => {
      lines.push((i + 1) + '. ' + label(g.address) + (g.point.quality === 'approximate' ? ' (จุดประมาณ)' : ''));
      lines.push('   ' + g.rows.map(r => r.caseNo).join(', ') + ' · ' + g.rows.length + ' หมาย' + (g.days === null ? '' : ' · เหลือ ' + g.days + ' วัน'));
      lines.push('   📍 ' + directions(g.point));
      lines.push('');
    });
    lines.push('🧭 นำทางต่อเนื่อง');
    routeLinks(p).forEach(l => lines.push(l.text + '\n' + l.href));
    return lines.join('\n');
  }
  async function copyText(text) {
    try {await navigator.clipboard.writeText(text); return true;} catch {}
    const t = make('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:-1000px'; document.body.append(t); t.select();
    let ok = false; try {ok = document.execCommand('copy');} catch {} t.remove(); return ok;
  }
  function directions(point) {
    const u = new URL('https://www.google.com/maps/dir/'); u.searchParams.set('api', '1'); u.searchParams.set('destination', point.lat + ',' + point.lng); u.searchParams.set('travelmode', 'driving'); return u.href;
  }
  function results() {
    node('routeResults').replaceChildren(); if (!plan) return;
    const summary = make('p', summaryText(plan));
    node('routeResults').append(summary);
    const share = make('div', undefined, 'route-share');
    share.append(button('📋 คัดลอกข้อความ', async () => message(await copyText(shareText(plan)) ? 'คัดลอกข้อความแล้ว วางในแชตได้เลย' : 'คัดลอกไม่สำเร็จ กรุณาลองใหม่', false)));
    const line = make('a', 'ส่งเข้า LINE', 'route-line'); line.href = 'https://line.me/R/share?text=' + encodeURIComponent(shareText(plan)); line.target = '_blank'; line.rel = 'noopener noreferrer'; share.append(line);
    if (navigator.share) share.append(button('แชร์…', async () => {try {await navigator.share({title: 'แผนส่งหมาย', text: shareText(plan)});} catch {}}));
    node('routeResults').append(share);
    const legs = make('div', undefined, 'route-legs');
    routeLinks(plan).forEach(l => {const a = make('a', '🧭 ' + l.text, 'route-leg'); a.href = l.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; legs.append(a);});
    node('routeResults').append(legs);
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
    stopAuto(); clearPlan(); applyResolved(stops, resolved); render();
    message(resolveMessage(stops));
  });
  node('routePlan').onclick = () => run(async () => {
    const stops = selected();
    if (!stops.length || stops.length > MAX_STOPS) throw new Error('เลือก 1–' + MAX_STOPS + ' จุดต่อเที่ยว โดยเอาเครื่องหมายเลือกออกจากจุดที่เหลือ');
    if (stops.some(g => !g.point)) throw new Error('ยังมีจุดที่ไม่ยืนยันพิกัด กรุณายืนยันให้ครบหรือเอาจุดนั้นออกก่อน');
    const origin = node('routeOrigin').value;
    if (origin === 'court' && !court()) throw new Error('ยังไม่ได้ตั้งจุดศาล: ขณะอยู่ที่ศาลกด “ใช้ตำแหน่งมือถือ” แล้วเปิด “ขั้นสูง” กด “บันทึกพิกัดนี้เป็นจุดศาล”');
    const start = origin === 'gps' ? await gps() : origin === 'court' ? court() : {lat: node('routeStartLat').value, lng: node('routeStartLng').value};
    if (!C.coord(start)) throw new Error('กรุณาระบุจุดเริ่มต้นให้ถูกต้อง');
    start.lat = Number(start.lat); start.lng = Number(start.lng);
    const back = node('routeReturn').checked, rev = revision;
    message('กำลังจัดลำดับการเดินทาง…');
    const pts = stops.map(g => ({...g.point, label: label(g.address), days: g.days}));
    // โหมดอัตโนมัติ: มีหมายด่วน → หมายด่วนก่อน (เรียงใกล้สุด) แล้วที่เหลือเรียงใกล้สุด; ไม่มีหมายด่วน → ใช้เส้นทางถนนประหยัดระยะ
    let mode = node('routeMode').value, pre = null;
    if (mode === 'smart') {const urgent = pts.map((_, i) => i).filter(i => typeof pts[i].days === 'number' && pts[i].days <= URGENT_DAYS); if (urgent.length) {pre = smartOrder(start, pts, urgent); mode = 'manual';} else mode = 'distance';}
    const r = await call('plan', {start, points: pre ? pre.map(i => pts[i]) : pts, back, mode});
    if (revision !== rev || !C.permutation(r.order, stops.length)) {clearPlan(); throw new Error('รายการเปลี่ยนหรือผลลำดับไม่ครบ กรุณาคำนวณใหม่');}
    const order = pre ? r.order.map(k => pre[k]) : r.order;
    if (pre) {r.estimated = true; r.distanceMeters = estimate(start, order.map(i => pts[i]), back);}
    plan = {...r, start, back, stops: order.map(i => stops[i])}; results();
    message(pre ? 'จัดลำดับแล้ว: หมายด่วน (เหลือ ≤ ' + URGENT_DAYS + ' วัน) ขึ้นก่อน แล้วเรียงตามระยะทาง · กดนำทาง หรือส่งเข้า LINE ได้เลย' : r.fallbackReason || (r.estimated ? 'จัดลำดับตามเงื่อนไขแล้ว เส้นบนแผนที่เป็นเส้นประมาณ' : 'จัดลำดับตามเส้นทางถนนแล้ว'));
    node('routeResults').scrollIntoView({block: 'start'});
  });
  function smartOrder(start, pts, urgent) {
    const rest = pts.map((_, i) => i).filter(i => !urgent.includes(i));
    const a = C.approximate(start, urgent.map(i => pts[i]), false).order.map(k => urgent[k]);
    const from = pts[a[a.length - 1]];
    const b = rest.length ? C.approximate(from, rest.map(i => pts[i]), false).order.map(k => rest[k]) : [];
    return [...a, ...b];
  }
  function estimate(start, ordered, back) {
    let c = start, n = 0; ordered.forEach(p => {n += C.km(c, p); c = p;}); if (back) n += C.km(c, start);
    return n * 1000 * 1.3;
  }
  node('routeSaveCourt').onclick = () => {
    const p = {lat: node('routeStartLat').value, lng: node('routeStartLng').value};
    if (!C.coord(p)) return message('กรอกหรือกด “ใช้ตำแหน่งมือถือ” ให้มีพิกัดก่อน แล้วจึงบันทึกเป็นจุดศาล', true);
    try {localStorage.setItem(COURT_KEY, JSON.stringify({lat: Number(p.lat), lng: Number(p.lng)}));} catch {return message('บันทึกจุดศาลในเครื่องนี้ไม่ได้', true);}
    node('routeOrigin').value = 'court'; clearPlan(); message('บันทึกจุดศาลในเครื่องนี้แล้ว ครั้งต่อไปเลือก “ศาล” ได้ทันที');
  };
  function reset() {
    close(); clearPlan(); source = null; groups = []; selectedOfficer = ''; signature = ''; deferredSync = false;
    for (const p of pending.values()) {clearTimeout(p.timer); p.reject(new Error('ออกจากระบบแล้ว'));} pending.clear();
    if (frame) {frame.remove(); frame = null;} frameReady = false; node('routeStops').replaceChildren();
    ['pm_map_token_v11','pm_map_profile_v11','pm_map_user'].forEach(k => {try {sessionStorage.removeItem(k);} catch {}});
    ['pm_locs_v11','pm_locs_ts_v11','pm_locs_ver_v11','pm_locs_full_v11'].forEach(k => {try {localStorage.removeItem(k);} catch {}});
    node('routeStartLat').value = ''; node('routeStartLng').value = '';
  }
  window.NoticePlanner = {sync, reset};
})();
