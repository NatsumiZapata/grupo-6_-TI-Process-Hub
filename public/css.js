const firebaseConfig = {
    apiKey: "AIzaSyAzfTqXEOjP2ynLcDAbwc6tJUro4iiE3As",
    authDomain: "ti-process-hub.firebaseapp.com",
    projectId: "ti-process-hub",
    storageBucket: "ti-process-hub.appspot.com",
    messagingSenderId: "315415644929",
    appId: "1:315415644929:web:123456789abcdef"
};

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
const googleProvider = new firebase.auth.GoogleAuthProvider();

// Lista de correos autorizados como Administrador TI (en minúsculas)
const ADMIN_EMAILS = [
    'g.tueros@certus.edu.pe',
    'natsumi.zapata@gmail.com',
    'marco.vega@gmail.com',
    'maruan.quezada@gmail.com'
];

function isAuthorizedAdmin(email) {
    if (!email) return false;
    return ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

const STORAGE_DOCS_KEY = 'certus_ti_docs_v3';
const STORAGE_HISTORY_KEY = 'certus_ti_history_v3';

const DEFAULT_DOCUMENTS = [
    { id: 1, title: 'Mantenimiento y Formateo de Laptops Docentes CERTUS', category: 'Soporte Técnico', version: 'v2.1', status: 'Publicado', author: 'Marco Vega Prado', date: '2026-10-15', favorite: true, tags: ['Laptops', 'Docentes', 'Windows 11'], content: `1. OBJETIVO: Estandarizar la instalación del sistema operativo y herramientas educativas en equipos docentes.\n2. PRERREQUISITOS: USB Booteable con Imagen Oficial CERTUS 2026.\n3. PASOS OPERATIVOS:\n   a) Reiniciar el equipo e ingresar al BIOS con F2 / F12.\n   b) Desactivar Secure Boot temporalmente.\n   c) Iniciar desde USB y seleccionar partición "CERTUS_OS".\n   d) Ejecutar certus_setup.bat tras el primer reinicio.\n4. VERIFICACIÓN: Comprobar conexión al dominio certus.edu.pe.` },
    { id: 2, title: 'Configuración de Access Points y Red Wi-Fi Campus', category: 'Redes', version: 'v1.5', status: 'Publicado', author: 'Natsumi Zapata Osorio', date: '2026-09-28', favorite: false, tags: ['Wi-Fi', 'Redes', 'WPA3'], content: `1. RESUMEN: Parámetros de redes inalámbricas para sedes institucionales.\n2. CONFIGURACIÓN VLAN:\n   - SSID Estudiantes: VLAN 20 (Filtro Web)\n   - SSID Administrativo: VLAN 10 (WPA3 Enterprise)\n3. DESPLIEGUE:\n   a) Conectar AP al puerto PoE del Switch Core.\n   b) Acceder al controlador en 192.168.10.254.\n   c) Aplicar perfil CERTUS_SEC_2026.\n4. PRUEBAS: Medir potencia (-65dBm objetivo).` },
    { id: 3, title: 'Protocolo de Respaldos e Infraestructura de Servidores', category: 'Infraestructura', version: 'v1.0', status: 'Publicado', author: 'Maruan Quezada Vilchez', date: '2026-10-02', favorite: true, tags: ['AWS', 'Backups', 'S3'], content: `1. ALCANCE: Servidores de Base de Datos y Sistemas Académicos.\n2. FRECUENCIA: Backup incremental diario 23:00 hrs. Full Backup primer domingo del mes.\n3. ALMACENAMIENTO:\n   - Local: /mnt/storage_backups/\n   - Cloud: AWS S3 Bucket (certus-ti-backups-secure)\n4. RESTAURACIÓN:\n   a) Verificar checksum del .tar.gz.\n   b) Ejecutar restaurar_bd.sh --file <archivo>.` },
    { id: 4, title: 'Atención de Incidencias en Aulas de Cómputo', category: 'Soporte Técnico', version: 'v1.0', status: 'En Revisión', author: 'Gabriel Tueros Cueva', date: '2026-10-20', favorite: false, tags: ['Aulas', 'Incidencias', 'Mesa de Ayuda'], content: `1. NIVEL 1:\n   a) Recepción del ticket vía Mesa de Ayuda.\n   b) Tiempo máximo de respuesta: 10 minutos.\n   c) Verificar cable de red y proyector.\n2. ESCALAMIENTO: Si persiste > 15 min, escalar a Nivel 2 y entregar equipo temporal.` }
];

let documents = JSON.parse(localStorage.getItem(STORAGE_DOCS_KEY)) || structuredClone(DEFAULT_DOCUMENTS);
let versionHistory = JSON.parse(localStorage.getItem(STORAGE_HISTORY_KEY)) || documents.map(d => ({
    docTitle: d.title, version: d.version, date: d.date, author: d.author, note: 'Publicación inicial oficial CERTUS.'
}));

let currentUser = null;
let currentRole = 'consultant';
let selectedDocId = documents[0]?.id || null;
let onlyFavorites = false;
let usingFirestore = false;
let catChart = null;
let statusChart = null;

function histKey(e) {
    return `${e.docTitle}_${e.version}_${e.date}_${e.ts || ''}`.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 150);
}

// Intentar sincronizar con Cloud Firestore (fallback silencioso a localStorage)
async function initFirestoreSync() {
    try {
        const snap = await db.collection('ti_documents').get();
        usingFirestore = true;
        const badge = document.getElementById('db-mode-badge');
        badge.className = "hidden md:flex px-2 py-1 text-[11px] font-semibold rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 items-center gap-1";
        badge.innerHTML = `<i data-lucide="cloud" class="w-3 h-3"></i> Nube`;
        lucide.createIcons();

        if (!snap.empty) {
            documents = snap.docs.map(d => d.data());
            refreshAllViews();
        } else if (currentRole === 'admin') {
            for (const doc of documents) {
                await db.collection('ti_documents').doc(String(doc.id)).set(doc);
            }
        }

        // --- Historial en la nube ---
        try {
            const hsnap = await db.collection('ti_history').get();
            if (!hsnap.empty) {
                versionHistory = hsnap.docs.map(d => d.data())
                    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || ((b.ts || 0) - (a.ts || 0)));
                localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(versionHistory));
            } else if (currentRole === 'admin') {
                for (const h of versionHistory) {
                    await db.collection('ti_history').doc(histKey(h)).set(h);
                }
            }
            refreshAllViews();
        } catch (e) { console.warn('Historial no sincronizado:', e); }

    } catch (e) {
        usingFirestore = false;
    }
}

async function saveState(changedDoc = null, deletedId = null, historyEntry = null) {
    localStorage.setItem(STORAGE_DOCS_KEY, JSON.stringify(documents));
    localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(versionHistory));
    if (usingFirestore) {
        try {
            if (changedDoc) await db.collection('ti_documents').doc(String(changedDoc.id)).set(changedDoc);
            if (deletedId) await db.collection('ti_documents').doc(String(deletedId)).delete();
            if (historyEntry) await db.collection('ti_history').doc(histKey(historyEntry)).set(historyEntry);
        } catch (e) { console.warn('Error sincronizando Firestore:', e); }
    }
    refreshAllViews();
}

function refreshAllViews() {
    updateDashboardStats();
    renderCharts();
    applyFilters();
    renderVersions();
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const colors = { success: 'bg-emerald-600 text-white', info: 'bg-certus-blue text-white', error: 'bg-red-600 text-white' };
    const toast = document.createElement('div');
    toast.className = `${colors[type]} px-4 py-3 rounded-xl shadow-lg text-xs font-semibold pointer-events-auto animate-fade-in`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// Atajo Ctrl + K
document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCommandPalette();
    } else if (e.key === 'Escape') {
        closeCommandPalette();
    }
});

function openCommandPalette() {
    if (!currentUser) return;
    document.getElementById('cmd-modal').classList.remove('hidden');
    const input = document.getElementById('cmd-input');
    input.value = '';
    input.focus();
    renderCommandResults();
}

function closeCommandPalette() {
    document.getElementById('cmd-modal').classList.add('hidden');
}

function renderCommandResults() {
    const q = document.getElementById('cmd-input').value.toLowerCase();
    const container = document.getElementById('cmd-results');
    const matches = documents.filter(d =>
        d.title.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.tags.some(t => t.toLowerCase().includes(q))
    );
    if (!matches.length) {
        container.innerHTML = `<div class="p-4 text-center text-xs text-slate-400">Sin resultados para "${q}"</div>`;
        return;
    }
    container.innerHTML = matches.map(d => `
        <button onclick="selectDocument(${d.id}); switchTab('viewer'); closeCommandPalette();" class="w-full text-left p-3 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl flex items-center justify-between transition">
            <div>
                <div class="text-xs font-bold text-slate-800 dark:text-white">${d.title}</div>
                <div class="text-[11px] text-slate-500">${d.category} &bull; ${d.version}</div>
            </div>
            <i data-lucide="arrow-right" class="w-4 h-4 text-slate-400"></i>
        </button>
    `).join('');
    lucide.createIcons();
}

function renderCharts() {
    const isDark = document.documentElement.classList.contains('dark');
    const textColor = isDark ? '#cbd5e1' : '#475569';
    const categories = ['Soporte Técnico', 'Redes', 'Infraestructura', 'Seguridad'];
    const catCounts = categories.map(c => documents.filter(d => d.category === c).length);

    if (catChart) catChart.destroy();
    catChart = new Chart(document.getElementById('chart-categories'), {
        type: 'doughnut',
        data: {
            labels: categories,
            datasets: [{ data: catCounts, backgroundColor: ['#005691', '#10b981', '#f59e0b', '#8b5cf6'], borderWidth: 0 }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: textColor, font: { size: 11 } } } } }
    });

    const pubCount = documents.filter(d => d.status === 'Publicado').length;
    const revCount = documents.filter(d => d.status === 'En Revisión').length;

    if (statusChart) statusChart.destroy();
    statusChart = new Chart(document.getElementById('chart-status'), {
        type: 'bar',
        data: {
            labels: ['Publicado', 'En Revisión'],
            datasets: [{ label: 'Documentos', data: [pubCount, revCount], backgroundColor: ['#10b981', '#f59e0b'], borderRadius: 8 }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, ticks: { stepSize: 1, color: textColor }, grid: { color: isDark ? '#1e293b' : '#f1f5f9' } },
                x: { ticks: { color: textColor }, grid: { display: false } }
            }
        }
    });
}

function toggleDarkMode() {
    const isDark = document.documentElement.classList.toggle('dark');
    localStorage.setItem('certus_theme', isDark ? 'dark' : 'light');
    document.getElementById('theme-icon').setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    lucide.createIcons();
    renderCharts();
}

function toggleMobileMenu() { document.getElementById('mobile-menu').classList.toggle('hidden'); }

document.addEventListener('DOMContentLoaded', () => {
    if (localStorage.getItem('certus_theme') === 'dark') {
        document.documentElement.classList.add('dark');
        document.getElementById('theme-icon').setAttribute('data-lucide', 'sun');
    }
    lucide.createIcons();
    refreshAllViews();
    if (documents.length) selectDocument(documents[0].id);

    auth.onAuthStateChanged(user => {
        if (user) {
            const email = user.email || "";
            const assignedRole = isAuthorizedAdmin(email) ? 'admin' : 'consultant';
            loginUser(user.displayName || email.split('@')[0].toUpperCase() || "Usuario CERTUS", email, assignedRole);
        }
    });
});

function loginWithEmailPassword(event) {
    event.preventDefault();
    const emailInput = document.getElementById('login-email').value.trim().toLowerCase();
    const passwordInput = document.getElementById('login-password').value;

    if (!isAuthorizedAdmin(emailInput)) {
        showToast('Este correo no es Administrador TI. Usa el botón de Google para entrar como Consultor.', 'error');
        return;
    }

    auth.signInWithEmailAndPassword(emailInput, passwordInput)
        .then(res => {
            const email = res.user.email || emailInput;
            const name = res.user.displayName || email.split('@')[0].toUpperCase();
            loginUser(name, email, 'admin');
            showToast('Sesión iniciada como Administrador TI');
        })
        .catch(err => {
            console.error(err);
            showToast('Correo o contraseña incorrectos. Verifica que el usuario exista en Firebase Auth.', 'error');
        });
}

function loginWithFirebaseGoogle() {
    auth.signInWithPopup(googleProvider)
        .then(res => {
            const email = res.user.email || "";
            const assignedRole = isAuthorizedAdmin(email) ? 'admin' : 'consultant';
            loginUser(res.user.displayName, email, assignedRole);
            showToast(
                assignedRole === 'admin'
                    ? 'Sesión iniciada como Administrador TI'
                    : 'Sesión iniciada como Consultor TI (Solo lectura)',
                'info'
            );
        })
        .catch(() => {
            const email = prompt("Ingresa tu correo de Gmail/CERTUS:", "g.tueros@certus.edu.pe");
            if (email) {
                const assignedRole = isAuthorizedAdmin(email) ? 'admin' : 'consultant';
                loginUser(email.split('@')[0].toUpperCase(), email, assignedRole);
                showToast('Sesión iniciada en modo local', 'info');
            }
        });
}

function logoutFirebase() {
    auth.signOut().finally(() => {
        document.getElementById('app-content').classList.add('hidden');
        document.getElementById('app-content').classList.remove('flex');
        document.getElementById('login-screen').classList.remove('hidden');
        currentUser = null;
    });
}

function loginUser(name, email, role) {
    currentUser = { name, email };
    document.getElementById('login-screen').classList.add('hidden');
    const app = document.getElementById('app-content');
    app.classList.remove('hidden');
    app.classList.add('flex');
    document.getElementById('auth-user-name').textContent = name;
    document.getElementById('auth-user-email').textContent = email;

    // Bloquear o habilitar la opción de Administrador en la pestaña "Rol"
    const adminRadio = document.getElementById('role-admin-radio');
    const adminLabel = adminRadio.closest('label');
    if (isAuthorizedAdmin(email)) {
        adminRadio.disabled = false;
        adminLabel.classList.remove('opacity-50', 'cursor-not-allowed');
    } else {
        adminRadio.disabled = true;
        adminLabel.classList.add('opacity-50', 'cursor-not-allowed');
    }

    setRole(role);
    switchTab('dashboard');
    initFirestoreSync();
}

function switchTab(tabId) {
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    const activeTab = document.getElementById(`tab-${tabId}`);
    if (activeTab) activeTab.classList.remove('hidden');
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.className = "nav-btn flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition text-slate-300 hover:text-white hover:bg-certus-blue/50";
    });
    const activeNavBtn = document.getElementById(`nav-${tabId}`);
    if (activeNavBtn) activeNavBtn.className = "nav-btn flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition text-white bg-certus-blue shadow-sm";
    if (tabId === 'dashboard') renderCharts();
}

function setRole(role) {
    // Seguridad extra: impedir que un no-admin active el rol administrador
    if (role === 'admin' && (!currentUser || !isAuthorizedAdmin(currentUser.email))) {
        showToast('No tienes permisos de Administrador TI', 'error');
        document.getElementById('role-consultant-radio').checked = true;
        role = 'consultant';
    }

    currentRole = role;
    const badge = document.getElementById('role-badge');
    const authPerm = document.getElementById('auth-perm-text');
    const lockBanner = document.getElementById('admin-lock-banner');
    const formContainer = document.getElementById('doc-form-container');

    if (role === 'admin') {
        document.getElementById('role-admin-radio').checked = true;
        badge.className = "hidden sm:flex px-2.5 py-1 text-xs font-semibold rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 items-center gap-1.5";
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span> Admin TI`;
        authPerm.textContent = "Lectura, Escritura y Gestión";
        lockBanner.classList.add('hidden');
        formContainer.classList.remove('opacity-50', 'pointer-events-none');
    } else {
        document.getElementById('role-consultant-radio').checked = true;
        badge.className = "hidden sm:flex px-2.5 py-1 text-xs font-semibold rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 items-center gap-1.5";
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-400"></span> Consultor TI`;
        authPerm.textContent = "Solo Consulta";
        lockBanner.classList.remove('hidden');
        formContainer.classList.add('opacity-50', 'pointer-events-none');
    }
    applyFilters();
}

function updateDashboardStats() {
    document.getElementById('stat-total').textContent = documents.length;
    document.getElementById('stat-published').textContent = documents.filter(d => d.status === 'Publicado').length;
    document.getElementById('stat-favorites').textContent = documents.filter(d => d.favorite).length;
    document.getElementById('stat-versions').textContent = versionHistory.length;

    const countCat = cat => documents.filter(d => d.category === cat).length;
    const label = n => n === 1 ? '1 Guía' : `${n} Guías`;
    document.getElementById('cat-count-soporte').textContent = label(countCat('Soporte Técnico'));
    document.getElementById('cat-count-redes').textContent = label(countCat('Redes'));
    document.getElementById('cat-count-infra').textContent = label(countCat('Infraestructura'));
    document.getElementById('cat-count-seguridad').textContent = label(countCat('Seguridad'));
}

function openCreateForm() {
    document.getElementById('add-doc-form').reset();
    document.getElementById('doc-edit-id').value = '';
    document.getElementById('form-heading').textContent = 'Registrar Nuevo Documento';
    document.getElementById('btn-submit-doc').innerHTML = '<i data-lucide="save" class="w-4 h-4"></i> Guardar y Publicar';
    document.getElementById('btn-cancel-edit').classList.add('hidden');
    document.getElementById('change-note-wrapper').classList.add('hidden');
    lucide.createIcons();
    switchTab('documents');
}

function editDoc(id) {
    if (currentRole !== 'admin') return;
    const doc = documents.find(d => d.id === id);
    if (!doc) return;
    document.getElementById('doc-edit-id').value = doc.id;
    document.getElementById('doc-title').value = doc.title;
    document.getElementById('doc-category').value = doc.category;
    document.getElementById('doc-version').value = doc.version;
    document.getElementById('doc-status').value = doc.status;
    document.getElementById('doc-tags').value = doc.tags.join(', ');
    document.getElementById('doc-content').value = doc.content;
    document.getElementById('doc-change-note').value = '';
    document.getElementById('form-heading').textContent = 'Editar Documento Existente';
    document.getElementById('btn-submit-doc').innerHTML = '<i data-lucide="refresh-cw" class="w-4 h-4"></i> Actualizar';
    document.getElementById('btn-cancel-edit').classList.remove('hidden');
    document.getElementById('change-note-wrapper').classList.remove('hidden');
    lucide.createIcons();
    switchTab('documents');
}

function handleFormSubmit(e) {
    e.preventDefault();
    if (currentRole !== 'admin') return;

    const editId = document.getElementById('doc-edit-id').value;
    const title = document.getElementById('doc-title').value.trim();
    const category = document.getElementById('doc-category').value;
    const version = document.getElementById('doc-version').value.trim() || 'v1.0';
    const status = document.getElementById('doc-status').value;
    const tags = (document.getElementById('doc-tags').value || 'TI').split(',').map(t => t.trim()).filter(Boolean);
    const content = document.getElementById('doc-content').value.trim();
    const changeNote = document.getElementById('doc-change-note').value.trim();
    const today = new Date().toISOString().split('T')[0];
    const author = currentUser ? currentUser.name : 'Admin TI';

    let savedDoc, historyEntry = null;
    if (editId) {
        const idx = documents.findIndex(d => d.id === Number(editId));
        if (idx !== -1) {
            savedDoc = { ...documents[idx], title, category, version, status, tags, content, date: today, author };
            documents[idx] = savedDoc;
            historyEntry = { docTitle: title, version, date: today, ts: Date.now(), author, note: changeNote || 'Actualización de procedimiento.' };
            versionHistory.unshift(historyEntry);
            showToast('Documento actualizado');
        }
    } else {
        savedDoc = { id: Date.now(), title, category, version, status, author, date: today, favorite: false, tags, content };
        documents.unshift(savedDoc);
        historyEntry = { docTitle: title, version, date: today, ts: Date.now(), author, note: 'Registro inicial en repositorio.' };
        versionHistory.unshift(historyEntry);
        showToast('Documento publicado');
    }

    saveState(savedDoc, null, historyEntry);
    openCreateForm();
    switchTab('search');
}

function toggleFavorite(id) {
    const doc = documents.find(d => d.id === id);
    if (!doc) return;
    doc.favorite = !doc.favorite;
    saveState(doc);
    showToast(doc.favorite ? 'Añadido a favoritos' : 'Quitado de favoritos', 'info');
}

function toggleFavFilter() {
    onlyFavorites = !onlyFavorites;
    const btn = document.getElementById('btn-only-favs');
    btn.className = onlyFavorites
        ? "self-start px-3.5 py-2 rounded-xl bg-amber-100 dark:bg-amber-900/40 border border-amber-400 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5 transition"
        : "self-start px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition";
    applyFilters();
}

function renderDocuments(docsList) {
    const grid = document.getElementById('documents-grid');
    grid.innerHTML = '';

    if (!docsList.length) {
        grid.innerHTML = `<div class="col-span-2 p-10 text-center text-slate-500 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">No se encontraron manuales.</div>`;
        return;
    }

    docsList.forEach(doc => {
        const card = document.createElement('div');
        card.className = "bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm hover:border-certus-cyan hover:shadow-md transition-all flex flex-col justify-between";
        const tagBadges = doc.tags.map(t => `<span class="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md">${t}</span>`).join(' ');
        const statusBadge = doc.status === 'Publicado'
            ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
            : 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300';

        card.innerHTML = `
            <div>
                <div class="flex items-center justify-between gap-2 mb-2.5">
                    <span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-certus-blue dark:text-sky-300">${doc.category}</span>
                    <div class="flex items-center gap-2">
                        <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${statusBadge}">${doc.status}</span>
                        <span class="text-xs font-mono text-slate-400">${doc.version}</span>
                        <button onclick="toggleFavorite(${doc.id})" title="Favorito" class="hover:scale-110 transition">
                            <i data-lucide="star" class="w-4 h-4 ${doc.favorite ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'}"></i>
                        </button>
                    </div>
                </div>
                <h4 class="font-bold text-slate-900 dark:text-white text-base mb-1">${doc.title}</h4>
                <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Actualizado: ${doc.date} &bull; ${doc.author}</p>
                <div class="flex flex-wrap gap-1 mb-4">${tagBadges}</div>
            </div>
            <div class="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <button onclick="selectDocument(${doc.id}); switchTab('viewer')" class="text-xs font-bold text-certus-blue dark:text-certus-cyan hover:underline flex items-center gap-1">
                    Ver Manual <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
                </button>
                ${currentRole === 'admin' ? `
                    <div class="flex items-center gap-3">
                        <button onclick="editDoc(${doc.id})" class="text-xs font-semibold text-slate-500 hover:text-certus-cyan">Editar</button>
                        <button onclick="deleteDoc(${doc.id})" class="text-xs font-semibold text-red-500 hover:text-red-700">Eliminar</button>
                    </div>
                ` : ''}
            </div>
        `;
        grid.appendChild(card);
    });
    lucide.createIcons();
}

function applyFilters() {
    const keyword = document.getElementById('search-keyword').value.toLowerCase();
    const category = document.getElementById('search-category').value;
    const status = document.getElementById('search-status').value;

    const filtered = documents.filter(doc => {
        const matchKeyword = doc.title.toLowerCase().includes(keyword) || doc.author.toLowerCase().includes(keyword) || doc.tags.some(t => t.toLowerCase().includes(keyword));
        const matchCategory = category === 'ALL' || doc.category === category;
        const matchStatus = status === 'ALL' || doc.status === status;
        const matchFav = !onlyFavorites || doc.favorite;
        return matchKeyword && matchCategory && matchStatus && matchFav;
    });
    renderDocuments(filtered);
}

function filterByCategory(cat) {
    document.getElementById('search-category').value = cat;
    switchTab('search');
    applyFilters();
}

function selectDocument(id) {
    const doc = documents.find(d => d.id === id) || documents[0];
    if (!doc) return;
    selectedDocId = doc.id;
    document.getElementById('view-doc-title').textContent = doc.title;
    document.getElementById('view-doc-category').textContent = doc.category;
    document.getElementById('view-doc-version').textContent = doc.version;
    document.getElementById('view-doc-author').textContent = `Responsable: ${doc.author} (${doc.date})`;
    document.getElementById('view-doc-body').textContent = doc.content;
    const st = document.getElementById('view-doc-status');
    st.textContent = doc.status;
    st.className = doc.status === 'Publicado' ? 'text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700' : 'text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700';
}

function copyDocContent() {
    navigator.clipboard.writeText(document.getElementById('view-doc-body').textContent)
        .then(() => showToast('Contenido copiado', 'info'));
}

function downloadDocTxt() {
    const doc = documents.find(d => d.id === selectedDocId);
    if (!doc) return;
    const text = `${doc.title}\nCategoría: ${doc.category} | Versión: ${doc.version}\nResponsable: ${doc.author} (${doc.date})\n\n${doc.content}`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${doc.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.txt`;
    a.click();
    showToast('Manual descargado (.txt)');
}

function exportBackupJSON() {
    const data = JSON.stringify({ documents, versionHistory }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ti_process_hub_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    showToast('Respaldo JSON descargado');
}

function importBackupJSON(event) {
    if (currentRole !== 'admin') {
        showToast('Solo los administradores pueden importar respaldos', 'error');
        return;
    }
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
        try {
            const parsed = JSON.parse(e.target.result);
            if (Array.isArray(parsed.documents)) {
                documents = parsed.documents;
                if (Array.isArray(parsed.versionHistory)) versionHistory = parsed.versionHistory;
                saveState();
                showToast('Respaldo importado correctamente');
            }
        } catch { showToast('Archivo JSON inválido', 'error'); }
    };
    reader.readAsText(file);
}

function switchViewerSubTab(type) {
    const docTab = document.getElementById('viewer-subtab-doc');
    const flowTab = document.getElementById('viewer-subtab-flow');
    const btnDoc = document.getElementById('subtab-btn-doc');
    const btnFlow = document.getElementById('subtab-btn-flow');
    if (type === 'doc') {
        docTab.classList.remove('hidden'); flowTab.classList.add('hidden');
        btnDoc.className = "px-3.5 py-2 text-xs font-bold rounded-xl bg-certus-blue text-white shadow-sm";
        btnFlow.className = "px-3.5 py-2 text-xs font-bold rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300";
    } else {
        docTab.classList.add('hidden'); flowTab.classList.remove('hidden');
        btnFlow.className = "px-3.5 py-2 text-xs font-bold rounded-xl bg-certus-blue text-white shadow-sm";
        btnDoc.className = "px-3.5 py-2 text-xs font-bold rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300";
    }
}

function renderVersions() {
    const tbody = document.getElementById('versions-table-body');
    tbody.innerHTML = versionHistory.map(item => `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
            <td class="p-3.5 font-bold text-slate-800 dark:text-white">${item.docTitle}</td>
            <td class="p-3.5 font-mono text-certus-blue dark:text-certus-cyan font-bold">${item.version}</td>
            <td class="p-3.5 text-slate-500">${item.date}</td>
            <td class="p-3.5 text-slate-700 dark:text-slate-300">${item.author}</td>
            <td class="p-3.5 text-slate-600 dark:text-slate-400">${item.note}</td>
        </tr>
    `).join('');
}

function deleteDoc(id) {
    if (currentRole !== 'admin') return;
    if (confirm('¿Eliminar este documento del repositorio?')) {
        documents = documents.filter(d => d.id !== id);
        saveState(null, id);
        showToast('Documento eliminado', 'error');
    }
}

function resetDemoData() {
    if (confirm('¿Restaurar los 4 documentos originales?')) {
        localStorage.removeItem(STORAGE_DOCS_KEY);
        localStorage.removeItem(STORAGE_HISTORY_KEY);
        location.reload();
    }
}