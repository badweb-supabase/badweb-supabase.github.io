/* ============================================================================
   BAD WEB — admin-users-create.js
   เพิ่มปุ่มและ Modal สร้างบัญชีผู้ใช้ / กรรมการจากหน้า Users & RBAC โดยตรง
   ============================================================================ */
(function() {
  function ucEsc_(s) {
    return (typeof esc === 'function')
      ? esc(s)
      : String(s || '').replace(/[&<>"']/g, function(m) {
          return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m];
        });
  }

  function ensureCreateUserModal_() {
    if (document.getElementById('adminCreateUserModal')) return;
    const el = document.createElement('div');
    el.id = 'adminCreateUserModal';
    el.className = 'modal-backdrop';
    el.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(7,11,20,0.72);display:none;align-items:center;justify-content:center;padding:16px;';
    el.onclick = function(e) { if (e.target === el) closeAdminCreateUserModal(); };

    el.innerHTML =
      '<div class="modal-card" style="width:100%;max-width:520px;background:#fff;border-radius:18px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,0.35);">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding-bottom:10px;margin-bottom:14px;">' +
          '<div style="font-weight:900;font-size:1.05rem;color:#0f172a;">➕ เพิ่มผู้ใช้ / กรรมการใหม่</div>' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="closeAdminCreateUserModal()">✕</button>' +
        '</div>' +
        '<form id="adminCreateUserForm" onsubmit="submitAdminCreateUser(event)">' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">' +
            '<div><label class="field-label">ชื่อ-นามสกุล *</label><input type="text" id="acuName" class="form-control" required placeholder="เช่น กรรมการสมชาย"></div>' +
            '<div><label class="field-label">บทบาท (ROLE) *</label>' +
              '<select id="acuRole" class="form-control" onchange="toggleUmpireFields_()">' +
                '<option value="UMPIRE">UMPIRE (กรรมการสนาม)</option>' +
                '<option value="REFEREE">REFEREE (ผู้ตัดสินชี้ขาด)</option>' +
                '<option value="ORGANIZER">ORGANIZER (ผู้จัดงาน)</option>' +
                '<option value="MANAGER">MANAGER (ผู้จัดการทีม)</option>' +
                '<option value="ADMIN">ADMIN (ผู้ดูแลระบบ)</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">' +
            '<div><label class="field-label">อีเมลสำหรับล็อกอิน *</label><input type="email" id="acuEmail" class="form-control" required placeholder="ump01@badweb.local"></div>' +
            '<div><label class="field-label">รหัสผ่าน (≥ 6 ตัว) *</label><input type="password" id="acuPass" class="form-control" required minlength="6" placeholder="••••••••"></div>' +
          '</div>' +
          '<div id="acuUmpireFields" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;">' +
            '<div><label class="field-label">รหัสกรรมการ</label><input type="text" id="acuCode" class="form-control" placeholder="UMP-01"></div>' +
            '<div><label class="field-label">สนามที่รับผิดชอบ</label><input type="text" id="acuCourt" class="form-control" placeholder="Court 1"></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:flex-end;gap:8px;">' +
            '<button type="button" class="btn btn-outline" onclick="closeAdminCreateUserModal()">ยกเลิก</button>' +
            '<button type="submit" id="acuSubmitBtn" class="btn btn-primary">✅ สร้างบัญชีทันที</button>' +
          '</div>' +
        '</form>' +
      '</div>';
    document.body.appendChild(el);
  }

  window.toggleUmpireFields_ = function() {
    const role = (document.getElementById('acuRole') || {}).value || 'UMPIRE';
    const box = document.getElementById('acuUmpireFields');
    if (box) box.style.display = (role === 'UMPIRE' || role === 'REFEREE') ? 'grid' : 'none';
  };

  window.openAdminCreateUserModal = function() {
    ensureCreateUserModal_();
    const form = document.getElementById('adminCreateUserForm');
    if (form) form.reset();
    window.toggleUmpireFields_();
    const el = document.getElementById('adminCreateUserModal');
    if (el) el.style.display = 'flex';
  };

  window.closeAdminCreateUserModal = function() {
    const el = document.getElementById('adminCreateUserModal');
    if (el) el.style.display = 'none';
  };

  window.submitAdminCreateUser = async function(ev) {
    ev.preventDefault();
    const btn = document.getElementById('acuSubmitBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ กำลังสร้าง...'; }

    try {
      const sb = (typeof getSb_ === 'function') ? getSb_() : null;
      if (!sb) throw new Error('ไม่พบ Supabase Client');

      const payload = {
        display_name: (document.getElementById('acuName').value || '').trim(),
        role: document.getElementById('acuRole').value,
        email: (document.getElementById('acuEmail').value || '').trim().toLowerCase(),
        password: document.getElementById('acuPass').value,
        username: (document.getElementById('acuEmail').value || '').trim().split('@')[0],
        umpire_code: (document.getElementById('acuCode').value || '').trim(),
        court: (document.getElementById('acuCourt').value || '').trim()
      };

      const { data, error } = await sb.functions.invoke('admin-create-user', { body: payload });
      if (error) throw error;
      if (data && data.ok === false) throw new Error(data.message || 'สร้างบัญชีไม่สำเร็จ');

      window.closeAdminCreateUserModal();
      if (typeof showToast === 'function') showToast('สร้างบัญชี ' + payload.display_name + ' (' + payload.role + ') เรียบร้อยแล้ว', 'success');
      if (typeof refreshAssignBoard === 'function') refreshAssignBoard();
      if (typeof loadUsersFromServer === 'function') loadUsersFromServer();
      else if (typeof forceSyncNow === 'function') forceSyncNow();
    } catch (err) {
      if (typeof showToast === 'function') showToast('สร้างบัญชีไม่สำเร็จ: ' + (err && err.message ? err.message : err), 'error');
      else alert('สร้างบัญชีไม่สำเร็จ: ' + (err && err.message ? err.message : err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '✅ สร้างบัญชีทันที'; }
    }
  };

  function injectButtonIntoUsersPage_() {
    const page = document.getElementById('usersPage');
    if (!page) return;
    if (document.getElementById('btnOpenCreateUserModal')) return;

    const role = (typeof currentUser !== 'undefined' && currentUser) ? String(currentUser.role || '').toUpperCase() : '';
    if (role && role !== 'ADMIN') return;

    const head = page.querySelector('.page-header, .card-header, .section-header') || page.firstElementChild;
    if (!head) return;

    const btn = document.createElement('button');
    btn.id = 'btnOpenCreateUserModal';
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-sm';
    btn.textContent = '+ เพิ่มผู้ใช้ / กรรมการ';
    btn.style.marginLeft = 'auto';
    btn.onclick = window.openAdminCreateUserModal;

    head.style.display = 'flex';
    head.style.alignItems = 'center';
    head.style.gap = '10px';
    head.style.flexWrap = 'wrap';
    head.appendChild(btn);
  }

  window.addEventListener('DOMContentLoaded', function() {
    setTimeout(injectButtonIntoUsersPage_, 250);
    if (typeof window.navigateTo === 'function' && !window.navigateTo._acuPatched) {
      const origNav = window.navigateTo;
      window.navigateTo = function(pageId) {
        const res = origNav.apply(this, arguments);
        if (pageId === 'usersPage') setTimeout(injectButtonIntoUsersPage_, 80);
        return res;
      };
      window.navigateTo._acuPatched = true;
    }
  });
})();