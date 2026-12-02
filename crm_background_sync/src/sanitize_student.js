'use strict';

/**
 * Strip PII / secrets from CRM API payloads before writing website artifacts.
 * Keep operational fields useful for calculator / live overlay only.
 */

function countList(value) {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') {
    if (Array.isArray(value.list)) return value.list.length;
    return Object.keys(value).length;
  }
  return 0;
}

function pickOrderSummary(orderRes) {
  const list =
    (orderRes && orderRes.list) ||
    (orderRes && Array.isArray(orderRes) ? orderRes : null) ||
    [];
  const first = list[0] || null;
  return {
    orderCount: list.length,
    hasOrders: list.length > 0,
    lastOrderStatus: first ? first.status || first.order_status || null : null,
    lastOrderMoney:
      first && (first.money != null || first.pay_money != null || first.order_money != null)
        ? Number(first.money ?? first.pay_money ?? first.order_money)
        : null,
    lastOrderPoint:
      first && (first.point != null || first.order_point != null)
        ? Number(first.point ?? first.order_point)
        : null,
    lastAddTime: first ? first.add_time || first.create_time || null : null,
  };
}

function pickBaseSummary(baseRes) {
  if (!baseRes || typeof baseRes !== 'object') {
    return { lifeCycle: null, age: null, countryCode: null, sex: null };
  }
  return {
    lifeCycle: baseRes.life_cycle || baseRes.lifeCycle || null,
    age: baseRes.age != null ? Number(baseRes.age) : null,
    countryCode: baseRes.country_code || baseRes.countryCode || null,
    sex: baseRes.sex != null ? baseRes.sex : null,
    // intentionally omit: real_name, nick_name, mobile, avatar, backup_*
  };
}

function pickAssetSummary(assetRes) {
  if (!assetRes || typeof assetRes !== 'object') {
    return { enableCount: 0, disableCount: 0, expiredCount: 0 };
  }
  return {
    enableCount: countList(assetRes.enable),
    disableCount: countList(assetRes.disable),
    expiredCount: countList(assetRes.expired),
  };
}

function sanitizeStudentSnapshot({ studentId, orders, baseInfo, assets, ok, error }) {
  return {
    studentId: String(studentId),
    ok: Boolean(ok),
    error: error ? String(error).slice(0, 160) : null,
    orders: pickOrderSummary(orders),
    base: pickBaseSummary(baseInfo),
    assets: pickAssetSummary(assets),
  };
}

function sanitizeQuickBiTicket(label, worksId, ticketResult) {
  const data = ticketResult && ticketResult.data;
  const res = data && data.res;
  return {
    label,
    worksId,
    ok: Number(data && data.code) === 10000 && !!(res && res.ticket),
    code: data && data.code,
    hasTicket: !!(res && res.ticket),
    // Never write the raw ticket string into a committed website file.
    requestIdPresent: !!(res && res.request_id),
  };
}

module.exports = {
  sanitizeStudentSnapshot,
  sanitizeQuickBiTicket,
  pickOrderSummary,
  pickBaseSummary,
  pickAssetSummary,
};
