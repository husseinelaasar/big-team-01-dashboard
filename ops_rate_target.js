/**
 * Shared Met/Below rate target for Class Consumption + Schedule fixing.
 * Single source: 95% (higher of prior 82/83/80/65/60 variants).
 * Measurement definitions stay unchanged (e.g. Class ≥8% vs active rate).
 * Do not invent live cash/ops values here.
 */
(function (w) {
  'use strict';
  var TARGET = 95;
  w.OPS_RATE_TARGET = TARGET;
  w.CLASS_CONSUMPTION_TARGET = TARGET;
  w.SCHEDULE_FIX_TARGET = TARGET;
})(typeof window !== 'undefined' ? window : globalThis);
