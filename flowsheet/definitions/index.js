(function () {
'use strict';

// flowsheet/definitions/index.js — barrel re-export for the P3-1 flowsheet
// definition registry. vc-20 (and any downstream consumer) pulls the three
// locked configs through this single path instead of four.
//
// Provenance (each value is locked against the engine benchmark / lockfile):
//   AMMONIA_CONFIG  <- ammonia (a-gas / Haber-Bosch) route definition
//   METHANOL_CONFIG <- methanol (m-gas) route definition
//   NITROGEN_CONFIG <- nitrogen (n-psa) route definition
const AMMONIA_CONFIG = require('./ammonia.js').AMMONIA_CONFIG;
const METHANOL_CONFIG = require('./methanol.js').METHANOL_CONFIG;
const NITROGEN_CONFIG = require('./nitrogen.js').NITROGEN_CONFIG;

module.exports = { AMMONIA_CONFIG, METHANOL_CONFIG, NITROGEN_CONFIG };
})();
