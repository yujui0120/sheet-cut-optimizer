import { state } from './config.js';
import { isOverlapping } from './optimizer.js';

export function updatePerimeterDisplay() {
    const formattedPerimeter = state.lastTotalPerimeter.toFixed(1).replace(/\.0$/, '');
    const unitText = state.currentUnit ? state.currentUnit : 'mm';
    document.getElementById('statPerimeter').innerText = `${formattedPerimeter} ${unitText}`;
}

export function updatePiecesDisplay() {
    const el = document.getElementById('statPieces');
    if (!el) return;

    const totalPieces = state.allSheetsResults.reduce(
        (sum, sheet) => sum + (Array.isArray(sheet.placedItems) ? sheet.placedItems.length : 0),
        0
    );
    el.innerText = String(totalPieces);
}

export function toggleDragMode() {
    state.isDragMode = !state.isDragMode;
    const btn = document.getElementById('toggleDragBtn');
    if (btn) {
        btn.innerText = state.isDragMode ? '🖐️ 退出拖曳' : '🖐️ 拖曳模式';
        if (state.isDragMode) btn.classList.add('active-drag-mode');
        else btn.classList.remove('active-drag-mode');
    }

    const boardW = parseFloat(document.getElementById('boardW').value);
    const boardH = parseFloat(document.getElementById('boardH').value);
    switchSheet(state.currentActiveSheetIndex, boardW, boardH);
}

export function updateSheetStats() {
    const boardW = parseFloat(document.getElementById('boardW').value);
    const boardH = parseFloat(document.getElementById('boardH').value);
    const boardArea = boardW * boardH;

    let totalPlacedAreaAllSheets = 0;
    state.allSheetsResults.forEach((sheet) => {
        let sheetArea = 0;
        sheet.placedItems.forEach(item => { sheetArea += item.origW * item.origH; });
        sheet.usage = ((sheetArea / boardArea) * 100).toFixed(1);
        totalPlacedAreaAllSheets += sheetArea;
    });

    const totalBoardsArea = state.allSheetsResults.length * boardArea;
    const avgUsage = totalBoardsArea > 0 ? ((totalPlacedAreaAllSheets / totalBoardsArea) * 100).toFixed(1) : 0;
    document.getElementById('statUsage').innerText = `${avgUsage}%`;
    updatePiecesDisplay();

    renderTabs(boardW, boardH);
}

export function renderTabs(boardW, boardH) {
    const tabsContainer = document.getElementById('sheetTabs');
    tabsContainer.innerHTML = '';

    state.allSheetsResults.forEach((sheet, idx) => {
        const btn = document.createElement('button');
        btn.className = `tab-btn ${idx === state.currentActiveSheetIndex ? 'active' : ''}`;
        btn.innerText = `底板 #${idx + 1} (${sheet.usage}%)`;

        btn.onclick = () => {
            state.currentActiveSheetIndex = idx;
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            switchSheet(idx, boardW, boardH);
        };

        btn.ondragover = (e) => {
            e.preventDefault();
            if (state.currentActiveSheetIndex !== idx) {
                state.currentActiveSheetIndex = idx;
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                switchSheet(idx, boardW, boardH);
            }
        };

        tabsContainer.appendChild(btn);
    });
}

export function switchSheet(index, boardW, boardH) {
    state.currentActiveSheetIndex = index;
    const sheet = state.allSheetsResults[index];
    if (sheet) {
        renderCanvas(boardW, boardH, sheet.placedItems);
    }
}

function renderCanvas(boardW, boardH, placedItems) {
    const container = document.getElementById('canvasContainer');
    container.innerHTML = '';

    const canvasWrapper = document.createElement('div');
    canvasWrapper.style.position = 'relative';
    canvasWrapper.style.display = 'inline-block';

    const canvas = document.createElement('canvas');
    const maxCanvasWidth = Math.min(container.clientWidth - 32, 1000);
    const scale = maxCanvasWidth / boardW;

    canvas.width = boardW * scale;
    canvas.height = boardH * scale;

    canvasWrapper.appendChild(canvas);
    container.appendChild(canvasWrapper);

    drawSheetToCanvas(canvas, boardW, boardH, placedItems, scale);

    if (state.isDragMode) {
        setupInteractiveDragOverlay(canvasWrapper, canvas, boardW, boardH, placedItems, scale);
    }
}

function setupInteractiveDragOverlay(wrapper, canvas, boardW, boardH, placedItems, scale) {
    const gap = parseFloat(document.getElementById('gap').value) || 0;
    const allowRotation = document.getElementById('allowRotationSelect').value === 'true';

    placedItems.forEach((item, itemIdx) => {
        const overlay = document.createElement('div');
        overlay.style.position = 'absolute';
        overlay.style.left = `${item.x * scale}px`;
        overlay.style.top = `${item.y * scale}px`;
        overlay.style.width = `${item.w * scale}px`;
        overlay.style.height = `${item.h * scale}px`;
        overlay.style.cursor = 'grab';
        overlay.style.border = '2px dashed #ffffff';
        overlay.style.boxSizing = 'border-box';
        overlay.style.backgroundColor = 'rgba(255, 255, 255, 0.15)';
        overlay.draggable = true;

        overlay.ondragstart = (e) => {
            state.draggedItemInfo = {
                fromSheetIndex: state.currentActiveSheetIndex,
                itemIndex: itemIdx,
                itemData: { ...item, origW: item.origW, origH: item.origH }
            };
            overlay.style.opacity = '0.4';
            e.dataTransfer.setData('text/plain', JSON.stringify(item));
        };

        overlay.ondragend = () => { overlay.style.opacity = '1'; };

        wrapper.appendChild(overlay);
    });

    wrapper.ondragover = (e) => { e.preventDefault(); };

    wrapper.ondrop = (e) => {
        e.preventDefault();
        if (!state.draggedItemInfo) return;

        const canvasRect = canvas.getBoundingClientRect();
        const dropPixelX = e.clientX - canvasRect.left;
        const dropPixelY = e.clientY - canvasRect.top;

        let rawX = dropPixelX / scale;
        let rawY = dropPixelY / scale;

        const originalItem = state.draggedItemInfo.itemData;
        const targetSheet = state.allSheetsResults[state.currentActiveSheetIndex];
        const targetPlacedItems = targetSheet.placedItems;

        const isSameSheet = state.draggedItemInfo.fromSheetIndex === state.currentActiveSheetIndex;
        const ignoreIdx = isSameSheet ? state.draggedItemInfo.itemIndex : -1;

        let fitW = originalItem.w;
        let fitH = originalItem.h;
        let fitRotated = originalItem.rotated;

        let targetX = rawX;
        let targetY = rawY;
        const snapThreshold = 15;

        let snapXCandidates = [0, boardW - fitW];
        let snapYCandidates = [0, boardH - fitH];

        targetPlacedItems.forEach((p, idx) => {
            if (idx === ignoreIdx) return;
            snapXCandidates.push(p.x, p.x + p.w + gap, p.x - fitW - gap);
            snapYCandidates.push(p.y, p.y + p.h + gap, p.y - fitH - gap);
        });

        let bestX = rawX;
        let minXDist = Infinity;
        snapXCandidates.forEach(cand => {
            let dist = Math.abs((rawX * scale) - (cand * scale));
            if (dist < minXDist && dist <= snapThreshold) {
                minXDist = dist;
                bestX = cand;
            }
        });

        let bestY = rawY;
        let minYDist = Infinity;
        snapYCandidates.forEach(cand => {
            let dist = Math.abs((rawY * scale) - (cand * scale));
            if (dist < minYDist && dist <= snapThreshold) {
                minYDist = dist;
                bestY = cand;
            }
        });

        targetX = bestX;
        targetY = bestY;

        let canPlace = false;
        const checkInBounds = (x, y, w, h) => x >= 0 && y >= 0 && (x + w) <= boardW + 0.001 && (y + h) <= boardH + 0.001;

        if (checkInBounds(targetX, targetY, fitW, fitH) && !isOverlapping(targetPlacedItems, { x: targetX, y: targetY, w: fitW, h: fitH }, ignoreIdx, gap)) {
            canPlace = true;
        } else if (allowRotation) {
            const rotW = originalItem.h;
            const rotH = originalItem.w;
            if (checkInBounds(targetX, targetY, rotW, rotH) && !isOverlapping(targetPlacedItems, { x: targetX, y: targetY, w: rotW, h: rotH }, ignoreIdx, gap)) {
                canPlace = true;
                fitW = rotW;
                fitH = rotH;
                fitRotated = !originalItem.rotated;
            }
        }

        if (canPlace) {
            const sourceSheet = state.allSheetsResults[state.draggedItemInfo.fromSheetIndex];
            sourceSheet.placedItems.splice(state.draggedItemInfo.itemIndex, 1);

            targetSheet.placedItems.push({
                x: targetX, y: targetY,
                w: fitW, h: fitH,
                origW: originalItem.origW,
                origH: originalItem.origH,
                rotated: fitRotated
            });

            state.draggedItemInfo = null;
            updateSheetStats();
            switchSheet(state.currentActiveSheetIndex, boardW, boardH);
        } else {
            alert('放不下！該位置超出邊界、空間不足或發生重疊。');
            state.draggedItemInfo = null;
        }
    };
}

function drawSheetToCanvas(canvas, boardW, boardH, placedItems, scale) {
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#e8d8c3';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, canvas.width, canvas.height);

    placedItems.forEach((item) => {
        const x = item.x * scale;
        const y = item.y * scale;
        const w = item.w * scale;
        const h = item.h * scale;

        const key = `${item.origW}_${item.origH}`;
        const fillColor = state.globalDimColorMap[key] || '#1e40af';

        ctx.fillStyle = fillColor;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(x, y, w, h);

        ctx.globalAlpha = 1.0;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, w, h);

        if (w > 28 && h > 16) {
            ctx.fillStyle = '#ffffff';
            ctx.font = `600 ${Math.max(10, Math.min(13, w / 5))}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const label = `${item.origW}×${item.origH}${item.rotated ? ' ↻' : ''}`;
            ctx.fillText(label, x + w / 2, y + h / 2);
        }
    });
}

export function exportToPDF() {
    if (state.allSheetsResults.length === 0) return;

    const exportPdfBtn = document.getElementById('exportPdfBtn');
    exportPdfBtn.disabled = true;
    exportPdfBtn.innerText = '產生 PDF 中...';

    setTimeout(() => {
        try {
            const boardW = parseFloat(document.getElementById('boardW').value);
            const boardH = parseFloat(document.getElementById('boardH').value);
            const container = document.getElementById('canvasContainer');

            container.innerHTML = '';

            state.allSheetsResults.forEach((sheet, idx) => {
                const wrapper = document.createElement('div');
                wrapper.className = 'pdf-sheet-wrapper';

                const title = document.createElement('div');
                title.className = 'pdf-sheet-title';
                title.innerText = `底板 #${idx + 1} (利用率: ${sheet.usage}%)`;
                wrapper.appendChild(title);

                const canvas = document.createElement('canvas');
                const scale = 800 / boardW;
                canvas.width = boardW * scale;
                canvas.height = boardH * scale;

                drawSheetToCanvas(canvas, boardW, boardH, sheet.placedItems, scale);
                wrapper.appendChild(canvas);
                container.appendChild(wrapper);
            });

            window.print();
            switchSheet(0, boardW, boardH);
        } finally {
            exportPdfBtn.disabled = false;
            exportPdfBtn.innerText = '📄 匯出 PDF / 列印';
        }
    }, 50);
}
