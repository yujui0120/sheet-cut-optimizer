const ALLOWED_IPS = [];
const PASSCODE = '';

export function verifyPasscode(inputCode) {
    const normalized = String(inputCode || '').trim();
    return PASSCODE !== '' && normalized === PASSCODE;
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
        if (ALLOWED_IPS.includes(ip)) {
            if (typeof onGranted === 'function') onGranted();
            return;
        }
    } catch (err) {}

    const statusEl = document.querySelector('#loaderContentArea p');
    if (statusEl) {
        statusEl.textContent = '無法自動偵測授權 IP，請點選下方按鈕輸入通行碼。';
    }

    if (typeof window.openManualAuthModal === 'function') {
        window.openManualAuthModal();
    }
}
