const modalHideTimers = new WeakMap();
const modalOpenRafs = new WeakMap();

export async function loadModals() {
    try {
        const [noticeRes, guideRes] = await Promise.all([
            fetch('notice.html'),
            fetch('guide.html')
        ]);
        const noticeHtml = await noticeRes.text();
        const guideHtml = await guideRes.text();

        const container = document.getElementById('modalContainer');
        if (container) {
            container.innerHTML = noticeHtml + guideHtml;
            setupModalScrollLock();
        }
    } catch (err) {}
}

function isAnyModalOpen() {
    return Array.from(document.querySelectorAll('.modal-backdrop')).some(backdrop =>
        backdrop.classList.contains('show')
    );
}

function syncBodyScrollLock() {
    document.body.classList.toggle('modal-open', isAnyModalOpen());
}

export function setupModalScrollLock() {
    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
        if (backdrop.dataset.scrollLockBound === 'true') return;
        backdrop.dataset.scrollLockBound = 'true';

        backdrop.addEventListener('wheel', (e) => {
            const modalBody = backdrop.querySelector('.modal-body');
            if (!modalBody) {
                e.preventDefault();
                return;
            }

            if (!modalBody.contains(e.target)) {
                e.preventDefault();
                return;
            }

            const scrollTop = modalBody.scrollTop;
            const scrollHeight = modalBody.scrollHeight;
            const height = modalBody.clientHeight;
            const delta = e.deltaY;

            if (scrollHeight <= height) {
                e.preventDefault();
            } else if (delta < 0 && scrollTop <= 0) {
                e.preventDefault();
            } else if (delta > 0 && (scrollTop + height >= scrollHeight - 1)) {
                e.preventDefault();
            }
        }, { passive: false });
    });
}

export function showModalBackdrop(modal, beforeShow = null) {
    if (!modal) return;
    setupModalScrollLock();

    const pendingTimer = modalHideTimers.get(modal);
    if (pendingTimer) {
        clearTimeout(pendingTimer);
        modalHideTimers.delete(modal);
    }

    const pendingRaf = modalOpenRafs.get(modal);
    if (pendingRaf) {
        cancelAnimationFrame(pendingRaf);
        modalOpenRafs.delete(modal);
    }

    if (typeof beforeShow === 'function') beforeShow(modal);

    modal.style.display = 'flex';
    const rafId = requestAnimationFrame(() => {
        modalOpenRafs.delete(modal);
        modal.classList.add('show');
        syncBodyScrollLock();
    });
    modalOpenRafs.set(modal, rafId);
}

export function hideModalBackdrop(modal, afterHide = null) {
    if (!modal) return;

    const pendingRaf = modalOpenRafs.get(modal);
    if (pendingRaf) {
        cancelAnimationFrame(pendingRaf);
        modalOpenRafs.delete(modal);
    }

    modal.classList.remove('show');
    syncBodyScrollLock();

    const timer = setTimeout(() => {
        modalHideTimers.delete(modal);
        if (!modal.classList.contains('show')) {
            modal.style.display = 'none';
        }
        if (typeof afterHide === 'function') afterHide();
    }, 160);

    modalHideTimers.set(modal, timer);
}

export function openGuideModal() {
    const modal = document.getElementById('guideModal');
    showModalBackdrop(modal, (target) => {
        target.querySelectorAll('.notice-section').forEach(section => {
            section.classList.remove('active');
            const list = section.querySelector('.modal-notice-list');
            if (list) list.style.display = 'none';
        });
    });
}

export function closeGuideModal() {
    hideModalBackdrop(document.getElementById('guideModal'));
}

export function toggleNoticeSection(headerElem) {
    const section = headerElem.closest('.notice-section');
    const modalBody = section.closest('.modal-body');
    const list = section.querySelector('.modal-notice-list');
    const isActive = section.classList.contains('active');

    if (section.closest('#guideModal')) {
        modalBody.querySelectorAll('.notice-section').forEach(s => {
            s.classList.remove('active');
            const l = s.querySelector('.modal-notice-list');
            if (l) l.style.display = 'none';
        });
    }

    if (!isActive) {
        section.classList.add('active');
        list.style.display = 'block';
    }
}

export function openNoticeModal() {
    showModalBackdrop(document.getElementById('noticeModal'));
}

export function closeNoticeModal() {
    hideModalBackdrop(document.getElementById('noticeModal'));
}

export function openContactModal() {
    showModalBackdrop(document.getElementById('contactModal'));
}

export function closeContactModal() {
    hideModalBackdrop(document.getElementById('contactModal'));
}
