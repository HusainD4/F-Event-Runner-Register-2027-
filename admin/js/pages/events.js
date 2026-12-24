import { adminState } from '../core/state.js';
import { fetchAdmin } from '../core/api.js';
import { showAdminToast, showConfirmDialog, escapeHtml } from '../core/utils.js';
import { applyRbacUi } from '../core/rbac.js';
import { updateKpis } from './dashboard.js';
import { apiFetch } from '../../../js/api.js';
import { parseJerseyGallery } from '../../../js/jersey-gallery.js';

let globalTimerSettingsLoaded = false;
let tenantEditingId = null;

async function ensureGlobalTimerSettings() {
  if (globalTimerSettingsLoaded) return;
  try {
    const res = await fetchAdmin('/admin/settings/countdown');
    if (!res || (res.status !== 'success' && !res.success)) {
      throw new Error(res?.message || 'Gagal memuat tanggal timer global.');
    }
    adminState.globalSettings = res.data || res.settings || {};
    globalTimerSettingsLoaded = true;
    if (document.getElementById('modalEventBackdrop')?.classList.contains('open')) {
      setupEventFormDecorations();
    }
  } catch (err) {
    showAdminToast('error', 'Timer Tidak Dapat Dimuat', err.message);
  }
}

async function loadTenants() {
  const container = document.getElementById('tenantManagementList');
  try {
    const res = await fetchAdmin('/admin/tenants');
    if (res.status !== 'success' || !Array.isArray(res.data)) throw new Error(res.message || 'Gagal memuat acara.');

    const tenants = res.data;
    if (container) {
      container.innerHTML = tenants.length ? tenants.map(tenant => `
        <article class="admin-event-card" data-tenant-id="${escapeHtml(tenant.id)}">
          <div class="admin-event-card-head">
            <div><h4>${escapeHtml(tenant.name)}</h4><span>/${escapeHtml(tenant.slug)}</span></div>
            <span class="admin-status-badge ${tenant.isActive ? 'is-active' : 'is-inactive'}">${tenant.isActive ? 'Aktif' : 'Tidak Aktif'}</span>
          </div>
          <div class="admin-event-card-actions">
            <button type="button" class="btn btn-secondary btn-sm btn-edit-tenant">Edit</button>
            <button type="button" class="btn btn-secondary btn-sm btn-toggle-tenant">${tenant.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
            <button type="button" class="btn btn-danger btn-sm btn-delete-tenant">Hapus</button>
          </div>
        </article>
      `).join('') : '<p class="form-hint">Belum ada acara. Tambahkan acara utama terlebih dahulu.</p>';

      container.querySelectorAll('[data-tenant-id]').forEach(card => {
        const tenant = tenants.find(item => item.id === card.dataset.tenantId);
        card.querySelector('.btn-edit-tenant')?.addEventListener('click', () => {
          tenantEditingId = tenant.id;
          document.getElementById('tenantName').value = tenant.name;
          document.getElementById('tenantSlug').value = tenant.slug;
          document.getElementById('tenantIsActive').checked = tenant.isActive;
          const submitButton = document.getElementById('btnCreateTenant');
          submitButton.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Simpan Acara';
          document.getElementById('btnCancelTenantEdit').hidden = false;
          document.getElementById('tenantName').focus();
        });
        card.querySelector('.btn-toggle-tenant')?.addEventListener('click', async () => {
          try {
            await fetchAdmin(`/admin/tenants/${tenant.id}`, { method: 'PUT', body: JSON.stringify({ isActive: !tenant.isActive }) });
            showAdminToast('success', 'Status Acara Diperbarui', `${tenant.name} ${tenant.isActive ? 'dinonaktifkan' : 'diaktifkan'}.`);
            await loadTenants();
            await loadEvents();
          } catch (error) {
            showAdminToast('error', 'Gagal Mengubah Status', error.message);
          }
        });
        card.querySelector('.btn-delete-tenant')?.addEventListener('click', async () => {
          if (!window.confirm(`Hapus acara "${tenant.name}"?`)) return;
          try {
            const res = await fetchAdmin(`/admin/tenants/${tenant.id}`, { method: 'DELETE' });
            if (res.status !== 'success') throw new Error(res.message || 'Gagal menghapus acara.');
            showAdminToast('success', 'Acara Dihapus', 'Acara berhasil dihapus.');
            await loadTenants();
            await loadEvents();
          } catch (error) {
            showAdminToast('error', 'Gagal Menghapus Acara', error.message);
          }
        });
      });
    }

    const select = document.getElementById('eventFormTenantId');
    if (select) {
      const selected = select.value;
      select.innerHTML = tenants.length
        ? tenants.map(tenant => `<option value="${escapeHtml(tenant.id)}">${escapeHtml(tenant.name)} (${tenant.isActive ? 'aktif' : 'tidak aktif'})</option>`).join('')
        : '<option value="">Belum ada acara</option>';
      if (selected && tenants.some(tenant => tenant.id === selected)) select.value = selected;
    }
    adminState.tenants = tenants;
  } catch (error) {
    if (container) container.innerHTML = '<p role="alert" class="form-hint">Gagal memuat daftar acara.</p>';
  }
}

async function createTenant() {
  const name = document.getElementById('tenantName')?.value.trim();
  const slug = document.getElementById('tenantSlug')?.value.trim();
  const isActive = document.getElementById('tenantIsActive')?.checked ?? true;
  if (!name) {
    showAdminToast('warning', 'Nama Acara Wajib Diisi', 'Masukkan nama acara terlebih dahulu.');
    return;
  }
  try {
    const isEditing = Boolean(tenantEditingId);
    const res = await fetchAdmin(isEditing ? `/admin/tenants/${tenantEditingId}` : '/admin/tenants', {
      method: isEditing ? 'PUT' : 'POST',
      body: JSON.stringify({ name, slug: slug || undefined, isActive }),
    });
    if (res.status !== 'success') throw new Error(res.message || (isEditing ? 'Gagal memperbarui acara.' : 'Gagal membuat acara.'));
    resetTenantForm();
    showAdminToast('success', isEditing ? 'Acara Diperbarui' : 'Acara Ditambahkan', `Slug: /${res.data.slug}`);
    await loadTenants();
  } catch (error) {
    showAdminToast('error', 'Gagal menyimpan Acara', error.message);
  }
}

function resetTenantForm() {
  tenantEditingId = null;
  const nameInput = document.getElementById('tenantName');
  const slugInput = document.getElementById('tenantSlug');
  const activeInput = document.getElementById('tenantIsActive');
  if (nameInput) nameInput.value = '';
  if (slugInput) slugInput.value = '';
  if (activeInput) activeInput.checked = true;
  const submitButton = document.getElementById('btnCreateTenant');
  if (submitButton) submitButton.innerHTML = '<i class="fa-solid fa-plus"></i> Tambah Acara';
  const cancelButton = document.getElementById('btnCancelTenantEdit');
  if (cancelButton) cancelButton.hidden = true;
}

async function loadEvents() {
  await loadTenants();
  const refreshTenants = document.getElementById('btnRefreshTenants');
  const createTenantButton = document.getElementById('btnCreateTenant');
  if (refreshTenants && refreshTenants.dataset.bound !== 'true') {
    refreshTenants.dataset.bound = 'true';
    refreshTenants.addEventListener('click', loadTenants);
  }
  if (createTenantButton && createTenantButton.dataset.bound !== 'true') {
    createTenantButton.dataset.bound = 'true';
    createTenantButton.addEventListener('click', createTenant);
  }
  const cancelTenantEditButton = document.getElementById('btnCancelTenantEdit');
  if (cancelTenantEditButton && cancelTenantEditButton.dataset.bound !== 'true') {
    cancelTenantEditButton.dataset.bound = 'true';
    cancelTenantEditButton.addEventListener('click', resetTenantForm);
  }
  try {
    const res = await fetchAdmin('/admin/events');
    if (res.status !== 'success' || !Array.isArray(res.data)) {
      throw new Error(res.message || 'Gagal memuat daftar event.');
    }

    adminState.events = res.data;
    renderEvents(res.data);
    updateKpis();

    const eventSelect = document.getElementById('partFormEventId');
    if (eventSelect) {
      eventSelect.innerHTML = res.data.map(e => `
        <option value="${escapeHtml(e.id)}">${escapeHtml(e.ticketName)} (${escapeHtml(e.category)})</option>
      `).join('');
    }

    const navBadge = document.getElementById('navEventsCount');
    if (navBadge) navBadge.textContent = res.data.length;
  } catch (err) {
    console.error('Failed to load events:', err);
    const container = document.getElementById('adminEventsContainer');
    if (container) {
      const errorState = document.createElement('div');
      errorState.className = 'admin-events-error';
      errorState.setAttribute('role', 'alert');
      const message = document.createElement('p');
      message.textContent = `Daftar event gagal dimuat: ${err.message}`;
      const retryButton = document.createElement('button');
      retryButton.type = 'button';
      retryButton.className = 'btn btn-secondary btn-sm';
      retryButton.innerHTML = '<i class="fa-solid fa-rotate" aria-hidden="true"></i> Coba Lagi';
      retryButton.addEventListener('click', loadEvents);
      errorState.replaceChildren(message, retryButton);
      container.replaceChildren(errorState);
    }
    const configContainer = document.getElementById('racepackConfigContainer');
    if (configContainer) {
      configContainer.innerHTML = '<p role="alert" class="racepack-config-error">Daftar racepack gagal dimuat. Segarkan daftar event untuk mencoba lagi.</p>';
    }
  }
}

function renderRacepackConfigs(events) {
  const container = document.getElementById('racepackConfigContainer');
  if (!container) return;
  if (!events.length) {
    container.innerHTML = '<p class="form-hint">Belum ada kategori. Tambahkan kategori dan benefit terlebih dahulu.</p>';
    return;
  }
  container.innerHTML = events.map(event => `
    <article class="racepack-config" data-event-id="${escapeHtml(event.id)}">
      <div class="racepack-config-heading">
        <div><h4>${escapeHtml(event.ticketName)}</h4><span>Kategori ${escapeHtml(event.category)}</span></div>
        <span class="racepack-config-status" role="status"></span>
      </div>
      <p class="form-hint">Pilih benefit yang diserahkan saat check-in. Semua pilihan wajib dicentang petugas.</p>
      <fieldset class="racepack-config-options">
        <legend>Pilih perlengkapan</legend>
        ${(event.benefits || []).length ? event.benefits.map(benefit => `
          <label>
            <input type="checkbox" class="racepack-benefit-option" value="${escapeHtml(benefit.id)}" ${(event.racepackBenefitIds || []).includes(benefit.id) ? 'checked' : ''}>
            <span>${escapeHtml(benefit.name)}</span>
          </label>
        `).join('') : '<span class="form-hint">Belum ada benefit. Tambahkan melalui tombol Benefit pada kategori di atas.</span>'}
      </fieldset>
      <div class="racepack-config-preview">
        <h5>Pratinjau perlengkapan saat check-in</h5>
        <p class="form-hint racepack-preview-label" aria-live="polite"></p>
        <div class="racepack-preview-table-wrap">
          <table class="racepack-preview-table">
            <thead><tr><th scope="col">No.</th><th scope="col">Perlengkapan</th><th scope="col">Keterangan</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm btn-save-racepack-benefits">Simpan Racepack</button>
    </article>
  `).join('');

  container.querySelectorAll('.racepack-config').forEach(section => {
    const event = events.find(item => item.id === section.dataset.eventId);
    const updatePreview = () => {
      const selected = Array.from(section.querySelectorAll('.racepack-benefit-option:checked'), input => input.value);
      const saved = event.racepackBenefitIds || [];
      const dirty = selected.length !== saved.length || selected.some(id => !saved.includes(id));
      const benefits = (event.benefits || []).filter(benefit => selected.includes(benefit.id));
      section.querySelector('.racepack-preview-label').textContent = dirty
        ? 'Pratinjau pilihan belum disimpan. Check-in masih menggunakan pilihan terakhir yang disimpan.'
        : 'Menampilkan pilihan yang tersimpan untuk kategori ini.';
      section.querySelector('.racepack-config-status').textContent = dirty
        ? 'Belum disimpan' : benefits.length ? `${benefits.length} perlengkapan` : 'Check-in diblokir';
      section.querySelector('tbody').innerHTML = benefits.length
        ? benefits.map((benefit, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(benefit.name)}</td><td>${escapeHtml(benefit.description || '-')}</td></tr>`).join('')
        : '<tr><td colspan="3">Belum ada perlengkapan yang dipilih. Check-in diblokir jika daftar tersimpan kosong.</td></tr>';
    };
    section.addEventListener('change', updatePreview);
    section.querySelector('.btn-save-racepack-benefits').addEventListener('click', async eventClick => {
      const button = eventClick.currentTarget;
      const benefitIds = Array.from(section.querySelectorAll('.racepack-benefit-option:checked'), input => input.value);
      button.disabled = true;
      try {
        const res = await fetchAdmin(`/admin/events/${encodeURIComponent(event.id)}/racepack-benefits`, {
          method: 'PUT',
          body: JSON.stringify({ benefitIds }),
        });
        if (!res || res.status !== 'success') throw new Error(res?.message || 'Gagal menyimpan daftar racepack.');
        event.racepackBenefitIds = benefitIds;
        updatePreview();
        showAdminToast('success', 'Racepack Disimpan', benefitIds.length ? res.message : 'Daftar kosong; check-in kategori ini diblokir.');
      } catch (error) {
        showAdminToast('error', 'Gagal Menyimpan Racepack', error.message);
      } finally {
        button.disabled = false;
      }
    });
    updatePreview();
  });
}

function renderEvents(events) {
  const container = document.getElementById('adminEventsContainer');
  if (!container) return;

  renderRacepackConfigs(events);
  if (events.length === 0) {
    container.innerHTML = `<div class="event-catalog-empty"><i class="fa-solid fa-ticket" aria-hidden="true"></i><strong>Belum ada kategori tiket</strong><span>Tambahkan event baru untuk mulai mengelola katalog.</span></div>`;
    applyRbacUi(adminState.profile);
    return;
  }

  container.innerHTML = '';

  events.forEach(ev => {
    const registrationClosed = typeof ev.registrationClosed === 'boolean'
      ? ev.registrationClosed
      : Boolean(ev.isClosed);
    const registrationClosedByTimer = Boolean(ev.registrationClosedByTimer);
    const registrationPhase = ev.registrationPhase || (ev.isClosed ? 'CLOSED' : 'UPCOMING');
    const statusLabel = registrationPhase === 'RACE_DAY'
      ? 'Acara Telah Dimulai'
      : registrationPhase === 'COMPLETED'
        ? 'SOLD'
        : registrationClosed
          ? 'Ditutup'
          : 'Dibuka';
    const card = document.createElement('details');
    card.className = `admin-event-card event-catalog-card ${registrationClosed ? 'closed-event' : ''}`;

    const eventDateStr = ev.eventDate ? `${new Date(ev.eventDate).toLocaleString('id-ID', {
      dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta'
    })} WIB` : 'Belum diatur';
    const eventImage = ev.ticketImage || ev.medalImage;
    const eventId = escapeHtml(ev.id);

    card.innerHTML = `
      <summary class="event-catalog-summary" aria-label="Kelola kategori ${escapeHtml(ev.ticketName)}">
      <div class="event-catalog-visual">
        <div class="event-catalog-placeholder"><i class="fa-solid fa-person-running" aria-hidden="true"></i></div>
        ${eventImage ? `<img src="${escapeHtml(eventImage)}" alt="" loading="lazy" onerror="this.hidden=true">` : ''}
        <span class="event-catalog-category">${escapeHtml(ev.category)}</span>
        <span class="event-status-tag ${registrationClosed ? 'closed' : 'open'}">
          <i class="${registrationClosed ? 'fa-solid fa-lock' : 'fa-solid fa-lock-open'}" aria-hidden="true"></i>
          ${statusLabel}
        </span>
      </div>
      <div class="event-catalog-summary-content">
        <div class="event-catalog-summary-meta">
          <strong>${escapeHtml(new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(ev.price)))}</strong>
          <span>${escapeHtml(ev.stock)} tersedia</span>
        </div>
        <span class="event-catalog-open-label">Kelola tiket <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>
      </div>
      </summary>
      <div class="event-catalog-title-row">
        <h4 class="admin-event-title" title="${escapeHtml(ev.ticketName)}">${escapeHtml(ev.ticketName)}</h4>
        <label class="event-visibility-toggle" data-permission="events:update" title="${ev.isVisible === false ? 'Tampilkan di Halaman Utama' : 'Sembunyikan dari Halaman Utama'}">
          <input type="checkbox" class="btn-toggle-homepage-visibility" data-id="${eventId}" ${ev.isVisible !== false ? 'checked' : ''} aria-label="${ev.isVisible === false ? 'Tampilkan' : 'Sembunyikan'} ${escapeHtml(ev.ticketName)} ${ev.isVisible === false ? 'di' : 'dari'} halaman utama">
          <span class="event-visibility-switch" aria-hidden="true"></span>
        </label>
      </div>
      <div class="event-catalog-content">
        <div class="event-catalog-date"><i class="fa-regular fa-calendar" aria-hidden="true"></i><span>${escapeHtml(eventDateStr)}</span></div>
        ${ev.followGlobalTimer ? '<span class="admin-event-timer-badge"><i class="fa-solid fa-link" aria-hidden="true"></i> Ikuti timer global</span>' : ''}
      <div class="admin-event-form">
        <div class="event-catalog-fields">
          <div class="form-group">
            <label class="form-label" for="eventStock-${eventId}">Sisa kuota</label>
            <input type="number" class="form-input" id="eventStock-${eventId}" value="${escapeHtml(ev.stock)}" min="0">
          </div>
          <div class="form-group">
            <label class="form-label" for="eventPrice-${eventId}">Harga tiket (Rp)</label>
            <input type="number" class="form-input" id="eventPrice-${eventId}" value="${escapeHtml(ev.price)}" min="0" step="5000">
          </div>
        </div>

        <div class="admin-event-actions">
          <div class="admin-event-actions-primary">
            <button class="btn btn-primary btn-sm btn-quick-save-event" data-id="${eventId}" data-permission="events:update">
              <i class="fa-solid fa-check"></i> Simpan
            </button>
            <button class="btn btn-secondary btn-sm btn-edit-event" data-id="${eventId}" data-permission="events:update">
              <i class="fa-solid fa-pen-to-square"></i> Edit
            </button>
            <button class="btn btn-outline btn-sm btn-manage-benefits" data-id="${eventId}" data-name="${escapeHtml(ev.ticketName)}" data-permission="benefits:manage" title="Kelola Fasilitas / Benefit Tiket">
              <i class="fa-solid fa-gift"></i> Benefit (${ev.benefits ? ev.benefits.length : (ev._count?.benefits || 0)})
            </button>
            <button class="btn btn-outline btn-sm btn-manage-jerseys" data-id="${eventId}" data-name="${escapeHtml(ev.ticketName)}" data-permission="jerseys:manage" title="Kelola tipe dan ukuran jersey">
              <i class="fa-solid fa-shirt"></i> Jersey (${ev.jerseys?.length || 0})
            </button>
            <button class="btn btn-outline btn-sm btn-delete-event" data-id="${eventId}" data-name="${escapeHtml(ev.ticketName)}" data-permission="events:delete" aria-label="Hapus ${escapeHtml(ev.ticketName)}" title="Hapus kategori">
              <i class="fa-solid fa-trash-can"></i> Hapus Kategori
            </button>
          </div>

          <button class="btn ${ev.isClosed ? 'btn-secondary' : 'btn-outline'} btn-sm btn-toggle-close-event" data-id="${eventId}" data-closed="${ev.isClosed}" data-timer-closed="${registrationClosedByTimer}" data-permission="events:update" ${registrationClosedByTimer ? 'disabled title="Kategori ditutup oleh timer. Perbarui tanggal atau aktifkan Ikuti Timer Global untuk menyinkronkannya."' : ''}>
            <i class="${registrationClosedByTimer ? 'fa-solid fa-stopwatch' : ev.isClosed ? 'fa-solid fa-lock-open' : 'fa-solid fa-lock'}"></i>
            ${registrationClosedByTimer ? 'Ditutup oleh Timer' : ev.isClosed ? 'Buka Kategori' : 'Tutup Kategori'}
          </button>
        </div>
      </div>
      </div>
    `;

    container.appendChild(card);
  });

  // Attach Listeners
  document.querySelectorAll('.btn-quick-save-event').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const stockInput = document.getElementById(`eventStock-${id}`);
      const priceInput = document.getElementById(`eventPrice-${id}`);
      const stock = Number(stockInput.value);
      const price = Number(priceInput.value);
      if (!Number.isInteger(stock) || stock < 0) {
        stockInput.focus();
        showAdminToast('warning', 'Kuota Tidak Valid', 'Kuota harus berupa bilangan bulat minimal 0.');
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        priceInput.focus();
        showAdminToast('warning', 'Harga Tidak Valid', 'Harga harus berupa angka minimal 0.');
        return;
      }
      await updateEventApi(id, { stock, price }, 'Kuota dan harga kategori berhasil diperbarui!');
    });
  });

  document.querySelectorAll('.btn-toggle-close-event').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const isClosed = btn.getAttribute('data-closed') === 'true';
      const newState = !isClosed;

      const confirmed = await showConfirmDialog({
        title: newState ? 'Tutup Kategori Event?' : 'Buka Kategori Event?',
        message: `Apakah Anda yakin ingin ${newState ? 'MENUTUP' : 'MEMBUKA'} pendaftaran untuk kategori event ini?`,
        confirmText: newState ? 'Ya, Tutup Kategori' : 'Ya, Buka Kategori',
        type: newState ? 'danger' : 'warning'
      });

      if (confirmed) {
        await updateEventApi(id, { isClosed: newState }, newState ? 'Kategori ditutup!' : 'Kategori dibuka!');
      }
    });
  });

  document.querySelectorAll('.btn-toggle-homepage-visibility').forEach(toggle => {
    toggle.addEventListener('change', async () => {
      const id = toggle.getAttribute('data-id');
      const isVisible = toggle.checked;
      const wasOpen = toggle.closest('.event-catalog-card')?.open;
      const updated = await updateEventApi(
        id,
        { isVisible },
        isVisible ? 'Kategori ditampilkan di halaman utama!' : 'Kategori disembunyikan dari halaman utama!'
      );
      if (!updated) {
        toggle.checked = !isVisible;
        return;
      }
      const refreshedCard = Array.from(document.querySelectorAll('.btn-toggle-homepage-visibility'))
        .find(input => input.getAttribute('data-id') === id)
        ?.closest('.event-catalog-card');
      if (wasOpen && refreshedCard) refreshedCard.open = true;
    });
  });

  document.querySelectorAll('.btn-manage-benefits').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const name = btn.getAttribute('data-name');
      openEventBenefitsModal(id, name);
    });
  });

  document.querySelectorAll('.btn-manage-jerseys').forEach(btn => {
    btn.addEventListener('click', () => {
      openEventJerseysModal(btn.dataset.id, btn.dataset.name || 'Kategori');
    });
  });

  document.querySelectorAll('.btn-edit-event').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const ev = adminState.events.find(e => e.id === id);
      if (ev) openEditEventModal(ev);
    });
  });

  document.querySelectorAll('.btn-delete-event').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const name = btn.getAttribute('data-name');

      const confirmed = await showConfirmDialog({
        title: 'Hapus Kategori Event?',
        message: `PERINGATAN: Apakah Anda yakin ingin menghapus kategori "${name}"? Seluruh data yang terkait akan dihapus permanen.`,
        confirmText: 'Ya, Hapus Permanen',
        type: 'danger'
      });

      if (confirmed) {
        await deleteEventApi(id);
      }
    });
  });

  applyRbacUi(adminState.profile);
}

function openCreateEventModal() {
  document.getElementById('eventFormId').value = '';
  document.getElementById('modalEventTitle').innerHTML = '<i class="fa-solid fa-calendar-plus" style="color: var(--color-primary);"></i> Tambah Event Baru';
  document.getElementById('eventFormTicketName').value = '';
  document.getElementById('eventFormCategory').value = '10K';
  document.getElementById('eventFormStock').value = 500;
  document.getElementById('eventFormPrice').value = 250000;
  document.getElementById('eventFormDate').value = '';
  document.getElementById('eventFormFollowGlobalTimer').checked = false;
  document.getElementById('eventFormTicketImage').value = '';
  document.getElementById('eventFormMedalImage').value = '';
  document.getElementById('eventFormIsClosed').checked = false;
  const tenantSelect = document.getElementById('eventFormTenantId');
  if (tenantSelect && adminState.tenants?.length && !tenantSelect.value) tenantSelect.value = adminState.tenants[0].id;
  setupEventFormDecorations();

  document.getElementById('modalEventBackdrop')?.classList.add('open');
  ensureGlobalTimerSettings();
}

function openEditEventModal(ev) {
  document.getElementById('eventFormId').value = ev.id;
  document.getElementById('modalEventTitle').innerHTML = `<i class="fa-solid fa-pen-to-square" style="color: var(--color-primary);"></i> Edit Event: ${escapeHtml(ev.ticketName)}`;
  document.getElementById('eventFormTicketName').value = ev.ticketName;
  document.getElementById('eventFormCategory').value = ev.category;
  document.getElementById('eventFormStock').value = ev.stock;
  document.getElementById('eventFormPrice').value = ev.price;
  document.getElementById('eventFormTicketImage').value = ev.ticketImage || '';
  document.getElementById('eventFormMedalImage').value = ev.medalImage || '';
  const tenantSelect = document.getElementById('eventFormTenantId');
  if (tenantSelect && ev.tenantId) tenantSelect.value = ev.tenantId;
  document.getElementById('eventFormFollowGlobalTimer').checked = Boolean(ev.followGlobalTimer);

  if (ev.eventDate) {
    const d = new Date(ev.eventDate);
    const pad = (n) => String(n).padStart(2, '0');
    document.getElementById('eventFormDate').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } else {
    document.getElementById('eventFormDate').value = '';
  }

  document.getElementById('eventFormIsClosed').checked = Boolean(ev.isClosed);
  setupEventFormDecorations();
  document.getElementById('modalEventBackdrop')?.classList.add('open');
  ensureGlobalTimerSettings();
}

function setupEventFormDecorations() {
  const followTimerInput = document.getElementById('eventFormFollowGlobalTimer');
  const eventDateInput = document.getElementById('eventFormDate');
  const timerHint = document.getElementById('eventFollowTimerHint');
  const updateTimerHint = () => {
    const date = adminState.globalSettings?.eventCountdownDate;
    eventDateInput.disabled = followTimerInput.checked;
    if (followTimerInput.checked && date) {
      timerHint.textContent = `Kategori ini otomatis memakai ${new Date(date).toLocaleString('id-ID', {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: 'Asia/Jakarta'
      })} WIB dari timer global.`;
    } else if (followTimerInput.checked) {
      timerHint.textContent = 'Atur tanggal countdown di halaman Countdown terlebih dahulu.';
    } else {
      timerHint.textContent = 'Gunakan tanggal pelaksanaan khusus untuk kategori ini.';
    }
  };
  followTimerInput.onchange = updateTimerHint;
  updateTimerHint();

  const bindImagePreview = (inputId, previewId) => {
    const input = document.getElementById(inputId);
    const preview = document.getElementById(previewId);
    const image = preview.querySelector('img');
    const updatePreview = () => {
      const isValidImageUrl = input.checkValidity() && (/^https?:\/\//i.test(input.value.trim()) || /^\/uploads\/[\w.-]+\.(png|jpg)$/i.test(input.value.trim()));
      preview.hidden = !isValidImageUrl;
      if (isValidImageUrl) image.src = input.value;
      else image.removeAttribute('src');
    };
    input.oninput = updatePreview;
    updatePreview();
  };
  bindImagePreview('eventFormTicketImage', 'eventTicketImagePreview');
  bindImagePreview('eventFormMedalImage', 'eventMedalImagePreview');

  bindImageFileUpload('eventFormTicketFile', 'eventFormTicketImage');
  bindImageFileUpload('eventFormMedalFile', 'eventFormMedalImage');

  bindClearEventImage('btnClearEventTicketImage', 'eventFormTicketImage');
  bindClearEventImage('btnClearEventMedalImage', 'eventFormMedalImage');
}

function bindClearEventImage(buttonId, inputId) {
  const button = document.getElementById(buttonId);
  if (!button || button.dataset.bound === 'true') return;
  button.dataset.bound = 'true';
  button.addEventListener('click', () => {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.value = '';
    input.dispatchEvent(new Event('input'));
  });
}

function bindImageFileUpload(fileId, urlInputId) {
  const fileInput = document.getElementById(fileId);
  if (!fileInput || fileInput.dataset.bound === 'true') return;
  fileInput.dataset.bound = 'true';
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      showAdminToast('error', 'Format Gambar Tidak Valid', 'Gunakan file PNG atau JPG/JPEG.');
      fileInput.value = '';
      return;
    }
    if (file.size > 14 * 1024 * 1024) {
      showAdminToast('error', 'Gambar Terlalu Besar', 'Ukuran maksimal gambar adalah 14 MB.');
      fileInput.value = '';
      return;
    }

    const formData = new FormData();
    formData.append('image', file);
    try {
      const response = await apiFetch('/admin/images/upload', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      const result = await response.json();
      if (!response.ok || result.status !== 'success') throw new Error(result.message || 'Upload gambar gagal.');
      document.getElementById(urlInputId).value = result.data.url;
      document.getElementById(urlInputId).dispatchEvent(new Event('input'));
      showAdminToast('success', 'Gambar Tersimpan', 'Gambar berhasil disimpan di server backend.');
    } catch (error) {
      showAdminToast('error', 'Upload Gambar Gagal', error.message);
    } finally {
      fileInput.value = '';
    }
  };
}

async function ensureLocalImageUrl(value) {
  const url = value?.trim() || '';
  if (!/^https?:\/\//i.test(url)) return url || null;
  const response = await apiFetch('/admin/images/from-url', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const result = await response.json();
  if (!response.ok || result.status !== 'success') throw new Error(result.message || 'URL gambar gagal disimpan.');
  return result.data.url;
}

async function handleEventFormSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('eventFormId').value;
  const ticketName = document.getElementById('eventFormTicketName').value.trim();
  const category = document.getElementById('eventFormCategory').value.trim();
  const stock = parseInt(document.getElementById('eventFormStock').value, 10);
  const price = parseFloat(document.getElementById('eventFormPrice').value);
  const dateVal = document.getElementById('eventFormDate').value;
  let ticketImage = document.getElementById('eventFormTicketImage').value.trim() || null;
  let medalImage = document.getElementById('eventFormMedalImage').value.trim() || null;
  const tenantId = document.getElementById('eventFormTenantId')?.value || null;
  const isClosed = document.getElementById('eventFormIsClosed').checked;
  const followGlobalTimer = document.getElementById('eventFormFollowGlobalTimer').checked;

  const payload = {
    tenantId,
    ticketName,
    category,
    stock,
    price,
    ticketImage,
    medalImage,
    eventDate: followGlobalTimer ? null : (dateVal ? new Date(dateVal).toISOString() : null),
    followGlobalTimer,
    isClosed
  };

  try {
    ticketImage = await ensureLocalImageUrl(ticketImage);
    medalImage = await ensureLocalImageUrl(medalImage);
    payload.ticketImage = ticketImage;
    payload.medalImage = medalImage;

    let res;
    if (id) {
      res = await fetchAdmin(`/admin/events/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
    } else {
      res = await fetchAdmin('/admin/events', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    }

    if (res.status === 'success') {
      showAdminToast('success', 'Berhasil', id ? 'Event berhasil diperbarui!' : 'Event baru berhasil ditambahkan!');
      document.getElementById('modalEventBackdrop')?.classList.remove('open');
      loadEvents();
    } else {
      showAdminToast('error', 'Gagal', res.message || 'Validasi gagal');
    }
  } catch (err) {
    showAdminToast('error', 'Kesalahan Server', err.message);
  }
}

async function updateEventApi(id, payload, successMsg) {
  try {
    const res = await fetchAdmin(`/admin/events/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });

    if (res.status === 'success') {
      showAdminToast('success', 'Berhasil', successMsg);
      await loadEvents();
      return true;
    } else {
      showAdminToast('error', 'Gagal', res.message);
      return false;
    }
  } catch (err) {
    showAdminToast('error', 'Kesalahan Server', err.message);
    return false;
  }
}

async function deleteEventApi(id) {
  try {
    const res = await fetchAdmin(`/admin/events/${id}`, {
      method: 'DELETE'
    });

    if (res.status === 'success') {
      showAdminToast('success', 'Terhapus', 'Kategori event berhasil dihapus!');
      loadEvents();
    } else {
      showAdminToast('error', 'Gagal Menghapus', res.message);
    }
  } catch (err) {
    showAdminToast('error', 'Kesalahan Server', err.message);
  }
}

// --- EVENT JERSEY CRUD ---
let currentJerseyEventId = null;
let currentEditingJerseyId = null;
let currentEventJerseys = [];

async function openEventJerseysModal(eventId, eventName) {
  currentJerseyEventId = eventId;
  document.getElementById('jerseyModalSubtitle').textContent = `Kategori: ${eventName}. Tambahkan satu atau beberapa tipe jersey beserta ukuran dan gambar masing-masing.`;
  resetJerseyForm();
  document.getElementById('modalEventJerseysBackdrop')?.classList.add('open');
  await loadEventJerseys(eventId);
}

async function loadEventJerseys(eventId) {
  const list = document.getElementById('eventJerseysList');
  if (list) list.innerHTML = '<p class="form-hint">Memuat data jersey...</p>';
  try {
    const response = await fetchAdmin('/admin/jerseys');
    if (response.status !== 'success' || !Array.isArray(response.data)) {
      throw new Error(response.message || 'Gagal memuat data jersey.');
    }
    currentEventJerseys = response.data.filter(jersey => jersey.eventId === eventId);
    renderEventJerseys(currentEventJerseys);
  } catch (error) {
    console.error('Failed to load jerseys:', error);
    if (list) list.innerHTML = `<p class="jersey-admin-error">${escapeHtml(error.message)}</p>`;
    showAdminToast('error', 'Gagal Memuat Jersey', error.message);
  }
}

function renderEventJerseys(jerseys) {
  const list = document.getElementById('eventJerseysList');
  if (!list) return;
  if (!jerseys.length) {
    list.innerHTML = '<div class="jersey-admin-empty">Belum ada tipe jersey untuk kategori ini.</div>';
    return;
  }

  list.innerHTML = jerseys.map((jersey, index) => {
    const sizes = Array.isArray(jersey.sizes) ? jersey.sizes : [];
    return `
      <article class="jersey-admin-card">
        <div class="jersey-admin-card-image ${jersey.image ? '' : 'is-empty'}">
          ${jersey.image
            ? `<img src="${escapeHtml(jersey.image)}" alt="${escapeHtml(jersey.name)}" loading="lazy" onerror="this.hidden=true;this.parentElement.classList.add('is-empty')">`
            : ''}
          <i class="fa-solid fa-shirt" aria-hidden="true"></i>
        </div>
        <div class="jersey-admin-card-content">
          <strong>${escapeHtml(jersey.name)}</strong>
          <span>${escapeHtml(jersey.type)}</span>
          <small>Ukuran: ${escapeHtml(sizes.join(', '))}</small>
        </div>
        <div class="jersey-admin-card-actions">
          <button type="button" class="btn btn-secondary btn-sm btn-edit-jersey" data-index="${index}" aria-label="Edit jersey ${escapeHtml(jersey.name)}"><i class="fa-solid fa-pen"></i></button>
          <button type="button" class="btn btn-outline btn-sm btn-delete-jersey" data-id="${jersey.id}" data-name="${escapeHtml(jersey.name)}" aria-label="Hapus jersey ${escapeHtml(jersey.name)}"><i class="fa-solid fa-trash-can"></i></button>
        </div>
      </article>
    `;
  }).join('');

  list.querySelectorAll('.btn-edit-jersey').forEach(button => {
    button.addEventListener('click', () => {
      const jersey = currentEventJerseys[Number(button.dataset.index)];
      if (jersey) editJerseyForm(jersey);
    });
  });
  list.querySelectorAll('.btn-delete-jersey').forEach(button => {
    button.addEventListener('click', async () => {
      const confirmed = await showConfirmDialog({
        title: 'Hapus tipe jersey?',
        message: `Hapus "${button.dataset.name}"? Jersey yang sudah dipilih peserta akan dilindungi dan tidak dapat dihapus.`,
        confirmText: 'Ya, Hapus',
        type: 'danger'
      });
      if (confirmed) await deleteJersey(button.dataset.id);
    });
  });
}

function updateJerseyImagePreview() {
  const input = document.getElementById('jerseyFormImage');
  const preview = document.getElementById('jerseyImagePreview');
  const image = preview?.querySelector('img');
  const error = document.getElementById('jerseyImagePreviewError');
  const url = input?.value.trim() || '';
  const isValid = Boolean(url && input?.checkValidity() && /^https?:\/\//i.test(url));
  if (preview) preview.hidden = !isValid;
  if (error) {
    error.textContent = url && !isValid ? 'Gunakan URL gambar HTTP atau HTTPS yang valid.' : '';
    error.hidden = !error.textContent;
  }
  if (image) {
    image.onerror = () => {
      preview.hidden = true;
      error.textContent = 'Gambar tidak dapat dimuat. Pastikan tautan dapat diakses publik dan mengarah langsung ke gambar.';
      error.hidden = false;
    };
    if (isValid) image.src = url;
    else { image.onerror = null; image.removeAttribute('src'); }
  }
}

async function loadJerseyGalleryChoices() {
  const button = document.getElementById('btnLoadJerseyGallery');
  const select = document.getElementById('jerseyGalleryChoice');
  const useButton = document.getElementById('btnUseJerseyGallery');
  const status = document.getElementById('jerseyGalleryPickerStatus');
  button.disabled = true;
  status.textContent = 'Memuat galeri global...';
  select.hidden = true;
  useButton.hidden = true;
  try {
    const response = await apiFetch('/settings/website');
    if (!response.ok) throw new Error(`Server mengembalikan HTTP ${response.status}.`);
    const result = await response.json();
    if (result.status !== 'success' || !result.data) throw new Error(result.message || 'Pengaturan website tidak tersedia.');
    const images = parseJerseyGallery(result.data.jersey_gallery_images, { strict: true });
    select.replaceChildren();
    images.forEach((url, index) => {
      const option = document.createElement('option');
      option.value = url;
      option.textContent = `Gambar ${index + 1}`;
      select.append(option);
    });
    select.hidden = images.length === 0;
    useButton.hidden = images.length === 0;
    status.textContent = images.length
      ? 'Pilih gambar, lalu klik Gunakan gambar ini. Simpan perubahan jersey untuk menerapkannya.'
      : 'Galeri kosong. Tambahkan gambar pada CMS atau masukkan URL secara langsung.';
  } catch (error) {
    status.textContent = `Galeri gagal dimuat: ${error.message}`;
    showAdminToast('error', 'Gagal Memuat Galeri Jersey', error.message);
  } finally {
    button.disabled = false;
  }
}

function useJerseyGalleryChoice() {
  const input = document.getElementById('jerseyFormImage');
  input.value = document.getElementById('jerseyGalleryChoice').value;
  updateJerseyImagePreview();
}

function resetJerseyForm() {
  currentEditingJerseyId = null;
  const form = document.getElementById('formEventJersey');
  form?.reset();
  document.getElementById('jerseyFormId').value = '';
  document.getElementById('btnSaveJersey').innerHTML = '<i class="fa-solid fa-plus"></i> Tambah Jersey';
  document.getElementById('btnCancelJerseyEdit').hidden = true;
  document.getElementById('jerseyGalleryChoice').hidden = true;
  document.getElementById('btnUseJerseyGallery').hidden = true;
  document.getElementById('jerseyGalleryPickerStatus').textContent = '';
  updateJerseyImagePreview();
}

function editJerseyForm(jersey) {
  currentEditingJerseyId = jersey.id;
  document.getElementById('jerseyFormId').value = jersey.id;
  document.getElementById('jerseyFormName').value = jersey.name;
  document.getElementById('jerseyFormType').value = jersey.type;
  document.getElementById('jerseyFormSizes').value = (Array.isArray(jersey.sizes) ? jersey.sizes : []).join(', ');
  document.getElementById('jerseyFormImage').value = jersey.image || '';
  document.getElementById('btnSaveJersey').innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Simpan Perubahan';
  document.getElementById('btnCancelJerseyEdit').hidden = false;
  updateJerseyImagePreview();
}

async function handleJerseyFormSubmit(event) {
  event.preventDefault();
  const name = document.getElementById('jerseyFormName').value.trim();
  const type = document.getElementById('jerseyFormType').value.trim();
  const sizes = [...new Set(document.getElementById('jerseyFormSizes').value.split(',').map(size => size.trim()).filter(Boolean))];
  const image = document.getElementById('jerseyFormImage').value.trim() || null;
  if (image && (!document.getElementById('jerseyFormImage').checkValidity() || !/^https?:\/\//i.test(image))) {
    showAdminToast('warning', 'Link Gambar Tidak Valid', 'Gunakan URL gambar HTTP atau HTTPS.');
    document.getElementById('jerseyFormImage').focus();
    return;
  }
  if (!currentJerseyEventId || !name || !type || !sizes.length) {
    showAdminToast('warning', 'Data Belum Lengkap', 'Nama, tipe, dan minimal satu ukuran jersey wajib diisi.');
    return;
  }
  const button = document.getElementById('btnSaveJersey');
  const originalHtml = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan...';
  try {
    const payload = { eventId: currentJerseyEventId, name, type, sizes, image };
    const response = currentEditingJerseyId
      ? await fetchAdmin(`/admin/jerseys/${currentEditingJerseyId}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await fetchAdmin('/admin/jerseys', { method: 'POST', body: JSON.stringify(payload) });
    if (response.status !== 'success') throw new Error(response.message || 'Gagal menyimpan jersey.');
    showAdminToast('success', 'Jersey Tersimpan', response.message);
    resetJerseyForm();
    await Promise.all([loadEventJerseys(currentJerseyEventId), loadEvents()]);
  } catch (error) {
    showAdminToast('error', 'Gagal Menyimpan Jersey', error.message);
  } finally {
    button.disabled = false;
    button.innerHTML = originalHtml;
  }

}

async function deleteJersey(jerseyId) {
  try {
    const response = await fetchAdmin(`/admin/jerseys/${jerseyId}`, { method: 'DELETE' });
    if (response.status !== 'success') throw new Error(response.message || 'Gagal menghapus jersey.');
    showAdminToast('success', 'Jersey Dihapus', response.message);
    await Promise.all([loadEventJerseys(currentJerseyEventId), loadEvents()]);
  } catch (error) {
    showAdminToast('error', 'Jersey Tidak Dapat Dihapus', error.message);
  }
}

// --- EVENT BENEFITS CRUD ---
let currentBenefitEventId = null;
let currentEditingBenefitId = null;

async function openEventBenefitsModal(eventId, eventName) {
  currentBenefitEventId = eventId;
  currentEditingBenefitId = null;

  const eventInput = document.getElementById('benefitFormEventId');
  if (eventInput) eventInput.value = eventId;

  const idInput = document.getElementById('benefitFormId');
  if (idInput) idInput.value = '';

  const subTitle = document.getElementById('benefitModalSubtitle');
  if (subTitle) subTitle.textContent = `Kategori: ${eventName}`;

  resetBenefitForm();
  document.getElementById('modalEventBenefitsBackdrop')?.classList.add('open');
  await loadEventBenefits(eventId);
}

async function loadEventBenefits(eventId) {
  const tbody = document.getElementById('eventBenefitsTableBody');
  const countEl = document.getElementById('benefitListCount');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; padding: 20px; color: #94A3B8;"><i class="fa-solid fa-circle-notch fa-spin"></i> Memuat benefit...</td></tr>`;
  }

  try {
    const res = await fetchAdmin(`/admin/events/${eventId}/benefits`);
    if (res.status === 'success') {
      const benefits = res.data || [];
      if (countEl) countEl.textContent = benefits.length;
      renderEventBenefitsTable(benefits);
    } else {
      showAdminToast('error', 'Gagal Memuat Benefit', res.message);
    }
  } catch (err) {
    console.error('Failed to load event benefits:', err);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; padding: 20px; color: #EF4444;">Gagal memuat data: ${escapeHtml(err.message)}</td></tr>`;
    }
  }
}

function renderEventBenefitsTable(benefits) {
  const tbody = document.getElementById('eventBenefitsTableBody');
  if (!tbody) return;

  if (benefits.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; padding: 24px; color: #94A3B8;">Belum ada benefit untuk kategori ini. Tambahkan melalui form di atas.</td></tr>`;
    return;
  }

  tbody.innerHTML = benefits.map(b => `
    <tr>
      <td>
        <div style="font-weight: 700; color: #0F172A; display: flex; align-items: center; gap: 8px;">
          ${b.image ? `<img src="${escapeHtml(b.image)}" alt="" style="width: 24px; height: 24px; object-fit: contain; border-radius: 4px;">` : `<i class="fa-solid fa-medal" style="color: #F97316;"></i>`}
          <span>${escapeHtml(b.name)}</span>
        </div>
      </td>
      <td style="font-size: 0.85rem; color: #475569;">
        ${escapeHtml(b.description)}
      </td>
      <td style="text-align: center; white-space: nowrap;">
        <div style="display: flex; gap: 6px; justify-content: center;">
          <button type="button" class="btn btn-secondary btn-sm btn-edit-benefit" data-id="${b.id}" data-name="${escapeHtml(b.name)}" data-desc="${escapeHtml(b.description)}" data-image="${escapeHtml(b.image || '')}" style="padding: 4px 8px; font-size: 0.75rem;">
            <i class="fa-solid fa-pen"></i>
          </button>
          <button type="button" class="btn btn-outline btn-sm btn-delete-benefit" data-id="${b.id}" data-name="${escapeHtml(b.name)}" style="padding: 4px 8px; font-size: 0.75rem; color: #EF4444; border-color: #FECACA;">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </td>
    </tr>
  `).join('');

  tbody.querySelectorAll('.btn-edit-benefit').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const name = btn.getAttribute('data-name');
      const desc = btn.getAttribute('data-desc');
      const image = btn.getAttribute('data-image');

      currentEditingBenefitId = id;
      const idInput = document.getElementById('benefitFormId');
      if (idInput) idInput.value = id;
      const nameInput = document.getElementById('benefitFormName');
      if (nameInput) nameInput.value = name;
      const descInput = document.getElementById('benefitFormDesc');
      if (descInput) descInput.value = desc;
      const imgInput = document.getElementById('benefitFormImage');
      if (imgInput) imgInput.value = image || '';

      const titleEl = document.getElementById('benefitFormTitle');
      if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-pen" style="color: var(--color-primary);"></i> Edit Benefit: ${escapeHtml(name)}`;
      const cancelBtn = document.getElementById('btnCancelBenefitEdit');
      if (cancelBtn) cancelBtn.style.display = 'inline-block';
      const saveBtn = document.getElementById('btnSaveBenefitSubmit');
      if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Perbarui Benefit';
    });
  });

  tbody.querySelectorAll('.btn-delete-benefit').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const name = btn.getAttribute('data-name');

      const confirmed = await showConfirmDialog({
        title: 'Hapus Fasilitas / Benefit?',
        message: `Apakah Anda yakin ingin menghapus "${name}" dari fasilitas event ini?`,
        confirmText: 'Ya, Hapus',
        type: 'danger'
      });

      if (confirmed) {
        await deleteBenefitApi(id);
      }
    });
  });
}

function resetBenefitForm() {
  currentEditingBenefitId = null;
  const idInput = document.getElementById('benefitFormId');
  if (idInput) idInput.value = '';
  const nameInput = document.getElementById('benefitFormName');
  if (nameInput) nameInput.value = '';
  const descInput = document.getElementById('benefitFormDesc');
  if (descInput) descInput.value = '';
  const imgInput = document.getElementById('benefitFormImage');
  if (imgInput) imgInput.value = '';

  const titleEl = document.getElementById('benefitFormTitle');
  if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-plus-circle" style="color: var(--color-primary);"></i> Tambah Fasilitas / Benefit Baru`;
  const cancelBtn = document.getElementById('btnCancelBenefitEdit');
  if (cancelBtn) cancelBtn.style.display = 'none';
  const saveBtn = document.getElementById('btnSaveBenefitSubmit');
  if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-check"></i> Simpan Benefit';
}

async function handleBenefitFormSubmit(e) {
  e.preventDefault();
  const eventId = currentBenefitEventId || document.getElementById('benefitFormEventId')?.value;
  const benefitId = currentEditingBenefitId || document.getElementById('benefitFormId')?.value;
  const name = document.getElementById('benefitFormName')?.value.trim();
  const description = document.getElementById('benefitFormDesc')?.value.trim();
  const image = document.getElementById('benefitFormImage')?.value.trim() || null;

  if (!eventId) {
    showAdminToast('warning', 'Peringatan', 'Event ID tidak terdeteksi.');
    return;
  }

  if (!name || !description) {
    showAdminToast('warning', 'Validasi Gagal', 'Nama dan deskripsi benefit wajib diisi.');
    return;
  }

  const payload = { name, description, image };
  const btn = document.getElementById('btnSaveBenefitSubmit');
  const originalHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...';
  }

  try {
    let res;
    if (benefitId) {
      res = await fetchAdmin(`/admin/benefits/${benefitId}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
    } else {
      res = await fetchAdmin(`/admin/events/${eventId}/benefits`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    }

    if (res.status === 'success') {
      showAdminToast('success', 'Berhasil', benefitId ? 'Benefit berhasil diperbarui!' : 'Benefit baru berhasil ditambahkan!');
      resetBenefitForm();
      await loadEventBenefits(eventId);
      await loadEvents();
    } else {
      showAdminToast('error', 'Gagal Menyimpan Benefit', res.message || 'Terjadi kesalahan');
    }
  } catch (err) {
    showAdminToast('error', 'Kesalahan', err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }
}

async function deleteBenefitApi(benefitId) {
  try {
    const res = await fetchAdmin(`/admin/benefits/${benefitId}`, {
      method: 'DELETE'
    });

    if (res.status === 'success') {
      showAdminToast('success', 'Dihapus', 'Benefit berhasil dihapus dari database.');
      if (currentBenefitEventId) {
        await loadEventBenefits(currentBenefitEventId);
      }
      await loadEvents();
    } else {
      showAdminToast('error', 'Gagal Menghapus', res.message);
    }
  } catch (err) {
    showAdminToast('error', 'Kesalahan', err.message);
  }
}


window.openEventBenefitsModal = openEventBenefitsModal;
window.openEventJerseysModal = openEventJerseysModal;

export {
  loadEvents,
  loadTenants,
  renderEvents,
  openCreateEventModal,
  openEditEventModal,
  handleEventFormSubmit,
  updateEventApi,
  deleteEventApi,
  openEventBenefitsModal,
  loadEventBenefits,
  renderEventBenefitsTable,
  resetBenefitForm,
  handleBenefitFormSubmit,
  deleteBenefitApi,
  openEventJerseysModal,
  handleJerseyFormSubmit,
  resetJerseyForm,
  updateJerseyImagePreview,
  loadJerseyGalleryChoices,
  useJerseyGalleryChoice
};
