import { state } from './config.js';
import { isOverlapping } from './optimizer.js';

let highlightedDimKey = null;
let lockedDimKey = null;
let hoveredOverlayIndex = -1;
let selectedOverlayIndex = -1;
let rotateShortcutBound = false;
let windowDragListenersBound = false;
let crossSheetDragSession = null;

function getItemDimKey(item) {
    return `${item.origW}_${item.origH}`;
}

function getActiveHighlightKey() {
    return highlightedDimKey || lockedDimKey;
}

function bindRotateShortcutOnce() {
    if (rotateShortcutBound) return;
    rotateShortcutBound = true;

    document.addEventListener('keydown', (e) => {
        if (!state.isDragMode) return;
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

        if (e.key === 'r' || e.key === 'R') {
            const targetIdx = hoveredOverlayIndex >= 0 ? hoveredOverlayIndex : selectedOverlayIndex;
            if (targetIdx < 0) return;
            e.preventDefault();
            rotatePlacedItemInPlace(targetIdx);
        }
    });
}

function bindWindowDragListenersOnce() {
    if (windowDragListenersBound) return;
    windowDragListenersBound = true;

    const handlePointerMove = (e) => {
        const session = crossSheetDragSession;
        if (!session || session.pointerId !== e.pointerId || !state.isDragMode) return;

        const boardW = parseFloat(document.getElementById('boardW').value);
        const boardH = parseFloat(document.getElementById('boardH').value);
        const gap = parseFloat(document.getElementById('gap').value) || 0;
        const allowRotation = document.getElementById('allowRotationSelect').value === 'true';

        const hoveredTabIdx = findHoveredTabIndex(e.clientX, e.clientY);
        if (hoveredTabIdx !== -1 && hoveredTabIdx !== state.currentActiveSheetIndex) {
            if (session.ghost) session.ghost.style.display = 'none';
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            const targetTab = document.querySelector(`.tab-btn[data-sheet-index="${hoveredTabIdx}"]`);
            if (targetTab) targetTab.classList.add('active');

            switchSheet(hoveredTabIdx, boardW, boardH);
            setDragStatusText(`已切換至底板 #${hoveredTabIdx + 1}，移動後放開放置`, false);
            return;
        }

        const activeCanvas = session.canvas;
        const activeScale = session.scale;
        const activeGhost = session.ghost;
        if (!activeCanvas || !session.redraw) return;

        const rect = activeCanvas.getBoundingClientRect();
        const rawX = (e.clientX - rect.left) / activeScale - session.offsetX;
        const rawY = (e.clientY - rect.top) / activeScale - session.offsetY;

        const targetSheet = state.allSheetsResults[state.currentActiveSheetIndex];
        if (!targetSheet) return;

        const isSameSheet = session.fromSheetIndex === state.currentActiveSheetIndex;
        const ignoreIdx = isSameSheet ? session.itemIndex : -1;

        const placement = computeSnapAndPlacement(
            session.itemData,
            targetSheet.placedItems,
            ignoreIdx,
            rawX,
            rawY,
            boardW,
            boardH,
            gap,
            allowRotation,
            activeScale
        );

        session.preview = placement;

        if (activeGhost) {
            activeGhost.style.display = 'flex';
            activeGhost.style.left = `${placement.x * activeScale}px`;
            activeGhost.style.top = `${placement.y * activeScale}px`;
            activeGhost.style.width = `${placement.w * activeScale}px`;
            activeGhost.style.height = `${placement.h * activeScale}px`;
            activeGhost.classList.toggle('valid', placement.canPlace);
            activeGhost.classList.toggle('invalid', !placement.canPlace);
            activeGhost.textContent = `${placement.w.toFixed(0)}×${placement.h.toFixed(0)}`;
        }

        setDragStatusText(
            placement.canPlace
                ? `底板 #${state.currentActiveSheetIndex + 1} 可放置 (${Math.round(placement.x)}, ${Math.round(placement.y)})`
                : `底板 #${state.currentActiveSheetIndex + 1} 位置重疊或超出底板`,
            !placement.canPlace
        );

        session.redraw({
            hideIndex: ignoreIdx,
            sourceRect: isSameSheet ? session.itemData : null,
            snapX: placement.snapX,
            snapY: placement.snapY,
            gap
        });
    };

    const finishDrag = (e, shouldCommit) => {
        const session = crossSheetDragSession;
        if (!session || session.pointerId !== e.pointerId) return;

        const boardW = parseFloat(document.getElementById('boardW').value);
        const boardH = parseFloat(document.getElementById('boardH').value);

        if (session.sourceOverlay && document.body.contains(session.sourceOverlay)) {
            if (session.sourceOverlay.hasPointerCapture?.(e.pointerId)) {
                try {
                    session.sourceOverlay.releasePointerCapture(e.pointerId);
                } catch (_) {}
            }
            session.sourceOverlay.classList.remove('is-dragging');
        }

        if (session.ghost) session.ghost.style.display = 'none';

        const preview = session.preview;
        const sourceSheet = state.allSheetsResults[session.fromSheetIndex];
        const targetSheet = state.allSheetsResults[state.currentActiveSheetIndex];

        crossSheetDragSession = null;

        if (shouldCommit && preview && preview.canPlace && sourceSheet && targetSheet) {
            sourceSheet.placedItems.splice(session.itemIndex, 1);
            targetSheet.placedItems.push({
                x: preview.x,
                y: preview.y,
                w: preview.w,
                h: preview.h,
                origW: session.itemData.origW,
                origH: session.itemData.origH,
                rotated: preview.rotated
            });

            selectedOverlayIndex = targetSheet.placedItems.length - 1;
            hoveredOverlayIndex = selectedOverlayIndex;
            updateSheetStats();
            switchSheet(state.currentActiveSheetIndex, boardW, boardH);
            setDragStatusText(`已更新至底板 #${state.currentActiveSheetIndex + 1}`, false);
            return;
        }

        if (shouldCommit && preview && !preview.canPlace) {
            setDragStatusText('放不下，已還原原位', true);
        }

        if (session.redraw) {
            session.redraw();
        }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', (e) => finishDrag(e, true));
    window.addEventListener('pointercancel', (e) => finishDrag(e, false));
}

function rotatePlacedItemInPlace(itemIdx) {
    const allowRotation = document.getElementById('allowRotationSelect').value === 'true';
    if (!allowRotation) {
        setDragStatusText('目前參數設定不允許旋轉', true);
        return;
    }

    const boardW = parseFloat(document.getElementById('boardW').value);
    const boardH = parseFloat(document.getElementById('boardH').value);
    const gap = parseFloat(document.getElementById('gap').value) || 0;
    const sheet = state.allSheetsResults[state.currentActiveSheetIndex];
    if (!sheet) return;

    const item = sheet.placedItems[itemIdx];
    if (!item) return;

    const rotW = item.h;
    const rotH = item.w;
    const inBounds = item.x >= 0 && item.y >= 0 && (item.x + rotW) <= boardW + 0.001 && (item.y + rotH) <= boardH + 0.001;
    const overlapped = isOverlapping(sheet.placedItems, { x: item.x, y: item.y, w: rotW, h: rotH }, itemIdx, gap);

    if (!inBounds || overlapped) {
        setDragStatusText('空間不足，無法原地旋轉', true);
        return;
    }

    item.w = rotW;
    item.h = rotH;
    item.rotated = !item.rotated;
    selectedOverlayIndex = itemIdx;
    hoveredOverlayIndex = itemIdx;

    updateSheetStats();
    switchSheet(state.currentActiveSheetIndex, boardW, boardH);
    setDragStatusText(`已旋轉 ${item.origW}×${item.origH}`, false);
}

function setDragStatusText(text, isInvalid = false) {
    const pill = document.getElementById('dragStatusPill');
    if (!pill) return;
    pill.textContent = text;
    pill.classList.toggle('invalid', Boolean(isInvalid));
}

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
    hoveredOverlayIndex = -1;
    selectedOverlayIndex = -1;
    crossSheetDragSession = null;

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
        btn.type = 'button';
        btn.dataset.sheetIndex = String(idx);
        btn.className = `tab-btn ${idx === state.currentActiveSheetIndex ? 'active' : ''}`;
        btn.innerText = `底板 #${idx + 1} (${sheet.usage}%)`;

        btn.onclick = () => {
            state.currentActiveSheetIndex = idx;
            hoveredOverlayIndex = -1;
            selectedOverlayIndex = -1;
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            switchSheet(idx, boardW, boardH);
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

function renderLegend(container, boardW, boardH, placedItems, onRefresh) {
    const legendEl = document.createElement('div');
    legendEl.className = 'sheet-legend';
    legendEl.id = 'sheetLegend';

    const title = document.createElement('span');
    title.className = 'legend-title';
    title.textContent = '色塊圖例（懸浮高亮／點擊鎖定）：';
    legendEl.appendChild(title);

    const groups = new Map();
    placedItems.forEach(item => {
        const key = getItemDimKey(item);
        const existing = groups.get(key);
        if (existing) {
            existing.count += 1;
        } else {
            groups.set(key, {
                key,
                label: `${item.origW}×${item.origH}`,
                color: state.globalDimColorMap[key] || '#1e40af',
                count: 1
            });
        }
    });

    groups.forEach(group => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'legend-chip';
        chip.dataset.dimKey = group.key;

        const activeKey = getActiveHighlightKey();
        if (lockedDimKey === group.key) chip.classList.add('active');
        else if (activeKey && activeKey !== group.key) chip.classList.add('dimmed');

        const swatch = document.createElement('span');
        swatch.className = 'legend-swatch';
        swatch.style.backgroundColor = group.color;

        const text = document.createElement('span');
        text.textContent = `${group.label} (${group.count}片)`;

        chip.appendChild(swatch);
        chip.appendChild(text);

        chip.addEventListener('mouseenter', () => {
            highlightedDimKey = group.key;
            onRefresh();
        });

        chip.addEventListener('mouseleave', () => {
            highlightedDimKey = null;
            onRefresh();
        });

        chip.addEventListener('click', () => {
            lockedDimKey = lockedDimKey === group.key ? null : group.key;
            onRefresh();
        });

        legendEl.appendChild(chip);
    });

    container.appendChild(legendEl);
}

function syncLegendClasses() {
    const legendEl = document.getElementById('sheetLegend');
    if (!legendEl) return;
    const activeKey = getActiveHighlightKey();

    legendEl.querySelectorAll('.legend-chip').forEach(chip => {
        const key = chip.dataset.dimKey;
        chip.classList.toggle('active', lockedDimKey === key);
        chip.classList.toggle('dimmed', Boolean(activeKey && activeKey !== key));
    });
}

function computeSnapAndPlacement(originalItem, targetPlacedItems, ignoreIdx, rawX, rawY, boardW, boardH, gap, allowRotation, scale) {
    let fitW = originalItem.w;
    let fitH = originalItem.h;
    let fitRotated = originalItem.rotated;

    const snapThreshold = 15;
    const snapXCandidates = [0, boardW - fitW];
    const snapYCandidates = [0, boardH - fitH];

    targetPlacedItems.forEach((p, idx) => {
        if (idx === ignoreIdx) return;
        snapXCandidates.push(p.x, p.x + p.w + gap, p.x - fitW - gap);
        snapYCandidates.push(p.y, p.y + p.h + gap, p.y - fitH - gap);
    });

    let bestX = rawX;
    let minXDist = Infinity;
    let snappedXGuide = null;

    snapXCandidates.forEach(cand => {
        const dist = Math.abs((rawX * scale) - (cand * scale));
        if (dist < minXDist && dist <= snapThreshold) {
            minXDist = dist;
            bestX = cand;
            snappedXGuide = cand;
        }
    });

    let bestY = rawY;
    let minYDist = Infinity;
    let snappedYGuide = null;

    snapYCandidates.forEach(cand => {
        const dist = Math.abs((rawY * scale) - (cand * scale));
        if (dist < minYDist && dist <= snapThreshold) {
            minYDist = dist;
            bestY = cand;
            snappedYGuide = cand;
        }
    });

    const checkInBounds = (x, y, w, h) =>
        x >= 0 && y >= 0 && (x + w) <= boardW + 0.001 && (y + h) <= boardH + 0.001;

    let canPlace = false;
    if (checkInBounds(bestX, bestY, fitW, fitH) && !isOverlapping(targetPlacedItems, { x: bestX, y: bestY, w: fitW, h: fitH }, ignoreIdx, gap)) {
        canPlace = true;
    } else if (allowRotation) {
        const rotW = originalItem.h;
        const rotH = originalItem.w;
        if (checkInBounds(bestX, bestY, rotW, rotH) && !isOverlapping(targetPlacedItems, { x: bestX, y: bestY, w: rotW, h: rotH }, ignoreIdx, gap)) {
            canPlace = true;
            fitW = rotW;
            fitH = rotH;
            fitRotated = !originalItem.rotated;
        }
    }

    return {
        x: bestX,
        y: bestY,
        w: fitW,
        h: fitH,
        rotated: fitRotated,
        canPlace,
        snapX: snappedXGuide,
        snapY: snappedYGuide
    };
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

    const redraw = (dragState = null) => {
        drawSheetToCanvas(canvas, boardW, boardH, placedItems, scale, dragState);
        syncLegendClasses();
    };

    redraw();

    if (state.isDragMode) {
        bindRotateShortcutOnce();
        bindWindowDragListenersOnce();

        const hintBar = document.createElement('div');
        hintBar.className = 'drag-hint-bar';
        hintBar.innerHTML = `
            <span>拖曳切片可自動磁吸或跨底板切換；懸浮或點選後按 <strong>R</strong> 或 <strong>雙擊</strong> 可原地旋轉 90°</span>
            <span id="dragStatusPill" class="status-pill">拖曳模式已啟用</span>
        `;
        container.appendChild(hintBar);

        setupInteractiveDragOverlay(canvasWrapper, canvas, boardW, boardH, placedItems, scale, redraw);
    }

    renderLegend(container, boardW, boardH, placedItems, () => redraw());
}

function findHoveredTabIndex(clientX, clientY) {
    const elements = document.elementsFromPoint(clientX, clientY);
    for (const el of elements) {
        const tab = el.closest?.('.tab-btn[data-sheet-index]');
        if (tab) {
            const idx = parseInt(tab.dataset.sheetIndex, 10);
            if (!isNaN(idx)) return idx;
        }
    }
    return -1;
}

function setupInteractiveDragOverlay(wrapper, canvas, boardW, boardH, placedItems, scale, redraw) {
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost-preview';
    ghost.style.display = 'none';
    wrapper.appendChild(ghost);

    if (crossSheetDragSession) {
        crossSheetDragSession.wrapper = wrapper;
        crossSheetDragSession.canvas = canvas;
        crossSheetDragSession.scale = scale;
        crossSheetDragSession.redraw = redraw;
        crossSheetDragSession.ghost = ghost;
        crossSheetDragSession.preview = null;

        if (crossSheetDragSession.fromSheetIndex === state.currentActiveSheetIndex) {
            redraw({
                hideIndex: crossSheetDragSession.itemIndex,
                sourceRect: crossSheetDragSession.itemData,
                snapX: null,
                snapY: null,
                gap: parseFloat(document.getElementById('gap').value) || 0
            });
        }
    }

    placedItems.forEach((item, itemIdx) => {
        const overlay = document.createElement('div');
        overlay.className = 'drag-overlay-item';
        if (selectedOverlayIndex === itemIdx) overlay.classList.add('is-selected');
        if (
            crossSheetDragSession &&
            crossSheetDragSession.fromSheetIndex === state.currentActiveSheetIndex &&
            crossSheetDragSession.itemIndex === itemIdx
        ) {
            overlay.classList.add('is-dragging');
        }
        overlay.style.left = `${item.x * scale}px`;
        overlay.style.top = `${item.y * scale}px`;
        overlay.style.width = `${item.w * scale}px`;
        overlay.style.height = `${item.h * scale}px`;

        overlay.addEventListener('mouseenter', () => {
            if (crossSheetDragSession) return;
            hoveredOverlayIndex = itemIdx;
            highlightedDimKey = getItemDimKey(item);
            syncLegendClasses();
            setDragStatusText(`切片 ${item.origW}×${item.origH}（按 R 旋轉）`, false);
        });

        overlay.addEventListener('mouseleave', () => {
            if (crossSheetDragSession) return;
            if (hoveredOverlayIndex === itemIdx) hoveredOverlayIndex = -1;
            highlightedDimKey = null;
            syncLegendClasses();
        });

        overlay.addEventListener('dblclick', (e) => {
            e.preventDefault();
            rotatePlacedItemInPlace(itemIdx);
        });

        overlay.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();

            selectedOverlayIndex = itemIdx;
            hoveredOverlayIndex = itemIdx;
            overlay.classList.add('is-dragging');

            const rect = canvas.getBoundingClientRect();
            const pointerX = (e.clientX - rect.left) / scale;
            const pointerY = (e.clientY - rect.top) / scale;

            crossSheetDragSession = {
                pointerId: e.pointerId,
                sourceOverlay: overlay,
                fromSheetIndex: state.currentActiveSheetIndex,
                itemIndex: itemIdx,
                offsetX: pointerX - item.x,
                offsetY: pointerY - item.y,
                itemData: { ...item },
                preview: null,
                wrapper,
                canvas,
                scale,
                redraw,
                ghost
            };
        });

        wrapper.appendChild(overlay);
    });
}

function drawSheetToCanvas(canvas, boardW, boardH, placedItems, scale, dragState = null) {
    const ctx = canvas.getContext('2d');
    const activeHighlight = getActiveHighlightKey();

    ctx.fillStyle = '#e8d8c3';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, canvas.width, canvas.height);

    if (dragState && dragState.sourceRect) {
        const sr = dragState.sourceRect;
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(sr.x * scale, sr.y * scale, sr.w * scale, sr.h * scale);
        ctx.strokeRect(sr.x * scale, sr.y * scale, sr.w * scale, sr.h * scale);
        ctx.restore();
    }

    placedItems.forEach((item, idx) => {
        if (dragState && dragState.hideIndex === idx) return;

        const x = item.x * scale;
        const y = item.y * scale;
        const w = item.w * scale;
        const h = item.h * scale;

        const key = getItemDimKey(item);
        const fillColor = state.globalDimColorMap[key] || '#1e40af';
        const isHighlighted = activeHighlight === key;
        const isDimmed = Boolean(activeHighlight && activeHighlight !== key);

        ctx.save();
        ctx.fillStyle = fillColor;
        ctx.globalAlpha = isDimmed ? 0.25 : (isHighlighted ? 0.98 : 0.85);
        ctx.fillRect(x, y, w, h);

        ctx.globalAlpha = isDimmed ? 0.45 : 1.0;
        ctx.strokeStyle = isHighlighted ? '#fde047' : '#ffffff';
        ctx.lineWidth = isHighlighted ? 2.5 : 1.5;
        ctx.strokeRect(x, y, w, h);

        if (w > 28 && h > 16) {
            ctx.fillStyle = '#ffffff';
            ctx.font = `600 ${Math.max(10, Math.min(13, w / 5))}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const label = `${item.origW}×${item.origH}${item.rotated ? ' ↻' : ''}`;
            ctx.fillText(label, x + w / 2, y + h / 2);
        }
        ctx.restore();
    });

    if (dragState) {
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 1.5;
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 11px sans-serif';

        if (dragState.snapX !== null && dragState.snapX !== undefined) {
            const px = dragState.snapX * scale;
            ctx.beginPath();
            ctx.moveTo(px, 0);
            ctx.lineTo(px, canvas.height);
            ctx.stroke();
            ctx.fillText(`X=${Math.round(dragState.snapX)}`, Math.min(px + 4, canvas.width - 54), 14);
        }

        if (dragState.snapY !== null && dragState.snapY !== undefined) {
            const py = dragState.snapY * scale;
            ctx.beginPath();
            ctx.moveTo(0, py);
            ctx.lineTo(canvas.width, py);
            ctx.stroke();
            ctx.fillText(`Y=${Math.round(dragState.snapY)}`, 6, Math.max(py - 5, 14));
        }

        if (dragState.gap > 0 && (dragState.snapX !== null || dragState.snapY !== null)) {
            ctx.fillStyle = '#0284c7';
            ctx.fillText(`鋸縫 ${dragState.gap}`, canvas.width - 68, canvas.height - 10);
        }
        ctx.restore();
    }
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
