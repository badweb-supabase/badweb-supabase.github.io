/* ============================================================================
   BAD WEB — admin-users-create.js (ฉบับเต็ม — ทับทั้งไฟล์)
   ปุ่มและ Modal สร้างบัญชีผู้ใช้ / กรรมการจากหน้า Users & RBAC โดยตรง
   - ใช้ Username + รหัสผ่าน (ไม่ต้องใช้เมลจริง และไม่ผูกสนามตายตัว)
   - กัน Autofill กวน และผูกทับปุ่มเดิมในหน้า usersPage เพื่อไม่ให้ปุ่มซ้ำ
   - เรียก Supabase Edge Function ชื่อ admin-create-user และอ่าน message จริงเมื่อ error
   ============================================================================ */
(function() {
  const INTERNAL_DOMAIN = 'users.badweb.local';

  function normalizeUsername_(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/@.*$/, '')
      .replace(/[^a-z0-9._-]/g, '');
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
        '<form id="adminCreateUserForm" autocomplete="off" onsubmit="submitAdminCreateUser(event)">' +
          '<input type="text" name="fake_user" autocomplete="username" style="display:none;" tabindex="-1">' +
          '<input type="password" name="fake_pass" autocomplete="current-password" style="display:none;" tabindex="-1">' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">' +
            '<div><label class="field-label">ชื่อ-นามสกุล *</label><input type="text" id="acuName" name="bw_display_name" class="form-control" required autocomplete="off" placeholder="เช่น กรรมการสมชาย"></div>' +
            '<div><label class="field-label">บทบาท (ROLE) *</label>' +
              '<select id="acuRole" name="bw_role" class="form-control" onchange="toggleUmpireFields_()">' +
                '<option value="UMPIRE">UMPIRE (กรรมการสนาม)</option>' +
                '<option value="REFEREE">REFEREE (ผู้ตัดสินชี้ขาด)</option>' +
                '<option value="ORGANIZER">ORGANIZER (ผู้จัดงาน)</option>' +
                '<option value="MANAGER">MANAGER (ผู้จัดการทีม)</option>' +
                '<option value="ADMIN">ADMIN (ผู้ดูแลระบบ)</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">' +
            '<div><label class="field-label">Username สำหรับล็อกอิน *</label><input type="text" id="acuUsername" name="bw_new_username" class="form-control" required pattern="[a-zA-Z0-9._-]{3,32}" autocomplete="off" placeholder="เช่น ump01"></div>' +
            '<div><label class="field-label">รหัสผ่าน (≥ 6 ตัว) *</label><input type="password" id="acuPass" name="bw_new_password" class="form-control" required minlength="6" autocomplete="new-password" placeholder="••••••••"></div>' +
          '</div>' +
          '<div id="acuUmpireFields" style="margin-bottom:12px;">' +
            '<label class="field-label">รหัสกรรมการ (ไม่บังคับ)</label>' +
            '<input type="text" id="acuCode" name="bw_umpire_code" class="form-control" autocomplete="off" placeholder="UMP-01">' +
          '</div>' +
          '<div style="font-size:0.75rem;color:#64748b;margin-bottom:14px;">สนามที่ลงตัดสินจะอิงตามที่แอดมินมอบหมายในแต่ละแมตช์โดยอัตโนมัติ</div>' +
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
    if (box) box.style.display = (role === 'UMPIRE' || role === 'REFEREE') ? 'block' : 'none';
  };

  window.openAdminCreateUserModal = function() {
    ensureCreateUserModal_();
    const form = document.getElementById('adminCreateUserForm');
    if (form) form.reset();
    ['acuName', 'acuUsername', 'acuPass', 'acuCode'].forEach(function(id) {
      const inp = document.getElementById(id);
      if (inp) inp.value = '';
    });
    window.toggleUmpireFields_();
    const el = document.getElementById('adminCreateUserModal');
    if (el) el.style.display = 'flex';
    setTimeout(function() {
      const nameInp = document.getElementById('acuName');
      if (nameInp && nameInp.value.indexOf('@') !== -1) nameInp.value = '';
    }, 60);
  };

  window.closeAdminCreateUserModal = function() {
    const el = document.getElementById('adminCreateUserModal');
    if (el) el.style.display = 'none';
  };

  async function extractFunctionError_(err) {
    let detail = (err && err.message) ? err.message : String(err || 'Edge Function error');
    try {
      const ctx = err && err.context;
      if (ctx) {
        if (typeof ctx.clone === 'function') {
          const cloned = ctx.clone();
          const j = await cloned.json().catch(function() { return null; });
          if (j && j.message) return j.message;
          const t = await cloned.text().catch(function() { return ''; });
          if (t) return t;
        } else if (typeof ctx.json === 'function') {
          const j = await ctx.json().catch(function() { return null; });
          if (j && j.message) return j.message;
        }
      }
    } catch (_) {}
    return detail;
  }

  window.submitAdminCreateUser = async function(ev) {
    ev.preventDefault();
    const btn = document.getElementById('acuSubmitBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ กำลังสร้าง...'; }

    try {
      const sb = (typeof getSb_ === 'function') ? getSb_() : null;
      if (!sb) throw new Error('ไม่พบ Supabase Client');

      const displayName = (document.getElementById('acuName').value || '').trim();
      const username = normalizeUsername_(document.getElementById('acuUsername').value);
      const password = document.getElementById('acuPass').value;
      const role = document.getElementById('acuRole').value;
      const umpireCode = (document.getElementById('acuCode').value || '').trim();

      if (username.length < 3) {
        throw new Error('Username ต้องมีอย่างน้อย 3 ตัวอักษร (a-z, 0-9, ., _, -)');
      }

      const payload = {
        display_name: displayName,
        role: role,
        username: username,
        email: username + '@' + INTERNAL_DOMAIN,
        password: password,
        umpire_code: (role === 'UMPIRE' || role === 'REFEREE') ? umpireCode : '',
        court: ''
      };

      const { data, error } = await sb.functions.invoke('admin-create-user', { body: payload });
      if (error) {
        const detail = await extractFunctionError_(error);
        throw new Error(detail);
      }
      if (data && data.ok === false) throw new Error(data.message || 'สร้างบัญชีไม่สำเร็จ');

      window.closeAdminCreateUserModal();
      if (typeof showToast === 'function') showToast('สร้างบัญชี ' + displayName + ' (' + username + ') เรียบร้อยแล้ว', 'success');
      if (typeof refreshAssignBoard === 'function') refreshAssignBoard();
      if (typeof loadUsersFromServer === 'function') loadUsersFromServer();
      else if (typeof forceSyncNow === 'function') forceSyncNow();
    } catch (err) {
      const msg = 'สร้างบัญชีไม่สำเร็จ: ' + (err && err.message ? err.message : err);
      if (typeof showToast === 'function') showToast(msg, 'error');
      else alert(msg);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '✅ สร้างบัญชีทันที'; }
    }
  };

  function injectButtonIntoUsersPage_() {
    const page = document.getElementById('usersPage');
    if (!page) return;

    const role = (typeof currentUser !== 'undefined' && currentUser) ? String(currentUser.role || '').toUpperCase() : '';
    if (role && role !== 'ADMIN') return;

    const existingBtns = Array.from(page.querySelectorAll('button'));
    const matchedBtns = existingBtns.filter(function(b) {
      const txt = String(b.textContent || '').trim();
      return b.id === 'btnOpenCreateUserModal' || txt.indexOf('เพิ่มผู้ใช้') !== -1;
    });

    if (matchedBtns.length > 0) {
      matchedBtns.forEach(function(b, idx) {
        if (idx === 0) {
          b.textContent = '+ เพิ่มผู้ใช้ / กรรมการ';
          b.onclick = function(e) {
            e.preventDefault();
            window.openAdminCreateUserModal();
          };
        } else {
          b.remove();
        }
      });
      return;
    }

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

  function scheduleInject_() {
    injectButtonIntoUsersPage_();
    setTimeout(injectButtonIntoUsersPage_, 180);
    setTimeout(injectButtonIntoUsersPage_, 600);
  }

  window.addEventListener('DOMContentLoaded', function() {
    scheduleInject_();
    if (typeof window.navigateTo === 'function' && !window.navigateTo._acuPatched) {
      const origNav = window.navigateTo;
      window.navigateTo = function(pageId) {
        const res = origNav.apply(this, arguments);
        if (pageId === 'usersPage') scheduleInject_();
        return res;
      };
      window.navigateTo._acuPatched = true;
    }
  });
})();