/** Metadata only. The source workbook is read-only. */
function importTime_(value) {
  if (value instanceof Date) return isNaN(value) ? '' : Utilities.formatDate(value, TZ, "yyyy-MM-dd'T'HH:mm:ss");
  const s = txt_(value);
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$/.test(s)) return '';
  const d = new Date(s + 'Z');
  return !isNaN(d) && d.toISOString().slice(0, 19) === s ? s : '';
}
function freshnessState_() {
  try { return JSON.parse(props_().getProperty('SOURCE_DATA_STATE_V1') || 'null'); } catch (_) { return null; }
}
function sourceFreshness_(notices, officers, batches, syncedAt) {
  const fields = ['notice_uid','officer_id','case_no','notice_kind','pay_type','issued_date','delivered_date','reported_date','status','house_no','moo','tambon','amphoe'];
  const normalized = v => v instanceof Date ? importTime_(v) : txt_(v);
  // Exclude countdowns, sync times and batch IDs: they may change without new source data.
  const rows = notices.map(r => fields.map(k => normalized(r[k]))).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const people = officers.map(o => [txt_(o.officer_id),txt_(o.first_name),txt_(o.last_name),truth_(o.active)]).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const hash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([rows,people]), Utilities.Charset.UTF_8));
  const latestImportAt = batches.filter(b => txt_(b.status) === 'CONFIRMED' && ['ISSUE','RESULT','INHAND'].includes(txt_(b.kind))).map(b => importTime_(b.imported_at)).sort().pop() || '';
  const previous = freshnessState_();
  let updatedAt = previous && previous.updatedAt || '';
  if (!previous) updatedAt = latestImportAt; // Never label an unknown historical import as today.
  else if (previous.hash !== hash) updatedAt = latestImportAt && latestImportAt > (previous.latestImportAt || '') ? latestImportAt : syncedAt;
  return {hash, updatedAt, latestImportAt};
}
function refreshDataTimestamp() {
  syncJob_();
  const state = freshnessState_();
  if (!state) throw new Error('Data freshness not initialized');
  console.log(JSON.stringify({dataUpdatedAt:state.updatedAt,hash:state.hash}));
}
