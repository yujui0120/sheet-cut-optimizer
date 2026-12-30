import { ALLOWED_IPS, PASSCODE } from './config.js';

export function verifyPasscode(inputCode) {
    const normalized = String(inputCode || '').trim();
    const expected = String(PASSCODE || '').trim();
    return expected !== '' && normalized === expected;
}

window.verifyManualPasscode = verifyPasscode;

async function fetchPublicIpWithTimeout(timeoutMs = 5000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch('https://api.ipify.org?format=json', {
            signal: controller.signal,
            cache: 'no-store'
        });
        if (!res.ok) throw new Error('IP lookup failed');
        const data = await res.json();
        return String(data.ip || '').trim();
    } finally {
        clearTimeout(timer);
    }
}

export async function verifyUserAccess(onGranted) {
    try {
        const ip = await fetchPublicIpWithTimeout();
        if (Array.isArray(ALLOWED_IPS) && ALLOWED_IPS.includes(ip)) {
            if (typeof onGranted === 'function') onGranted();
            return;
        }
    } catch (err) {}

    const loaderArea = document.getElementById('loaderContentArea');
    const spinner = loaderArea ? loaderArea.querySelector('.spinner') : null;
    if (spinner) {
        spinner.style.display = 'none';
    }

    const statusEl = loaderArea ? loaderArea.querySelector('p') : null;
    if (statusEl) {
        statusEl.textContent = '無法自動偵測授權 IP，請點選下方按鈕輸入通行碼。';
    }

    if (typeof window.openManualAuthModal === 'function') {
        window.openManualAuthModal();
    }
}
