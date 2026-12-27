import { state } from './config.js';
import { showModalBackdrop, hideModalBackdrop } from './modal.js';
import { addItemRow, toggleThicknessColumn } from './items.js';

export function downloadDataExcel() {
    const unit = document.getElementById('unitSelect').value || 'mm';
    const boardW = document.getElementById('boardW').value || '';
    const boardH = document.getElementById('boardH').value || '';
    const boardSizeStr = `${boardW}*${boardH}`;
    const gap = document.getElementById('gap').value || '';
    const allowRotationVal = document.getElementById('allowRotationSelect').value;
    const allowRotation = allowRotationVal === 'true' ? '是' : (allowRotationVal === 'false' ? '否' : '');
    const cutMethodVal = document.getElementById('cutMethodSelect').value;
    const cutMethod = cutMethodVal === 'cnc' ? 'CNC裁切' : (cutMethodVal === 'saw' ? '裁板機裁切' : '');

    const excelRows = [
        [`單位：${unit}`, `底板長*寬：${boardSizeStr}`, `間距：${gap}`, `是否允許旋轉：${allowRotation}`, `裁切方式：${cutMethod}`],
        ['', '', '', '', ''],
        ['長', '寬', '厚', '數量', '']
    ];

    const rows = document.querySelectorAll('.item-row');
    rows.forEach(row => {
        const w = row.querySelector('.item-w').value;
        const h = row.querySelector('.item-h').value;
        const d = row.querySelector('.item-d').value;
        const count = row.querySelector('.item-count').value;

        if (w !== '' || h !== '' || d !== '' || count !== '') {
            excelRows.push([
                w !== '' ? parseFloat(w) : '',
                h !== '' ? parseFloat(h) : '',
                d !== '' ? parseFloat(d) : '',
                count !== '' ? parseInt(count) : '',
                ''
            ]);
        }
    });

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const timeStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const fileName = `木板最大利用與裁切計算器數據_${timeStr}.xlsx`;

    const worksheet = XLSX.utils.aoa_to_sheet(excelRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "裁切需求清單");
    XLSX.writeFile(workbook, fileName);
}

export function handleExcelUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            const firstSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[firstSheetName];
            const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

            if (jsonData.length < 8) {
                alert('Excel 檔案內的資料不足 8 行，無法從第 8 行開始讀取！');
                return;
            }

            const maxCols = Math.max(...jsonData.slice(7).map(r => r.length));
            state.excelHeaders = Array.from({ length: maxCols }, (_, i) => {
                const headerVal = jsonData[7][i];
                return (headerVal !== undefined && headerVal !== null) ? String(headerVal).trim() : `第 ${i + 1} 欄`;
            });

            state.parsedExcelData = jsonData.slice(7);
            openExcelModal();
        } catch (err) {
            alert('解析 Excel 檔案失敗，請確認檔案格式是否正確。');
        }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
}

function getUniqueColumnValues(colIdx) {
    if (isNaN(colIdx) || colIdx < 0) return [];

    const seen = new Set();
    const values = [];

    state.parsedExcelData.forEach(row => {
        if (!Array.isArray(row)) return;
        const raw = row[colIdx];
        if (raw === undefined || raw === null) return;
        const str = String(raw).trim();
        if (str === '' || seen.has(str)) return;
        seen.add(str);
        values.push(str);
    });

    const allNumeric = values.length > 0 && values.every(v => !isNaN(Number(v)));
    if (allNumeric) {
        values.sort((a, b) => Number(a) - Number(b));
    } else {
        values.sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
    }

    return values;
}

function populateFilterValueSelect(key, colIdx, preserveValue = '') {
    const select = document.getElementById(`filterVal${key}`);
    if (!select) return;

    const values = getUniqueColumnValues(colIdx);
    select.innerHTML = '<option value="">請選擇值</option>';

    values.forEach(val => {
        const opt = new Option(val, val);
        select.add(opt);
    });

    if (preserveValue && values.includes(preserveValue)) {
        select.value = preserveValue;
    } else {
        select.value = '';
    }
}

function updateFilterValueVisibility(key) {
    const typeSelect = document.getElementById(`filterType${key}`);
    const valSelect = document.getElementById(`filterVal${key}`);
    if (!typeSelect || !valSelect) return;

    const isNone = typeSelect.value === 'none';
    valSelect.style.display = isNone ? 'none' : '';
    if (isNone) valSelect.value = '';
}

export function setupExcelFilterColumnListeners() {
    const keys = ['W', 'H', 'D', 'Count', 'Color'];
    keys.forEach(key => {
        const colSelect = document.getElementById(`colSelect${key}`);
        if (colSelect && colSelect.dataset.filterBound !== 'true') {
            colSelect.dataset.filterBound = 'true';
            colSelect.addEventListener('change', () => {
                populateFilterValueSelect(key, parseInt(colSelect.value, 10));
            });
        }

        const typeSelect = document.getElementById(`filterType${key}`);
        if (typeSelect && typeSelect.dataset.visibilityBound !== 'true') {
            typeSelect.dataset.visibilityBound = 'true';
            typeSelect.addEventListener('change', () => {
                updateFilterValueVisibility(key);
            });
        }
    });
}

export function openExcelModal() {
    setupExcelFilterColumnListeners();

    const modal = document.getElementById('excelModal');
    const selectW = document.getElementById('colSelectW');
    const selectH = document.getElementById('colSelectH');
    const selectD = document.getElementById('colSelectD');
    const selectCount = document.getElementById('colSelectCount');
    const selectColor = document.getElementById('colSelectColor');

    [selectW, selectH, selectD, selectCount, selectColor].forEach(sel => sel.innerHTML = '');

    state.excelHeaders.forEach((header, idx) => {
        const optW = new Option(`${header} (欄 ${idx+1})`, idx);
        const optH = new Option(`${header} (欄 ${idx+1})`, idx);
        const optD = new Option(`${header} (欄 ${idx+1})`, idx);
        const optCount = new Option(`${header} (欄 ${idx+1})`, idx);
        const optColor = new Option(`${header} (欄 ${idx+1})`, idx);

        selectW.add(optW);
        selectH.add(optH);
        selectD.add(optD);
        selectCount.add(optCount);
        selectColor.add(optColor);
    });

    if (state.excelHeaders.length >= 6) selectW.value = 5;
    if (state.excelHeaders.length >= 7) selectH.value = 6;
    if (state.excelHeaders.length >= 8) selectD.value = 7;
    if (state.excelHeaders.length >= 10) selectCount.value = 9;
    if (state.excelHeaders.length >= 5) selectColor.value = 4;

    state.excelHeaders.forEach((h, idx) => {
        const headerLower = h.toLowerCase();
        if (headerLower.includes('長') || headerLower.includes('length') || headerLower.includes('w')) selectW.value = idx;
        if (headerLower.includes('寬') || headerLower.includes('width') || headerLower.includes('h')) selectH.value = idx;
        if (headerLower.includes('厚') || headerLower.includes('thick') || headerLower.includes('depth') || headerLower.includes('d')) selectD.value = idx;
        if (headerLower.includes('數') || headerLower.includes('量') || headerLower.includes('count') || headerLower.includes('qty')) selectCount.value = idx;
        if (headerLower.includes('色') || headerLower.includes('紋') || headerLower.includes('color') || headerLower.includes('texture')) selectColor.value = idx;
    });

    const keyToSelect = {
        W: selectW,
        H: selectH,
        D: selectD,
        Count: selectCount,
        Color: selectColor
    };

    ['W', 'H', 'D', 'Count', 'Color'].forEach(k => {
        document.getElementById(`filterType${k}`).value = 'none';
        populateFilterValueSelect(k, parseInt(keyToSelect[k].value, 10));
        updateFilterValueVisibility(k);
    });

    renderExcelPreviewTable();
    showModalBackdrop(modal);
}

export function closeExcelModal() {
    hideModalBackdrop(document.getElementById('excelModal'));
}

function renderExcelPreviewTable() {
    const container = document.getElementById('excelPreviewTableContainer');
    let html = '<table class="preview-table"><thead><tr>';
    state.excelHeaders.forEach((_, colIdx) => {
        const colNames = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
        const numStr = colIdx < 10 ? colNames[colIdx] : (colIdx + 1);
        html += `<th style="background:#e2e8f0; font-weight:700; text-align:center; padding:6px 10px; border:1px solid var(--border); font-size:0.8rem; position:sticky; top:0; z-index:1;">第${numStr}欄</th>`;
    });
    html += '</tr></thead><tbody>';

    const previewRows = state.parsedExcelData.slice(0, 6);
    previewRows.forEach(row => {
        html += '<tr>';
        state.excelHeaders.forEach((_, colIdx) => {
            const val = row[colIdx] !== undefined ? row[colIdx] : '';
            html += `<td>${val}</td>`;
        });
        html += '</tr>';
    });
    html += '</tbody></table>';
    container.innerHTML = html;
}

function checkPassFilter(val, filterType, filterValStr) {
    if (filterType === 'none') return true;
    if (!filterValStr || filterValStr.trim() === '') return true;
    const targetStr = String(val !== undefined && val !== null ? val : '').trim();
    const conditionStr = filterValStr.trim();

    if (filterType === 'include') return targetStr === conditionStr;
    if (filterType === 'exclude') return targetStr !== conditionStr;
    return true;
}

export function confirmExcelImport() {
    const colWIdx = parseInt(document.getElementById('colSelectW').value);
    const colHIdx = parseInt(document.getElementById('colSelectH').value);
    const colDIdx = parseInt(document.getElementById('colSelectD').value);
    const colCountIdx = parseInt(document.getElementById('colSelectCount').value);
    const colColorIdx = parseInt(document.getElementById('colSelectColor').value);

    const filterTypeW = document.getElementById('filterTypeW').value;
    const filterValW = document.getElementById('filterValW').value;
    const filterTypeH = document.getElementById('filterTypeH').value;
    const filterValH = document.getElementById('filterValH').value;
    const filterTypeD = document.getElementById('filterTypeD').value;
    const filterValD = document.getElementById('filterValD').value;
    const filterTypeCount = document.getElementById('filterTypeCount').value;
    const filterValCount = document.getElementById('filterValCount').value;
    const filterTypeColor = document.getElementById('filterTypeColor').value;
    const filterValColor = document.getElementById('filterValColor').value;

    const importMode = document.querySelector('input[name="importMode"]:checked').value;
    const itemListContainer = document.getElementById('itemList');

    if (importMode === 'replace') itemListContainer.innerHTML = '';

    let importedRowsCount = 0;
    let hasValidThickness = false;

    state.parsedExcelData.forEach(row => {
        const valW = row[colWIdx];
        const valH = row[colHIdx];
        const valD = row[colDIdx];
        const valCount = row[colCountIdx];
        const valColor = row[colColorIdx];

        if (!checkPassFilter(valW, filterTypeW, filterValW)) return;
        if (!checkPassFilter(valH, filterTypeH, filterValH)) return;
        if (!checkPassFilter(valD, filterTypeD, filterValD)) return;
        if (!checkPassFilter(valCount, filterTypeCount, filterValCount)) return;
        if (!checkPassFilter(valColor, filterTypeColor, filterValColor)) return;

        const rawW = parseFloat(valW);
        const rawH = parseFloat(valH);
        const rawD = parseFloat(valD);
        let rawCount = parseInt(valCount);

        if (isNaN(rawCount) || rawCount < 1) rawCount = 1;

        const validD = !isNaN(rawD) && rawD >= 0 ? rawD : '';
        if (validD !== '') hasValidThickness = true;

        if (!isNaN(rawW) && !isNaN(rawH) && rawW > 0 && rawH > 0) {
            addItemRow(rawW, rawH, validD, rawCount);
            importedRowsCount++;
        }
    });

    if (hasValidThickness) toggleThicknessColumn(true);

    if (importedRowsCount === 0) {
        alert('未能依據篩選條件匯入任何有效數字資料，請檢查篩選設定或欄位數值是否正確。');
    } else {
        alert(`成功依篩選條件匯入 ${importedRowsCount} 筆切片尺寸數據！`);
        closeExcelModal();
    }
}
