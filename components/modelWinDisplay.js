// ===================================
// TennisWorld — model win-percentage display switch
// ===================================
// One shared switch for every model win-percentage surface: ProbBar,
// draw-tree strips, the H2H prediction bar, and the bracket-maker
// success-probability bar.
//
// Default is OFF until a better model is tested. The value is a
// compile-time constant and cannot be flipped from the page URL
// or from browser storage.
//
// Flip ENABLED to true to restore the displays after testing.

window.TW = window.TW || {};

(function () {
    'use strict';

    const ENABLED = false;

    function isEnabled() {
        return ENABLED === true;
    }

    TW.ModelWinDisplay = { isEnabled: isEnabled };
})();
