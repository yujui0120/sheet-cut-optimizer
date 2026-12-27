import { state } from './config.js';
import { updatePerimeterDisplay } from './renderer.js';

export function toggleThicknessColumn(forceState = null) {
    if (forceState !== null) {
        state.isThicknessVisible = forceState;
    } else {
        state.isThicknessVisible = !state.isThicknessVisible;
    }
    updateThicknessVisibilityUI();
}

export function updateThicknessVisibilityUI() {
    const header = document.getElementById('itemListHeader');
    const headerThickSpan = header ? header.querySelector('.col-thickness') : null;

    if (header) {
        if (state.isThicknessVisible) {
            header.classList.remove('hide-d');
            if (headerThickSpan) headerThickSpan.classList.remove('hidden-col');
        } else {
            header.classList.add('hide-d');
            if (headerThickSpan) headerThickSpan.classList.add('hidden-col');
        }
    }

    document.querySelectorAll('.item-row').forEach(row => {
        const dInput = row.querySelector('.item-d');
        if (state.isThicknessVisible) {
            row.classList.remove('hide-d');
            if (dInput) dInput.classList.remove('hidden-col');
        } else {
            row.classList.add('hide-d');
            if (dInput) dInput.classList.add('hidden-col');
        }
    });

    const toggleBtn = document.getElementById('toggleThicknessBtn');
    if (toggleBtn) {
        toggleBtn.innerHTML = state.isThicknessVisible ? '👁️ 隱藏厚度' : '👁️ 顯示厚度';
    }
}

export function validatePositiveInput(input, type = 'dimension') {
    if (input.value === '') return;

    const val = parseFloat(input.value);
    if (type === 'zeroAllowed') {
        if (isNaN(val) || val < 0) input.value = 0;
    } else {
        if (isNaN(val) || val <= 0) input.value = 1;
    }
}

export function clearInvalidMark(element) {
    if (element) element.classList.remove('is-invalid');
}

export function clearAllItems() {
    if (confirm('確定要清除所有切片需求項目嗎？')) {
        const container = document.getElementById('itemList');
        container.innerHTML = '';
        addItemRow('', '', '', '', false);
    }
}

export function addItemRow(w = '', h = '', d = '', count = '', focusFirst = false) {
    const container = document.getElementById('itemList');
    const div = document.createElement('div');
    div.className = `item-row ${state.isThicknessVisible ? '' : 'hide-d'}`;
    div.innerHTML = `
    <input type="number" class="form-control item-w" placeholder="長" value="${w}" min="1" step="any" onchange="validatePositiveInput(this, 'dimension'); clearInvalidMark(this);" onkeydown="handleKeyNavigation(event, this)">
    <button type="button" class="btn-swap" title="交換長寬" onclick="swapRowDimensions(this)">⮂</button>
    <input type="number" class="form-control item-h" placeholder="寬" value="${h}" min="1" step="any" onchange="validatePositiveInput(this, 'dimension'); clearInvalidMark(this);" onkeydown="handleKeyNavigation(event, this)">
    <input type="number" class="form-control item-d ${state.isThicknessVisible ? '' : 'hidden-col'}" placeholder="厚" value="${d}" min="0" step="any" onchange="validatePositiveInput(this, 'zeroAllowed'); clearInvalidMark(this);" onkeydown="handleKeyNavigation(event, this)">
    <input type="number" class="form-control item-count" placeholder="數量" value="${count}" min="0" step="1" onchange="validatePositiveInput(this, 'zeroAllowed'); clearInvalidMark(this);" onkeydown="handleKeyNavigation(event, this)">
    <button class="btn-delete" title="刪除此列" onclick="this.parentElement.remove();">✕</button>
    `;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;

    if (focusFirst) {
        const inputW = div.querySelector('.item-w');
        if (inputW) inputW.focus();
    }
}

export function swapRowDimensions(button) {
    const row = button.closest('.item-row');
    const wInput = row.querySelector('.item-w');
    const hInput = row.querySelector('.item-h');
    const temp = wInput.value;
    wInput.value = hInput.value;
    hInput.value = temp;
}

export function swapBoardDimensions() {
    const wInput = document.getElementById('boardW');
    const hInput = document.getElementById('boardH');
    const temp = wInput.value;
    wInput.value = hInput.value;
    hInput.value = temp;
}

export function handleKeyNavigation(event, currentInput) {
    if (event.key === 'Enter') {
        event.preventDefault();
        const type = currentInput.classList.contains('item-count') ? 'zeroAllowed' : (currentInput.classList.contains('item-d') ? 'zeroAllowed' : 'dimension');
        validatePositiveInput(currentInput, type);

        const row = currentInput.closest('.item-row');
        const rowInputs = Array.from(row.querySelectorAll('input[type="number"]:not(.hidden-col)'));
        const currentIndex = rowInputs.indexOf(currentInput);

        if (currentIndex < rowInputs.length - 1) {
            rowInputs[currentIndex + 1].focus();
            rowInputs[currentIndex + 1].select();
        } else {
            const allRows = Array.from(document.querySelectorAll('.item-row'));
            const currentRowIndex = allRows.indexOf(row);

            if (currentRowIndex === allRows.length - 1) {
                addItemRow('', '', '', '', true);
            } else {
                const nextRowFirstInput = allRows[currentRowIndex + 1].querySelector('.item-w');
                if (nextRowFirstInput) {
                    nextRowFirstInput.focus();
                    nextRowFirstInput.select();
                }
            }
        }
    }
}

export function handleUnitChange(newUnit) {
    if (!newUnit) return;

    if (!state.currentUnit) {
        state.currentUnit = newUnit;
        return;
    }

    if (newUnit === state.currentUnit) return;

    const factor = newUnit === 'cm' ? 0.1 : 10;

    ['boardW', 'boardH', 'gap'].forEach(id => {
        const input = document.getElementById(id);
        if (input && input.value) input.value = (parseFloat(input.value) * factor).toFixed(2).replace(/\.00$/, '');
    });

    document.querySelectorAll('.item-w, .item-h, .item-d').forEach(input => {
        if (input.value) input.value = (parseFloat(input.value) * factor).toFixed(2).replace(/\.00$/, '');
    });

    if (state.lastTotalPerimeter > 0) {
        state.lastTotalPerimeter = state.lastTotalPerimeter * factor;
    }

    state.currentUnit = newUnit;
    updatePerimeterDisplay();
}
