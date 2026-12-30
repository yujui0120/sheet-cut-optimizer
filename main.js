import { state } from './config.js';
import { optimizeCNC, optimizeSaw } from './optimizer.js';
import { verifyUserAccess } from './auth.js';
import {
    loadModals,
    setupModalScrollLock,
    openGuideModal,
    closeGuideModal,
    toggleNoticeSection,
    openNoticeModal,
    closeNoticeModal,
    openContactModal,
    closeContactModal
} from './modal.js';
import {
    toggleThicknessColumn,
    updateThicknessVisibilityUI,
    validatePositiveInput,
    clearInvalidMark,
    clearAllItems,
    addItemRow,
    swapRowDimensions,
    swapBoardDimensions,
    handleKeyNavigation,
    handleUnitChange
} from './items.js';
import {
    downloadDataExcel,
    handleExcelUpload,
    setupExcelFilterColumnListeners,
    closeExcelModal,
    confirmExcelImport
} from './excel-import.js';
import {
    updatePerimeterDisplay,
    updatePiecesDisplay,
    toggleDragMode,
    renderTabs,
    switchSheet,
    exportToPDF
} from './renderer.js';

let authGranted = false;

function completeAuthGrant() {
    if (authGranted) return;
    authGranted = true;

    const loader = document.getElementById('initialLoader');
    if (loader) {
        loader.style.opacity = '0';
        setTimeout(() => {
            loader.style.display = 'none';
            grantAccessAfterAuth();
        }, 300);
    } else {
        grantAccessAfterAuth();
    }
}

function openManualAuthModal() {
    if (authGranted) return;

    const existing = document.getElementById('manualAuthModal');
    if (existing) {
        const input = document.getElementById('manualPasscodeInput');
        const errorEl = document.getElementById('manualAuthError');
        if (input) input.value = '';
        if (errorEl) errorEl.style.display = 'none';
        existing.style.display = 'flex';
        requestAnimationFrame(() => {
            existing.classList.add('show');
            input?.focus();
        });
        return;
    }

    const backdrop = document.createElement('div');
    backdrop.id = 'manualAuthModal';
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
        <div class="modal-card" style="max-width: 420px;">
            <div class="modal-header">
                <h3>手動驗證</h3>
                <button type="button" class="modal-close" id="closeManualAuthBtn">✕</button>
            </div>
            <div class="modal-body">
                <p class="modal-tip">請輸入通行碼以繼續使用計算器：</p>
                <input type="password" id="manualPasscodeInput" class="form-control" placeholder="請輸入通行碼" autocomplete="off">
                <p id="manualAuthError" style="color: var(--danger); font-size: 0.85rem; margin-top: 8px; display: none;">通行碼錯誤，請重新輸入。</p>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" style="width: auto;" id="cancelManualAuthBtn">取消</button>
                <button type="button" class="btn btn-primary" style="width: auto; margin-top: 0;" id="submitManualAuthBtn">確認驗證</button>
            </div>
        </div>
    `;
    document.body.appendChild(backdrop);

    const input = document.getElementById('manualPasscodeInput');
    const errorEl = document.getElementById('manualAuthError');

    const closeModal = () => {
        backdrop.classList.remove('show');
        setTimeout(() => {
            backdrop.style.display = 'none';
        }, 160);
    };

    const submitCode = () => {
        const code = (input.value || '').trim();
        if (!code) {
            errorEl.textContent = '請先輸入通行碼。';
            errorEl.style.display = 'block';
            input.focus();
            return;
        }

        const verifier = typeof window.verifyManualPasscode === 'function'
            ? window.verifyManualPasscode
            : null;

        if (!verifier || !verifier(code)) {
            errorEl.textContent = '通行碼錯誤，請重新輸入。';
            errorEl.style.display = 'block';
            input.select();
            return;
        }

        errorEl.style.display = 'none';
        closeModal();
        completeAuthGrant();
    };

    document.getElementById('closeManualAuthBtn').addEventListener('click', closeModal);
    document.getElementById('cancelManualAuthBtn').addEventListener('click', closeModal);
    document.getElementById('submitManualAuthBtn').addEventListener('click', submitCode);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitCode();
    });

    backdrop.style.display = 'flex';
    requestAnimationFrame(() => {
        backdrop.classList.add('show');
        input.focus();
    });
}

function grantAccessAfterAuth() {
    addItemRow('', '', '', '', false);
    updateThicknessVisibilityUI();
    updatePerimeterDisplay();
    updatePiecesDisplay();
    openNoticeModal();
}

function calculateLayout() {
    const calcBtn = document.getElementById('calcBtn');
    calcBtn.disabled = true;
    calcBtn.innerText = '計算中...';

    setTimeout(() => {
        try {
            executeCalculation();
        } finally {
            calcBtn.disabled = false;
            calcBtn.innerText = '開始計算';
        }
    }, 50);
}

function executeCalculation() {
    document.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));

    let isValid = true;
    let firstInvalidElem = null;

    function markInvalid(elem) {
        isValid = false;
        if (elem) {
            elem.classList.add('is-invalid');
            if (!firstInvalidElem) firstInvalidElem = elem;
        }
    }

    const unitSelect = document.getElementById('unitSelect');
    if (!unitSelect.value) markInvalid(unitSelect);

    const allowRotationSelect = document.getElementById('allowRotationSelect');
    if (!allowRotationSelect.value) markInvalid(allowRotationSelect);

    const cutMethodSelect = document.getElementById('cutMethodSelect');
    if (!cutMethodSelect.value) markInvalid(cutMethodSelect);

    const boardWInput = document.getElementById('boardW');
    const boardHInput = document.getElementById('boardH');

    if (!boardWInput.value || parseFloat(boardWInput.value) <= 0) markInvalid(boardWInput);
    else validatePositiveInput(boardWInput, 'dimension');

    if (!boardHInput.value || parseFloat(boardHInput.value) <= 0) markInvalid(boardHInput);
    else validatePositiveInput(boardHInput, 'dimension');

    const gapInput = document.getElementById('gap');
    if (gapInput.value === '' || parseFloat(gapInput.value) < 0) markInvalid(gapInput);
    else validatePositiveInput(gapInput, 'zeroAllowed');

    const rows = document.querySelectorAll('.item-row');
    rows.forEach(row => {
        const wInput = row.querySelector('.item-w');
        const hInput = row.querySelector('.item-h');
        const dInput = row.querySelector('.item-d');
        const countInput = row.querySelector('.item-count');

        const wVal = wInput.value.trim();
        const hVal = hInput.value.trim();
        const dVal = dInput.value.trim();
        const countVal = countInput.value.trim();

        if (wVal === '' && hVal === '' && dVal === '' && countVal === '') {
            row.remove();
            return;
        }

        if (wVal === '' || parseFloat(wVal) <= 0) markInvalid(wInput);
        else validatePositiveInput(wInput, 'dimension');

        if (hVal === '' || parseFloat(hVal) <= 0) markInvalid(hInput);
        else validatePositiveInput(hInput, 'dimension');

        if (dVal !== '' && parseFloat(dVal) < 0) markInvalid(dInput);
        else if (dVal !== '') validatePositiveInput(dInput, 'zeroAllowed');

        if (countVal === '' || parseFloat(countVal) < 0) markInvalid(countInput);
        else validatePositiveInput(countInput, 'zeroAllowed');
    });

    const remainingRows = document.querySelectorAll('.item-row');

    if (!isValid || remainingRows.length === 0) {
        if (remainingRows.length === 0) addItemRow('', '', '', '', false);
        alert('請確認參數設定完整');
        if (firstInvalidElem) firstInvalidElem.focus();
        return;
    }

    const boardW = parseFloat(boardWInput.value);
    const boardH = parseFloat(boardHInput.value);
    const gap = parseFloat(gapInput.value) || 0;
    const allowRotation = allowRotationSelect.value === 'true';
    const cutMethod = cutMethodSelect.value;

    let unplacedItems = [];

    remainingRows.forEach((row, idx) => {
        const wInput = row.querySelector('.item-w');
        const hInput = row.querySelector('.item-h');
        const countInput = row.querySelector('.item-count');

        const w = parseFloat(wInput.value);
        const h = parseFloat(hInput.value);
        const count = parseInt(countInput.value) || 0;

        if (w > 0 && h > 0 && count > 0) {
            const fitsNormal = w <= boardW && h <= boardH;
            const fitsRotated = allowRotation && (h <= boardW && w <= boardH);

            if (!fitsNormal && !fitsRotated) {
                alert(`警告：第 ${idx+1} 組尺寸 ${w} × ${h} 超出底板尺寸 (${boardW} × ${boardH})，無法放入！`);
            }

            for (let i = 0; i < count; i++) {
                unplacedItems.push({ id: `組${idx+1}-${i+1}`, w, h, area: w * h });
            }
        }
    });

    if (unplacedItems.length === 0) {
        alert('請輸入至少一組有效的切片長、寬與數量（數量需大於0）！');
        return;
    }

    let result;
    if (cutMethod === 'cnc') {
        result = optimizeCNC(boardW, boardH, gap, allowRotation, unplacedItems);
    } else {
        result = optimizeSaw(boardW, boardH, gap, allowRotation, unplacedItems);
    }

    state.allSheetsResults = result.allSheetsResults;
    state.lastTotalPerimeter = result.totalPerimeter;
    state.globalDimColorMap = result.globalDimColorMap;

    let totalPlacedAreaAllSheets = 0;
    state.allSheetsResults.forEach(sheet => {
        sheet.placedItems.forEach(item => {
            totalPlacedAreaAllSheets += (item.origW * item.origH);
        });
    });

    const totalBoardsArea = state.allSheetsResults.length * (boardW * boardH);
    const avgUsage = totalBoardsArea > 0 ? ((totalPlacedAreaAllSheets / totalBoardsArea) * 100).toFixed(1) : 0;

    document.getElementById('statUsage').innerText = `${avgUsage}%`;
    document.getElementById('statSheets').innerText = state.allSheetsResults.length;
    updatePiecesDisplay();
    updatePerimeterDisplay();

    const exportPdfBtn = document.getElementById('exportPdfBtn');
    exportPdfBtn.disabled = false;
    exportPdfBtn.removeAttribute('title');

    const toggleDragBtn = document.getElementById('toggleDragBtn');
    if (toggleDragBtn) toggleDragBtn.disabled = false;

    state.hasCalculated = true;

    state.currentActiveSheetIndex = 0;
    renderTabs(boardW, boardH);
    if (state.allSheetsResults.length > 0) {
        switchSheet(0, boardW, boardH);
    }
}

Object.assign(window, {
    openManualAuthModal,
    grantAccessAfterAuth,
    openGuideModal,
    closeGuideModal,
    toggleNoticeSection,
    openNoticeModal,
    closeNoticeModal,
    openContactModal,
    closeContactModal,
    toggleThicknessColumn,
    validatePositiveInput,
    clearInvalidMark,
    clearAllItems,
    addItemRow,
    swapRowDimensions,
    swapBoardDimensions,
    handleKeyNavigation,
    handleUnitChange,
    downloadDataExcel,
    handleExcelUpload,
    closeExcelModal,
    confirmExcelImport,
    calculateLayout,
    toggleDragMode,
    exportToPDF
});

window.onload = async () => {
    await loadModals();
    setupModalScrollLock();
    setupExcelFilterColumnListeners();
    verifyUserAccess(() => {
        completeAuthGrant();
    });
};
