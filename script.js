'use strict';

/* FitTrack — pure JavaScript, no backend required.
   Data is saved only in this browser via localStorage. */

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));
const STORAGE = {
  workouts: 'fittrack_v1_workouts',
  plans: 'fittrack_v1_plans',
  routes: 'fittrack_v1_routes',
  photos: 'fittrack_v1_photos',
  calisthenics: 'fittrack_v1_calisthenics'
};
const SPORTS = {
  run: { name: 'Running', symbol: '↗', className: 'run' },
  bike: { name: 'Cycling', symbol: '◉', className: 'bike' },
  walk: { name: 'Walking', symbol: '⌁', className: 'walk' },
  workout: { name: 'Workout', symbol: '✦', className: 'run' }
};
const VIEWS = ['dashboard', 'activity', 'calisthenics', 'schedule', 'routes', 'camera', 'stats', 'coach'];
const VIEW_NAMES = { dashboard: 'Overview', activity: 'My Activity', calisthenics: 'Calisthenics Log', schedule: 'Schedule', routes: 'Routes & GPS', camera: 'Camera & Gallery', stats: 'Statistics', coach: 'AI Coach' };
const readItems = (key) => {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(data) ? data : [];
  } catch { return []; }
};
const writeItems = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { notify('Penyimpanan browser penuh atau diblokir. Data belum tersimpan.'); return false; }
};
const id = () => `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
const pad = (value) => String(value).padStart(2, '0');
const localDateKey = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const dateFromKey = (key) => new Date(`${key}T12:00:00`);
const formatDate = (date) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
const formatDay = (date) => new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date);
const formatTime = (seconds) => `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds % 3600 / 60))}:${pad(Math.floor(seconds % 60))}`;
const shortTime = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m`;
  return seconds > 0 ? `${Math.floor(seconds)}s` : '0m';
};
const escapeHTML = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sportOf = (key) => SPORTS[key] || SPORTS.workout;
let workouts = readItems(STORAGE.workouts);
let plans = readItems(STORAGE.plans);
let savedRoutes = readItems(STORAGE.routes);
let photos = readItems(STORAGE.photos);
// Calisthenics cache is isolated per signed-in account. The original key remains
// the anonymous/offline workspace so older local records are preserved.
const ANON_CAL_KEY = STORAGE.calisthenics;
let activeCalStorageKey = ANON_CAL_KEY;
let calisthenics = readItems(activeCalStorageKey);
function saveCalisthenics() {
  return writeItems(activeCalStorageKey, calisthenics);
}
function userCalStorageKey(userId) {
  return `fittrack_v1_calisthenics_user_${userId}`;
}
function switchCalisthenicsWorkspace(user) {
  activeCalStorageKey = user ? userCalStorageKey(user.id) : ANON_CAL_KEY;
  calisthenics = readItems(activeCalStorageKey);
  renderCalisthenicsHistory();
  renderCalisthenicsProgress();
  renderOverview();
  renderCoach();
}
let currentView = 'dashboard';
let toastTimer;

// Supabase public browser configuration. RLS protects all user-owned rows.
const SUPABASE_URL = 'https://mwangpkxpppwqretmyfc.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_3dXfYstrG_j1-Lt8WiLy4Q_ahgMJDWT';
const supabaseClient = window.supabase?.createClient
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;
let currentUser = null;
let cloudSyncBusy = false;

function notify(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3700);
}
function emptyState(iconId, title, message) {
  return `<div class="empty-state"><svg class="icon"><use href="#${iconId}"></use></svg><strong>${escapeHTML(title)}</strong><span>${escapeHTML(message)}</span></div>`;
}
function sportSymbol(sport) {
  const s = sportOf(sport);
  return `<span class="sport-symbol ${s.className}">${s.symbol}</span>`;
}

/* --- Navigation --- */
function navigate(view, updateHash = true) {
  if (!VIEWS.includes(view)) view = 'dashboard';
  if (currentView === 'camera' && view !== 'camera') stopCamera();
  currentView = view;
  $$('.view').forEach((section) => section.classList.toggle('active', section.id === `view-${view}`));
  $$('[data-nav]').forEach((button) => button.classList.toggle('active', button.dataset.nav === view));
  $('#current-page-label').textContent = VIEW_NAMES[view];
  if (updateHash && location.hash !== `#${view}`) location.hash = view;
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (view === 'routes') requestAnimationFrame(initMap);
  if (view === 'schedule') renderCalendar();
  if (view === 'stats') renderStats();
  if (view === 'activity') renderHistory();
  if (view === 'calisthenics') renderCalisthenicsHistory();
  if (view === 'coach') renderCoach();
}
$$('[data-nav]').forEach((button) => button.addEventListener('click', (e) => {
  e.preventDefault();
  navigate(button.dataset.nav);
}));
window.addEventListener('hashchange', () => navigate(location.hash.slice(1), false));

/* --- Overview and statistics --- */
function getStats() {
  const totalSeconds = workouts.reduce((sum, w) => sum + (Number(w.durationSec) || 0), 0);
  const totalDistance = workouts.reduce((sum, w) => sum + (Number(w.distanceKm) || 0), 0);
  return { count: workouts.length, totalSeconds, totalDistance };
}
function getStreak() {
  const completed = new Set(workouts.map((w) => localDateKey(new Date(w.date))));
  const date = new Date();
  if (!completed.has(localDateKey(date))) date.setDate(date.getDate() - 1);
  let streak = 0;
  while (completed.has(localDateKey(date))) {
    streak += 1;
    date.setDate(date.getDate() - 1);
  }
  return streak;
}
function weeklyData() {
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date();
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() - (6 - i));
    const dayKey = localDateKey(day);
    const seconds = workouts.filter((w) => localDateKey(new Date(w.date)) === dayKey)
      .reduce((total, w) => total + (Number(w.durationSec) || 0), 0);
    return { day, seconds };
  });
}
function renderChart(containerId) {
  const data = weeklyData();
  const maxMinutes = Math.max(10, ...data.map((x) => x.seconds / 60));
  const target = document.getElementById(containerId);
  target.innerHTML = '';
  data.forEach((entry, index) => {
    const height = entry.seconds ? Math.max(3, (entry.seconds / 60 / maxMinutes) * 100) : 2;
    const col = document.createElement('div');
    col.className = `bar-col ${index === 6 ? 'today' : ''}`;
    col.title = `${formatDay(entry.day)}: ${Math.round(entry.seconds / 60)} minutes`;
    col.innerHTML = `<div class="bar-track"><div class="bar-fill" style="height:${height}%"></div></div><span class="bar-label">${formatDay(entry.day)}</span>`;
    target.appendChild(col);
  });
  return Math.round(data.reduce((n, d) => n + d.seconds, 0) / 60);
}
function renderOverview() {
  const s = getStats();
  $('#dash-total').textContent = s.count;
  $('#dash-distance').textContent = s.totalDistance.toFixed(1);
  $('#dash-duration').textContent = shortTime(s.totalSeconds);
  $('#dash-streak').textContent = getStreak();
  $('#weekly-total').textContent = `${renderChart('dashboard-chart')} min in 7 days`;
  renderUpcoming();
  const weekStart = startOfWeek(new Date());
  const weekReps = calisthenics.filter(x => new Date(x.date) >= weekStart).reduce((n,x) => n + x.totalReps, 0);
  $('#dash-calisthenics-reps').textContent = weekReps.toLocaleString('id-ID');
}
function renderStats() {
  const s = getStats();
  $('#stats-count').textContent = s.count;
  $('#stats-distance').textContent = s.totalDistance.toFixed(1);
  $('#stats-time').textContent = shortTime(s.totalSeconds);
  $('#stats-average').textContent = shortTime(s.count ? Math.round(s.totalSeconds / s.count) : 0);
  $('#stats-headline').textContent = s.count ? `${s.count} sessions down. Keep building.` : 'Your story starts with one workout.';
  $('#stats-subtitle').textContent = s.count ? `You've moved for ${shortTime(s.totalSeconds)}. Every session matters.` : 'Record your first activity to build your statistics.';
  renderChart('stats-chart');
  renderCalisthenicsProgress();
  const breakdown = $('#sport-breakdown');
  if (!s.count) {
    breakdown.innerHTML = emptyState('i-chart', 'No workouts yet', 'Your favorite activities will appear here.');
  } else {
    breakdown.innerHTML = Object.entries(SPORTS).map(([key, sport]) => {
      const count = workouts.filter((w) => w.sport === key).length;
      if (!count) return '';
      return `<div class="breakdown-item"><div class="breakdown-heading"><span>${sport.name}</span><small>${count} workout${count === 1 ? '' : 's'}</small></div><div class="breakdown-track"><div class="breakdown-fill" style="width:${count / s.count * 100}%"></div></div></div>`;
    }).join('');
  }
}
function refreshStatistics() { renderOverview(); renderStats(); renderHistory(); renderCalisthenicsHistory(); }

$$('[data-quick-sport]').forEach((btn) => btn.addEventListener('click', () => {
  chooseSport(btn.dataset.quickSport);
  navigate('activity');
}));

/* --- Calisthenics training log and progression --- */
const EXERCISES = {
  pull: ['Strict Pull-up','Weighted Pull-up','Chin-up','Australian Pull-up','High Pull-up'],
  push: ['Strict Push-up','Weighted Push-up','Knee Push-up','Incline Push-up','Straight Bar Dip (SBD)','Weighted SBD','Pike Push-up','Dip'],
  legs: ['Squat','Jump Squat','Pistol Squat','Bulgarian Split Squat','Calf Raise'],
  core: ['Strict Toes-to-Bar','Hanging Knee Raise','Hollow Body Hold','Plank'],
  skill: ['Muscle-up','L-sit','Handstand Hold']
};
const categoryName = {pull:'Pull',push:'Push',legs:'Legs',core:'Core',skill:'Skill'};
function startOfWeek(date) {
  const d = new Date(date); d.setHours(0,0,0,0);
  const day = (d.getDay()+6)%7; d.setDate(d.getDate()-day); return d;
}
function localDateOf(item) { return new Date(item.date.includes('T') ? item.date : `${item.date}T12:00:00`); }
function renderExerciseOptions() {
  const category = $('#cal-category').value;
  $('#cal-exercise').innerHTML = EXERCISES[category].map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('');
}
$('#cal-category').addEventListener('change', renderExerciseOptions);
$('#cal-date').value = localDateKey();
renderExerciseOptions();
/* --- Supabase authentication and account-isolated calisthenics cloud sync --- */
const authDialog = $('#auth-dialog');
const authStatus = $('#auth-status');
const importLocalButton = $('#auth-import-local');
let lastAuthUserId = null;
function setAuthStatus(message) { if (authStatus) authStatus.textContent = message; }
function updateAccountUI() {
  const button = $('#account-button');
  const avatar = $('#account-avatar');
  const logout = $('#auth-logout');
  if (!button) return;
  button.textContent = currentUser ? (currentUser.email || 'Akun aktif') : 'Masuk / Daftar';
  if (avatar) avatar.textContent = currentUser ? (currentUser.email || 'FT').slice(0, 1).toUpperCase() : 'FT';
  if (logout) logout.hidden = !currentUser;
  $('#auth-close').hidden = !currentUser;
  $('#auth-form').hidden = !!currentUser;
  $('#auth-title').textContent = currentUser ? 'Akun terhubung.' : 'Sinkronkan progresmu.';
  $('.auth-description').textContent = currentUser
    ? `Masuk sebagai ${currentUser.email}. Catatan calisthenics akun ini disimpan terpisah.`
    : 'Masuk atau buat akun untuk menyimpan catatan calisthenics di cloud.';
  if (importLocalButton) {
    const alreadyImported = currentUser && localStorage.getItem(`fittrack_imported_anon_${currentUser.id}`) === '1';
    importLocalButton.hidden = !currentUser || alreadyImported || readItems(ANON_CAL_KEY).length === 0;
  }
}
function openAuthDialog() {
  if (!supabaseClient) { notify('Koneksi Supabase belum tersedia. Periksa internet dan muat ulang aplikasi.'); return; }
  authDialog.hidden = false;
  updateAccountUI();
  setAuthStatus(currentUser ? 'Akun sudah terhubung.' : 'Data lokal anonim tetap tersimpan di perangkat.');
}
$('#account-button').addEventListener('click', openAuthDialog);
$('#auth-close').addEventListener('click', () => { if (currentUser) authDialog.hidden = true; });
authDialog.addEventListener('click', event => { if (event.target === authDialog && currentUser) authDialog.hidden = true; });

async function syncLocalCalisthenics() {
  if (!currentUser || cloudSyncBusy) return;
  cloudSyncBusy = true;
  const syncUserId = currentUser.id;
  try {
    // Upload only records in this account's isolated workspace.
    for (const item of calisthenics) {
      if (item.remoteId) continue;
      const { data: session, error: sessionError } = await supabaseClient
        .from('workout_sessions').insert({
          user_id: syncUserId,
          training_date: item.date,
          category: item.category,
          exercise: item.exercise,
          added_weight_kg: Number(item.loadKg) || 0,
          rpe: item.rpe == null ? null : Number(item.rpe),
          notes: item.notes || null
        }).select('id').single();
      if (sessionError) throw sessionError;
      // Persist the session ID immediately. Then insert only missing set rows,
      // so a retry after a network interruption cannot duplicate sessions/sets.
      item.remoteId = session.id;
      saveCalisthenics();
    }
    // Reconcile set rows for every session, including sessions created before a
    // previous interrupted sync.
    for (const item of calisthenics) {
      if (!item.remoteId) continue;
      const { data: existingSets, error: existingSetsError } = await supabaseClient
        .from('workout_sets').select('set_number').eq('session_id', item.remoteId).eq('user_id', syncUserId);
      if (existingSetsError) throw existingSetsError;
      const existingNumbers = new Set((existingSets || []).map(row => Number(row.set_number)));
      const missingRows = (item.sets || []).map((reps, index) => ({
        session_id: item.remoteId, user_id: syncUserId,
        set_number: index + 1, reps: Number(reps) || 0
      })).filter(row => !existingNumbers.has(row.set_number));
      if (missingRows.length) {
        const { error: setsError } = await supabaseClient.from('workout_sets').insert(missingRows);
        if (setsError) throw setsError;
      }
    }
    if (!currentUser || currentUser.id !== syncUserId) return;
    const { data: sessions, error } = await supabaseClient
      .from('workout_sessions')
      .select('id,training_date,category,exercise,added_weight_kg,rpe,notes,workout_sets(set_number,reps)')
      .eq('user_id', syncUserId).order('training_date', { ascending: false });
    if (error) throw error;
    const byRemoteId = new Map(calisthenics.filter(item => item.remoteId).map(item => [item.remoteId, item]));
    for (const row of (sessions || [])) {
      const existing = byRemoteId.get(row.id);
      const sets = (row.workout_sets || []).sort((a,b) => a.set_number - b.set_number).map(set => Number(set.reps));
      if (existing) {
        // Refresh set values from the authoritative cloud copy.
        existing.sets = sets;
        existing.totalReps = sets.reduce((sum, reps) => sum + reps, 0);
        continue;
      }
      calisthenics.push({
        id: `cloud_${row.id}`, remoteId: row.id, date: row.training_date,
        category: row.category, exercise: row.exercise, loadKg: Number(row.added_weight_kg) || 0,
        rpe: row.rpe == null ? null : Number(row.rpe), sets,
        totalReps: sets.reduce((sum, reps) => sum + reps, 0), notes: row.notes || ''
      });
    }
    calisthenics.sort((a,b) => localDateOf(b) - localDateOf(a));
    saveCalisthenics();
    renderCalisthenicsHistory(); renderCalisthenicsProgress(); renderOverview(); renderCoach();
    updateAccountUI();
    setAuthStatus('Sinkronisasi berhasil. Data akun ini sudah diperbarui dari cloud.');
    notify('Progres calisthenics berhasil disinkronkan.');
  } catch (error) {
    console.error('FitTrack cloud sync:', error);
    setAuthStatus(`Sinkronisasi belum selesai: ${error.message || 'Periksa konfigurasi database.'}`);
    notify('Sinkronisasi gagal. Periksa pesan di jendela akun.');
  } finally { cloudSyncBusy = false; }
}
async function importAnonymousCalisthenics() {
  if (!currentUser) return;
  const anonymousItems = readItems(ANON_CAL_KEY);
  if (!anonymousItems.length) return setAuthStatus('Tidak ada catatan lokal untuk diimpor.');
  if (!confirm(`Impor ${anonymousItems.length} catatan lokal ke akun ${currentUser.email}? Catatan lokal asli tetap disimpan di perangkat.`)) return;
  const imported = anonymousItems.map(item => ({
    ...item, id: id(), remoteId: null,
    sets: Array.isArray(item.sets) ? [...item.sets] : []
  }));
  calisthenics = [...calisthenics, ...imported];
  calisthenics.sort((a,b) => localDateOf(b) - localDateOf(a));
  if (!saveCalisthenics()) return;
  localStorage.setItem(`fittrack_imported_anon_${currentUser.id}`, '1');
  updateAccountUI();
  renderCalisthenicsHistory(); renderCalisthenicsProgress(); renderOverview(); renderCoach();
  setAuthStatus('Catatan lokal dimasukkan ke antrean sinkronisasi...');
  await syncLocalCalisthenics();
}
if (importLocalButton) importLocalButton.addEventListener('click', importAnonymousCalisthenics);

async function signInOrSignUp(mode) {
  if (!supabaseClient) return setAuthStatus('Library Supabase tidak termuat. Periksa internet.');
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  if (!email || password.length < 8) return setAuthStatus('Masukkan email valid dan password minimal 8 karakter.');
  const submit = $('#auth-submit'); submit.disabled = true;
  setAuthStatus(mode === 'signup' ? 'Membuat akun...' : 'Memeriksa akun...');
  try {
    const result = mode === 'signup'
      ? await supabaseClient.auth.signUp({
          email, password,
          options: { emailRedirectTo: `${window.location.origin}/` }
        })
      : await supabaseClient.auth.signInWithPassword({ email, password });
    if (result.error) throw result.error;
    if (mode === 'signup' && !result.data.session) {
      setAuthStatus('Akun dibuat. Periksa inbox email untuk verifikasi, lalu kembali dan masuk.');
    } else {
      currentUser = result.data.user;
      await activateAuthenticatedUser(currentUser);
    }
  } catch (error) {
    setAuthStatus(error.message || 'Autentikasi gagal.');
  } finally { submit.disabled = false; }
}
$('#auth-form').addEventListener('submit', event => { event.preventDefault(); signInOrSignUp('signin'); });
$('#auth-signup').addEventListener('click', () => signInOrSignUp('signup'));
$('#auth-logout').addEventListener('click', async () => {
  if (!supabaseClient) return;
  const { error } = await supabaseClient.auth.signOut();
  if (error) return setAuthStatus(error.message);
  currentUser = null;
  lastAuthUserId = null;
  switchCalisthenicsWorkspace(null);
  updateAccountUI();
  authDialog.hidden = false;
  setAuthStatus('Kamu sudah keluar. Masuk kembali untuk menggunakan FitTrack.');
});
async function activateAuthenticatedUser(user) {
  if (!user) return;
  if (lastAuthUserId === user.id) return;
  lastAuthUserId = user.id;
  currentUser = user;
  switchCalisthenicsWorkspace(user);
  updateAccountUI();
  authDialog.hidden = true;
  setAuthStatus('Login berhasil. Memuat catatan akun dari cloud...');
  await syncLocalCalisthenics();
}
if (supabaseClient) {
  supabaseClient.auth.getSession().then(({ data, error }) => {
    if (error) { setAuthStatus(error.message); return; }
    const user = data.session?.user || null;
    if (user) activateAuthenticatedUser(user);
    else {
      currentUser = null;
      lastAuthUserId = null;
      switchCalisthenicsWorkspace(null);
      updateAccountUI();
      authDialog.hidden = false;
      setAuthStatus('Silakan masuk atau daftar untuk mulai menggunakan FitTrack.');
    }
  });
  supabaseClient.auth.onAuthStateChange((event, session) => {
    const user = session?.user || null;
    if (user) {
      // Defer network work out of the auth callback to avoid blocking Supabase auth.
      setTimeout(() => activateAuthenticatedUser(user), 0);
    } else if (event === 'SIGNED_OUT') {
      currentUser = null;
      lastAuthUserId = null;
      switchCalisthenicsWorkspace(null);
      updateAccountUI();
      authDialog.hidden = false;
      setAuthStatus('Sesi berakhir. Silakan masuk kembali untuk menggunakan FitTrack.');
    }
  });
} else {
  $('#account-button').textContent = 'Akun offline';
  authDialog.hidden = false;
  setAuthStatus('Koneksi Supabase tidak tersedia. Periksa internet dan konfigurasi aplikasi.');
}
$('#calisthenics-form').addEventListener('submit', event => {
  event.preventDefault();
  const sets = $$('.cal-set').map(input => Number(input.value)).filter(value => Number.isFinite(value) && value > 0);
  if (!sets.length) { notify('Isi minimal satu set repetisi terlebih dahulu.'); return; }
  const entry = {
    id: id(), date: $('#cal-date').value, category: $('#cal-category').value,
    exercise: $('#cal-exercise').value, loadKg: Math.max(0, Number($('#cal-load').value)||0),
    rpe: $('#cal-effort').value ? Number($('#cal-effort').value) : null,
    sets, totalReps: sets.reduce((a,b)=>a+b,0), notes: $('#cal-notes').value.trim()
  };
  const updated = [entry, ...calisthenics].sort((a,b)=>localDateOf(b)-localDateOf(a));
  if (!writeItems(activeCalStorageKey, updated)) return;
  calisthenics = updated;
  $$('.cal-set').forEach(input => input.value='');
  $('#cal-load').value='0'; $('#cal-effort').value=''; $('#cal-notes').value='';
  renderCalisthenicsHistory(); renderCalisthenicsProgress(); renderOverview(); renderCoach();
  notify(`${entry.exercise}: ${entry.totalReps} reps tersimpan${currentUser ? ' lokal; sinkronisasi berjalan' : ' di perangkat'}.`);
  if (currentUser) syncLocalCalisthenics();
});
function renderCalisthenicsHistory() {
  const target = $('#calisthenics-history'); if (!target) return;
  if (!calisthenics.length) { target.innerHTML = emptyState('i-dumbbell','Belum ada catatan','Simpan latihan pertama untuk mulai membangun grafik progres.'); return; }
  target.innerHTML = calisthenics.slice(0,24).map(item => `<div class="cal-history-row"><div class="cal-history-top"><div><strong>${escapeHTML(item.exercise)}</strong><small>${escapeHTML(categoryName[item.category]||item.category)} · ${formatDate(localDateOf(item))}</small></div><strong class="cal-history-total">${item.totalReps} <small>reps</small></strong></div><div class="cal-set-chips">${item.sets.map((n,i)=>`<span>S${i+1} <b>${n}</b></span>`).join('')} ${item.loadKg>0?`<span class="load-chip">+${item.loadKg} kg</span>`:''}</div>${item.notes?`<p class="cal-history-note">${escapeHTML(item.notes)}</p>`:''}<button class="history-delete" data-delete-cal="${escapeHTML(item.id)}" aria-label="Hapus catatan ${escapeHTML(item.exercise)}"><svg class="icon"><use href="#i-trash"></use></svg></button></div>`).join('');
}
$('#calisthenics-history').addEventListener('click', event => {
  const button = event.target.closest('[data-delete-cal]'); if (!button) return;
  if (!confirm('Hapus catatan latihan ini?')) return;
  const updated = calisthenics.filter(x=>x.id!==button.dataset.deleteCal);
  if (writeItems(activeCalStorageKey,updated)) {
    const removed = calisthenics.find(x => x.id === button.dataset.deleteCal);
    calisthenics=updated; renderCalisthenicsHistory(); renderCalisthenicsProgress(); renderOverview(); renderCoach(); notify('Catatan latihan dihapus dari perangkat.');
    if (currentUser && removed?.remoteId) supabaseClient.from('workout_sessions').delete().eq('id', removed.remoteId).eq('user_id', currentUser.id)
      .then(({error}) => { if (error) { console.error(error); notify('Terhapus lokal, tetapi penghapusan cloud gagal.'); } });
  }
});
function periodStart(date, period) {
  const d = new Date(date); d.setHours(0,0,0,0);
  if (period==='week') return startOfWeek(d);
  if (period==='month') return new Date(d.getFullYear(),d.getMonth(),1);
  return new Date(d.getFullYear(),0,1);
}
function periodKey(date, period) {
  const d=localDateOf({date: date instanceof Date ? localDateKey(date) : date});
  if(period==='week') return localDateKey(startOfWeek(d));
  if(period==='month') return `${d.getFullYear()}-${pad(d.getMonth()+1)}`;
  return String(d.getFullYear());
}
function periodLabel(date, period) {
  if(period==='week') return new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short'}).format(date);
  if(period==='month') return new Intl.DateTimeFormat('id-ID',{month:'short'}).format(date);
  return String(date.getFullYear());
}
function buildPeriods(period) {
  const count = period==='week'?8:period==='month'?12:5;
  const now=new Date(); const current=periodStart(now,period); const arr=[];
  for(let i=count-1;i>=0;i--){const d=new Date(current); if(period==='week')d.setDate(d.getDate()-7*i); else if(period==='month')d.setMonth(d.getMonth()-i); else d.setFullYear(d.getFullYear()-i); arr.push({date:d,key:periodKey(d,period),label:periodLabel(d,period)});}
  return arr;
}
function renderCalisthenicsProgress() {
  const chart=$('#calisthenics-progress-chart'); if(!chart) return;
  const period=$('#progress-period').value; const exercise=$('#progress-exercise').value;
  const filtered=calisthenics.filter(x=>exercise==='all'||x.exercise===exercise);
  const periods=buildPeriods(period);
  const rows=periods.map(p=>({...p,items:filtered.filter(x=>periodKey(x.date,period)===p.key)}));
  const currentItems=rows[rows.length-1].items; const previousItems=rows[rows.length-2].items;
  const rangeItems=rows.flatMap(x=>x.items);
  const visibleReps=rangeItems.reduce((n,x)=>n+x.totalReps,0);
  const visibleSets=rangeItems.reduce((n,x)=>n+x.sets.length,0);
  const visibleSessions=rangeItems.length;
  const visibleLoad=rangeItems.reduce((n,x)=>n+(x.loadKg||0)*x.totalReps,0);
  $('#progress-total-reps').textContent=visibleReps.toLocaleString('id-ID');
  $('#progress-total-sets').textContent=visibleSets.toLocaleString('id-ID');
  $('#progress-total-sessions').textContent=visibleSessions.toLocaleString('id-ID');
  $('#progress-load-volume').textContent=Math.round(visibleLoad).toLocaleString('id-ID');
  $('#progress-chart-title').textContent=`Repetisi ${period==='week'?'per minggu':period==='month'?'per bulan':'per tahun'}`;
  $('#progress-total-reps').parentElement.querySelector('span').textContent=`TOTAL REPS · ${period==='week'?'8 MINGGU':period==='month'?'12 BULAN':'5 TAHUN'}`;
  const metricValues=(items)=>({
    reps:items.reduce((n,x)=>n+x.totalReps,0),
    sets:items.reduce((n,x)=>n+x.sets.length,0),
    sessions:items.length,
    load:items.reduce((n,x)=>n+(x.loadKg||0)*x.totalReps,0)
  });
  const previous=metricValues(previousItems); const currentMetrics=metricValues(currentItems);
  const diff=current.reps-previous.reps;
  const pct=previous.reps?Math.round(diff/previous.reps*100):null;
  const renderChange=(id,currentValue,previousValue)=>{
    const el=$(`#${id}`); if(!el)return;
    if(previousValue===0){el.textContent=currentValue>0?'Baru · belum ada pembanding':'0% · belum ada perubahan';el.className='metric-change neutral';return;}
    const change=((currentValue-previousValue)/previousValue)*100;
    const rounded=Math.round(Math.abs(change)*10)/10;
    const direction=change>0?'up':change<0?'down':'neutral';
    el.className=`metric-change ${direction}`;
    el.textContent=`${change>0?'↑':change<0?'↓':'→'} ${rounded.toLocaleString('id-ID')}% vs periode lalu`;
  };
  renderChange('progress-reps-change',currentMetrics.reps,previous.reps);
  renderChange('progress-sets-change',currentMetrics.sets,previous.sets);
  renderChange('progress-sessions-change',currentMetrics.sessions,previous.sessions);
  renderChange('progress-load-change',currentMetrics.load,previous.load);
  $('#progress-comparison').textContent=previous.reps?`${Math.abs(diff)} reps ${diff>=0?'lebih banyak':'lebih sedikit'} dibanding periode sebelumnya.`:(visibleReps?'Belum ada periode sebelumnya untuk dibandingkan.':'Belum ada data pada periode ini.');
  $('#progress-trend').textContent=pct===null?'—':`${diff>=0?'↑':'↓'} ${Math.abs(pct)}%`;
  const max=Math.max(1,...rows.map(x=>x.items.reduce((n,y)=>n+y.totalReps,0)));
  chart.innerHTML=rows.map((row,i)=>{const reps=row.items.reduce((n,x)=>n+x.totalReps,0);const h=reps?Math.max(4,reps/max*100):3;return `<div class="progress-bar-col" title="${row.label}: ${reps} reps"><strong>${reps||''}</strong><div class="progress-bar-track"><i style="height:${h}%"></i></div><small>${row.label}</small></div>`;}).join('');
  const exerciseNames=[...new Set(calisthenics.map(x=>x.exercise))].sort();
  const select=$('#progress-exercise'); const current=select.value;
  select.innerHTML='<option value="all">Semua gerakan</option>'+exerciseNames.map(name=>`<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('');
  select.value=exerciseNames.includes(current)?current:'all';
  const byExercise=[...new Set(filtered.map(x=>x.exercise))].map(name=>{const items=filtered.filter(x=>x.exercise===name);return {name,count:new Set(items.map(x=>x.date)).size,reps:items.reduce((n,x)=>n+x.totalReps,0),best:Math.max(...items.flatMap(x=>x.sets)),load:Math.max(...items.map(x=>x.loadKg||0))};}).sort((a,b)=>b.reps-a.reps);
  $('#exercise-progress-table').innerHTML=byExercise.length?byExercise.map(x=>`<tr><td><strong>${escapeHTML(x.name)}</strong></td><td>${x.count}</td><td>${x.reps}</td><td>${x.best}</td><td>${x.load?`+${x.load} kg`:'—'}</td></tr>`).join(''):'<tr><td colspan="5">Belum ada data calisthenics.</td></tr>';
}
/* --- Data-driven Coach MVP: transparent insights from recorded calisthenics --- */
function coachPeriodMetrics(items) {
  return {
    sessions: items.length,
    reps: items.reduce((sum, item) => sum + (Number(item.totalReps) || 0), 0),
    sets: items.reduce((sum, item) => sum + (Array.isArray(item.sets) ? item.sets.length : 0), 0),
    load: items.reduce((sum, item) => sum + (Number(item.loadKg) || 0) * (Number(item.totalReps) || 0), 0)
  };
}
function coachChangeText(current, previous, unit) {
  if (!previous) return current ? `Ada ${current.toLocaleString('id-ID')} ${unit}; belum ada pembanding` : 'Belum ada data pada kedua periode';
  const change = ((current - previous) / previous) * 100;
  const rounded = Math.round(Math.abs(change) * 10) / 10;
  return `${change > 0 ? '↑' : change < 0 ? '↓' : '→'} ${rounded.toLocaleString('id-ID')}% dibanding 7 hari sebelumnya`;
}
function coachInsight(title, body, tone='neutral') {
  const icon = tone === 'positive' ? '✓' : tone === 'caution' ? '!' : '•';
  return `<div class="coach-insight ${tone}"><span>${icon}</span><div><strong>${escapeHTML(title)}</strong><p>${escapeHTML(body)}</p></div></div>`;
}
function renderCoach() {
  if (!$('#coach-insights')) return;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startCurrent = new Date(today); startCurrent.setDate(startCurrent.getDate() - 6);
  const startPrevious = new Date(today); startPrevious.setDate(startPrevious.getDate() - 13);
  const endPrevious = new Date(today); endPrevious.setDate(endPrevious.getDate() - 7);
  const inRange = (item, start, end) => { const d = localDateOf(item); return d >= start && d <= end; };
  const current = calisthenics.filter(item => inRange(item, startCurrent, today));
  const previous = calisthenics.filter(item => inRange(item, startPrevious, endPrevious));
  const cur = coachPeriodMetrics(current), prev = coachPeriodMetrics(previous);
  $('#coach-sessions').textContent = cur.sessions.toLocaleString('id-ID');
  $('#coach-reps').textContent = cur.reps.toLocaleString('id-ID');
  $('#coach-sets').textContent = cur.sets.toLocaleString('id-ID');
  $('#coach-load').textContent = Math.round(cur.load).toLocaleString('id-ID');
  $('#coach-sessions-change').textContent = coachChangeText(cur.sessions, prev.sessions, 'sesi');
  $('#coach-reps-change').textContent = coachChangeText(cur.reps, prev.reps, 'reps');
  const recentRpe = current.map(x => Number(x.rpe)).filter(x => Number.isFinite(x) && x > 0);
  const highEffort = recentRpe.filter(x => x >= 9).length;
  const lastEntry = [...calisthenics].sort((a,b) => localDateOf(b)-localDateOf(a))[0];
  const daysSince = lastEntry ? Math.floor((today - new Date(localDateOf(lastEntry).getFullYear(),localDateOf(lastEntry).getMonth(),localDateOf(lastEntry).getDate())) / 86400000) : null;
  const totalReps = calisthenics.reduce((n,x)=>n+(Number(x.totalReps)||0),0);
  const categories = ['pull','push','legs','core','skill'].map(key => ({key,label:categoryName[key]||key,count:calisthenics.filter(x=>x.category===key).length}));
  const activeCategories = categories.filter(x=>x.count>0).sort((a,b)=>a.count-b.count);
  const bestSet = Math.max(0,...calisthenics.flatMap(x=>Array.isArray(x.sets)?x.sets.map(Number):[]));
  const exerciseMap = new Map();
  calisthenics.forEach(item => { const key=item.exercise; const old=exerciseMap.get(key)||{sessions:0,reps:0,best:0}; old.sessions++;old.reps+=Number(item.totalReps)||0;old.best=Math.max(old.best,...(item.sets||[]).map(Number));exerciseMap.set(key,old); });
  const topExercise = [...exerciseMap.entries()].sort((a,b)=>b[1].reps-a[1].reps)[0];
  if (!calisthenics.length) {
    $('#coach-greeting').textContent = 'Mulai dengan mencatat sesi pertamamu.';
    $('#coach-summary').textContent = 'Belum ada data latihan untuk dianalisis. Simpan latihan di Calisthenics Log, lalu buka kembali Coach.';
    $('#coach-insights').innerHTML = emptyState('i-spark','Belum ada data','Coach membutuhkan catatan latihanmu untuk membuat evaluasi.');
    $('#coach-next-steps').innerHTML = coachInsight('Langkah pertama','Catat tanggal, gerakan, repetisi per set, dan beban tambahan jika digunakan.');
    return;
  }
  let greeting = 'Progres dibangun dari konsistensi.';
  let summary = `${calisthenics.length} entri latihan dan ${totalReps.toLocaleString('id-ID')} repetisi tercatat. Data ini menjadi dasar evaluasi.`;
  if (cur.reps > prev.reps && prev.reps > 0) greeting = 'Volume repetisimu sedang meningkat.';
  else if (cur.reps < prev.reps && prev.reps > 0) greeting = 'Volume minggu ini lebih rendah.';
  else if (!cur.sessions) greeting = 'Belum ada sesi baru dalam 7 hari terakhir.';
  if (topExercise) summary += ` Gerakan dengan akumulasi repetisi tertinggi: ${topExercise[0]} (${topExercise[1].reps} reps).`;
  $('#coach-greeting').textContent = greeting;
  $('#coach-summary').textContent = summary;
  const insights=[];
  if (prev.reps > 0) {
    const diff=cur.reps-prev.reps; const pct=Math.round(Math.abs(diff)/prev.reps*1000)/10;
    insights.push(coachInsight('Perubahan repetisi',`${diff>=0?'Naik':'Turun'} ${pct}% (${Math.abs(diff)} reps) dibanding 7 hari sebelumnya.`,diff>0?'positive':diff<0?'caution':'neutral'));
  } else insights.push(coachInsight('Baseline progres',cur.reps?`${cur.reps} repetisi tercatat pada 7 hari terakhir. Belum ada periode sebelumnya untuk perbandingan.`:'Belum ada repetisi pada 7 hari terakhir.','neutral'));
  insights.push(coachInsight('Catatan latihan',`${cur.sessions} sesi, ${cur.sets} set, dan ${Math.round(cur.load).toLocaleString('id-ID')} kg×reps load volume dalam 7 hari terakhir.`));
  if (highEffort) insights.push(coachInsight('Perhatikan pemulihan',`${highEffort} sesi memiliki RPE 9 atau lebih. Hindari menambah intensitas secara terburu-buru; perhatikan kualitas gerakan dan pemulihan.`, 'caution'));
  if (daysSince !== null && daysSince >= 7) insights.push(coachInsight('Jeda latihan',`Catatan terakhir sudah ${daysSince} hari lalu. Mulai kembali dengan sesi yang nyaman dan teknik terkontrol.`, 'caution'));
  if (bestSet) insights.push(coachInsight('Best set tercatat',`Set tertinggi yang tersimpan adalah ${bestSet} repetisi. Bandingkan pada gerakan yang sama agar evaluasi tetap adil.`, 'positive'));
  $('#coach-insights').innerHTML=insights.join('');
  const steps=[];
  if (!cur.sessions) steps.push(coachInsight('Catat sesi berikutnya','Tambahkan satu sesi latihan agar Coach dapat membandingkan periode secara lebih relevan.'));
  else if (cur.reps > prev.reps && prev.reps > 0) steps.push(coachInsight('Jaga progres bertahap','Volume meningkat. Pertahankan teknik dan jangan menaikkan volume, beban, serta intensitas sekaligus.','positive'));
  else steps.push(coachInsight('Gunakan data yang konsisten','Catat gerakan, set, beban, dan RPE dengan cara yang sama setiap sesi.'));
  if (activeCategories.length) steps.push(coachInsight('Kategori dengan catatan paling sedikit',`${activeCategories[0].label} memiliki ${activeCategories[0].count} entri. Tinjau apakah distribusi latihanmu sudah sesuai rencana; tidak perlu memaksakan semua kategori dalam satu minggu.`));
  if (topExercise) steps.push(coachInsight('Pantau gerakan utama',`Lihat tren ${topExercise[0]} dari minggu ke minggu, bukan hanya satu sesi terbaik.`));
  if (daysSince !== null && daysSince < 2) steps.push(coachInsight('Beri ruang pemulihan','Jika tubuh masih lelah, pilih istirahat atau aktivitas ringan sebelum sesi berat berikutnya.'));
  $('#coach-next-steps').innerHTML=steps.join('');
}
$('#coach-refresh')?.addEventListener('click',()=>{renderCoach();notify('Analisis Coach diperbarui dari data latihan terbaru.');});

/* --- Generative AI chat via authenticated Supabase Edge Function --- */
const aiChatHistory = [];
function addAIChatMessage(role, content, pending = false) {
  const wrap = document.createElement('div');
  wrap.className = `ai-chat-bubble ${role}${pending ? ' pending' : ''}`;
  const who = document.createElement('strong'); who.textContent = role === 'user' ? 'Kamu' : 'FitTrack AI';
  const body = document.createElement('p'); body.textContent = content;
  wrap.append(who, body); $('#ai-chat-messages')?.append(wrap);
  const box = $('#ai-chat-messages'); if (box) box.scrollTop = box.scrollHeight;
  return { wrap, body };
}
$('#ai-chat-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#ai-chat-input');
  const message = input.value.trim();
  if (!message) return;
  if (!supabaseClient || !currentUser) {
    addAIChatMessage('assistant', 'Silakan login terlebih dahulu untuk menggunakan AI Coach.');
    return;
  }
  const send = $('#ai-chat-send');
  addAIChatMessage('user', message);
  input.value = ''; send.disabled = true; send.textContent = 'Berpikir…';
  const pending = addAIChatMessage('assistant', 'Sedang membaca konteks dan menyusun jawaban…', true);
  try {
    const { data, error } = await supabaseClient.functions.invoke('smooth-service', {
      body: { message, history: aiChatHistory.slice(-8) }
    });
    if (error) throw error;
    if (!data?.reply) throw new Error(data?.error || 'AI belum mengembalikan jawaban.');
    pending.body.textContent = data.reply;
    pending.wrap.classList.remove('pending');
    aiChatHistory.push({ role: 'user', content: message }, { role: 'assistant', content: data.reply });
  } catch (err) {
    let detail = err?.message || 'Periksa konfigurasi Edge Function.';
    // Supabase FunctionsHttpError may carry the server's JSON error in context.
    try {
      if (err?.context) {
        const response = err.context;
        const payload = typeof response.json === 'function' ? await response.clone().json() : null;
        if (payload?.error) detail = `${response.status || ''} ${payload.error}`.trim();
        else if (response.status) detail = `HTTP ${response.status}: ${detail}`;
      }
    } catch (_) {
      if (err?.context?.status) detail = `HTTP ${err.context.status}: ${detail}`;
    }
    pending.body.textContent = `AI FitTrack: ${detail}`;
    pending.wrap.classList.remove('pending');
  } finally { send.disabled = false; send.textContent = 'Kirim'; input.focus(); }
});


function exportFitTrackExcel(){
  if(!window.XLSX){notify('Library Excel belum termuat. Periksa koneksi internet lalu muat ulang.');return;}
  const dateStamp=localDateKey();
  const calRows=calisthenics.flatMap(item=>item.sets.map((reps,index)=>({
    Tanggal:item.date,Gerakan:item.exercise,Kategori:categoryName[item.category]||item.category,
    Set:index+1,Repetisi:reps,'Beban tambahan (kg)':Number(item.loadKg)||0,
    RPE:item.rpe??'',Catatan:item.notes||'',Total_Reps:item.totalReps
  })));
  const activityRows=workouts.map(item=>({
    Tanggal:new Date(item.date).toLocaleString('id-ID'),Aktivitas:sportOf(item.sport).name,
    Durasi:item.durationSec||0,'Durasi (format)':shortTime(item.durationSec||0),
    'Jarak (km)':Number(item.distanceKm)||0
  }));
  const summaryRows=[
    {Metrik:'Total sesi calisthenics',Nilai:calisthenics.length},
    {Metrik:'Total repetisi calisthenics',Nilai:calisthenics.reduce((n,x)=>n+x.totalReps,0)},
    {Metrik:'Total set calisthenics',Nilai:calisthenics.reduce((n,x)=>n+x.sets.length,0)},
    {Metrik:'Total aktivitas umum',Nilai:workouts.length},
    {Metrik:'Total jarak (km)',Nilai:Number(workouts.reduce((n,x)=>n+(Number(x.distanceKm)||0),0).toFixed(2))},
    {Metrik:'Diekspor pada',Nilai:dateStamp}
  ];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(summaryRows),'Ringkasan');
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(calRows.length?calRows:[{Info:'Belum ada data calisthenics'}]),'Calisthenics');
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(activityRows.length?activityRows:[{Info:'Belum ada data aktivitas'}]),'Aktivitas');
  XLSX.writeFile(wb,`FitTrack-Export-${dateStamp}.xlsx`);
  notify('File Excel FitTrack berhasil dibuat.');
}
$('#export-excel')?.addEventListener('click',exportFitTrackExcel);
$('#progress-period').addEventListener('change',renderCalisthenicsProgress);
$('#progress-exercise').addEventListener('change',renderCalisthenicsProgress);

/* --- Stopwatch / completed workouts --- */
let selectedSport = 'run';
let timerElapsedMs = 0;
let timerStartedAt = 0;
let timerRunning = false;
let timerInterval = null;
const elapsed = () => timerElapsedMs + (timerRunning ? Date.now() - timerStartedAt : 0);
function chooseSport(sport) {
  if (!SPORTS[sport]) return;
  if (timerRunning || timerElapsedMs > 0) {
    notify('Save atau reset sesi sebelum mengganti jenis olahraga.');
    return;
  }
  selectedSport = sport;
  $$('.sport-choice').forEach((button) => button.classList.toggle('selected', button.dataset.sport === sport));
  $('#timer-type').textContent = `${SPORTS[sport].name.toUpperCase()} SESSION`;
}
$$('[data-sport]').forEach((btn) => btn.addEventListener('click', () => chooseSport(btn.dataset.sport)));
function updateTimerUI() {
  $('#timer-display').textContent = formatTime(Math.floor(elapsed() / 1000));
  const start = $('#timer-start');
  start.innerHTML = timerRunning
    ? '<svg class="icon"><use href="#i-pause"></use></svg> Pause'
    : `<svg class="icon"><use href="#i-play"></use></svg> ${timerElapsedMs > 0 ? 'Resume' : 'Start'}`;
  $('#timer-status').textContent = timerRunning ? 'RECORDING' : timerElapsedMs > 0 ? 'PAUSED' : 'READY';
  $('#timer-status').className = `status-badge${timerRunning ? ' recording' : timerElapsedMs > 0 ? ' paused' : ''}`;
  $('#timer-finish').disabled = elapsed() < 1000;
}
function pauseTimer() {
  if (timerRunning) {
    timerElapsedMs = elapsed();
    timerRunning = false;
    clearInterval(timerInterval);
    timerInterval = null;
    updateTimerUI();
  }
}
$('#timer-start').addEventListener('click', () => {
  if (timerRunning) pauseTimer();
  else {
    timerStartedAt = Date.now();
    timerRunning = true;
    timerInterval = setInterval(updateTimerUI, 200);
    updateTimerUI();
  }
});
$('#timer-reset').addEventListener('click', () => {
  if (elapsed() >= 1000 && !confirm('Reset timer tanpa menyimpan sesi ini?')) return;
  pauseTimer();
  timerElapsedMs = 0;
  updateTimerUI();
  notify('Stopwatch direset.');
});
$('#timer-finish').addEventListener('click', () => {
  const durationSec = Math.floor(elapsed() / 1000);
  if (durationSec < 1) return;
  pauseTimer();
  const capturedDistance = routePoints.length > 1 ? routeDistanceKm : 0;
  const item = { id: id(), sport: selectedSport, date: new Date().toISOString(), durationSec, distanceKm: capturedDistance };
  const updated = [item, ...workouts];
  if (!writeItems(STORAGE.workouts, updated)) return;
  workouts = updated;
  if (tracking) stopTracking(true);
  if (capturedDistance > 0) clearRoute();
  timerElapsedMs = 0;
  updateTimerUI();
  refreshStatistics();
  notify(`${SPORTS[selectedSport].name} tersimpan · ${shortTime(durationSec)}.`);
});
function renderHistory() {
  const target = $('#activity-history');
  if (!workouts.length) {
    target.innerHTML = emptyState('i-activity', 'Nothing logged yet', 'Start the stopwatch and save a workout to see it here.');
    return;
  }
  target.innerHTML = workouts.slice(0, 30).map((w) => `<div class="history-row">${sportSymbol(w.sport)}<div class="history-main"><strong>${sportOf(w.sport).name}</strong><small>${formatDate(new Date(w.date))}</small></div><div class="history-detail"><strong>${shortTime(Number(w.durationSec) || 0)}</strong><small>${Number(w.distanceKm || 0).toFixed(2)} km</small></div><button class="history-delete" data-delete-workout="${escapeHTML(w.id)}" aria-label="Delete workout" title="Delete workout"><svg class="icon"><use href="#i-trash"></use></svg></button></div>`).join('');
}
$('#activity-history').addEventListener('click', (event) => {
  const button = event.target.closest('[data-delete-workout]');
  if (!button || !confirm('Hapus aktivitas ini secara permanen?')) return;
  const updated = workouts.filter((x) => x.id !== button.dataset.deleteWorkout);
  if (writeItems(STORAGE.workouts, updated)) { workouts = updated; refreshStatistics(); notify('Aktivitas dihapus.'); }
});

/* --- Calendar / training plans --- */
let selectedDate = localDateKey();
let calendarMonth = new Date();
calendarMonth.setDate(1);
function renderCalendar() {
  $('#calendar-month').textContent = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(calendarMonth);
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const weekdayOffset = (new Date(year, month, 1).getDay() + 6) % 7;
  const calendarStart = new Date(year, month, 1 - weekdayOffset);
  const dayGrid = $('#calendar-days');
  dayGrid.innerHTML = '';
  for (let i = 0; i < 42; i++) {
    const date = new Date(calendarStart);
    date.setDate(calendarStart.getDate() + i);
    const key = localDateKey(date);
    const button = document.createElement('button');
    button.className = `calendar-day${key === selectedDate ? ' selected' : ''}${key === localDateKey() ? ' today' : ''}${date.getMonth() !== month ? ' other-month' : ''}`;
    button.dataset.date = key;
    button.textContent = date.getDate();
    button.setAttribute('aria-label', formatDate(date));
    if (plans.some((plan) => plan.date === key)) button.insertAdjacentHTML('beforeend', '<span class="plan-dot"></span>');
    dayGrid.appendChild(button);
  }
  $('#plan-date').value = selectedDate;
  $('#selected-day-label').textContent = formatDate(dateFromKey(selectedDate));
  const forDay = plans.filter((plan) => plan.date === selectedDate).sort((a, b) => a.time.localeCompare(b.time));
  $('#selected-day-plans').innerHTML = forDay.length ? forDay.map((plan) => `<div class="compact-row"><span class="compact-dot"></span><div class="compact-info"><strong>${escapeHTML(plan.title)}</strong><small>${escapeHTML(plan.time)} · ${sportOf(plan.sport).name}</small></div><button data-delete-plan="${escapeHTML(plan.id)}" aria-label="Hapus jadwal" title="Hapus jadwal"><svg class="icon"><use href="#i-trash"></use></svg></button></div>`).join('') : emptyState('i-calendar', 'No plans for this day', 'Add a workout above to get started.');
}
$('#calendar-days').addEventListener('click', (event) => {
  const button = event.target.closest('[data-date]');
  if (!button) return;
  selectedDate = button.dataset.date;
  calendarMonth = new Date(`${selectedDate}T12:00:00`);
  calendarMonth.setDate(1);
  renderCalendar();
});
$('#month-prev').addEventListener('click', () => { calendarMonth.setMonth(calendarMonth.getMonth() - 1); renderCalendar(); });
$('#month-next').addEventListener('click', () => { calendarMonth.setMonth(calendarMonth.getMonth() + 1); renderCalendar(); });
$('#plan-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const title = $('#plan-title').value.trim();
  const date = $('#plan-date').value;
  const time = $('#plan-time').value;
  const sport = $('#plan-sport').value;
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || !SPORTS[sport]) return;
  const newPlans = [...plans, { id: id(), title, date, time, sport }];
  if (!writeItems(STORAGE.plans, newPlans)) return;
  plans = newPlans;
  selectedDate = date;
  calendarMonth = dateFromKey(date);
  calendarMonth.setDate(1);
  $('#plan-title').value = '';
  renderCalendar();
  renderUpcoming();
  notify('Jadwal olahraga berhasil ditambahkan.');
});
$('#selected-day-plans').addEventListener('click', (event) => {
  const button = event.target.closest('[data-delete-plan]');
  if (!button) return;
  const updated = plans.filter((x) => x.id !== button.dataset.deletePlan);
  if (writeItems(STORAGE.plans, updated)) { plans = updated; renderCalendar(); renderUpcoming(); notify('Jadwal dihapus.'); }
});
function renderUpcoming() {
  const upcoming = plans.filter((plan) => plan.date >= localDateKey()).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).slice(0, 3);
  $('#dashboard-upcoming').innerHTML = upcoming.length ? upcoming.map((plan) => `<div class="compact-row"><span class="compact-dot"></span><div class="compact-info"><strong>${escapeHTML(plan.title)}</strong><small>${formatDate(dateFromKey(plan.date))} · ${escapeHTML(plan.time)}</small></div><svg class="icon" style="color:#bdc2c0;width:15px"><use href="#i-calendar"></use></svg></div>`).join('') : emptyState('i-calendar', 'No upcoming plans', 'Build a routine — add something to your calendar.');
}

/* --- OpenStreetMap + geolocation tracker --- */
let map = null;
let routeLine = null;
let locationMarker = null;
let tracking = false;
let geoWatchId = null;
let routePoints = [];
let routeDistanceKm = 0;
function initMap() {
  if (map) { map.invalidateSize(); return; }
  if (!window.L) return;
  map = L.map('route-map', { zoomControl: true }).setView([-6.2088, 106.8456], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
  routeLine = L.polyline([], { color: '#fa5935', weight: 5, opacity: .95 }).addTo(map);
}
function earthDistanceKm(a, b) {
  const r = 6371;
  const toRad = (angle) => angle * Math.PI / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(x)));
}
function updateRouteUI() {
  $('#gps-distance').innerHTML = `${routeDistanceKm.toFixed(2)} <small>km</small>`;
  $('#gps-indicator').textContent = tracking ? 'TRACKING' : 'IDLE';
  $('#gps-indicator').className = `status-badge${tracking ? ' recording' : ''}`;
  $('#track-toggle').innerHTML = tracking ? '<svg class="icon"><use href="#i-stop"></use></svg> Stop & save route' : '<svg class="icon"><use href="#i-play"></use></svg> Start tracking';
  if (map && routeLine) routeLine.setLatLngs(routePoints);
}
function setGPSText(message) { $('#gps-message').textContent = message; }
function setLocation(lat, lng) {
  initMap();
  if (map) {
    if (!locationMarker) locationMarker = L.circleMarker([lat, lng], { radius: 8, weight: 3, color: '#fff', fillColor: '#3889ef', fillOpacity: 1 }).addTo(map);
    else locationMarker.setLatLng([lat, lng]);
    map.setView([lat, lng], 16);
  }
  $('#open-osm').href = `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=16/${lat.toFixed(6)}/${lng.toFixed(6)}`;
}
function gpsError(error) {
  const message = error?.code === 1 ? 'Izin lokasi ditolak. Izinkan lokasi melalui browser.' : error?.code === 2 ? 'Lokasi tidak tersedia. Coba di luar ruangan.' : 'GPS belum mendapatkan posisi. Periksa koneksi/lokasi.';
  setGPSText(message);
  if (tracking) stopTracking(false);
  notify(message);
}
$('#locate-button').addEventListener('click', () => {
  if (!navigator.geolocation) return notify('Browser tidak mendukung geolocation.');
  setGPSText('Requesting location...');
  navigator.geolocation.getCurrentPosition(
    (pos) => { setLocation(pos.coords.latitude, pos.coords.longitude); setGPSText(`Lokasi ditemukan · akurasi ±${Math.round(pos.coords.accuracy)} m`); },
    gpsError, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
  );
});
function clearRoute() {
  routePoints = [];
  routeDistanceKm = 0;
  updateRouteUI();
}
function stopTracking(shouldSave = true) {
  if (geoWatchId !== null) { navigator.geolocation.clearWatch(geoWatchId); geoWatchId = null; }
  tracking = false;
  if (shouldSave && routePoints.length > 1 && routeDistanceKm > 0) {
    const stride = Math.max(1, Math.ceil(routePoints.length / 300));
    const points = routePoints.filter((_, i) => i % stride === 0);
    const last = routePoints[routePoints.length - 1];
    if (points[points.length - 1] !== last) points.push(last);
    const item = { id: id(), date: new Date().toISOString(), distanceKm: routeDistanceKm, points };
    const updated = [item, ...savedRoutes].slice(0, 30);
    if (writeItems(STORAGE.routes, updated)) { savedRoutes = updated; renderSavedRoutes(); notify('Rute GPS tersimpan.'); }
  }
  updateRouteUI();
  if (shouldSave) setGPSText('Tracking stopped. Start again for a new route.');
}
function startTracking() {
  if (!navigator.geolocation) return notify('GPS tidak tersedia di browser ini.');
  if (tracking) return;
  clearRoute();
  tracking = true;
  setGPSText('Waiting for GPS signal...');
  updateRouteUI();
  try {
    geoWatchId = navigator.geolocation.watchPosition((pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const accuracy = pos.coords.accuracy;
      setLocation(lat, lng);
      if (accuracy > 75) { setGPSText(`GPS lemah (±${Math.round(accuracy)} m). Menunggu akurasi lebih baik.`); return; }
      const point = [lat, lng];
      if (routePoints.length) {
        const distance = earthDistanceKm(routePoints[routePoints.length - 1], point);
        if (distance < .005) return; // ignore GPS jitter below 5 meters
        if (distance > .2) { setGPSText('Lonjakan GPS terdeteksi; titik diabaikan.'); return; }
        routeDistanceKm += distance;
      }
      routePoints.push(point);
      updateRouteUI();
      setGPSText(`Recording route · accuracy ±${Math.round(accuracy)} m`);
    }, gpsError, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  } catch { tracking = false; updateRouteUI(); notify('GPS gagal diaktifkan. Coba melalui localhost atau HTTPS.'); }
}
$('#track-toggle').addEventListener('click', () => tracking ? stopTracking(true) : startTracking());
$('#track-reset').addEventListener('click', () => {
  if (tracking) return notify('Stop tracking sebelum membersihkan rute.');
  clearRoute();
  setGPSText('Route cleared. Start tracking to record a new path.');
});
function renderSavedRoutes() {
  $('#saved-routes').innerHTML = savedRoutes.length ? savedRoutes.slice(0, 10).map((route) => `<div class="compact-row"><span class="compact-dot"></span><div class="compact-info"><strong>${Number(route.distanceKm || 0).toFixed(2)} km</strong><small>${formatDate(new Date(route.date))}</small></div><button data-view-route="${escapeHTML(route.id)}" title="Lihat rute" aria-label="Lihat rute"><svg class="icon"><use href="#i-map"></use></svg></button><button data-delete-route="${escapeHTML(route.id)}" title="Hapus rute" aria-label="Hapus rute"><svg class="icon"><use href="#i-trash"></use></svg></button></div>`).join('') : emptyState('i-map', 'No saved routes', 'Start GPS tracking outdoors to record a route.');
}
$('#saved-routes').addEventListener('click', (event) => {
  const viewButton = event.target.closest('[data-view-route]');
  const deleteButton = event.target.closest('[data-delete-route]');
  if (deleteButton) {
    const updated = savedRoutes.filter((x) => x.id !== deleteButton.dataset.deleteRoute);
    if (writeItems(STORAGE.routes, updated)) { savedRoutes = updated; renderSavedRoutes(); notify('Rute dihapus.'); }
    return;
  }
  if (viewButton) {
    if (tracking) return notify('Stop live tracking untuk melihat rute tersimpan.');
    const route = savedRoutes.find((x) => x.id === viewButton.dataset.viewRoute);
    if (!route || !Array.isArray(route.points) || !route.points.length) return;
    initMap();
    if (!map) return notify('Peta belum tersedia. Sambungkan internet lalu muat ulang halaman.');
    routeLine.setLatLngs(route.points);
    map.fitBounds(routeLine.getBounds(), { padding: [35, 35], maxZoom: 16 });
    setGPSText(`Viewing saved route · ${Number(route.distanceKm).toFixed(2)} km`);
  }
});

/* --- Camera + gallery --- */
let cameraStream = null;
let facingMode = 'environment';
function stopCamera() {
  if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  $('#camera-video').srcObject = null;
  $('#camera-placeholder').style.display = '';
  $('#camera-start').disabled = false;
  $('#camera-snap').disabled = true;
  $('#camera-stop').disabled = true;
  $('#camera-flip').disabled = true;
}
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    notify('Kamera tidak tersedia. Buka lewat localhost atau HTTPS, atau upload foto dari perangkat.');
    return;
  }
  stopCamera();
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    const video = $('#camera-video');
    video.srcObject = cameraStream;
    await video.play();
    $('#camera-placeholder').style.display = 'none';
    $('#camera-start').disabled = true;
    $('#camera-snap').disabled = false;
    $('#camera-stop').disabled = false;
    $('#camera-flip').disabled = false;
  } catch (err) {
    stopCamera();
    notify(err.name === 'NotAllowedError' ? 'Akses kamera ditolak. Izinkan lewat browser.' : 'Kamera tidak dapat dibuka. Pastikan kamera tidak dipakai aplikasi lain.');
  }
}
$('#camera-start').addEventListener('click', startCamera);
$('#camera-stop').addEventListener('click', stopCamera);
$('#camera-flip').addEventListener('click', () => { facingMode = facingMode === 'environment' ? 'user' : 'environment'; startCamera(); });
function storePhoto(dataUrl) {
  const updated = [{ id: id(), date: new Date().toISOString(), dataUrl }, ...photos].slice(0, 8);
  if (writeItems(STORAGE.photos, updated)) { photos = updated; renderGallery(); notify('Foto disimpan di browser ini.'); }
}
function canvasToPhoto(source, sourceWidth, sourceHeight) {
  if (!sourceWidth || !sourceHeight) return notify('Gambar belum siap. Coba lagi.');
  const canvas = $('#photo-canvas');
  const scale = Math.min(1, 900 / sourceWidth, 900 / sourceHeight);
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  storePhoto(canvas.toDataURL('image/jpeg', .7));
}
$('#camera-snap').addEventListener('click', () => {
  if (!cameraStream) return;
  const video = $('#camera-video');
  canvasToPhoto(video, video.videoWidth, video.videoHeight);
});
$('#photo-upload').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) { notify('Pilih file gambar yang valid.'); event.target.value = ''; return; }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
    canvasToPhoto(img, img.naturalWidth, img.naturalHeight);
  } catch { notify('Gambar tidak dapat dibaca.'); }
  finally { URL.revokeObjectURL(url); event.target.value = ''; }
});
function renderGallery() {
  const grid = $('#gallery-grid');
  if (!photos.length) { grid.innerHTML = `<div class="gallery-empty">${emptyState('i-image', 'No photos yet', 'Capture a moment or choose an image from your device.')}</div>`; return; }
  grid.innerHTML = '';
  photos.forEach((photo) => {
    const item = document.createElement('div');
    item.className = 'gallery-item';
    const img = document.createElement('img');
    img.src = photo.dataUrl;
    img.alt = 'Training photo';
    img.loading = 'lazy';
    const button = document.createElement('button');
    button.type = 'button';
    button.title = 'Delete photo';
    button.setAttribute('aria-label', 'Delete photo');
    button.dataset.deletePhoto = photo.id;
    button.innerHTML = '<svg class="icon"><use href="#i-trash"></use></svg>';
    item.append(img, button);
    grid.appendChild(item);
  });
}
$('#gallery-grid').addEventListener('click', (event) => {
  const button = event.target.closest('[data-delete-photo]');
  if (!button) return;
  const updated = photos.filter((p) => p.id !== button.dataset.deletePhoto);
  if (writeItems(STORAGE.photos, updated)) { photos = updated; renderGallery(); notify('Foto dihapus.'); }
});

/* --- Boot --- */
$('#today-label').textContent = new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
$('#footer-year').textContent = new Date().getFullYear();
renderOverview();
renderHistory();
renderCalendar();
renderSavedRoutes();
renderGallery();
renderStats();
renderCalisthenicsHistory();
renderCalisthenicsProgress();
renderCoach();
updateTimerUI();
navigate(location.hash.slice(1) || 'dashboard', false);
window.addEventListener('pagehide', () => { stopCamera(); if (tracking) stopTracking(true); });
