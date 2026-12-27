/* ============================================================================
   BAD WEB — app-hub-admin.js
   ตัวสลับรายการแข่ง + สร้างรายการใหม่ + อัปโหลดโปสเตอร์ + ตั้งค่าหน้าสาธารณะ
   ============================================================================ */

(function () {
  const ACTIVE_TOUR_KEY = 'BADWEB_ACTIVE_TOURNAMENT_ID';

  // กู้คืนรายการที่เลือกล่าสุดก่อนเริ่มโหลดข้อมูล
  try {
    const savedId = localStorage.getItem(ACTIVE_TOUR_KEY);
    if (savedId && typeof DB !== 'undefined' && !DB.activeTournamentId) {
      DB.activeTournamentId = savedId;
    }
  } catch (e) {}

  function injectHubAdminBar_() {
    const topbar = document.querySelector('.topbar');
    if (!topbar || document.getElementById('hubTourSwitcherWrap')) return;

    const wrap = document.createElement('div');
    wrap.id = 'hubTourSwitcherWrap';
    wrap.style.cssText = 'display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin:0 8px;';
    wrap.innerHTML =
      '<select id="hubTourSelect" class="form-control" style="width:auto; max-width:230px; padding:5px 10px; font-size:0.82rem; font-weight:700; border-radius:10px;" onchange="hubSwitchTournament(this.value)"></select>' +
      '<button type="button" id="btnHubPublicCfg" class="btn btn-outline btn-sm" onclick="hubOpenPublicConfigModal()">🌐 โปสเตอร์ & หน้าสาธารณะ</button>' +
      '<button type="button" id="btnHubNewTour" class="btn btn-primary btn-sm" data-role="admin-only" onclick="hubOpenCreateTourModal()">+ สร้างรายการใหม่</button>';

    const rightBox = topbar.lastElementChild;
    topbar.insertBefore(wrap, rightBox);
  }

  function renderHubSwitcher_() {
    injectHubAdminBar_();
    const sel = document.getElementById('hubTourSelect');
    const btnNew = document.getElementById('btnHubNewTour');
    const btnPub = document.getElementById('btnHubPublicCfg');
    if (!sel || typeof DB === 'undefined') return;

    const isAdmin = currentUser && currentUser.role === 'ADMIN';
    const isMgr = typeof isManagerRole_ === 'function' ? isManagerRole_() : isAdmin;
    if (btnNew) btnNew.style.display = isAdmin ? '' : 'none';
    if (btnPub) btnPub.style.display = isMgr ? '' : 'none';

    const list = DB.tournaments || [];
    if (!list.length) {
      sel.innerHTML = '<option value="">-- ยังไม่มีรายการแข่ง --</option>';
      return;
    }

    sel.innerHTML = list.map(function (t) {
      const pubIcon = t.is_published ? '🟢 ' : '🔒 ';
      return '<option value="' + esc(t.id) + '">' + pubIcon + esc(t.name || t.code) + '</option>';
    }).join('');

    if (DB.activeTournamentId) {
      sel.value = DB.activeTournamentId;
    }
  }

  window.hubSwitchTournament = async function (tourId) {
    if (!tourId || tourId === DB.activeTournamentId) return;
    DB.activeTournamentId = tourId;
    try { localStorage.setItem(ACTIVE_TOUR_KEY, tourId); } catch (e) {}
    if (typeof currentPlayersCat !== 'undefined') currentPlayersCat = 'ALL';
    if (typeof currentStandingsCat !== 'undefined') currentStandingsCat = 'ALL';
    await syncFromSupabase(true);
    showToast('สลับรายการแข่งขันเรียบร้อยแล้ว', 'success');
  };

  /* ---------- MODAL 1: สร้างรายการแข่งขันใหม่ ---------- */
  window.hubOpenCreateTourModal = function () {
    let overlay = document.getElementById('hubCreateTourOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'hubCreateTourOverlay';
      overlay.className = 'modal-backdrop';
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) overlay.style.display = 'none';
      });
      document.body.appendChild(overlay);
    }

    overlay.innerHTML =
      '<div class="modal-card" style="max-width:520px;">' +
        '<h3 style="margin-bottom:14px;">🏆 สร้างรายการแข่งขันใหม่</h3>' +
        '<div class="form-group"><label>ชื่อรายการแข่งขัน *</label><input type="text" id="newTourName" class="form-control" placeholder="เช่น 101 แบดเกินร้อย OPEN"></div>' +
        '<div class="form-group"><label>สถานที่จัดการแข่งขัน</label><input type="text" id="newTourVenue" class="form-control" placeholder="เช่น สนามแบดมินตันพนา"></div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
          '<div class="form-group"><label>วันเริ่มแข่ง</label><input type="date" id="newTourStart" class="form-control"></div>' +
          '<div class="form-group"><label>วันสิ้นสุด (ถ้าแข่งหลายวัน)</label><input type="date" id="newTourEnd" class="form-control"></div>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
          '<div class="form-group"><label>จำนวนสนาม (Courts)</label><input type="number" id="newTourCourts" class="form-control" min="1" max="30" value="6"></div>' +
          '<div class="form-group"><label>ช่องทางติดต่อผู้จัด</label><input type="text" id="newTourContact" class="form-control" placeholder="เช่น Line: @badweb"></div>' +
        '</div>' +
        '<div class="form-group">' +
          '<label>รูปโปสเตอร์รายการ (อัปโหลดทีหลังได้)</label>' +
          '<input type="file" id="newTourPosterFile" accept="image/jpeg,image/png,image/webp" class="form-control">' +
        '</div>' +
        '<div style="display:flex; gap:16px; margin-bottom:14px; flex-wrap:wrap;">' +
          '<label style="display:flex; align-items:center; gap:6px; cursor:pointer;"><input type="checkbox" id="newTourPub"> เผยแพร่ขึ้นหน้าเว็บกลางทันที</label>' +
          '<label style="display:flex; align-items:center; gap:6px; cursor:pointer;"><input type="checkbox" id="newTourReg"> เปิดรับสมัครทันที</label>' +
        '</div>' +
        '<div style="display:flex; gap:8px; justify-content:flex-end;">' +
          '<button type="button" class="btn btn-outline" onclick="document.getElementById(\'hubCreateTourOverlay\').style.display=\'none\'">ยกเลิก</button>' +
          '<button type="button" id="btnSaveNewTour" class="btn btn-primary" onclick="hubSubmitCreateTour()">✅ สร้างรายการแข่งขัน</button>' +
        '</div>' +
      '</div>';
    overlay.style.display = 'flex';
  };

  async function uploadPosterFile_(file, tourCode) {
    if (!file) return '';
    if (file.size > 5 * 1024 * 1024) throw new Error('ไฟล์โปสเตอร์ต้องไม่เกิน 5MB');
    const sb = getSb_();
    const ext = (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const path = tourCode + '_' + Date.now() + '.' + ext;
    const { error } = await sb.storage.from('POSTERS').upload(path, file, { contentType: file.type, upsert: true });
    if (error) throw error;
    const { data } = sb.storage.from('POSTERS').getPublicUrl(path);
    return data.publicUrl || '';
  }

  window.hubSubmitCreateTour = async function () {
    const name = (document.getElementById('newTourName').value || '').trim();
    if (!name) { showToast('กรุณากรอกชื่อรายการแข่งขัน', 'warning'); return; }

    const btn = document.getElementById('btnSaveNewTour');
    if (btn) { btn.disabled = true; btn.innerText = '⏳ กำลังสร้างรายการ...'; }

    try {
      const sb = getSb_();
      const code = 'BAD-' + Date.now().toString().slice(-6);
      const courtsCount = Math.max(1, Math.min(30, parseInt(document.getElementById('newTourCourts').value, 10) || 6));
      const posterFile = document.getElementById('newTourPosterFile').files[0];
      const posterUrl = posterFile ? await uploadPosterFile_(posterFile, code) : '';

      const payload = {
        code: code,
        name: name,
        venue: (document.getElementById('newTourVenue').value || '').trim(),
        start_date: document.getElementById('newTourStart').value || null,
        end_date: document.getElementById('newTourEnd').value || null,
        courts_count: courtsCount,
        contact_info: (document.getElementById('newTourContact').value || '').trim(),
        poster_url: posterUrl,
        is_published: document.getElementById('newTourPub').checked,
        reg_open: document.getElementById('newTourReg').checked,
        status: 'OPEN',
        owner_id: currentUser ? currentUser.id : null
      };

      const { data: created, error } = await sb.from('tournaments').insert([payload]).select().single();
      if (error) throw error;

      // สร้างสนามเริ่มต้น Court 1..N
      if (typeof syncCourtsTableCount_ === 'function') {
        await syncCourtsTableCount_(created.id, courtsCount, []);
      }

      // สลับไปจัดการรายการที่เพิ่งสร้างทันที
      DB.activeTournamentId = created.id;
      try { localStorage.setItem(ACTIVE_TOUR_KEY, created.id); } catch (e) {}
      document.getElementById('hubCreateTourOverlay').style.display = 'none';
      await syncFromSupabase(true);
      showToast('สร้างรายการ "' + name + '" และเปิดพื้นที่จัดการเรียบร้อยแล้ว!', 'success');
    } catch (err) {
      handleServerError(err);
    } finally {
      if (btn) { btn.disabled = false; btn.innerText = '✅ สร้างรายการแข่งขัน'; }
    }
  };

  /* ---------- MODAL 2: ตั้งค่าโปสเตอร์ & สวิตช์เปิด-ปิดหน้าสาธารณะ ---------- */
  window.hubOpenPublicConfigModal = function () {
    const tour = (DB.tournaments || []).find(function (t) { return t.id === DB.activeTournamentId; });
    if (!tour) { showToast('ไม่พบรายการแข่งขันที่เลือกอยู่', 'warning'); return; }

    const pc = tour.public_config || {};
    let overlay = document.getElementById('hubPublicCfgOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'hubPublicCfgOverlay';
      overlay.className = 'modal-backdrop';
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) overlay.style.display = 'none';
      });
      document.body.appendChild(overlay);
    }

    const chk = function (id, label, checked) {
      return '<label style="display:flex; align-items:center; gap:8px; padding:8px 10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; cursor:pointer; font-size:0.84rem; font-weight:600;">' +
        '<input type="checkbox" id="' + id + '"' + (checked ? ' checked' : '') + '> ' + label + '</label>';
    };

    overlay.innerHTML =
      '<div class="modal-card" style="max-width:540px;">' +
        '<h3 style="margin-bottom:4px;">🌐 ตั้งค่าโปสเตอร์ & หน้าสาธารณะ</h3>' +
        '<div style="font-size:0.8rem; color:#64748b; margin-bottom:14px;">รายการ: <b>' + esc(tour.name) + '</b></div>' +

        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:14px;">' +
          chk('cfgIsPublished', '🟢 เผยแพร่ขึ้นหน้าเว็บกลาง (Hub)', !!tour.is_published) +
          chk('cfgRegOpen', '📝 เปิดรับสมัครออนไลน์', !!tour.reg_open) +
        '</div>' +

        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
          '<div class="form-group"><label>วันเริ่มแข่ง</label><input type="date" id="cfgStartDate" class="form-control" value="' + esc(tour.start_date || '') + '"></div>' +
          '<div class="form-group"><label>วันสิ้นสุด (ถ้าหลายวัน)</label><input type="date" id="cfgEndDate" class="form-control" value="' + esc(tour.end_date || '') + '"></div>' +
        '</div>' +

        '<div class="form-group"><label>ช่องทางติดต่อที่โชว์หน้าสาธารณะ</label><input type="text" id="cfgContactInfo" class="form-control" value="' + esc(tour.contact_info || '') + '" placeholder="เช่น โทร 08x-xxx-xxxx / Line: @badweb"></div>' +

        '<div class="form-group">' +
          '<label>รูปโปสเตอร์รายการ</label>' +
          (tour.poster_url ? '<div style="margin-bottom:8px;"><img src="' + esc(tour.poster_url) + '" style="max-height:140px; border-radius:10px; border:1px solid #cbd5e1;"></div>' : '') +
          '<input type="file" id="cfgPosterFile" accept="image/jpeg,image/png,image/webp" class="form-control">' +
        '</div>' +

        '<div style="font-size:0.84rem; font-weight:800; margin:12px 0 8px; color:#0f172a;">🎛️ เลือกเมนูที่อนุญาตให้แสดงบนหน้าเว็บสาธารณะ</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:16px;">' +
          chk('cfgShowApp', '👥 รายชื่อผู้สมัคร', pc.show_applicants !== false) +
          chk('cfgShowGrp', '📊 ดูรอบแบ่งกลุ่ม', !!pc.show_groups) +
          chk('cfgShowBrk', '🗂️ สายรอบน็อกเอาต์', !!pc.show_bracket) +
          chk('cfgShowSch', '📅 ตารางแข่งขัน', !!pc.show_schedule) +
          chk('cfgShowLiv', '📺 ดูคะแนนสด (Live)', !!pc.show_live) +
          chk('cfgShowRes', '🥇 สรุปผลการแข่งขัน', !!pc.show_results) +
        '</div>' +

        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<a href="./public.html?t=' + encodeURIComponent(tour.id) + '" target="_blank" class="btn btn-outline btn-sm">🔗 เปิดดูหน้าสาธารณะ</a>' +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="btn btn-outline" onclick="document.getElementById(\'hubPublicCfgOverlay\').style.display=\'none\'">ยกเลิก</button>' +
            '<button type="button" id="btnSavePubCfg" class="btn btn-success" onclick="hubSubmitPublicConfig()">💾 บันทึกการตั้งค่า</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    overlay.style.display = 'flex';
  };

  window.hubSubmitPublicConfig = async function () {
    const tour = (DB.tournaments || []).find(function (t) { return t.id === DB.activeTournamentId; });
    if (!tour) return;

    const btn = document.getElementById('btnSavePubCfg');
    if (btn) { btn.disabled = true; btn.innerText = '⏳ กำลังบันทึก...'; }

    try {
      const sb = getSb_();
      const posterFile = document.getElementById('cfgPosterFile').files[0];
      let posterUrl = tour.poster_url || '';
      if (posterFile) {
        posterUrl = await uploadPosterFile_(posterFile, tour.code || 'TOUR');
      }

      const publicConfig = {
        show_applicants: document.getElementById('cfgShowApp').checked,
        show_groups: document.getElementById('cfgShowGrp').checked,
        show_bracket: document.getElementById('cfgShowBrk').checked,
        show_schedule: document.getElementById('cfgShowSch').checked,
        show_live: document.getElementById('cfgShowLiv').checked,
        show_results: document.getElementById('cfgShowRes').checked
      };

      const { error } = await sb.from('tournaments').update({
        is_published: document.getElementById('cfgIsPublished').checked,
        reg_open: document.getElementById('cfgRegOpen').checked,
        start_date: document.getElementById('cfgStartDate').value || null,
        end_date: document.getElementById('cfgEndDate').value || null,
        contact_info: (document.getElementById('cfgContactInfo').value || '').trim(),
        poster_url: posterUrl,
        public_config: publicConfig
      }).eq('id', tour.id);

      if (error) throw error;
      document.getElementById('hubPublicCfgOverlay').style.display = 'none';
      await syncFromSupabase(false);
      showToast('บันทึกโปสเตอร์และการตั้งค่าหน้าสาธารณะแล้ว!', 'success');
    } catch (err) {
      handleServerError(err);
    } finally {
      if (btn) { btn.disabled = false; btn.innerText = '💾 บันทึกการตั้งค่า'; }
    }
  };

  // ผูกเข้ากับ renderAllViews เพื่ออัปเดตรายชื่อรายการอัตโนมัติ
  window.addEventListener('DOMContentLoaded', function () {
    if (typeof window.renderAllViews === 'function' && !window.renderAllViews._hubAdminHooked) {
      const orig = window.renderAllViews;
      window.renderAllViews = function () {
        const res = orig.apply(this, arguments);
        renderHubSwitcher_();
        return res;
      };
      window.renderAllViews._hubAdminHooked = true;
    }
  });
})();