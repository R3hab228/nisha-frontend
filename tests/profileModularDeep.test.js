import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function createClassList(initial = []) {
    const set = new Set(initial);
    return {
        add: (...names) => names.forEach(n => n && set.add(n)),
        remove: (...names) => names.forEach(n => n && set.delete(n)),
        contains: (name) => set.has(name),
        toggle: (name, force) => {
            const next = typeof force === 'boolean' ? force : !set.has(name);
            if (next) set.add(name);
            else set.delete(name);
            return next;
        }
    };
}

function createFakeEl(id = '', tag = 'div') {
    const listeners = new Map();
    const attrs = new Map();
    const styleMap = new Map();
    const el = {
        id,
        tagName: tag.toUpperCase(),
        type: 'text',
        value: '',
        textContent: '',
        _innerHTML: '',
        disabled: false,
        readOnly: false,
        inert: false,
        dataset: {},
        children: [],
        classList: createClassList(),
        style: {
            set display(v) { styleMap.set('display', v); },
            get display() { return styleMap.get('display') || ''; },
            set color(v) { styleMap.set('color', v); },
            get color() { return styleMap.get('color') || ''; },
            set opacity(v) { styleMap.set('opacity', String(v)); },
            get opacity() { return styleMap.get('opacity') || ''; },
            set overflow(v) { styleMap.set('overflow', v); },
            get overflow() { return styleMap.get('overflow') || ''; }
        },
        set innerHTML(v) { el._innerHTML = String(v); },
        get innerHTML() { return el._innerHTML; },
        addEventListener: (ev, fn) => {
            if (!listeners.has(ev)) listeners.set(ev, []);
            listeners.get(ev).push(fn);
        },
        dispatchEvent: (ev) => {
            (listeners.get(ev.type) || []).forEach(fn => fn(ev));
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        hasAttribute: (k) => attrs.has(k),
        removeAttribute: (k) => attrs.delete(k),
        appendChild: (child) => {
            if (child && child.tagName === 'FRAGMENT' && Array.isArray(child.children)) {
                el.children.push(...child.children);
                child.children = [];
                return child;
            }
            el.children.push(child);
            return child;
        },
        replaceChildren: () => { el._innerHTML = ''; el.children = []; },
        querySelector: () => null,
        focus: vi.fn(),
        blur: vi.fn(),
        setSelectionRange: vi.fn()
    };
    return el;
}

describe('Modular Profile, Auth, Contacts, Delivery & Favorites Deep Suite (js/profile/*.js)', () => {
    let elements;
    let storeMap;
    let sessionMap;
    let storageMock;
    let mockToast;
    let mockSupabase;
    let origDoc;
    let origWin;
    let origStorage;

    beforeEach(async () => {
        vi.useFakeTimers();
        vi.resetModules();

        origDoc = globalThis.document;
        origWin = globalThis.window;
        origStorage = globalThis.storage;

        elements = new Map();
        const getEl = (id) => {
            if (!elements.has(id)) elements.set(id, createFakeEl(id));
            return elements.get(id);
        };

        storeMap = new Map();
        sessionMap = new Map();
        storageMock = {
            get: (k, fb = null) => (storeMap.has(k) ? storeMap.get(k) : fb),
            set: (k, v) => storeMap.set(k, String(v)),
            remove: (k) => storeMap.delete(k),
            getJSON: (k, fb = null) => (storeMap.has(k) ? JSON.parse(storeMap.get(k)) : fb),
            setJSON: (k, v) => storeMap.set(k, JSON.stringify(v)),
            session: {
                getJSON: (k, fb = null) => (sessionMap.has(k) ? JSON.parse(sessionMap.get(k)) : fb),
                setJSON: (k, v) => sessionMap.set(k, JSON.stringify(v)),
                set: (k, v) => sessionMap.set(k, String(v))
            }
        };

        mockToast = vi.fn();

        const queryChain = {
            select: vi.fn(() => queryChain),
            eq: vi.fn(() => queryChain),
            neq: vi.fn(() => queryChain),
            ilike: vi.fn(() => queryChain),
            limit: vi.fn(async () => ({ data: [], error: null })),
            single: vi.fn(async () => ({ data: null, error: null })),
            update: vi.fn(() => ({ eq: vi.fn(async () => ({ data: null, error: null })) })),
            upsert: vi.fn(async () => ({ data: null, error: null })),
            insert: vi.fn(async () => ({ data: null, error: null })),
            delete: vi.fn(() => ({ match: vi.fn(async () => ({ data: null, error: null })) }))
        };

        mockSupabase = {
            auth: {
                getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
                signUp: vi.fn(async () => ({ data: { user: { id: 'u-1', email: 'a@b.co' } }, error: null })),
                signInWithPassword: vi.fn(async () => ({ data: { user: { id: 'u-1' } }, error: null })),
                signOut: vi.fn(async () => ({ error: null })),
                resetPasswordForEmail: vi.fn(async () => ({ error: null })),
                signInWithOAuth: vi.fn(async () => ({ data: {}, error: null })),
                updateUser: vi.fn(async () => ({ data: {}, error: null })),
                onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } }))
            },
            from: vi.fn(() => queryChain),
            rpc: vi.fn(async () => ({ data: null, error: null })),
            channel: vi.fn(() => {
                const ch = { on: vi.fn(() => ch), subscribe: vi.fn(() => ch) };
                return ch;
            }),
            removeChannel: vi.fn()
        };

        const docListeners = new Map();
        globalThis.document = {
            readyState: 'complete',
            activeElement: null,
            body: { style: {} },
            getElementById: (id) => getEl(id),
            querySelector: vi.fn(() => null),
            querySelectorAll: vi.fn(() => []),
            createElement: (tag) => createFakeEl('', tag),
            createDocumentFragment: () => createFakeEl('frag', 'fragment'),
            addEventListener: (ev, fn) => {
                if (!docListeners.has(ev)) docListeners.set(ev, []);
                docListeners.get(ev).push(fn);
            },
            _docListeners: docListeners,
            visibilityState: 'visible'
        };

        globalThis.window = globalThis;
        globalThis.storage = storageMock;
        globalThis.getSupabase = () => mockSupabase;
        globalThis.showToast = mockToast;
        globalThis.location = { origin: 'https://www.nisha-store.shop', href: 'https://www.nisha-store.shop/' };
        globalThis.open = vi.fn(() => ({ closed: false }));
        globalThis.scrollTo = vi.fn();
        globalThis.escapeHtml = (s) => String(s || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        globalThis.currentUser = undefined;
        globalThis.userProfile = undefined;
        globalThis.favorites = undefined;
        globalThis.isRegMode = undefined;
        globalThis.showingOnlyFavs = false;
        globalThis.cart = [];
        globalThis.allItems = [];
        globalThis.apiClient = { post: vi.fn(async () => ({ success: true, data: [] })) };
        globalThis.store = { set: vi.fn() };
        delete globalThis.i18next;
        delete globalThis.withWebLock;
        delete globalThis.getNPStorageAsync;
        delete globalThis.setNPStorage;
        delete globalThis.filterAndSortBranches;
        delete globalThis.showTerminalModal;
        delete globalThis.applyFilters;
        delete globalThis.updateCartUI;
        delete globalThis.syncCartToServer;
        delete globalThis.subscribeUserRealtime;
        delete globalThis.syncUserBargains;
        delete globalThis.checkUnreadSupportReplies;
        delete globalThis.clearCheckoutDraft;
        delete globalThis.resetCheckoutAddressState;
        delete globalThis.updateProposeAndCheckoutFields;
        delete globalThis.updateCardDOM;
        delete globalThis.removeSoldItemFromCart;
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        globalThis.document = origDoc;
        globalThis.window = origWin;
        globalThis.storage = origStorage;
    });

    it('1. maintains an acyclic ES module DAG and re-exports full profile API via barrel', async () => {
        const files = [
            'profile.js',
            'profile-state.js',
            'profile-favorites.js',
            'profile-contacts.js',
            'profile-delivery.js',
            'profile-session.js',
            'profile-auth.js'
        ];
        const graph = new Map();
        for (const f of files) {
            const code = readFileSync(resolve(ROOT_DIR, 'js/profile', f), 'utf8');
            const deps = [];
            const re = /(?:import|export\s+\*)\s+(?:[\s\S]*?\s+from\s+)?['"]\.\/([^'"]+)['"]/g;
            let m;
            while ((m = re.exec(code)) !== null) {
                deps.push(m[1]);
            }
            graph.set(f, deps);
        }

        const visiting = new Set();
        const visited = new Set();
        const visit = (node) => {
            expect(visiting.has(node)).toBe(false);
            if (visited.has(node)) return;
            visiting.add(node);
            for (const dep of graph.get(node) || []) visit(dep);
            visiting.delete(node);
            visited.add(node);
        };
        files.forEach(visit);

        const mod = await import('../js/profile/profile.js');
        [
            'profileState', 'checkSession', 'openProfileModal', 'handleAuth', 'toggleRegMode',
            'handleForgotPassword', 'logout', 'loginWithGoogle', 'initAuthListener',
            'renderProfilePhone', 'renderProfileTg', 'showContactInput', 'saveContactFromInput',
            'checkPendingContactVerification', 'searchProfileNPCity', 'loadProfileBranches',
            'renderProfileDelivery', 'saveProfileDeliveryFromForm', 'loadFavorites', 'toggleFav',
            'filterFavorites', 'updateFavBadge'
        ].forEach(sym => {
            expect(mod[sym]).toBeDefined();
        });
        expect(typeof globalThis.checkSession).toBe('function');
        expect(typeof globalThis.toggleFav).toBe('function');
        expect(typeof globalThis.saveDeliveryToProfile).toBe('function');
    });

    it('2. profile-state.js synchronizes reactive window.* globals bidirectionally with profileState', async () => {
        storeMap.set('nisha_cached_favorites', JSON.stringify(['fav-cached-1']));
        const { profileState } = await import('../js/profile/profile-state.js');

        expect(profileState.favorites).toEqual(['fav-cached-1']);
        expect(window.favorites).toEqual(['fav-cached-1']);

        window.userProfile = { full_name: 'Test User', phone: '+380991112233' };
        expect(profileState.userProfile.full_name).toBe('Test User');

        profileState.currentUser = { id: 'uid-99', email: 'test@nisha.shop' };
        expect(window.currentUser.id).toBe('uid-99');

        profileState.isRegMode = true;
        expect(window.isRegMode).toBe(true);
    });

    it('3. profile-auth.js handles register upsert, forgot-password validation, logout cleanup & auth listener events', async () => {
        const { handleAuth, handleForgotPassword, logout, initAuthListener } = await import('../js/profile/profile-auth.js');
        const { profileState } = await import('../js/profile/profile-state.js');

        // Register requires nickname
        document.getElementById('authEmail').value = 'new@nisha.shop';
        document.getElementById('authPass').value = 'strongpass12';
        document.getElementById('authUsername').value = '';
        await handleAuth('register', false);
        expect(mockToast).toHaveBeenCalledWith('Для регистрации нужен никнейм!', 'error');

        // Valid register calls signUp + profiles.upsert
        document.getElementById('authUsername').value = 'ArchiveKing';
        const upsertMock = vi.fn(async () => ({ error: null }));
        mockSupabase.from.mockImplementation(() => ({
            select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }),
            upsert: upsertMock
        }));
        await handleAuth('register', false);
        expect(upsertMock).toHaveBeenCalledWith({ id: 'u-1', username: 'ArchiveKing' }, { onConflict: 'id' });

        // Auth error localization
        mockSupabase.auth.signInWithPassword.mockResolvedValueOnce({ data: null, error: { message: 'Email not confirmed' } });
        await handleAuth('login', false);
        expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('Подтвердите email'), 'error');

        // Forgot password escapes HTML email
        document.getElementById('modalAuthEmail').value = 'user+tag@nisha.shop';
        await handleForgotPassword(true);
        expect(mockSupabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('user+tag@nisha.shop', {
            redirectTo: 'https://www.nisha-store.shop'
        });

        // Logout clears storage & SW api cache
        storeMap.set('nisha_last_phone', '+380671234567');
        storeMap.set('nisha_profile_delivery', '{"full_name":"X"}');
        globalThis.caches = { delete: vi.fn(async () => true) };
        globalThis.applyFilters = vi.fn();
        await logout();
        expect(storeMap.has('nisha_last_phone')).toBe(false);
        expect(storeMap.has('nisha_profile_delivery')).toBe(false);
        expect(globalThis.caches.delete).toHaveBeenCalledWith('nisha-api-v2');
        expect(globalThis.applyFilters).toHaveBeenCalled();

        // Auth listener handles TOKEN_REFRESHED and SIGNED_OUT
        let authCb = null;
        mockSupabase.auth.onAuthStateChange.mockImplementation((cb) => { authCb = cb; });
        initAuthListener();
        await authCb('TOKEN_REFRESHED', { user: { id: 'u-refreshed' } });
        expect(profileState.currentUser.id).toBe('u-refreshed');
        await authCb('SIGNED_OUT', null);
        expect(profileState.currentUser).toBeNull();

        // Auth listener handles PASSWORD_RECOVERY cleanly even without full DOM
        await expect(authCb('PASSWORD_RECOVERY', { user: { id: 'u-recovery' } })).resolves.not.toThrow();

        // Auth listener also handles INITIAL_SESSION when early-init captured type=recovery before SDK initialized
        globalThis.window.__NISHA_PASSWORD_RECOVERY_PENDING__ = true;
        await expect(authCb('INITIAL_SESSION', { user: { id: 'u-recovery-init' } })).resolves.not.toThrow();
        expect(globalThis.window.__NISHA_PASSWORD_RECOVERY_PENDING__).toBe(false);

        // Full password recovery modal flow with DOM elements
        const { showPasswordRecoveryModal } = await import('../js/profile/profile-auth.js');
        const recoveryNodes = {
            '.password-recovery-form': createFakeEl('recoveryForm'),
            '#recoveryNewPassword': createFakeEl('recoveryNewPassword'),
            '#recoveryConfirmPassword': createFakeEl('recoveryConfirmPassword'),
            '.recovery-submit': createFakeEl('recoverySubmit'),
            '.recovery-cancel': createFakeEl('recoveryCancel')
        };
        const createdOverlay = createFakeEl('recoveryOverlay');
        createdOverlay.querySelector = (sel) => recoveryNodes[sel] || null;
        createdOverlay.remove = vi.fn();

        const prevCreateEl = globalThis.document.createElement;
        const prevAppend = globalThis.document.body.appendChild;
        const prevQuerySel = globalThis.document.querySelector;
        globalThis.document.createElement = vi.fn(() => createdOverlay);
        globalThis.document.body.appendChild = vi.fn();
        globalThis.document.querySelector = vi.fn(() => null);

        mockSupabase.auth.updateUser.mockClear();
        mockToast.mockClear();

        const modalPromise = showPasswordRecoveryModal();

        // Too short password
        recoveryNodes['#recoveryNewPassword'].value = '123';
        recoveryNodes['#recoveryConfirmPassword'].value = '123';
        recoveryNodes['.password-recovery-form'].dispatchEvent({ type: 'submit', preventDefault: vi.fn() });
        expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
        expect(mockToast).toHaveBeenLastCalledWith(expect.stringContaining('минимум 6'), 'error');

        // Mismatched passwords
        recoveryNodes['#recoveryNewPassword'].value = 'newpass123';
        recoveryNodes['#recoveryConfirmPassword'].value = 'otherpass123';
        recoveryNodes['.password-recovery-form'].dispatchEvent({ type: 'submit', preventDefault: vi.fn() });
        expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
        expect(mockToast).toHaveBeenLastCalledWith(expect.stringContaining('не совпадают'), 'error');

        // Valid matching passwords
        recoveryNodes['#recoveryNewPassword'].value = 'newpass123';
        recoveryNodes['#recoveryConfirmPassword'].value = 'newpass123';
        recoveryNodes['.password-recovery-form'].dispatchEvent({ type: 'submit', preventDefault: vi.fn() });
        await expect(modalPromise).resolves.toBe(true);
        expect(mockSupabase.auth.updateUser).toHaveBeenCalledWith({ password: 'newpass123' });
        expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('Пароль успешно обновлен'), 'success');
        expect(createdOverlay.remove).toHaveBeenCalled();

        globalThis.document.createElement = prevCreateEl;
        globalThis.document.body.appendChild = prevAppend;
        globalThis.document.querySelector = prevQuerySel;
    });

    it('4. profile-contacts.js validates phone/TG, blocks blacklisted numbers, enforces 10s cooldown & resolves dual OTP', async () => {
        const contacts = await import('../js/profile/profile-contacts.js');
        const { profileState } = await import('../js/profile/profile-state.js');
        contacts.resetContactOtpTestFlags();
        profileState.currentUser = { id: 'user-otp-1' };

        // Blacklisted phone rejection (checked via backend /api/auth/check-blacklist)
        const phoneInput = document.getElementById('profilePhoneInput');
        phoneInput.value = '0991112233';
        window.apiClient = {
            post: vi.fn(async (url) => {
                if (url === '/api/auth/check-blacklist') return { success: true, blacklisted: true };
                return { success: true };
            })
        };
        mockSupabase.from.mockImplementation(() => (
            { select: () => ({ neq: () => ({ eq: () => ({ limit: async () => ({ data: [] }) }), ilike: () => ({ limit: async () => ({ data: [] }) }) }) }) }
        ));
        await contacts.saveContactFromInput('phone', false);
        expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('ЗАБЛОКИРОВАН'), 'error');

        // Clean phone passes -> RPC generate_secure_otp + deep link + 10s cooldown
        mockSupabase.from.mockImplementation(() => ({
            select: () => ({
                eq: () => ({ single: async () => ({ data: { phone: '+380991112233', tg: '@linked_tg' }, error: null }) }),
                neq: () => ({ eq: () => ({ limit: async () => ({ data: [] }) }), ilike: () => ({ limit: async () => ({ data: [] }) }) })
            }),
            update: () => ({ eq: async () => ({ error: null }) })
        }));
        mockSupabase.rpc.mockImplementation(async (name) => {
            if (name === 'generate_secure_otp') return { error: null };
            if (name === 'check_otp_verified') return { data: true, error: null };
            return { data: null, error: null };
        });

        window.apiClient = {
            post: vi.fn(async (url, body) => {
                if (url === '/api/auth/check-blacklist') return { success: true, blacklisted: false };
                // Занятость контакта проверяет сервер (вместо прямого RPC check_contact_available)
                if (url === '/api/profile/check-contact') return { success: true, available: true };
                if (url === '/api/auth/telegram-link-token' && body?.type === 'otp') {
                    return { success: true, token: 'otpt_mocktoken1234567890', botUrl: 'https://t.me/nisha_store1_bot?start=otpt_mocktoken1234567890' };
                }
                // Статус подтверждения отдаёт сервер (вместо прямого RPC check_otp_verified)
                if (url === '/api/auth/otp-status' && body?.phone === '+380991112233') {
                    return { success: true, verified: true };
                }
                return { success: true };
            })
        };

        await contacts.saveContactFromInput('phone', false);
        expect(window.apiClient.post).toHaveBeenCalledWith(
            '/api/profile/check-contact',
            { type: 'phone', value: '+380991112233' },
            expect.any(Object)
        );
        expect(mockSupabase.rpc).not.toHaveBeenCalledWith('check_contact_available', expect.anything());
        expect(window.apiClient.post).toHaveBeenCalledWith(
            '/api/auth/telegram-link-token',
            { type: 'otp', phone: '+380991112233' },
            expect.any(Object)
        );
        expect(globalThis.open).toHaveBeenCalledWith(
            'https://t.me/nisha_store1_bot?start=otpt_mocktoken1234567890',
            '_blank',
            'noopener,noreferrer'
        );

        // Cooldown prevents immediate retry
        await contacts.saveContactFromInput('phone', false);
        expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('Подождите'), 'info');

        // Background OTP poll completes (server /api/auth/otp-status) and detects linked Telegram too
        await contacts.checkPendingPhoneVerification();
        expect(window.apiClient.post).toHaveBeenCalledWith('/api/auth/otp-status', { phone: '+380991112233' }, expect.any(Object));
        expect(mockSupabase.rpc).not.toHaveBeenCalledWith('check_otp_verified', expect.anything());
        expect(profileState.userProfile.phone).toBe('+380991112233');
        expect(profileState.userProfile.tg).toBe('@linked_tg');
        expect(mockToast).toHaveBeenCalledWith('Номер и Telegram подтверждены!', 'success');

        // Verify Telegram normalization & removal
        contacts.showContactInput('tg', true);
        const mTgInput = document.getElementById('modalProfileTgInput');
        mTgInput.value = 'https://t.me/archive_drop';
        mTgInput.dispatchEvent({ type: 'input' });
        expect(mTgInput.value).toBe('@archive_drop');

        await contacts.removeProfileContact('tg');
        expect(profileState.userProfile.tg).toBeNull();
        expect(storeMap.has('nisha_last_tg')).toBe(false);
    });

    it('5. profile-delivery.js queries NP cities/branches, reuses branchall IDB cache, saves refs & clears checkout draft', async () => {
        const delivery = await import('../js/profile/profile-delivery.js');
        const { profileState } = await import('../js/profile/profile-state.js');
        profileState.currentUser = { id: 'u-deliv' };
        profileState.userProfile = {};

        globalThis.clearCheckoutDraft = vi.fn();
        globalThis.resetCheckoutAddressState = vi.fn();

        // Short city query hides dropdown
        await delivery.searchProfileNPCity(false, 'А');
        expect(document.getElementById('profileDeliveryCityDropdown').style.display).toBe('none');

        // NP proxy returns city -> click selects ref & loads branches from branchall cache
        globalThis.apiClient.post.mockResolvedValueOnce({
            success: true,
            data: [{
                Addresses: [{ Present: 'м. Львів', DeliveryCity: 'city-lviv-ref', Ref: 'city-lviv-ref' }]
            }]
        });
        globalThis.getNPStorageAsync = vi.fn(async (key) => {
            if (key === 'branchall_city-lviv-ref_') {
                return [
                    { Ref: 'br-1', Description: 'Відділення №1 (до 30 кг)', TypeOfWarehouse: 'std', Number: '1' },
                    { Ref: 'po-2', Description: 'Поштомат №205', TypeOfWarehouse: 'f9316480-5f2d-425d-bc2c-ac7cd29decf0', Number: '205' }
                ];
            }
            return null;
        });
        globalThis.filterAndSortBranches = vi.fn((list, q) => list.filter(b => b.Description.includes(q)));

        await delivery.searchProfileNPCity(false, 'Львів');
        const cityDrop = document.getElementById('profileDeliveryCityDropdown');
        expect(cityDrop.children.length).toBe(1);

        // Select city option -> auto-resolves branch list via branchall cache
        cityDrop.children[0].dispatchEvent({ type: 'click', preventDefault: vi.fn() });
        await vi.advanceTimersByTimeAsync(10);
        expect(delivery.profileSelectedCityRef.desktop).toBe('city-lviv-ref');

        const branchDrop = document.getElementById('profileDeliveryBranchDropdown');
        expect(branchDrop.children.length).toBe(2);
        expect(branchDrop.children[1].className).toBe('profile-np-item-postomat');

        // Select postomat & save delivery form
        branchDrop.children[1].dispatchEvent({ type: 'click', preventDefault: vi.fn() });
        document.getElementById('profileDeliveryFullName').value = 'Петренко Іван';
        await delivery.saveProfileDeliveryFromForm(false);

        expect(globalThis.clearCheckoutDraft).toHaveBeenCalled();
        expect(globalThis.resetCheckoutAddressState).toHaveBeenCalled();
        expect(storeMap.get('nisha_profile_delivery_refs')).toContain('po-2');
        expect(mockToast).toHaveBeenCalledWith('Данные доставки сохранены!', 'success');

        // Fast-forward lock timer -> enters read-only [ ИЗМЕНИТЬ ] state
        await vi.advanceTimersByTimeAsync(850);
        expect(document.getElementById('profileDeliveryFullName').readOnly).toBe(true);
        expect(document.getElementById('profileDeliverySaveBtn').textContent).toBe('[ ИЗМЕНИТЬ ]');
    });

    it('6. profile-session.js handles legacy schema fallback, cart merge, username healing & Realtime notifications', async () => {
        const session = await import('../js/profile/profile-session.js');
        const { profileState } = await import('../js/profile/profile-state.js');

        const authUpdateUser = vi.fn(async () => ({ error: null }));
        const profileUpdateEq = vi.fn(() => ({ then: () => ({ catch: () => {} }) }));
        let selectCalls = 0;

        mockSupabase.auth.getUser.mockResolvedValueOnce({
            data: { user: { id: 'usr-sess', email: 'collector@nisha.shop', user_metadata: {} } },
            error: null
        });
        mockSupabase.auth.updateUser = authUpdateUser;

        mockSupabase.from.mockImplementation((table) => {
            if (table === 'favorites') {
                return { select: () => ({ eq: async () => ({ data: [{ item_id: 'item-a' }], error: null }) }) };
            }
            return {
                select: () => ({
                    eq: () => ({
                        limit: async () => {
                            selectCalls += 1;
                            if (selectCalls === 1) return { data: null, error: { message: 'column full_name missing' } };
                            return { data: [{ id: 'usr-sess', username: 'User', cart: [{ id: 'db-1', name: 'Jacket', _isSold: true }] }], error: null };
                        }
                    })
                }),
                update: () => ({ eq: profileUpdateEq })
            };
        });

        const listeners = {};
        mockSupabase.channel.mockImplementation((name) => {
            const ch = {
                on: (_evt, _cfg, cb) => { listeners[name] = cb; return ch; },
                subscribe: () => ch
            };
            return ch;
        });

        globalThis.cart = [{ id: 'local-1', name: 'Hoodie' }];
        globalThis.syncCartToServer = vi.fn(async () => {});
        globalThis.subscribeUserRealtime = vi.fn();
        globalThis.syncUserBargains = vi.fn();
        globalThis.showTerminalModal = vi.fn();
        globalThis.allItems = [{ id: 'db-1', name: 'Jacket', status: 'available' }];
        globalThis.updateCardDOM = vi.fn();
        globalThis.removeSoldItemFromCart = vi.fn();

        await session.checkSession();

        // Fallback query worked + username healed to 'collector' + cart merged & stripped _isSold
        expect(selectCalls).toBe(2);
        expect(profileState.userProfile.username).toBe('collector');
        expect(authUpdateUser).toHaveBeenCalledWith({
            data: expect.objectContaining({ display_name: 'collector', username: 'collector' })
        });
        expect(globalThis.cart.map(i => i.id)).toEqual(['local-1', 'db-1']);
        expect(globalThis.cart[1]._isSold).toBeUndefined();
        expect(globalThis.subscribeUserRealtime).toHaveBeenCalledWith('usr-sess');
        expect(globalThis.syncUserBargains).toHaveBeenCalled();

        // Realtime order completion & TTN triggers clean modals + catalog sold sync
        listeners['order-status-updates']({
            old: { status: 'Оформлен', tracking_number: '' },
            new: { id: 'abc123-def', status: 'Завершен', tracking_number: '204500001234', items: [{ id: 'db-1', name: 'Jacket' }] }
        });
        expect(globalThis.allItems[0].status).toBe('sold');
        expect(globalThis.showTerminalModal).toHaveBeenCalledWith(
            'ORDER_COMPLETED.LOG',
            expect.any(String),
            '[ ОСТАВИТЬ ОТЗЫВ ]',
            expect.any(Function)
        );
        expect(globalThis.showTerminalModal).toHaveBeenCalledWith(
            'TRACKING_NUMBER.LOG',
            expect.any(String),
            '[ ОТСЛЕДИТЬ ]',
            expect.any(Function)
        );

        // Realtime Q&A answer triggers QUESTION_ANSWERED.LOG
        listeners['qa-updates']({
            old: { answer: '' },
            new: { item_id: 'db-1', answer: 'Доступен в размере M' }
        });
        expect(globalThis.showTerminalModal).toHaveBeenCalledWith(
            'QUESTION_ANSWERED.LOG',
            expect.stringContaining('Доступен в размере M'),
            '[ ПОСМОТРЕТЬ ТОВАР ]',
            expect.any(Function)
        );
    });

    it('7. profile-favorites.js toggles favorites under double-click & Web Lock guards, updates DOM/analytics & filterFavorites', async () => {
        const favs = await import('../js/profile/profile-favorites.js');
        const { profileState } = await import('../js/profile/profile-state.js');

        const modalStar = document.getElementById('modalFavStar');
        globalThis.currentOpenedItem = { id: 'item-42', name: 'Archive Parka' };
        globalThis.allItems = [{ id: 'item-42', name: 'Archive Parka' }];
        globalThis.analytics = { trackFavorite: vi.fn() };
        globalThis.showFavoriteToast = vi.fn();
        globalThis.withWebLock = vi.fn(async (_lock, fn) => fn());
        globalThis.applyFilters = vi.fn();

        // Auth guard
        await favs.toggleFav(null, 'item-42');
        expect(mockToast).toHaveBeenCalledWith('Пожалуйста, войдите в аккаунт', 'error');

        // Signed in -> add favorite
        profileState.currentUser = { id: 'fav-user' };
        await favs.toggleFav({ preventDefault: vi.fn(), stopPropagation: vi.fn() }, 'item-42');
        expect(globalThis.withWebLock).toHaveBeenCalledWith('nisha_fav_lock', expect.any(Function));
        expect(profileState.favorites).toContain('item-42');
        expect(modalStar.classList.contains('active')).toBe(true);
        expect(globalThis.analytics.trackFavorite).toHaveBeenCalledWith('item-42', true);
        expect(globalThis.showFavoriteToast).toHaveBeenCalledWith(globalThis.allItems[0], true, null);
        expect(document.getElementById('favCountBadge').textContent).toBe('[1]');

        // Double-click inside 300ms window is suppressed
        await favs.toggleFav(null, 'item-42');
        expect(profileState.favorites).toEqual(['item-42']);

        // After 300ms cooldown -> remove favorite
        await vi.advanceTimersByTimeAsync(350);
        await favs.toggleFav(null, 'item-42');
        expect(profileState.favorites).toEqual([]);
        expect(globalThis.showFavoriteToast).toHaveBeenCalledWith(globalThis.allItems[0], false, null);

        // filterFavorites toggles showingOnlyFavs & triggers applyFilters
        favs.filterFavorites();
        expect(window.showingOnlyFavs).toBe(true);
        expect(document.getElementById('favNav').style.color).toBe('#fff');
        expect(globalThis.applyFilters).toHaveBeenCalledWith(false, false);
    });

    it('7b. офлайн-избранное: без сети звёздочка остаётся, изменение ждёт в очереди и уходит в БД при появлении сети', async () => {
        vi.stubGlobal('navigator', { onLine: false });
        try {
            const favs = await import('../js/profile/profile-favorites.js');
            const { profileState } = await import('../js/profile/profile-state.js');
            globalThis.allItems = [{ id: 'item-7', name: 'Fleece' }, { id: 'item-8', name: 'Cap' }];
            profileState.currentUser = { id: 'off-user' };
            profileState.favorites = ['item-8'];

            // Без сети: оптимистичное состояние не откатывается, в БД ничего не уходит
            await favs.executeToggleFav('item-7');
            expect(profileState.favorites).toEqual(['item-8', 'item-7']);
            expect(mockSupabase.from).not.toHaveBeenCalled();
            expect(favs.readPendingFavorites()).toEqual([{ id: 'item-7', fav: true, userId: 'off-user' }]);
            expect(mockToast).toHaveBeenCalledWith('Нет сети: избранное сохранено, синхронизируем позже', 'info');

            // Повторное нажатие по тому же товару заменяет запись (последнее действие побеждает)
            await vi.advanceTimersByTimeAsync(350);
            await favs.executeToggleFav('item-8');
            await vi.advanceTimersByTimeAsync(350);
            await favs.executeToggleFav('item-7');
            await vi.advanceTimersByTimeAsync(350);
            await favs.executeToggleFav('item-7');
            expect(favs.readPendingFavorites()).toEqual([
                { id: 'item-8', fav: false, userId: 'off-user' },
                { id: 'item-7', fav: true, userId: 'off-user' }
            ]);

            // Загрузка из БД не стирает офлайн-изменения
            expect(favs.applyPendingFavorites(['item-8', 'item-1'])).toEqual(['item-1', 'item-7']);

            // Пока сети нет — отправка не начинается
            expect(await favs.flushPendingFavorites()).toBe(0);

            // Сеть вернулась — очередь уходит в БД и очищается
            vi.stubGlobal('navigator', { onLine: true });
            expect(await favs.flushPendingFavorites()).toBe(2);
            expect(mockSupabase.from).toHaveBeenCalledWith('favorites');
            expect(favs.readPendingFavorites()).toEqual([]);
            expect(mockToast).toHaveBeenCalledWith('Сеть вернулась — изменения сохранены', 'success');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('7c. офлайн-избранное: обрыв сети посреди запроса не откатывает звёздочку, отказ сервера — откатывает', async () => {
        const favs = await import('../js/profile/profile-favorites.js');
        const { profileState } = await import('../js/profile/profile-state.js');
        globalThis.allItems = [{ id: 'item-9', name: 'Boots' }];
        profileState.currentUser = { id: 'net-user' };
        profileState.favorites = [];

        const chain = mockSupabase.from();
        chain.insert.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } });
        await favs.executeToggleFav('item-9');
        expect(profileState.favorites).toEqual(['item-9']);
        expect(favs.readPendingFavorites()).toEqual([{ id: 'item-9', fav: true, userId: 'net-user' }]);

        // Настоящий отказ (не сеть) — прежнее поведение: откат и ошибка
        storeMap.delete('nisha_fav_pending');
        profileState.favorites = [];
        await vi.advanceTimersByTimeAsync(350);
        chain.insert.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'permission denied' } });
        await favs.executeToggleFav('item-9');
        expect(profileState.favorites).toEqual([]);
        expect(favs.readPendingFavorites()).toEqual([]);
        expect(mockToast).toHaveBeenCalledWith('Не удалось сохранить избранное', 'error');
    });

    it('7d. офлайн-корзина: если изменения не дошли до профиля, при входе локальная корзина главнее серверной', async () => {
        const session = await import('../js/profile/profile-session.js');
        globalThis.syncCartToServer = vi.fn(async () => {});
        globalThis.updateCartUI = vi.fn();

        // Вещь удалили без сети — в профиле она ещё есть, но не должна «воскреснуть»
        globalThis.isCartSyncPending = () => true;
        globalThis.cart = [{ id: 'keep-1' }];
        await session.syncProfileAbandonedCart({ cart: [{ id: 'keep-1' }, { id: 'removed-offline' }] });
        expect(globalThis.cart.map(i => i.id)).toEqual(['keep-1']);
        expect(globalThis.syncCartToServer).toHaveBeenCalledTimes(1);

        // Без офлайн-изменений — прежнее слияние корзин
        globalThis.isCartSyncPending = () => false;
        await session.syncProfileAbandonedCart({ cart: [{ id: 'keep-1' }, { id: 'from-db' }] });
        expect(globalThis.cart.map(i => i.id)).toEqual(['keep-1', 'from-db']);
        delete globalThis.isCartSyncPending;
    });

    it('8. subscribeOrderStatusUpdates suppresses "В обработке", suppresses popups while ordersModal is open, and localizes delivery/review alerts', async () => {
        const session = await import('../js/profile/profile-session.js');
        let orderListener = null;
        const sbMock = {
            removeChannel: vi.fn(),
            channel: () => ({
                on: (_evt, _cfg, cb) => {
                    orderListener = cb;
                    return { subscribe: () => ({}) };
                }
            })
        };

        globalThis.showTerminalModal = vi.fn();
        globalThis.updateOrderTabCounters = vi.fn();
        globalThis.renderFilteredOrders = vi.fn();
        globalThis.globalOrdersData = [{ id: 'ce4d66c2-1111', status: 'Принят', tracking_number: '' }];

        session.subscribeOrderStatusUpdates(sbMock, 'usr-rt-test');
        expect(typeof orderListener).toBe('function');

        // 1. "В обработке" never triggers status broadcast popup
        orderListener({
            old: {},
            new: { id: 'new11111-2222', status: 'В обработке', tracking_number: '' }
        });
        expect(globalThis.showTerminalModal).not.toHaveBeenCalled();
        expect(mockToast).not.toHaveBeenCalled();

        // 2. When #ordersModal is open (user not on main feed), silently refresh orders list without popup
        const ordersModalEl = document.getElementById('ordersModal');
        ordersModalEl.style.display = 'flex';
        orderListener({
            old: { status: 'Принят', tracking_number: '' },
            new: { id: 'ce4d66c2-1111', status: 'Отправлен', tracking_number: '20450000123456' }
        });
        expect(globalThis.updateOrderTabCounters).toHaveBeenCalledTimes(1);
        expect(globalThis.renderFilteredOrders).toHaveBeenCalledTimes(1);
        expect(globalThis.showTerminalModal).not.toHaveBeenCalled();
        expect(mockToast).not.toHaveBeenCalled();

        // 3. Back on main feed with UA locale -> localized TRACKING_NUMBER.LOG and ORDER_COMPLETED.LOG
        ordersModalEl.style.display = 'none';
        const prevI18n = globalThis.i18next;
        globalThis.i18next = {
            language: 'ua',
            t: (key, opts = {}) => {
                const map = {
                    'profile.order_completed_toast': `Замовлення #${opts.orderId} отримано. Залиште відгук про покупку!`,
                    'profile.order_completed_title': `Замовлення #${opts.orderId} успішно отримано.`,
                    'profile.order_completed_desc': 'Будемо вдячні за відгук про покупку на сайті.',
                    'profile.order_completed_btn': '[ ЗАЛИШИТИ ВІДГУК ]',
                    'profile.ttn_added_toast': `Замовлення #${opts.orderId}: додано номер ТТН ${opts.ttn}`,
                    'profile.ttn_added_title': `Замовлення #${opts.orderId} передано в доставку.`,
                    'profile.ttn_added_number': 'Номер ТТН Нової Пошти:',
                    'profile.ttn_added_btn': '[ ВІДСЛІДКУВАТИ ]'
                };
                return map[key] || opts.defaultValue || key;
            }
        };
        try {
            orderListener({
                old: { status: 'Отправлен', tracking_number: '' },
                new: { id: 'ce4d66c2-1111', status: 'Завершен', tracking_number: '20450000999999', items: [{ id: 'it-1', name: 'Tee' }] }
            });
            expect(globalThis.showTerminalModal).toHaveBeenCalledWith(
                'ORDER_COMPLETED.LOG',
                expect.stringContaining('Замовлення #CE4D66C2 успішно отримано.'),
                '[ ЗАЛИШИТИ ВІДГУК ]',
                expect.any(Function)
            );
            expect(globalThis.showTerminalModal).toHaveBeenCalledWith(
                'TRACKING_NUMBER.LOG',
                expect.stringContaining('Замовлення #CE4D66C2 передано в доставку.'),
                '[ ВІДСЛІДКУВАТИ ]',
                expect.any(Function)
            );
        } finally {
            globalThis.i18next = prevI18n;
        }
    });
});
