// ============================================================
// AUNT CAROL'S SAUCE — SUPABASE DATA LAYER  v3
// The app's ONLY live data source — stores/deliveries/sales are read
// from and written to Supabase exclusively. Still mirrors writes to
// the old Google Sheet too (best effort, one-way, non-blocking) so it
// keeps working as a human-readable backup/export — but the app never
// reads from Sheets, which is what avoids per-device sync conflicts.
//
// v3 change: added sheetDeleteSale (Supabase-backed) — previously the
// app only guarded a call to this function with typeof, so deletes on
// the Sales tab were never actually persisted anywhere.
// ============================================================

const SUPABASE_URL = 'https://fsyypypudlaaretqkzwj.supabase.co';
const SUPABASE_KEY = 'sb_publishable_PjS3uIMy8vKwRyGnwcKJuQ_jLceCG03';

const SHEET_CONFIGURED = true; // gates sync-dot/boot behavior in app-logic.js
const SHEET_URL = '';          // paste your EXISTING Apps Script URL here to keep the write-only backup mirror; leave blank to skip it entirely

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ── Connection test / sync indicator ──────────────────────────
async function testSheetConnection() {
  setSyncStatus('busy', 'Connecting…');
  try {
    const { error } = await sb.from('stores').select('store_id').limit(1);
    if (error) throw error;
    setSyncStatus('ok', 'Connected');
  } catch (e) {
    console.error('Supabase connection failed:', e);
    setSyncStatus('err', 'Connection failed');
  }
}

function setSyncStatus(state, label) {
  const dot = document.getElementById('sync-dot');
  const text = document.getElementById('sync-lbl');
  if (dot) dot.className = 'sync-dot ' + state; // ok | busy | err
  if (text) text.textContent = label || '';
}

// ── Best-effort, write-only mirror to the old Google Sheet ─────
// Fire-and-forget: never awaited by anything that matters, never
// allowed to throw out to a caller, never used as a read source.
function mirrorToSheet(action, payload) {
  if (!SHEET_URL) return;
  fetch(SHEET_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' }, // avoids a CORS preflight on Apps Script
    body: JSON.stringify({ action, ...payload }),
  }).catch(e => console.warn('Sheet mirror failed (non-fatal):', action, e));
}

// ── Save failures must be visible ─────────────────────────────
// Shows a red banner that stays up until tapped, so a write the
// database rejected can never look like it was saved.
function reportSaveError(what, e) {
  console.error(`${what} failed to save:`, e);
  setSyncStatus('err', 'Not saved');
  let el = document.getElementById('save-error-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'save-error-banner';
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:10001;background:#b91c1c;' +
      'color:#fff;padding:12px 16px;font-size:14px;font-weight:600;text-align:center;cursor:pointer;';
    el.onclick = () => el.remove();
    document.body.appendChild(el);
  }
  el.textContent = `⚠️ ${what} was NOT saved: ${e?.message || e}. Check your connection and try again. (Tap to dismiss)`;
}

// deliveries.store_id must match a row in the stores table. Stores that
// only exist in data.js would be rejected, so add the row if it's
// missing (never overwrites an existing store's stock).
async function ensureStoreRow(storeId) {
  const s = stores[storeId];
  if (!s) return;
  const { error } = await sb.from('stores')
    .upsert(storeToRow(storeId, s), { onConflict: 'store_id', ignoreDuplicates: true });
  if (error) throw error;
}

// ── Field mapping: JS camelCase <-> Postgres snake_case ────────
function deliveryToRow(d) {
  return {
    id: d.id, store_id: String(d.storeId), addr: d.addr, city: d.city, zip: d.zip,
    spicy: d.spicy, mild: d.mild, driver: d.driver, date: d.date,
    status: d.status, notes: d.notes,
    applied_spicy: d.appliedSpicy || 0, applied_mild: d.appliedMild || 0,
    created_at: d.createdAt, updated_at: d.updatedAt,
  };
}
function rowToDelivery(r) {
  return {
    id: r.id, storeId: Number(r.store_id), addr: r.addr, city: r.city, zip: r.zip,
    spicy: r.spicy, mild: r.mild, driver: r.driver, date: r.date,
    status: r.status, notes: r.notes,
    appliedSpicy: r.applied_spicy, appliedMild: r.applied_mild,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
function saleToRow(s) {
  return {
    delivery_id: s.deliveryId, store_id: String(s.storeId), addr: s.addr, city: s.city, zip: s.zip,
    driver: s.driver, date: s.date,
    spicy_cases: s.spicyCases, mild_cases: s.mildCases, total_cases: s.totalCases,
    spicy_units: s.spicyUnits, mild_units: s.mildUnits,
    revenue: s.revenue, cogs: s.cogs, delivery_fee: s.deliveryFee, gross_profit: s.grossProfit,
    recorded_at: s.recordedAt,
  };
}
function rowToSale(r) {
  return {
    deliveryId: r.delivery_id, storeId: Number(r.store_id), addr: r.addr, city: r.city, zip: r.zip,
    driver: r.driver, date: r.date,
    spicyCases: r.spicy_cases, mildCases: r.mild_cases, totalCases: r.total_cases,
    spicyUnits: r.spicy_units, mildUnits: r.mild_units,
    revenue: r.revenue, cogs: r.cogs, deliveryFee: r.delivery_fee, grossProfit: r.gross_profit,
    recordedAt: r.recorded_at,
  };
}
function storeToRow(storeId, s) {
  return {
    store_id: String(storeId), addr: s.addr, city: s.city, zip: s.zip,
    s_may: s.S_may || 0, m_may: s.M_may || 0, s_jun: s.S_jun || 0, m_jun: s.M_jun || 0,
    last_restocked_at: s.lastRestockedAt || null, last_restock_note: s.lastRestockNote || null,
  };
}
function rowToStore(r) {
  return {
    storeId: r.store_id, addr: r.addr, city: r.city, zip: r.zip,
    S_may: r.s_may, M_may: r.m_may, S_jun: r.s_jun, M_jun: r.m_jun,
    lastRestockedAt: r.last_restocked_at, lastRestockNote: r.last_restock_note,
  };
}

// ── Stores ──────────────────────────────────────────────────
async function supabaseGetStores() {
  try {
    const { data, error } = await sb.from('stores').select('*');
    if (error) throw error;
    return (data || []).map(rowToStore);
  } catch (e) {
    console.error('supabaseGetStores failed:', e);
    return [];
  }
}

async function sheetAddStore(storeObj) {
  const { storeId, ...rest } = storeObj;
  const row = storeToRow(storeId, rest);
  try {
    const { error } = await sb.from('stores').upsert(row, { onConflict: 'store_id' });
    if (error) throw error;
  } catch (e) {
    reportSaveError('Store update', e);
    return false;
  }
  mirrorToSheet('addStore', { storeId, ...rest });
  return true;
}

// ── Deliveries ──────────────────────────────────────────────
async function sheetGetDeliveries() {
  try {
    const { data, error } = await sb.from('deliveries').select('*');
    if (error) throw error;
    return (data || []).map(rowToDelivery);
  } catch (e) {
    console.error('sheetGetDeliveries (Supabase) failed:', e);
    return null;
  }
}

async function sheetAddDelivery(rec) {
  try {
    await ensureStoreRow(rec.storeId);
    const { error } = await sb.from('deliveries').insert(deliveryToRow(rec));
    if (error) throw error;
  } catch (e) {
    reportSaveError('New delivery', e);
    return false;
  }
  mirrorToSheet('addDelivery', rec);
  return true;
}

async function sheetUpdateDelivery(d) {
  try {
    // .select() returns the changed rows: an update that matches nothing
    // is not an error to Supabase, but it means nothing was saved.
    const { data, error } = await sb.from('deliveries').update(deliveryToRow(d)).eq('id', d.id).select('id');
    if (error) throw error;
    if (!data || !data.length) throw new Error('this delivery is not in the database — queue it again');
  } catch (e) {
    reportSaveError('Delivery update', e);
    return false;
  }
  mirrorToSheet('updateDelivery', d);
  return true;
}

async function sheetDeleteDelivery(delivId) {
  try {
    const { error } = await sb.from('deliveries').delete().eq('id', delivId);
    if (error) throw error;
  } catch (e) {
    reportSaveError('Delivery removal', e);
    return false;
  }
  mirrorToSheet('deleteDelivery', { id: delivId });
  return true;
}

// ── Sales ───────────────────────────────────────────────────
async function sheetGetSales() {
  try {
    const { data, error } = await sb.from('sales').select('*');
    if (error) throw error;
    return (data || []).map(rowToSale);
  } catch (e) {
    console.error('sheetGetSales (Supabase) failed:', e);
    return null;
  }
}

async function sheetAddSale(sale) {
  try {
    const { error } = await sb.from('sales').upsert(saleToRow(sale), { onConflict: 'delivery_id' });
    if (error) throw error;
  } catch (e) {
    reportSaveError('Sale record', e);
    return false;
  }
  mirrorToSheet('addSale', sale);
  return true;
}

async function sheetDeleteSale(sale) {
  try {
    const { error } = await sb.from('sales').delete().eq('delivery_id', sale.deliveryId);
    if (error) throw error;
  } catch (e) {
    reportSaveError('Sale removal', e);
    return false;
  }
  mirrorToSheet('deleteSale', sale);
  return true;
}

// ── Realtime: push updates to every open browser ────────────
function initSupabaseRealtime() {
  sb
    .channel('aunt-carols-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' },     () => refreshFromSheet())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries' }, () => refreshFromSheet())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sales' },      () => refreshFromSheet())
    .subscribe();
}
