/* ============================================================================
   BAD WEB — umpire-coupon.js
   หน้าต่างตัดคูปองลูกแบดอัตโนมัติหลังกรรมการกดจบแมตช์ (ไม่สลับแท็บ)
   ============================================================================ */
(function() {
  let UC_STATE = {
    matchId: '',
    queueNo: '',
    shuttles: 1,
    teamA: '',
    teamB: '',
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

  function ucGetQueueNo_(m) {
    if (!m) return '-';
    if (m.queueOrder && Number(m.queueOrder) > 0) return Number(m.queueOrder);
    if (typeof buildSortedMatchNoMap_ === 'function') {
      const mp = buildSortedMatchNoMap_(DB.matches || []).map;
      if (mp[String(m.matchId)]) return mp[String(m.matchId)];
    }
    return '-';
  }

  function ucEnsureModal_() {
    if (document.getElementById('umpireCouponModal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'umpireCouponModal';
    wrap.className = 'modal-backdrop';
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
          '<button type="button" class="btn btn-primary" style="min-height:42px; padding:0 20px;" onclick="closeUmpireCouponModal()">✅ เสร็จสิ้น / ปิดหน้าต่าง</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
  }

  function ucBuildSideBoxHtml_(side, accentColor, label) {
    return (
      '<div style="background:#020617; border:1px solid #1e293b; border-top:3px solid ' + accentColor + '; border-radius:14px; padding:14px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">' +
          '<b style="color:' + accentColor + '; font-size:0.9rem;">' + label + '</b>' +
          '<span id="ucStatus' + side + '" style="font-size:0.72rem; font-weight:800; padding:2px 8px; border-radius:999px; background:#1e293b; color:#cbd5e1;">รอตัดคูปอง</span>' +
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
  }

  window.openUmpireCouponModal = function(matchId) {
    ucEnsureModal_();
    ucHideAlert_();
    const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(matchId); });
    if (!m) return;
    const st = (typeof safeParseState === 'function') ? safeParseState(m.liveJson) : {};
    const shuttles = (typeof getShuttleCount_ === 'function') ? getShuttleCount_(st) : 1;
    const qNo = ucGetQueueNo_(m);

    UC_STATE = {
      matchId: m.matchId,
      queueNo: qNo,
      shuttles: shuttles,
      teamA: (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(m.teamA) : (m.teamA || 'ฝ่าย A'),
      teamB: (typeof stripSeedBadge_ === 'function') ? stripSeedBadge_(m.teamB) : (m.teamB || 'ฝ่าย B'),
      paidA: 0,
      paidB: 0,
      ownerA: null,
      ownerB: null
    };

    document.getElementById('ucModalTitle').textContent = '🎟️ ตัดคูปองลูกแบด — คิวที่ ' + qNo;
    document.getElementById('ucModalSub').textContent = 'ลูกแบดที่ใช้จริง: ' + shuttles + ' ลูก (ฝ่ายละ ' + shuttles + ' คูปอง)';
    document.getElementById('ucTeamNameA').textContent = UC_STATE.teamA;
    document.getElementById('ucTeamNameB').textContent = UC_STATE.teamB;

    ['A', 'B'].forEach(function(side) {
      document.getElementById('ucPhone' + side).value = '';
      document.getElementById('ucQty' + side).value = Math.max(1, shuttles);
      const ow = document.getElementById('ucOwner' + side);
      ow.style.display = 'none';
      ow.innerHTML = '';
    });

    ucUpdateStatusBadges_();
    openModal('umpireCouponModal');
  };

  window.closeUmpireCouponModal = function() {
    closeModal('umpireCouponModal');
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
    const phone = ucCleanPhone_(document.getElementById('ucPhone' + side).value);
    const qty = parseInt(document.getElementById('ucQty' + side).value || '0', 10) || 0;
    if (!phone || qty <= 0) {
      ucShowAlert_('กรุณากรอกเบอร์โทรศัพท์และจำนวนคูปองของฝ่าย ' + side, false);
      return;
    }

    // ถ้ายังไม่เคยกดตรวจ ให้ตรวจก่อนเพื่อแสดงชื่อและยอดคงเหลือ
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
        p_note: 'ตัดคูปองฝ่าย ' + side + ' (คิวที่ ' + UC_STATE.queueNo + ')'
      });
      if (error) throw error;

      if (side === 'A') UC_STATE.paidA += data.deducted;
      else UC_STATE.paidB += data.deducted;

      ucUpdateStatusBadges_();
      await window.ucLookupSide(side);

      const remain = Math.max(0, UC_STATE.shuttles - (side === 'A' ? UC_STATE.paidA : UC_STATE.paidB));
      if (remain > 0) document.getElementById('ucQty' + side).value = remain;

      ucShowAlert_('✅ ตัดคูปองฝ่าย ' + side + ' (' + data.owner_name + ') -' + data.deducted + ' ใบ เรียบร้อย (คงเหลือ ' + data.balance + ' ใบ)', true);
    } catch (err) {
      ucShowAlert_('ตัดคูปองไม่สำเร็จ: ' + (err.message || err), false);
    } finally {
      btn.disabled = false;
      btn.textContent = '✂️ ตัดคูปอง';
    }
  };

  // เชื่อมเข้ากับ confirmEndMatchAction อัตโนมัติ (เด้งหน้าต่างตัดคูปองทันทีหลังจบแมตช์)
  window.addEventListener('DOMContentLoaded', function() {
    if (typeof window.confirmEndMatchAction === 'function' && !window.confirmEndMatchAction._ucWrapped) {
      const origEnd = window.confirmEndMatchAction;
      window.confirmEndMatchAction = function() {
        const curId = (typeof activeUmpireMatchId !== 'undefined') ? activeUmpireMatchId : '';
        const reason = (document.getElementById('endMatchReasonSelect') || {}).value || '';
        const res = origEnd.apply(this, arguments);

        if (curId && reason !== 'Walkover') {
          const m = (DB.matches || []).find(function(x) { return String(x.matchId) === String(curId); });
          if (m && m.status === 'Finished') {
            const st = (typeof safeParseState === 'function') ? safeParseState(m.liveJson) : {};
            const shuttles = (typeof getShuttleCount_ === 'function') ? getShuttleCount_(st) : 0;
            if (shuttles > 0) {
              setTimeout(function() { window.openUmpireCouponModal(curId); }, 220);
            }
          }
        }
        return res;
      };
      window.confirmEndMatchAction._ucWrapped = true;
    }
  });
})();