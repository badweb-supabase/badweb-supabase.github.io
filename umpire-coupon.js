/* ============================================================================
   BAD WEB — umpire-coupon.js
   ปุ่มตัดคูปองลูกแบดภายในหน้าต่างจบแมตช์ + แจ้งเตือนหากตัดไม่ครบ (ซิงก์ RPC เดียวกับแอดมิน/ผู้จัดการ)
   ============================================================================ */
(function() {
  const UC_PAID_MAP = {}; // เก็บยอดที่ตัดไปแล้วแยกตาม matchId กันรีเซ็ตตอนปิด-เปิดซ้ำ
  let UC_STATE = {
    matchId: '',
    queueNo: '',
    shuttles: 1,
    teamA: '',
    teamB: '',
    labelA: 'ฝ่าย A',
    labelB: 'ฝ่าย B',
    paidA: 0,
    paidB: 0,
    ownerA: null,
    ownerB: null
  };

  function ucEsc_(s) {
    return String(s || '').replace(/[&<>"']/g, function(m) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m];
    });
  }

  function ucCleanPhone_(s) {
    return String(s || '').replace(/[^0-9]/g, '');
  }

  function ucGetTeamLabel_(m, side) {
    if (!m) return side === 'A' ? 'ฝ่าย A' : 'ฝ่าย B';
    if (typeof getRealTeamDisplayName_ === 'function') {
      return getRealTeamDisplayName_(m, side);
    }
    const raw = side === 'A' ? (m.teamA || '') : (m.teamB || '');
    const clean = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(raw) : raw;
    return clean || (side === 'A' ? 'ฝ่าย A' : 'ฝ่าย B');
  }

  function ucGetQueueNo_(m) {
    if (!m) return '-';
    if (m.queueOrder && Number(m.queueOrder) > 0) return Number(m.queueOrder);
    if (typeof buildSortedMatchNoMap_ === 'function') {
      const mp = buildSortedMatchNoMap_(DB.matches || []).map;
      if (mp[String(m.matchId)]) return mp[String(m.matchId)];
    }
    return '-';
  }

  function ucGetPaidRecord_(matchId) {
    const k = String(matchId || '');
    if (!UC_PAID_MAP[k]) UC_PAID_MAP[k] = { paidA: 0, paidB: 0 };
    return UC_PAID_MAP[k];
  }

  function ucEnsureModal_() {
    if (document.getElementById('umpireCouponModal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'umpireCouponModal';
    wrap.className = 'modal-backdrop';
    wrap.style.zIndex = '10050'; // ให้อยู่เหนือหน้าต่างจบแมตช์เสมอ
    wrap.innerHTML =
      '<div class="modal-card" style="max-width:640px; background:#0f172a; color:#f8fafc; border:1px solid #334155;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #1e293b; padding-bottom:12px; margin-bottom:14px;">' +
          '<div>' +
            '<h3 id="ucModalTitle" style="font-size:1.12rem; color:#fbbf24; margin:0;">🎟️ ตัดคูปองลูกแบด</h3>' +
            '<div id="ucModalSub" style="font-size:0.8rem; color:#94a3b8; margin-top:2px;">-</div>' +
          '</div>' +
          '<button type="button" onclick="closeUmpireCouponModal()" style="background:none; border:none; color:#94a3b8; font-size:1.4rem; cursor:pointer;">✕</button>' +
        '</div>' +
        '<div id="ucAlertBox" style="display:none; padding:10px 12px; border-radius:10px; font-size:0.84rem; font-weight:700; margin-bottom:12px;"></div>' +
        '<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(250px, 1fr)); gap:12px; margin-bottom:16px;">' +
          ucBuildSideBoxHtml_('A', '#38bdf8', '🔵 ฝ่าย A') +
          ucBuildSideBoxHtml_('B', '#34d399', '🟢 ฝ่าย B') +
        '</div>' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; border-top:1px solid #1e293b; padding-top:12px;">' +
          '<div style="font-size:0.76rem; color:#94a3b8;">💡 หากคูปองไม่พอ ลดจำนวนก่อนตัดแล้วให้เพื่อนจ่ายต่อ หรือไปเติมที่โต๊ะกลางได้</div>' +
          '<button type="button" class="btn btn-primary" style="min-height:42px; padding:0 20px;" onclick="closeUmpireCouponModal()">✅ เสร็จสิ้น / กลับหน้าจบแมตช์</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
  }

  function ucBuildSideBoxHtml_(side, accentColor, label) {
    return (
      '<div style="background:#020617; border:1px solid #1e293b; border-top:3px solid ' + accentColor + '; border-radius:14px; padding:14px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">' +
          '<b id="ucSideTitle' + side + '" style="color:' + accentColor + '; font-size:0.9rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0;">' + label + '</b>' +
          '<span id="ucStatus' + side + '" style="font-size:0.72rem; font-weight:800; padding:2px 8px; border-radius:999px; background:#1e293b; color:#cbd5e1; white-space:nowrap; flex-shrink:0;">รอตัดคูปอง</span>' +
        '</div>' +
        '<div id="ucTeamName' + side + '" style="font-size:0.82rem; color:#e2e8f0; margin-bottom:10px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">-</div>' +
        '<div style="display:flex; gap:6px; margin-bottom:8px;">' +
          '<input type="tel" id="ucPhone' + side + '" class="form-control" placeholder="เบอร์โทรเจ้าของคูปอง" style="background:#1e293b; color:#fff; border-color:#475569; flex:1;" onkeydown="if(event.key===\'Enter\'){ event.preventDefault(); ucLookupSide(\'' + side + '\'); }">' +
          '<button type="button" class="btn btn-outline btn-sm" style="white-space:nowrap; color:#fbbf24; border-color:#475569;" onclick="ucLookupSide(\'' + side + '\')">🔍 ตรวจ</button>' +
        '</div>' +
        '<div id="ucOwner' + side + '" style="display:none; background:#0f172a; border:1px solid #334155; border-radius:10px; padding:9px 11px; margin-bottom:10px; font-size:0.82rem;"></div>' +
        '<div style="display:flex; align-items:center; gap:8px;">' +
          '<div style="flex:1;">' +
            '<label style="font-size:0.72rem; color:#94a3b8; margin-bottom:2px; display:block;">จำนวนคูปองที่จะตัด</label>' +
            '<input type="number" id="ucQty' + side + '" min="1" max="30" value="1" class="form-control" style="background:#1e293b; color:#fff; border-color:#475569; font-weight:800;">' +
          '</div>' +
          '<button type="button" id="ucBtnDeduct' + side + '" class="btn btn-success" style="margin-top:16px; min-height:40px;" onclick="ucDeductSide(\'' + side + '\')">✂️ ตัดคูปอง</button>' +
        '</div>' +
      '</div>'
    );
  }

  function ucShowAlert_(msg, isOk) {
    const el = document.getElementById('ucAlertBox');
    if (!el) return;
    el.style.display = 'block';
    el.style.background = isOk ? 'rgba(16,185,129,0.18)' : 'rgba(239,68,68,0.18)';
    el.style.border = isOk ? '1px solid rgba(52,211,153,0.5)' : '1px solid rgba(248,113,113,0.5)';
    el.style.color = isOk ? '#6ee7b7' : '#fca5a5';
    el.textContent = msg;
  }

  function ucHideAlert_() {
    const el = document.getElementById('ucAlertBox');
    if (el) el.style.display = 'none';
  }

  function ucUpdateStatusBadges_() {
    ['A', 'B'].forEach(function(side) {
      const paid = side === 'A' ? UC_STATE.paidA : UC_STATE.paidB;
      const remain = Math.max(0, UC_STATE.shuttles - paid);
      const badge = document.getElementById('ucStatus' + side);
      if (!badge) return;
      if (paid >= UC_STATE.shuttles && UC_STATE.shuttles > 0) {
        badge.textContent = '✅ ตัดครบแล้ว (' + paid + '/' + UC_STATE.shuttles + ')';
        badge.style.background = 'rgba(16,185,129,0.22)';
        badge.style.color = '#34d399';
      } else if (paid > 0) {
        badge.textContent = 'ตัดแล้ว ' + paid + ' • ค้าง ' + remain;
        badge.style.background = 'rgba(245,158,11,0.22)';
        badge.style.color = '#fbbf24';
      } else {
        badge.textContent = 'ต้องจ่าย ' + UC_STATE.shuttles + ' ใบ';
        badge.style.background = '#1e293b';
        badge.style.color = '#cbd5e1';
      }
    });
    ucRenderEndMatchCouponBar_();
  }

  /* แทรก/อัปเดตปุ่มตัดคูปองภายในหน้าต่าง endMatchConfirmModal */
  function ucRenderEndMatchCouponBar_() {
    const modal = document.getElementById('endMatchConfirmModal');
    if (!modal) return;
    const curId = (typeof activeUmpireMatchId !== 'undefined') ? activeUmpireMatchId : '';
    const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(curId); });
    if (!m) return;

    const st = (typeof safeParseState === 'function') ? safeParseState(m.liveJson) : {};
    const shuttles = (typeof getShuttleCount_ === 'function') ? getShuttleCount_(st) : 1;
    const rec = ucGetPaidRecord_(m.matchId);
    const doneAll = shuttles <= 0 || (rec.paidA >= shuttles && rec.paidB >= shuttles);
    const partial = !doneAll && (rec.paidA > 0 || rec.paidB > 0);
    const labelA = ucGetTeamLabel_(m, 'A');
    const labelB = ucGetTeamLabel_(m, 'B');

    let bar = document.getElementById('ucEndMatchCouponBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'ucEndMatchCouponBar';
      bar.style.cssText = 'margin:12px 0; padding:11px 13px; border-radius:12px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;';
      const confirmBtn = modal.querySelector('button[onclick*="confirmEndMatchAction"]');
      const footer = confirmBtn ? confirmBtn.parentElement : null;
      if (footer && footer.parentElement) {
        footer.parentElement.insertBefore(bar, footer);
      } else {
        const card = modal.querySelector('.modal-card') || modal;
        card.appendChild(bar);
      }
    }

    bar.style.background = doneAll ? '#ecfdf5' : '#fffbeb';
    bar.style.border = doneAll ? '1.5px solid #10b981' : '1.5px solid #f59e0b';

    const statusBadge = doneAll
      ? '<span style="font-size:0.75rem; font-weight:800; color:#047857;">✅ ตัดคูปองครบแล้ว (ทีมละ ' + shuttles + ' ใบ)</span>'
      : (partial
          ? '<span style="font-size:0.75rem; font-weight:800; color:#b45309;">⚠️ ตัดแล้ว ' + ucEsc_(labelA) + ': ' + rec.paidA + '/' + shuttles + ' • ' + ucEsc_(labelB) + ': ' + rec.paidB + '/' + shuttles + '</span>'
          : '<span style="font-size:0.75rem; font-weight:800; color:#b45309;">⏳ ยังไม่ได้ตัดคูปอง (ใช้ ' + shuttles + ' ลูก / ทีมละ ' + shuttles + ' ใบ)</span>');

    const safeId = String(m.matchId || '').replace(/'/g, "\\'");
    bar.innerHTML =
      '<div style="display:flex; flex-direction:column; gap:2px; min-width:0;">' +
        '<div style="font-size:0.84rem; font-weight:900; color:#0f172a;">🎟️ ตัดคูปองลูกแบดก่อนจบแมตช์</div>' +
        statusBadge +
      '</div>' +
      '<button type="button" onclick="openUmpireCouponModal(\'' + safeId + '\')" style="padding:8px 14px; border-radius:9px; border:none; font-size:0.8rem; font-weight:900; cursor:pointer; white-space:nowrap; ' +
        (doneAll
          ? 'background:#059669; color:#ffffff;'
          : 'background:linear-gradient(135deg,#0b1324 0%,#1e3a8a 100%); color:#facc15; box-shadow:0 4px 10px rgba(15,23,42,0.2);') +
      '">' + (doneAll ? '🎟️ ดู / ตัดเพิ่ม' : '✂️ เปิดหน้าตัดคูปอง') + '</button>';
  }

  window.openUmpireCouponModal = function(matchId) {
    ucEnsureModal_();
    ucHideAlert_();
    const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchId); });
    if (!m) return;
    const st = (typeof safeParseState === 'function') ? safeParseState(m.liveJson) : {};
    const shuttles = (typeof getShuttleCount_ === 'function') ? getShuttleCount_(st) : 1;
    const qNo = ucGetQueueNo_(m);
    const rec = ucGetPaidRecord_(m.matchId);
    const teamAPlayers = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(m.teamA) : (m.teamA || '-');
    const teamBPlayers = (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(m.teamB) : (m.teamB || '-');
    const labelA = ucGetTeamLabel_(m, 'A');
    const labelB = ucGetTeamLabel_(m, 'B');

    UC_STATE = {
      matchId: m.matchId,
      queueNo: qNo,
      shuttles: shuttles,
      teamA: teamAPlayers,
      teamB: teamBPlayers,
      labelA: labelA,
      labelB: labelB,
      paidA: rec.paidA,
      paidB: rec.paidB,
      ownerA: null,
      ownerB: null
    };

    document.getElementById('ucModalTitle').textContent = '🎟️ ตัดคูปองลูกแบด — คิวที่ ' + qNo;
    document.getElementById('ucModalSub').textContent = 'ลูกแบดที่ใช้จริง: ' + shuttles + ' ลูก (ทีมละ ' + shuttles + ' คูปอง)';

    const titleA = document.getElementById('ucSideTitleA');
    const titleB = document.getElementById('ucSideTitleB');
    if (titleA) { titleA.textContent = '🔵 ' + labelA; titleA.title = labelA; }
    if (titleB) { titleB.textContent = '🟢 ' + labelB; titleB.title = labelB; }

    document.getElementById('ucTeamNameA').textContent = UC_STATE.teamA;
    document.getElementById('ucTeamNameB').textContent = UC_STATE.teamB;

    ['A', 'B'].forEach(function(side) {
      const paid = side === 'A' ? UC_STATE.paidA : UC_STATE.paidB;
      const remain = Math.max(1, shuttles - paid);
      document.getElementById('ucPhone' + side).value = '';
      document.getElementById('ucQty' + side).value = remain;
      const ow = document.getElementById('ucOwner' + side);
      ow.style.display = 'none';
      ow.innerHTML = '';
    });

    ucUpdateStatusBadges_();
    openModal('umpireCouponModal');
  };

  window.closeUmpireCouponModal = function() {
    closeModal('umpireCouponModal');
    ucRenderEndMatchCouponBar_();
  };

  window.ucLookupSide = async function(side) {
    ucHideAlert_();
    const phone = ucCleanPhone_(document.getElementById('ucPhone' + side).value);
    const ow = document.getElementById('ucOwner' + side);
    UC_STATE['owner' + side] = null;
    if (!phone) { ow.style.display = 'none'; return; }

    try {
      const sb = getSb_();
      const { data, error } = await sb.rpc('coupon_lookup_by_phone', { p_phone: phone });
      if (error) throw error;
      UC_STATE['owner' + side] = data;
      const qty = parseInt(document.getElementById('ucQty' + side).value || '0', 10) || 0;
      const low = data.balance < qty;
      ow.innerHTML =
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">' +
          '<div><div style="font-size:0.72rem; color:#94a3b8;">เจ้าของคูปอง</div><b style="color:#fff;">' + ucEsc_(data.owner_name) + '</b></div>' +
          '<div style="text-align:right;"><div style="font-size:0.72rem; color:#94a3b8;">คงเหลือ</div><b style="font-size:1.15rem; color:' + (low ? '#f87171' : '#34d399') + ';">' + data.balance + ' ใบ</b></div>' +
        '</div>' +
        (low ? '<div style="margin-top:6px; font-size:0.74rem; color:#fca5a5;">⚠️ คูปองไม่พอ — สามารถลดจำนวนด้านล่างก่อนตัดได้</div>' : '');
      ow.style.display = 'block';
    } catch (err) {
      ow.innerHTML = '<div style="color:#fca5a5;">❌ ' + ucEsc_(err.message || err) + '</div>';
      ow.style.display = 'block';
    }
  };

  window.ucDeductSide = async function(side) {
    ucHideAlert_();
    const sideLabel = side === 'A' ? UC_STATE.labelA : UC_STATE.labelB;
    const phone = ucCleanPhone_(document.getElementById('ucPhone' + side).value);
    const qty = parseInt(document.getElementById('ucQty' + side).value || '0', 10) || 0;
    if (!phone || qty <= 0) {
      ucShowAlert_('กรุณากรอกเบอร์โทรศัพท์และจำนวนคูปองของทีม ' + sideLabel, false);
      return;
    }

    if (!UC_STATE['owner' + side] || UC_STATE['owner' + side].phone !== phone) {
      await window.ucLookupSide(side);
      if (!UC_STATE['owner' + side]) return;
      if (!confirm('ยืนยันตัดคูปองของ ' + UC_STATE['owner' + side].owner_name + ' (คงเหลือ ' + UC_STATE['owner' + side].balance + ' ใบ) จำนวน ' + qty + ' ใบ?')) return;
    }

    const btn = document.getElementById('ucBtnDeduct' + side);
    btn.disabled = true;
    btn.textContent = '⏳...';
    try {
      const sb = getSb_();
      const { data, error } = await sb.rpc('umpire_coupon_deduct', {
        p_phone: phone,
        p_amount: qty,
        p_match_code: 'คิวที่ ' + UC_STATE.queueNo,
        p_note: 'ตัดคูปองทีม ' + sideLabel + ' (คิวที่ ' + UC_STATE.queueNo + ')'
      });
      if (error) throw error;

      const rec = ucGetPaidRecord_(UC_STATE.matchId);
      if (side === 'A') {
        UC_STATE.paidA += data.deducted;
        rec.paidA = UC_STATE.paidA;
      } else {
        UC_STATE.paidB += data.deducted;
        rec.paidB = UC_STATE.paidB;
      }

      ucUpdateStatusBadges_();
      await window.ucLookupSide(side);

      const remain = Math.max(0, UC_STATE.shuttles - (side === 'A' ? UC_STATE.paidA : UC_STATE.paidB));
      if (remain > 0) document.getElementById('ucQty' + side).value = remain;

      ucShowAlert_('✅ ตัดคูปองทีม ' + sideLabel + ' (' + data.owner_name + ') -' + data.deducted + ' ใบ เรียบร้อย (คงเหลือ ' + data.balance + ' ใบ)', true);
    } catch (err) {
      ucShowAlert_('ตัดคูปองไม่สำเร็จ: ' + (err.message || err), false);
    } finally {
      btn.disabled = false;
      btn.textContent = '✂️ ตัดคูปอง';
    }
  };

  // เชื่อมเข้ากับ openEndMatchModal และ confirmEndMatchAction
  window.addEventListener('DOMContentLoaded', function() {
    if (typeof window.openEndMatchModal === 'function' && !window.openEndMatchModal._ucWrapped) {
      const origOpen = window.openEndMatchModal;
      window.openEndMatchModal = function() {
        const res = origOpen.apply(this, arguments);
        ucRenderEndMatchCouponBar_();
        return res;
      };
      window.openEndMatchModal._ucWrapped = true;
    }

    if (typeof window.confirmEndMatchAction === 'function' && !window.confirmEndMatchAction._ucWrapped) {
      const origEnd = window.confirmEndMatchAction;
      window.confirmEndMatchAction = function() {
        const curId = (typeof activeUmpireMatchId !== 'undefined') ? activeUmpireMatchId : '';
        const reason = (document.getElementById('endMatchReasonSelect') || {}).value || '';
        const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(curId); });

        if (m && reason !== 'Walkover') {
          const st = (typeof safeParseState === 'function') ? safeParseState(m.liveJson) : {};
          const shuttles = (typeof getShuttleCount_ === 'function') ? getShuttleCount_(st) : 0;
          const rec = ucGetPaidRecord_(m.matchId);
          if (shuttles > 0 && (rec.paidA < shuttles || rec.paidB < shuttles)) {
            const remA = Math.max(0, shuttles - rec.paidA);
            const remB = Math.max(0, shuttles - rec.paidB);
            const lblA = ucGetTeamLabel_(m, 'A');
            const lblB = ucGetTeamLabel_(m, 'B');
            const okLater = confirm(
              '⚠️ ยังตัดคูปองไม่ครบ (' + lblA + ' ค้าง ' + remA + ' ใบ / ' + lblB + ' ค้าง ' + remB + ' ใบ)\n\n' +
              'ต้องการ "ตัดคูปองภายหลัง" และยืนยันจบแมตช์เลยหรือไม่?\n' +
              '(กด "ยกเลิก" เพื่อกลับไปกดตัดคูปองก่อน)'
            );
            if (!okLater) return;
          }
        }
        return origEnd.apply(this, arguments);
      };
      window.confirmEndMatchAction._ucWrapped = true;
    }
  });
})();