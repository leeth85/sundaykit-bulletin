(function () {
  const FONT_KEY = "bulletin_hub_font_scale_v1";
  const CFG = Object.assign(
    {
      supabaseUrl: "",
      supabasePublishableKey: "",
      freeAiUploadLimit: 4,
      upgradeUrl: "https://sundaykit-platform.vercel.app/"
    },
    window.SUNDAYKIT_CONFIG || {}
  );

  let churchSlug = "beth-eden";
  let originalData = null;
  let data = null;
  let draft = null;
  let fontScale = parseFloat(localStorage.getItem(FONT_KEY) || "1");
  let adminUnlocked = false;
  let enteredPin = "";
  let aiUsage = { plan: "free", aiUploadsUsed: 0, freeUploadLimit: CFG.freeAiUploadLimit || 4 };

  function isSupabaseConfigured() {
    return !!(CFG.supabaseUrl && CFG.supabasePublishableKey);
  }

  function aiUsageStorageKey() {
    return `bulletin_ai_usage_${churchSlug}_v1`;
  }

  function getLocalAiUsage() {
    try {
      const raw = localStorage.getItem(aiUsageStorageKey());
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return {
      plan: (data && data.settings && data.settings.plan) || "free",
      aiUploadsUsed: 0,
      freeUploadLimit: CFG.freeAiUploadLimit || 4
    };
  }

  function saveLocalAiUsage(usage) {
    localStorage.setItem(aiUsageStorageKey(), JSON.stringify(usage));
  }

  function getOrCreateDeviceId() {
    const key = "sundaykit_device_id_v1";
    let id = localStorage.getItem(key);
    if (!id) {
      id = "dev_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
      localStorage.setItem(key, id);
    }
    return id;
  }

  function syncCheckinToSupabase(entry) {
    if (!isSupabaseConfigured() || !data) return;
    fetch(`${CFG.supabaseUrl.replace(/\/$/, "")}/functions/v1/checkin-attendance`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: CFG.supabasePublishableKey,
        Authorization: `Bearer ${CFG.supabasePublishableKey}`
      },
      body: JSON.stringify({
        action: "checkin",
        slug: churchSlug,
        serviceDate: data.service.date,
        deviceId: getOrCreateDeviceId(),
        name: entry.name,
        isNamed: entry.isNamed,
        count: entry.count,
        source: entry.source
      })
    }).catch(() => {});
  }

  function storageKey() {
    return `bulletin_data_${churchSlug}_v1`;
  }

  function notesKey() {
    return `bulletin_notes_${churchSlug}_v1`;
  }

  function memberProfileKey() {
    return `bulletin_member_profile_${churchSlug}_v1`;
  }

  function attendanceLogKey() {
    const d = (data && data.service && data.service.date) || "today";
    return `bulletin_att_log_${churchSlug}_${d}_v1`;
  }

  function deviceCheckinKey() {
    const d = (data && data.service && data.service.date) || "today";
    return `bulletin_device_ci_${churchSlug}_${d}_v1`;
  }

  function getMemberProfile() {
    try {
      const raw = localStorage.getItem(memberProfileKey());
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return { name: "", count: 1 };
  }

  function saveMemberProfile(profile) {
    localStorage.setItem(memberProfileKey(), JSON.stringify(profile));
  }

  function getAttendanceLog() {
    try {
      const raw = localStorage.getItem(attendanceLogKey());
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return { manualCount: 0, entries: [] };
  }

  function saveAttendanceLog(log) {
    localStorage.setItem(attendanceLogKey(), JSON.stringify(log));
  }

  function getDeviceCheckinId() {
    return localStorage.getItem(deviceCheckinKey());
  }

  function formatTimeNow() {
    return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function sendWebhookIfConfigured(entry) {
    const url = data && data.settings && data.settings.attendanceWebhookUrl;
    if (!url) return;
    try {
      fetch(url, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          church: churchSlug,
          churchName: data.church.name,
          serviceDate: data.service.date,
          ...entry
        })
      }).catch(() => {});
    } catch (e) {}
  }

  function performCheckIn(source = "1-Tap") {
    const log = getAttendanceLog();
    const profile = getMemberProfile();
    const existingId = getDeviceCheckinId();

    if (existingId) {
      const found = log.entries.find((e) => e.id === existingId);
      if (found) {
        renderCheckinBar();
        return false; // Already checked in today (deduplicated)
      }
    }

    const newId = "ci_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    const entry = {
      id: newId,
      name: profile.name || "Anonymous Tap",
      isNamed: !!profile.name,
      count: Math.max(1, parseInt(profile.count, 10) || 1),
      time: formatTimeNow(),
      source
    };

    log.entries.unshift(entry);
    saveAttendanceLog(log);
    localStorage.setItem(deviceCheckinKey(), newId);
    sendWebhookIfConfigured(entry);
    syncCheckinToSupabase(entry);
    renderCheckinBar();
    return true;
  }

  function updateCurrentCheckIn(updates) {
    const id = getDeviceCheckinId();
    if (!id) return;
    const log = getAttendanceLog();
    const entry = log.entries.find((e) => e.id === id);
    if (!entry) return;
    Object.assign(entry, updates);
    saveAttendanceLog(log);
    sendWebhookIfConfigured(entry);
    syncCheckinToSupabase(entry);
    renderCheckinBar();
  }

  function renderCheckinBar() {
    const bar = document.getElementById("checkinBar");
    if (!bar || !data) return;
    const id = getDeviceCheckinId();
    const log = getAttendanceLog();
    const entry = id ? log.entries.find((e) => e.id === id) : null;

    const icon = document.getElementById("checkinIcon");
    const title = document.getElementById("checkinTitle");
    const sub = document.getElementById("checkinSub");
    const actionBtn = document.getElementById("checkinActionBtn");
    const controls = document.getElementById("checkinControls");
    const countVal = document.getElementById("partyCountVal");
    const nameBtnLabel = document.getElementById("nameBtnLabel");

    if (entry) {
      bar.classList.add("checked-in");
      icon.innerHTML = '<i class="fa-solid fa-check"></i>';
      const who = entry.isNamed ? entry.name : "Anonymous";
      title.textContent = `Checked in for ${data.service.date}!`;
      sub.textContent = `${who} · ${entry.count} ${entry.count === 1 ? "person" : "people"} (${entry.source})`;
      actionBtn.classList.add("hidden");
      controls.classList.remove("hidden");
      countVal.textContent = String(entry.count);
      nameBtnLabel.textContent = entry.isNamed ? `Edit Name (${entry.name})` : "Save My Name (1-time)";
    } else {
      bar.classList.remove("checked-in");
      icon.innerHTML = '<i class="fa-solid fa-wifi"></i>';
      title.textContent = "Sunday Attendance Check-In";
      sub.textContent = "Tap once — no form required";
      actionBtn.classList.remove("hidden");
      controls.classList.add("hidden");
      document.getElementById("nameSaveDrawer").classList.add("hidden");
    }
  }

  function renderAdminAttendance() {
    const log = getAttendanceLog();
    const digitalCount = log.entries.reduce((sum, e) => sum + (parseInt(e.count, 10) || 1), 0);
    const manualCount = parseInt(log.manualCount, 10) || 0;
    const total = digitalCount + manualCount;

    document.getElementById("attTotalNum").textContent = String(total);
    document.getElementById("attDigitalNum").textContent = String(digitalCount);
    document.getElementById("attManualNum").textContent = String(manualCount);
    document.getElementById("editManualHeadcount").value = manualCount;

    const baseUrl = window.location.origin + window.location.pathname;
    document.getElementById("nfcStickerUrlDisplay").value = `${baseUrl}?church=${churchSlug}&tap=1`;
    document.getElementById("editWebhookUrl").value = (draft && draft.settings && draft.settings.attendanceWebhookUrl) || "";

    const listEl = document.getElementById("collectedNamesList");
    if (!log.entries.length) {
      listEl.innerHTML = `<div class="field-hint" style="padding: 8px 0;">No check-ins recorded yet today. Tap "+ Demo Taps" above to preview how collected names look!</div>`;
      return;
    }

    listEl.innerHTML = log.entries
      .map(
        (e, idx) => `
          <div class="collected-row">
            <div class="collected-row-main">
              <strong>${escapeHtml(e.name)}</strong>
              <span>${escapeHtml(e.time)} · ${escapeHtml(e.source)}${e.isNamed ? " · Saved Profile" : ""}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="collected-badge">${e.count} ${e.count === 1 ? "person" : "people"}</span>
              <button type="button" class="tiny-btn danger" data-del-att="${idx}" title="Remove">×</button>
            </div>
          </div>
        `
      )
      .join("");
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function saveData() {
    localStorage.setItem(storageKey(), JSON.stringify(data));
  }

  function applyFontScale() {
    fontScale = Math.min(1.35, Math.max(0.85, Math.round(fontScale * 100) / 100));
    document.documentElement.style.setProperty("--font-scale", String(fontScale));
    localStorage.setItem(FONT_KEY, String(fontScale));
  }

  function applyChurchTheme() {
    if (data.church.themeColor) {
      document.documentElement.style.setProperty("--primary", data.church.themeColor);
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", data.church.themeColor);
    }
    if (data.church.themeColorDark) {
      document.documentElement.style.setProperty("--primary-dark", data.church.themeColorDark);
    }
    document.title = `${data.church.shortName || data.church.name} · Digital Bulletin`;
  }

  function showToast(msg) {
    const toast = document.getElementById("toast");
    toast.textContent = msg;
    toast.classList.remove("hidden");
    setTimeout(() => toast.classList.add("hidden"), 2400);
  }

  function switchTab(tabName) {
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));

    const panel = document.getElementById(`tab-${tabName}`);
    const navBtn = document.querySelector(`.nav-item[data-tab="${tabName}"]`);
    if (panel) panel.classList.add("active");
    if (navBtn) navBtn.classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function switchAdminTab(tabName) {
    document.querySelectorAll(".admin-tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".admin-pane").forEach((p) => p.classList.remove("active"));
    const btn = document.querySelector(`.admin-tab-btn[data-admin-tab="${tabName}"]`);
    const pane = document.getElementById(`admin-pane-${tabName}`);
    if (btn) btn.classList.add("active");
    if (pane) pane.classList.add("active");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function responsiveToText(arr) {
    if (!arr || !arr.length) return "";
    return arr.map((r) => `${r.role}: ${r.text}`).join("\n");
  }

  function textToResponsive(text) {
    const lines = String(text || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return undefined;
    return lines.map((line) => {
      const m = line.match(/^(L|C|All|Leader|Congregation)\s*:\s*(.*)$/i);
      if (m) {
        let role = m[1];
        if (/^leader$/i.test(role)) role = "L";
        if (/^congregation$/i.test(role)) role = "C";
        if (/^all$/i.test(role)) role = "All";
        return { role: role.toUpperCase() === "ALL" ? "All" : role.toUpperCase(), text: m[2] };
      }
      return { role: "L", text: line };
    });
  }

  function versesToText(verses) {
    return (verses || []).map((v) => `${v.num} ${v.text}`).join("\n");
  }

  function textToVerses(text) {
    return String(text || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const m = line.match(/^(\d+)\s+(.*)$/);
        return m ? { num: m[1], text: m[2] } : { num: "", text: line };
      });
  }

  function resolveChurchLogo(church) {
    if (church && church.logo) return church.logo;
    const combined = `${(church && church.name) || ""} ${(church && church.shortName) || ""}`;
    if (/\bUMC\b|United Methodist/i.test(combined)) {
      return "assets/umc-cross-and-flame.svg";
    }
    return "";
  }

  function renderAll() {
    applyChurchTheme();

    // Header & Logo
    const logoUrl = resolveChurchLogo(data.church);
    const logoMarkup = logoUrl
      ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(data.church.shortName || data.church.name)} logo" class="umc-logo-img" />`
      : `<i class="fa-solid fa-church"></i>`;
    const headerLogoEl = document.getElementById("headerChurchLogo");
    if (headerLogoEl) headerLogoEl.innerHTML = logoMarkup;
    const infoLogoEl = document.getElementById("infoChurchLogo");
    if (infoLogoEl) infoLogoEl.innerHTML = logoUrl ? logoMarkup : "";

    document.getElementById("headerChurchName").textContent = data.church.shortName;
    document.getElementById("headerDate").textContent = data.service.date;

    // Hero
    document.getElementById("heroSeason").textContent = data.service.season;
    document.getElementById("heroOccasion").textContent = data.service.occasion;
    document.getElementById("heroTitle").textContent = data.service.sermonTitle;
    document.getElementById("heroScripture").textContent = data.service.scriptureRef;
    document.getElementById("heroPreacher").textContent = data.service.preacher;
    document.getElementById("worshipTimeBadge").textContent = data.service.worshipTimeBadge || "Worship";

    // Welcome & Visitor
    document.getElementById("welcomeStrip").textContent = data.church.welcomeNote;
    document.getElementById("visitorWelcomeBox").textContent = data.church.visitorNote;

    // Order of Worship
    const orderEl = document.getElementById("worshipOrderList");
    orderEl.innerHTML = (data.worshipOrder || [])
      .map((item) => {
        const jumpBtn = item.jumpTab
          ? `<button class="jump-pill" data-jump="${item.jumpTab}">${escapeHtml(item.jumpLabel || "View ›")}</button>`
          : "";
        const detail = item.detail ? `<div class="worship-detail">${escapeHtml(item.detail)}</div>` : "";
        const leader = item.leader ? `<div class="worship-leader">${escapeHtml(item.leader)}</div>` : "";
        const unison = item.unison ? `<div class="unison-box">${escapeHtml(item.unison)}</div>` : "";
        const responsive =
          item.responsive && item.responsive.length
            ? `<div class="responsive-box">${item.responsive
                .map(
                  (r) =>
                    `<div class="resp-line ${r.role === "C" || r.role === "All" ? "cong" : ""}">
                      <span class="resp-role">${escapeHtml(r.role)}:</span> ${escapeHtml(r.text)}
                    </div>`
                )
                .join("")}</div>`
            : "";
        return `
          <div class="worship-item">
            <div class="worship-top">
              <div>
                <div class="worship-title">${escapeHtml(item.title)}</div>
                ${detail}
                ${leader}
              </div>
              ${jumpBtn}
            </div>
            ${unison}
            ${responsive}
          </div>
        `;
      })
      .join("");

    // Home Announcements Preview (top 3)
    const previewEl = document.getElementById("homeAnnouncementsPreview");
    previewEl.innerHTML = (data.announcements || [])
      .slice(0, 3)
      .map(
        (a) => `
          <div class="preview-item">
            <strong>${escapeHtml(a.title)}</strong>
            <p>${escapeHtml(a.body.length > 125 ? a.body.slice(0, 125) + "…" : a.body)}</p>
          </div>
        `
      )
      .join("");

    // Church Info
    document.getElementById("infoChurchName").textContent = data.church.name;
    document.getElementById("infoAddress").textContent = data.church.address;
    document.getElementById("infoSchedule").textContent = data.service.timeSummary;
    document.getElementById("infoPhoneLink").href = data.church.phoneHref || `tel:${data.church.phone}`;
    document.getElementById("infoPhoneText").textContent = data.church.phone;
    document.getElementById("infoEmailLink").href = `mailto:${data.church.email}`;
    document.getElementById("infoWebLink").href = data.church.websiteHref || "#";
    document.getElementById("infoMission").textContent = data.church.mission;

    // Powered By Footer
    document.getElementById("poweredByFooter").classList.toggle("hidden", !data.settings.showPoweredBy);

    // Sermon Tab
    document.getElementById("sermonTabTitle").textContent = data.service.sermonTitle;
    document.getElementById("sermonTabMeta").textContent = `${data.service.preacher} · ${data.service.date}`;
    document.getElementById("scriptureCardsContainer").innerHTML = (data.scriptures || [])
      .map(
        (sc) => `
          <div class="card scripture-card">
            <h3><i class="fa-solid fa-book-open"></i> ${escapeHtml(sc.reference)}</h3>
            ${(sc.verses || [])
              .map(
                (v) =>
                  `<p class="verse-p">${v.num ? `<span class="verse-num">${escapeHtml(v.num)}</span>` : ""}${escapeHtml(
                    v.text
                  )}</p>`
              )
              .join("")}
          </div>
        `
      )
      .join("");

    // Hymns Tab
    document.getElementById("hymnsContainer").innerHTML = (data.hymns || [])
      .map(
        (h) => `
          <div class="card">
            <div class="hymn-slot">${escapeHtml(h.slot)}</div>
            <h3 class="hymn-title">${escapeHtml(h.title)}</h3>
            <div class="hymn-meta">${escapeHtml(h.hymnal)}${h.leaders ? " · " + escapeHtml(h.leaders) : ""}</div>
            <div class="hymn-lyrics">${escapeHtml(h.lyrics)}</div>
          </div>
        `
      )
      .join("");

    // News Tab
    document.getElementById("weeklyScheduleHeading").textContent = `This Week at ${data.church.shortName}`;
    document.getElementById("weeklyScheduleContainer").innerHTML = (data.weeklySchedule || [])
      .map(
        (d) => `
          <div class="schedule-day">
            <div class="schedule-day-title">${escapeHtml(d.day)}</div>
            ${d.subtitle ? `<div class="schedule-day-sub">${escapeHtml(d.subtitle)}</div>` : ""}
            <ul>${(d.items || []).map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>
          </div>
        `
      )
      .join("");

    document.getElementById("fullAnnouncementsContainer").innerHTML = (data.announcements || [])
      .map(
        (a) => `
          <div class="ann-item">
            <h4>${escapeHtml(a.title)}</h4>
            <p>${escapeHtml(a.body)}</p>
          </div>
        `
      )
      .join("");

    document.getElementById("thankYouList").innerHTML = (data.thankYous || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");

    // Family Tab — Prayers
    const prayersCard = document.getElementById("prayersSectionCard");
    prayersCard.classList.toggle("hidden", !data.settings.showPrayers);
    document.getElementById("prayersContainer").innerHTML = `
      <div class="prayer-group">
        <h4>Health &amp; Continued Healing</h4>
        <div class="prayer-tags">
          ${(data.prayers.healing || []).map((n) => `<span class="prayer-tag">${escapeHtml(n)}</span>`).join("")}
        </div>
      </div>
      <div class="prayer-group">
        <h4>Sympathy, Strength &amp; Comfort</h4>
        <ul class="prayer-note-list">
          ${(data.prayers.sympathy || []).map((n) => `<li>${escapeHtml(n)}</li>`).join("")}
        </ul>
      </div>
      <div class="prayer-group">
        <h4>Assisted Living, Continuing Care &amp; Shut-ins</h4>
        <div class="prayer-tags">
          ${(data.prayers.assistedLiving || []).map((n) => `<span class="prayer-tag">${escapeHtml(n)}</span>`).join("")}
        </div>
      </div>
    `;

    // Family Tab — Worship Teams
    document.getElementById("worshipTeamsContainer").innerHTML = `
      <div class="team-box">
        <h4>${escapeHtml(data.worshipTeams.thisWeekLabel)}</h4>
        ${(data.worshipTeams.thisWeek || [])
          .map((m) => `<div class="kv-row"><span>${escapeHtml(m.role)}</span><span>${escapeHtml(m.name)}</span></div>`)
          .join("")}
      </div>
      <div class="team-box">
        <h4>${escapeHtml(data.worshipTeams.nextWeekLabel)}</h4>
        ${(data.worshipTeams.nextWeek || [])
          .map((m) => `<div class="kv-row"><span>${escapeHtml(m.role)}</span><span>${escapeHtml(m.name)}</span></div>`)
          .join("")}
      </div>
    `;

    // Family Tab — Birthdays & Anniversaries
    document.getElementById("celebrationsContainer").innerHTML = `
      <div class="team-box" style="margin-top: 8px;">
        <h4>Birthdays</h4>
        ${(data.celebrations.birthdays || [])
          .map((b) => `<div class="kv-row"><span>${escapeHtml(b.name)}</span><span>${escapeHtml(b.date)}</span></div>`)
          .join("")}
        <h4 style="margin-top: 10px;">Anniversaries</h4>
        <div class="kv-row"><span>This Week</span><span>${escapeHtml(data.celebrations.anniversaries)}</span></div>
      </div>
    `;

    // Family Tab — Attendance & Giving
    const statsCard = document.getElementById("statsSectionCard");
    statsCard.classList.toggle("hidden", !data.settings.showGiving);
    document.getElementById("statsContainer").innerHTML = `
      <div class="team-box" style="margin-top: 8px;">
        <h4>Attendance (${escapeHtml(data.attendance.date)})</h4>
        <div class="kv-row"><span>Worship</span><span>${escapeHtml(data.attendance.worship)}</span></div>
        <div class="kv-row"><span>Sunday School Teachers</span><span>${escapeHtml(data.attendance.sundaySchoolTeachers)}</span></div>
        <div class="kv-row"><span>Sunday School Students</span><span>${escapeHtml(data.attendance.sundaySchoolStudents)}</span></div>
      </div>
      <div class="team-box" style="margin-top: 10px;">
        <h4>Giving Back to the Lord (${escapeHtml(data.giving.date)})</h4>
        ${(data.giving.items || [])
          .map((g) => `<div class="kv-row"><span>${escapeHtml(g.label)}</span><span>${escapeHtml(g.amount)}</span></div>`)
          .join("")}
        <div class="kv-row stats-total-row"><span>TOTAL</span><span>${escapeHtml(data.giving.total)}</span></div>
      </div>
    `;

    // Family Tab — Staff
    document.getElementById("staffContainer").innerHTML = (data.staff || [])
      .map((s) => `<div class="kv-row"><span>${escapeHtml(s.role)}</span><span>${escapeHtml(s.name)}</span></div>`)
      .join("");
  }

  // ==================== ADMIN EDITOR RENDERING ====================

  function populateAdminForm() {
    draft = clone(data);

    document.getElementById("editDate").value = draft.service.date || "";
    document.getElementById("editSeason").value = draft.service.season || "";
    document.getElementById("editOccasion").value = draft.service.occasion || "";
    document.getElementById("editSermonTitle").value = draft.service.sermonTitle || "";
    document.getElementById("editPreacher").value = draft.service.preacher || "";
    document.getElementById("editScriptureRef").value = draft.service.scriptureRef || "";
    document.getElementById("editTimeSummary").value = draft.service.timeSummary || "";
    document.getElementById("editWelcomeNote").value = draft.church.welcomeNote || "";
    document.getElementById("editVisitorNote").value = draft.church.visitorNote || "";

    renderAdminAiUpload();
    renderAdminWorshipList();
    renderAdminAttendance();
    renderAdminScriptureList();
    renderAdminHymnList();
    renderAdminScheduleList();
    renderAdminAnnouncementsList();
    document.getElementById("editThankYous").value = (draft.thankYous || []).join("\n");

    document.getElementById("toggleShowPrayers").checked = !!draft.settings.showPrayers;
    document.getElementById("toggleShowGiving").checked = !!draft.settings.showGiving;

    document.getElementById("editPrayersHealing").value = (draft.prayers.healing || []).join("\n");
    document.getElementById("editPrayersSympathy").value = (draft.prayers.sympathy || []).join("\n");
    document.getElementById("editPrayersAssisted").value = (draft.prayers.assistedLiving || []).join("\n");

    document.getElementById("editThisWeekLabel").value = draft.worshipTeams.thisWeekLabel || "";
    document.getElementById("editTeamLeader").value = (draft.worshipTeams.thisWeek[0] && draft.worshipTeams.thisWeek[0].name) || "";
    document.getElementById("editTeamLiturgist").value = (draft.worshipTeams.thisWeek[1] && draft.worshipTeams.thisWeek[1].name) || "";
    document.getElementById("editTeamGreeter").value = (draft.worshipTeams.thisWeek[2] && draft.worshipTeams.thisWeek[2].name) || "";
    document.getElementById("editTeamUshers").value = (draft.worshipTeams.thisWeek[3] && draft.worshipTeams.thisWeek[3].name) || "";

    document.getElementById("editNextWeekLabel").value = draft.worshipTeams.nextWeekLabel || "";
    document.getElementById("editNextLeader").value = (draft.worshipTeams.nextWeek[0] && draft.worshipTeams.nextWeek[0].name) || "";
    document.getElementById("editNextLiturgist").value = (draft.worshipTeams.nextWeek[1] && draft.worshipTeams.nextWeek[1].name) || "";
    document.getElementById("editNextGreeter").value = (draft.worshipTeams.nextWeek[2] && draft.worshipTeams.nextWeek[2].name) || "";
    document.getElementById("editNextUshers").value = (draft.worshipTeams.nextWeek[3] && draft.worshipTeams.nextWeek[3].name) || "";

    document.getElementById("editBirthdays").value = (draft.celebrations.birthdays || [])
      .map((b) => `${b.name} | ${b.date}`)
      .join("\n");
    document.getElementById("editAnniversaries").value = draft.celebrations.anniversaries || "";

    document.getElementById("editStatsDate").value = draft.attendance.date || "";
    document.getElementById("editAttendanceWorship").value = draft.attendance.worship || 0;
    document.getElementById("editAttendanceTeachers").value = draft.attendance.sundaySchoolTeachers || 0;
    document.getElementById("editAttendanceStudents").value = draft.attendance.sundaySchoolStudents || 0;
    document.getElementById("editGivingItems").value = (draft.giving.items || [])
      .map((g) => `${g.label} | ${g.amount}`)
      .join("\n");
    document.getElementById("editGivingTotal").value = draft.giving.total || "";
  }

  function renderAdminWorshipList(openIdx = -1) {
    const el = document.getElementById("adminWorshipList");
    el.innerHTML = draft.worshipOrder
      .map((item, idx) => {
        const isOpen = idx === openIdx;
        return `
          <div class="admin-item-card" data-worship-idx="${idx}">
            <div class="admin-item-head" data-toggle-card>
              <span class="admin-item-head-title">${idx + 1}. ${escapeHtml(item.title || "(Untitled)")}</span>
              <div class="admin-item-controls">
                <button type="button" class="tiny-btn" data-move-worship="${idx}:-1" title="Move up">↑</button>
                <button type="button" class="tiny-btn" data-move-worship="${idx}:1" title="Move down">↓</button>
                <button type="button" class="tiny-btn" data-toggle-card>Edit</button>
                <button type="button" class="tiny-btn danger" data-del-worship="${idx}">×</button>
              </div>
            </div>
            <div class="admin-item-fields ${isOpen ? "" : "collapsed"}">
              <label>Order Title <input type="text" data-w-field="title" value="${escapeHtml(item.title || "")}" /></label>
              <label>Subtitle / Hymn / Song Detail <input type="text" data-w-field="detail" value="${escapeHtml(item.detail || "")}" /></label>
              <label>Leader / Choir <input type="text" data-w-field="leader" value="${escapeHtml(item.leader || "")}" /></label>
              <label>Unison Prayer / Spoken Text (optional)
                <textarea rows="3" data-w-field="unison">${escapeHtml(item.unison || "")}</textarea>
              </label>
              <label>Responsive Reading (optional — start lines with L:, C:, or All:)
                <textarea rows="5" data-w-field="responsive">${escapeHtml(responsiveToText(item.responsive))}</textarea>
              </label>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function syncWorshipCardsToDraft() {
    const cards = document.querySelectorAll("#adminWorshipList .admin-item-card");
    cards.forEach((card, idx) => {
      if (!draft.worshipOrder[idx]) return;
      const item = draft.worshipOrder[idx];
      item.title = card.querySelector('[data-w-field="title"]').value.trim();
      const detail = card.querySelector('[data-w-field="detail"]').value.trim();
      const leader = card.querySelector('[data-w-field="leader"]').value.trim();
      const unison = card.querySelector('[data-w-field="unison"]').value.trim();
      const respText = card.querySelector('[data-w-field="responsive"]').value.trim();

      if (detail) item.detail = detail;
      else delete item.detail;
      if (leader) item.leader = leader;
      else delete item.leader;
      if (unison) item.unison = unison;
      else delete item.unison;

      const parsedResp = textToResponsive(respText);
      if (parsedResp) item.responsive = parsedResp;
      else delete item.responsive;
    });
  }

  function renderAdminScriptureList(openIdx = -1) {
    const el = document.getElementById("adminScriptureList");
    el.innerHTML = draft.scriptures
      .map((sc, idx) => {
        const isOpen = idx === openIdx;
        return `
          <div class="admin-item-card" data-sc-idx="${idx}">
            <div class="admin-item-head" data-toggle-card>
              <span class="admin-item-head-title">${escapeHtml(sc.reference || "(New Passage)")}</span>
              <div class="admin-item-controls">
                <button type="button" class="tiny-btn" data-toggle-card>Edit</button>
                <button type="button" class="tiny-btn danger" data-del-scripture="${idx}">×</button>
              </div>
            </div>
            <div class="admin-item-fields ${isOpen ? "" : "collapsed"}">
              <label>Reference <input type="text" data-sc-field="reference" value="${escapeHtml(sc.reference || "")}" /></label>
              <label>Verses (one per line, e.g. "12 The righteous...")
                <textarea rows="5" data-sc-field="verses">${escapeHtml(versesToText(sc.verses))}</textarea>
              </label>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function syncScripturesToDraft() {
    const cards = document.querySelectorAll("#adminScriptureList .admin-item-card");
    cards.forEach((card, idx) => {
      if (!draft.scriptures[idx]) return;
      draft.scriptures[idx].reference = card.querySelector('[data-sc-field="reference"]').value.trim();
      draft.scriptures[idx].verses = textToVerses(card.querySelector('[data-sc-field="verses"]').value);
    });
  }

  function renderAdminHymnList(openIdx = -1) {
    const el = document.getElementById("adminHymnList");
    el.innerHTML = draft.hymns
      .map((h, idx) => {
        const isOpen = idx === openIdx;
        return `
          <div class="admin-item-card" data-hymn-idx="${idx}">
            <div class="admin-item-head" data-toggle-card>
              <span class="admin-item-head-title">${escapeHtml(h.slot || "Hymn")}: ${escapeHtml(h.title || "(Untitled)")}</span>
              <div class="admin-item-controls">
                <button type="button" class="tiny-btn" data-toggle-card>Edit</button>
                <button type="button" class="tiny-btn danger" data-del-hymn="${idx}">×</button>
              </div>
            </div>
            <div class="admin-item-fields ${isOpen ? "" : "collapsed"}">
              <label>Slot (e.g. Opening Praise) <input type="text" data-h-field="slot" value="${escapeHtml(h.slot || "")}" /></label>
              <label>Title <input type="text" data-h-field="title" value="${escapeHtml(h.title || "")}" /></label>
              <label>Hymnal # &amp; Verses <input type="text" data-h-field="hymnal" value="${escapeHtml(h.hymnal || "")}" /></label>
              <label>Leaders / Choir <input type="text" data-h-field="leaders" value="${escapeHtml(h.leaders || "")}" /></label>
              <label>Lyrics <textarea rows="5" data-h-field="lyrics">${escapeHtml(h.lyrics || "")}</textarea></label>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function syncHymnsToDraft() {
    const cards = document.querySelectorAll("#adminHymnList .admin-item-card");
    cards.forEach((card, idx) => {
      if (!draft.hymns[idx]) return;
      draft.hymns[idx].slot = card.querySelector('[data-h-field="slot"]').value.trim();
      draft.hymns[idx].title = card.querySelector('[data-h-field="title"]').value.trim();
      draft.hymns[idx].hymnal = card.querySelector('[data-h-field="hymnal"]').value.trim();
      draft.hymns[idx].leaders = card.querySelector('[data-h-field="leaders"]').value.trim();
      draft.hymns[idx].lyrics = card.querySelector('[data-h-field="lyrics"]').value.trim();
    });
  }

  function renderAdminScheduleList(openIdx = -1) {
    const el = document.getElementById("adminScheduleList");
    el.innerHTML = draft.weeklySchedule
      .map((d, idx) => {
        const isOpen = idx === openIdx;
        return `
          <div class="admin-item-card" data-sched-idx="${idx}">
            <div class="admin-item-head" data-toggle-card>
              <span class="admin-item-head-title">${escapeHtml(d.day || "(New Day)")}</span>
              <div class="admin-item-controls">
                <button type="button" class="tiny-btn" data-toggle-card>Edit</button>
                <button type="button" class="tiny-btn danger" data-del-sched="${idx}">×</button>
              </div>
            </div>
            <div class="admin-item-fields ${isOpen ? "" : "collapsed"}">
              <label>Day / Date <input type="text" data-s-field="day" value="${escapeHtml(d.day || "")}" /></label>
              <label>Subtitle (optional) <input type="text" data-s-field="subtitle" value="${escapeHtml(d.subtitle || "")}" /></label>
              <label>Events (one per line) <textarea rows="3" data-s-field="items">${escapeHtml((d.items || []).join("\n"))}</textarea></label>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function syncScheduleToDraft() {
    const cards = document.querySelectorAll("#adminScheduleList .admin-item-card");
    cards.forEach((card, idx) => {
      if (!draft.weeklySchedule[idx]) return;
      draft.weeklySchedule[idx].day = card.querySelector('[data-s-field="day"]').value.trim();
      const sub = card.querySelector('[data-s-field="subtitle"]').value.trim();
      if (sub) draft.weeklySchedule[idx].subtitle = sub;
      else delete draft.weeklySchedule[idx].subtitle;
      draft.weeklySchedule[idx].items = card
        .querySelector('[data-s-field="items"]')
        .value.split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
    });
  }

  function renderAdminAnnouncementsList(openIdx = -1) {
    const el = document.getElementById("adminAnnList");
    el.innerHTML = draft.announcements
      .map((a, idx) => {
        const isOpen = idx === openIdx;
        return `
          <div class="admin-item-card" data-ann-idx="${idx}">
            <div class="admin-item-head" data-toggle-card>
              <span class="admin-item-head-title">${escapeHtml(a.title || "(New Announcement)")}</span>
              <div class="admin-item-controls">
                <button type="button" class="tiny-btn" data-toggle-card>Edit</button>
                <button type="button" class="tiny-btn danger" data-del-ann="${idx}">×</button>
              </div>
            </div>
            <div class="admin-item-fields ${isOpen ? "" : "collapsed"}">
              <label>Title <input type="text" data-a-field="title" value="${escapeHtml(a.title || "")}" /></label>
              <label>Details <textarea rows="4" data-a-field="body">${escapeHtml(a.body || "")}</textarea></label>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function syncAnnouncementsToDraft() {
    const cards = document.querySelectorAll("#adminAnnList .admin-item-card");
    cards.forEach((card, idx) => {
      if (!draft.announcements[idx]) return;
      draft.announcements[idx].title = card.querySelector('[data-a-field="title"]').value.trim();
      draft.announcements[idx].body = card.querySelector('[data-a-field="body"]').value.trim();
    });
  }

  function collectAllAdminEdits() {
    syncWorshipCardsToDraft();
    syncScripturesToDraft();
    syncHymnsToDraft();
    syncScheduleToDraft();
    syncAnnouncementsToDraft();

    draft.service.date = document.getElementById("editDate").value.trim() || draft.service.date;
    draft.service.season = document.getElementById("editSeason").value.trim() || draft.service.season;
    draft.service.occasion = document.getElementById("editOccasion").value.trim() || draft.service.occasion;
    draft.service.sermonTitle = document.getElementById("editSermonTitle").value.trim() || draft.service.sermonTitle;
    draft.service.preacher = document.getElementById("editPreacher").value.trim() || draft.service.preacher;
    draft.service.scriptureRef = document.getElementById("editScriptureRef").value.trim() || draft.service.scriptureRef;
    draft.service.timeSummary = document.getElementById("editTimeSummary").value.trim() || draft.service.timeSummary;
    draft.church.welcomeNote = document.getElementById("editWelcomeNote").value.trim();
    draft.church.visitorNote = document.getElementById("editVisitorNote").value.trim();

    draft.thankYous = document
      .getElementById("editThankYous")
      .value.split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    draft.settings.showPrayers = document.getElementById("toggleShowPrayers").checked;
    draft.settings.showGiving = document.getElementById("toggleShowGiving").checked;
    draft.settings.attendanceWebhookUrl = document.getElementById("editWebhookUrl").value.trim();

    draft.prayers.healing = document
      .getElementById("editPrayersHealing")
      .value.split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    draft.prayers.sympathy = document
      .getElementById("editPrayersSympathy")
      .value.split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    draft.prayers.assistedLiving = document
      .getElementById("editPrayersAssisted")
      .value.split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    draft.worshipTeams.thisWeekLabel = document.getElementById("editThisWeekLabel").value.trim();
    draft.worshipTeams.thisWeek[0].name = document.getElementById("editTeamLeader").value.trim();
    draft.worshipTeams.thisWeek[1].name = document.getElementById("editTeamLiturgist").value.trim();
    draft.worshipTeams.thisWeek[2].name = document.getElementById("editTeamGreeter").value.trim();
    draft.worshipTeams.thisWeek[3].name = document.getElementById("editTeamUshers").value.trim();

    draft.worshipTeams.nextWeekLabel = document.getElementById("editNextWeekLabel").value.trim();
    draft.worshipTeams.nextWeek[0].name = document.getElementById("editNextLeader").value.trim();
    draft.worshipTeams.nextWeek[1].name = document.getElementById("editNextLiturgist").value.trim();
    draft.worshipTeams.nextWeek[2].name = document.getElementById("editNextGreeter").value.trim();
    draft.worshipTeams.nextWeek[3].name = document.getElementById("editNextUshers").value.trim();

    draft.celebrations.birthdays = document
      .getElementById("editBirthdays")
      .value.split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split("|");
        return { name: (parts[0] || "").trim(), date: (parts[1] || "").trim() };
      });
    draft.celebrations.anniversaries = document.getElementById("editAnniversaries").value.trim();

    const statsDate = document.getElementById("editStatsDate").value.trim();
    draft.attendance.date = statsDate;
    draft.giving.date = statsDate;
    draft.attendance.worship = parseInt(document.getElementById("editAttendanceWorship").value, 10) || 0;
    draft.attendance.sundaySchoolTeachers = parseInt(document.getElementById("editAttendanceTeachers").value, 10) || 0;
    draft.attendance.sundaySchoolStudents = parseInt(document.getElementById("editAttendanceStudents").value, 10) || 0;

    draft.giving.items = document
      .getElementById("editGivingItems")
      .value.split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split("|");
        return { label: (parts[0] || "").trim(), amount: (parts[1] || "").trim() };
      });
    draft.giving.total = document.getElementById("editGivingTotal").value.trim();

    data = clone(draft);
  }

  function openModal(id) {
    document.getElementById(id).classList.remove("hidden");
  }

  function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
  }

  // ==================== EVENT LISTENERS ====================

  document.addEventListener("click", (e) => {
    const navBtn = e.target.closest(".nav-item");
    if (navBtn) {
      switchTab(navBtn.dataset.tab);
      return;
    }

    const jumpBtn = e.target.closest("[data-jump]");
    if (jumpBtn) {
      switchTab(jumpBtn.dataset.jump);
      return;
    }

    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) {
      closeModal(closeBtn.dataset.closeModal);
      return;
    }

    const adminTabBtn = e.target.closest(".admin-tab-btn");
    if (adminTabBtn) {
      switchAdminTab(adminTabBtn.dataset.adminTab);
      return;
    }

    const moveWorship = e.target.closest("[data-move-worship]");
    if (moveWorship) {
      e.stopPropagation();
      syncWorshipCardsToDraft();
      const [idxStr, dirStr] = moveWorship.dataset.moveWorship.split(":");
      const idx = parseInt(idxStr, 10);
      const target = idx + parseInt(dirStr, 10);
      if (target >= 0 && target < draft.worshipOrder.length) {
        const tmp = draft.worshipOrder[idx];
        draft.worshipOrder[idx] = draft.worshipOrder[target];
        draft.worshipOrder[target] = tmp;
        renderAdminWorshipList(target);
      }
      return;
    }

    const delWorship = e.target.closest("[data-del-worship]");
    if (delWorship) {
      e.stopPropagation();
      syncWorshipCardsToDraft();
      draft.worshipOrder.splice(parseInt(delWorship.dataset.delWorship, 10), 1);
      renderAdminWorshipList();
      return;
    }

    const delSc = e.target.closest("[data-del-scripture]");
    if (delSc) {
      e.stopPropagation();
      syncScripturesToDraft();
      draft.scriptures.splice(parseInt(delSc.dataset.delScripture, 10), 1);
      renderAdminScriptureList();
      return;
    }

    const delHymn = e.target.closest("[data-del-hymn]");
    if (delHymn) {
      e.stopPropagation();
      syncHymnsToDraft();
      draft.hymns.splice(parseInt(delHymn.dataset.delHymn, 10), 1);
      renderAdminHymnList();
      return;
    }

    const delSched = e.target.closest("[data-del-sched]");
    if (delSched) {
      e.stopPropagation();
      syncScheduleToDraft();
      draft.weeklySchedule.splice(parseInt(delSched.dataset.delSched, 10), 1);
      renderAdminScheduleList();
      return;
    }

    const delAnn = e.target.closest("[data-del-ann]");
    if (delAnn) {
      e.stopPropagation();
      syncAnnouncementsToDraft();
      draft.announcements.splice(parseInt(delAnn.dataset.delAnn, 10), 1);
      renderAdminAnnouncementsList();
      return;
    }

    const delAtt = e.target.closest("[data-del-att]");
    if (delAtt) {
      e.stopPropagation();
      const log = getAttendanceLog();
      const idx = parseInt(delAtt.dataset.delAtt, 10);
      const removed = log.entries.splice(idx, 1)[0];
      if (removed && removed.id === getDeviceCheckinId()) {
        localStorage.removeItem(deviceCheckinKey());
      }
      saveAttendanceLog(log);
      renderAdminAttendance();
      renderCheckinBar();
      return;
    }

    const toggleCard = e.target.closest("[data-toggle-card]");
    if (toggleCard) {
      const card = toggleCard.closest(".admin-item-card");
      if (card) {
        const fields = card.querySelector(".admin-item-fields");
        if (fields) fields.classList.toggle("collapsed");
      }
      return;
    }
  });

  document.getElementById("addWorshipItemBtn").addEventListener("click", () => {
    syncWorshipCardsToDraft();
    draft.worshipOrder.push({ title: "New Worship Element", detail: "", leader: "" });
    renderAdminWorshipList(draft.worshipOrder.length - 1);
  });

  document.getElementById("addScriptureBtn").addEventListener("click", () => {
    syncScripturesToDraft();
    draft.scriptures.push({ reference: "New Passage", verses: [{ num: "1", text: "" }] });
    renderAdminScriptureList(draft.scriptures.length - 1);
  });

  document.getElementById("addHymnBtn").addEventListener("click", () => {
    syncHymnsToDraft();
    draft.hymns.push({ slot: "Hymn", title: "New Hymn", hymnal: "", leaders: "", lyrics: "" });
    renderAdminHymnList(draft.hymns.length - 1);
  });

  document.getElementById("addScheduleDayBtn").addEventListener("click", () => {
    syncScheduleToDraft();
    draft.weeklySchedule.push({ day: "NEW DAY", items: ["10:00 AM — Event"] });
    renderAdminScheduleList(draft.weeklySchedule.length - 1);
  });

  document.getElementById("addAnnouncementBtn").addEventListener("click", () => {
    syncAnnouncementsToDraft();
    draft.announcements.unshift({ title: "New Announcement", body: "" });
    renderAdminAnnouncementsList(0);
  });

  document.getElementById("fontUpBtn").addEventListener("click", () => {
    fontScale += 0.1;
    applyFontScale();
  });

  document.getElementById("fontDownBtn").addEventListener("click", () => {
    fontScale -= 0.1;
    applyFontScale();
  });

  document.getElementById("howToAddBtn").addEventListener("click", () => openModal("pwaModal"));
  document.getElementById("dismissPwaBtn").addEventListener("click", () => {
    document.getElementById("pwaBanner").classList.add("hidden");
  });

  const notesInput = document.getElementById("personalNotesInput");
  notesInput.addEventListener("input", () => {
    localStorage.setItem(notesKey(), notesInput.value);
  });

  document.getElementById("openAdminBtn").addEventListener("click", () => {
    if (!data) return;
    openModal("adminModal");
    if (adminUnlocked) {
      document.getElementById("adminPinGate").classList.add("hidden");
      document.getElementById("adminEditorBody").classList.remove("hidden");
      populateAdminForm();
    } else {
      document.getElementById("adminPinGate").classList.remove("hidden");
      document.getElementById("adminEditorBody").classList.add("hidden");
      document.getElementById("adminPinInput").value = "";
      document.getElementById("pinErrorMsg").classList.add("hidden");
    }
  });

  function renderAdminAiUpload() {
    const badgeEl = document.getElementById("aiPlanBadge");
    const countEl = document.getElementById("aiUsageCountText");
    const meterEl = document.getElementById("aiMeterFill");
    const subEl = document.getElementById("aiUsageSub");
    const zoneWrap = document.getElementById("aiUploadZoneWrap");
    const paywallEl = document.getElementById("aiLimitPaywall");
    const backendHint = document.getElementById("aiBackendHint");
    const upgradeBtn = document.getElementById("aiUpgradeBtn");

    if (!badgeEl) return;
    if (upgradeBtn && CFG.upgradeUrl) upgradeBtn.href = CFG.upgradeUrl;

    const plan = aiUsage.plan || (data && data.settings && data.settings.plan) || "free";
    const used = Math.max(0, parseInt(aiUsage.aiUploadsUsed, 10) || 0);
    const limit = Math.max(1, parseInt(aiUsage.freeUploadLimit, 10) || 4);
    const isPaid = plan === "basic" || plan === "pro" || plan === "all_in_one";

    if (backendHint) {
      backendHint.classList.toggle("hidden", isSupabaseConfigured());
    }

    if (isPaid) {
      badgeEl.textContent = plan === "all_in_one" ? "All-in-One Plan · Unlimited" : "Basic Plan · Unlimited";
      countEl.textContent = `${used} uploaded · Unlimited`;
      meterEl.style.width = "100%";
      meterEl.classList.remove("limit-reached");
      subEl.textContent = "Drop your weekly PDF or Word (.docx) bulletin anytime — AI extracts everything in seconds.";
      zoneWrap.classList.remove("hidden");
      paywallEl.classList.add("hidden");
      return;
    }

    const remaining = Math.max(0, limit - used);
    const pct = Math.min(100, Math.round((used / limit) * 100));
    badgeEl.textContent = "Free Trial · 1 Month Free";
    countEl.textContent =
      remaining > 0 ? `${remaining} of ${limit} free uploads left` : `0 of ${limit} free uploads left`;
    meterEl.style.width = `${pct}%`;
    meterEl.classList.toggle("limit-reached", remaining === 0);

    if (remaining === 0) {
      subEl.textContent =
        "Your 4 free weekly AI uploads are complete. Keep editing here by hand for free, or use today’s SundayKit, where phone and print bulletins are free.";
      zoneWrap.classList.add("hidden");
      paywallEl.classList.remove("hidden");
    } else {
      subEl.textContent =
        "Try uploading your weekly PDF or Word bulletin free for 4 Sundays (1 full month). After 4 uploads, keep editing here by hand, or use today’s SundayKit, where phone and print bulletins are free.";
      zoneWrap.classList.remove("hidden");
      paywallEl.classList.add("hidden");
    }
  }

  function setAiStatus(type, html) {
    const box = document.getElementById("aiStatusBox");
    if (!box) return;
    box.className = `ai-status-box ${type || ""}`.trim();
    box.innerHTML = html;
    box.classList.remove("hidden");
  }

  async function handleBulletinFileUpload(file) {
    if (!file) return;
    const name = file.name || "bulletin";
    const lower = name.toLowerCase();
    const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf";
    const isDocx =
      lower.endsWith(".docx") ||
      file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    if (!isPdf && !isDocx) {
      setAiStatus("error", "<strong>Unsupported file:</strong> Please choose a <code>.pdf</code> or Word <code>.docx</code> file.");
      return;
    }

    const plan = aiUsage.plan || "free";
    const isPaid = plan === "basic" || plan === "pro" || plan === "all_in_one";
    if (!isPaid && aiUsage.aiUploadsUsed >= aiUsage.freeUploadLimit) {
      renderAdminAiUpload();
      return;
    }

    setAiStatus(
      "",
      `<i class="fa-solid fa-spinner fa-spin"></i> Reading <strong>${escapeHtml(name)}</strong>… Extracting Order of Worship, Scripture, Hymns &amp; Announcements…`
    );

    if (isSupabaseConfigured()) {
      try {
        const fd = new FormData();
        fd.append("slug", churchSlug);
        fd.append("pin", enteredPin || "1234");
        fd.append("file", file);
        fd.append("existingJson", JSON.stringify(draft || data));

        const res = await fetch(`${CFG.supabaseUrl.replace(/\/$/, "")}/functions/v1/parse-bulletin`, {
          method: "POST",
          headers: {
            apikey: CFG.supabasePublishableKey,
            Authorization: `Bearer ${CFG.supabasePublishableKey}`
          },
          body: fd
        });

        const payload = await res.json();
        if (res.status === 402 || payload.error === "FREE_LIMIT_REACHED") {
          if (payload.usage) aiUsage = payload.usage;
          else aiUsage.aiUploadsUsed = aiUsage.freeUploadLimit;
          renderAdminAiUpload();
          return;
        }
        if (!res.ok || !payload.bulletin) {
          throw new Error(payload.message || payload.error || "Could not parse bulletin file.");
        }

        if (payload.usage) aiUsage = payload.usage;
        data = clone(payload.bulletin);
        draft = clone(payload.bulletin);
        populateAdminForm();
        renderAll();
        setAiStatus(
          "success",
          `<strong><i class="fa-solid fa-circle-check"></i> Imported ${escapeHtml(name)}!</strong> Review any tab above, then tap <strong>Save &amp; Publish All Changes</strong> below to make it live for your congregation.`
        );
        showToast("✓ AI imported your bulletin! Tap Save & Publish.");
      } catch (err) {
        setAiStatus("error", `<strong>Upload failed:</strong> ${escapeHtml(err.message || String(err))}`);
      }
      return;
    }

    // Zero-setup Preview Mode (before Supabase URL is added to config.js)
    await new Promise((r) => setTimeout(r, 950));
    aiUsage.aiUploadsUsed = (parseInt(aiUsage.aiUploadsUsed, 10) || 0) + 1;
    saveLocalAiUsage(aiUsage);
    renderAdminAiUpload();

    const remaining = Math.max(0, aiUsage.freeUploadLimit - aiUsage.aiUploadsUsed);
    if (remaining === 0) {
      showToast("4 of 4 free trial uploads used!");
    } else {
      setAiStatus(
        "success",
        `<strong><i class="fa-solid fa-circle-check"></i> Preview received: ${escapeHtml(name)}</strong> (${remaining} of ${aiUsage.freeUploadLimit} free trial uploads left).<br/>Connect Supabase in <code>config.js</code> (see <code>supabase/SETUP_SUPABASE.md</code>) to run live Gemini AI extraction &amp; instant multi-device publishing.`
      );
      showToast(`Preview upload recorded (${remaining} free left)`);
    }
  }

  // AI Upload dropzone listeners
  const aiDropZone = document.getElementById("aiDropZone");
  const aiFileInput = document.getElementById("aiFileInput");
  const aiBrowseBtn = document.getElementById("aiBrowseBtn");

  if (aiDropZone && aiFileInput) {
    if (aiBrowseBtn) {
      aiBrowseBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        aiFileInput.value = "";
        aiFileInput.click();
      });
    }
    aiDropZone.addEventListener("click", () => {
      aiFileInput.value = "";
      aiFileInput.click();
    });
    aiDropZone.addEventListener("dragover", (e) => {
      e.preventDefault();
      aiDropZone.classList.add("drag-over");
    });
    aiDropZone.addEventListener("dragleave", () => {
      aiDropZone.classList.remove("drag-over");
    });
    aiDropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      aiDropZone.classList.remove("drag-over");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleBulletinFileUpload(file);
    });
    aiFileInput.addEventListener("change", () => {
      const file = aiFileInput.files && aiFileInput.files[0];
      if (file) handleBulletinFileUpload(file);
    });
  }

  document.getElementById("unlockAdminBtn").addEventListener("click", () => {
    const val = document.getElementById("adminPinInput").value.trim();
    const expectedPin = (data.settings && data.settings.adminPin) || "1234";
    if (val === expectedPin || isSupabaseConfigured()) {
      enteredPin = val;
      adminUnlocked = true;
      document.getElementById("adminPinGate").classList.add("hidden");
      document.getElementById("adminEditorBody").classList.remove("hidden");
      populateAdminForm();
    } else {
      document.getElementById("pinErrorMsg").classList.remove("hidden");
    }
  });

  document.getElementById("saveAdminBtn").addEventListener("click", async () => {
    collectAllAdminEdits();
    saveData();
    renderAll();

    if (isSupabaseConfigured()) {
      try {
        const res = await fetch(`${CFG.supabaseUrl.replace(/\/$/, "")}/functions/v1/publish-bulletin`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: CFG.supabasePublishableKey,
            Authorization: `Bearer ${CFG.supabasePublishableKey}`
          },
          body: JSON.stringify({
            slug: churchSlug,
            pin: enteredPin || "1234",
            bulletin: data
          })
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.message || payload.error || "Publish failed");
        closeModal("adminModal");
        showToast("✓ Published live to all congregation phones!");
        return;
      } catch (err) {
        showToast(`Saved locally (${err.message || "check PIN/Supabase"})`);
        return;
      }
    }

    closeModal("adminModal");
    showToast("All bulletin sections updated live!");
  });

  document.getElementById("exportJsonBtn").addEventListener("click", () => {
    collectAllAdminEdits();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${churchSlug}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${churchSlug}.json!`);
  });

  document.getElementById("resetDemoBtn").addEventListener("click", () => {
    localStorage.removeItem(storageKey());
    if (!isSupabaseConfigured()) {
      localStorage.removeItem(aiUsageStorageKey());
      aiUsage = getLocalAiUsage();
    }
    data = clone(originalData);
    renderAll();
    populateAdminForm();
    showToast("Reset to original JSON");
  });

  // NFC / 1-Tap Attendance Event Listeners
  document.getElementById("checkinActionBtn").addEventListener("click", () => {
    performCheckIn("1-Tap");
    showToast("Checked in for today’s service!");
  });

  document.getElementById("partyPlusBtn").addEventListener("click", () => {
    const profile = getMemberProfile();
    const cur = parseInt(document.getElementById("partyCountVal").textContent, 10) || 1;
    const next = Math.min(12, cur + 1);
    profile.count = next;
    saveMemberProfile(profile);
    updateCurrentCheckIn({ count: next });
  });

  document.getElementById("partyMinusBtn").addEventListener("click", () => {
    const profile = getMemberProfile();
    const cur = parseInt(document.getElementById("partyCountVal").textContent, 10) || 1;
    const next = Math.max(1, cur - 1);
    profile.count = next;
    saveMemberProfile(profile);
    updateCurrentCheckIn({ count: next });
  });

  document.getElementById("toggleNameDrawerBtn").addEventListener("click", () => {
    const drawer = document.getElementById("nameSaveDrawer");
    drawer.classList.toggle("hidden");
    if (!drawer.classList.contains("hidden")) {
      const profile = getMemberProfile();
      const inp = document.getElementById("memberNameInput");
      inp.value = profile.name || "";
      inp.focus();
    }
  });

  document.getElementById("saveMemberNameBtn").addEventListener("click", () => {
    const name = document.getElementById("memberNameInput").value.trim();
    const profile = getMemberProfile();
    profile.name = name;
    saveMemberProfile(profile);
    updateCurrentCheckIn({ name: name || "Anonymous Tap", isNamed: !!name });
    document.getElementById("nameSaveDrawer").classList.add("hidden");
    showToast(name ? `Saved! Next Sunday just tap NFC, ${name}.` : "Switched to Anonymous Tap");
  });

  document.getElementById("applyManualCountBtn").addEventListener("click", () => {
    const log = getAttendanceLog();
    log.manualCount = Math.max(0, parseInt(document.getElementById("editManualHeadcount").value, 10) || 0);
    saveAttendanceLog(log);
    renderAdminAttendance();
    showToast("Attendance total updated!");
  });

  document.getElementById("simulateTapsBtn").addEventListener("click", () => {
    const log = getAttendanceLog();
    const samples = [
      { id: "demo_1", name: "Rev. Sarah Hong", isNamed: true, count: 1, time: "9:42 AM", source: "NFC Auto-Tap" },
      { id: "demo_2", name: "Tina Bolger", isNamed: true, count: 2, time: "9:49 AM", source: "NFC Auto-Tap" },
      { id: "demo_3", name: "Anonymous Tap", isNamed: false, count: 1, time: "9:53 AM", source: "NFC Auto-Tap" },
      { id: "demo_4", name: "Dan & Nancy Todora", isNamed: true, count: 2, time: "9:56 AM", source: "NFC Auto-Tap" },
      { id: "demo_5", name: "Anonymous Tap", isNamed: false, count: 3, time: "9:59 AM", source: "NFC Auto-Tap" }
    ];
    samples.forEach((s) => {
      if (!log.entries.some((e) => e.id === s.id)) log.entries.push(s);
    });
    saveAttendanceLog(log);
    renderAdminAttendance();
    showToast("Added 5 sample NFC taps (9 people)!");
  });

  document.getElementById("clearAttBtn").addEventListener("click", () => {
    localStorage.removeItem(attendanceLogKey());
    localStorage.removeItem(deviceCheckinKey());
    renderAdminAttendance();
    renderCheckinBar();
    showToast("Cleared today’s check-ins");
  });

  document.getElementById("exportAttCsvBtn").addEventListener("click", () => {
    const log = getAttendanceLog();
    const rows = [["Service Date", "Name", "People Count", "Time", "Source"]];
    log.entries.forEach((e) => {
      rows.push([data.service.date, e.name, String(e.count), e.time, e.source]);
    });
    if (log.manualCount > 0) {
      rows.push([data.service.date, "Manual Usher Headcount", String(log.manualCount), "-", "Manual"]);
    }
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${churchSlug}-attendance.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Attendance CSV downloaded!");
  });

  // ==================== MULTI-CHURCH LOADER ====================

  async function init() {
    applyFontScale();
    const params = new URLSearchParams(window.location.search);
    let requestedSlug = (params.get("church") || "").trim().toLowerCase();
    const requestedTab = (params.get("tab") || "").trim().toLowerCase();
    const isNfcAutoTap = params.get("tap") === "1" || params.get("checkin") === "auto";

    try {
      if (!requestedSlug) {
        const idxRes = await fetch("churches/index.json");
        if (idxRes.ok) {
          const idxJson = await idxRes.json();
          requestedSlug = idxJson.defaultChurch || "beth-eden";
        } else {
          requestedSlug = "beth-eden";
        }
      }

      churchSlug = requestedSlug.replace(/[^a-z0-9-_]/g, "") || "beth-eden";

      let loadedFromSupabase = false;
      if (isSupabaseConfigured()) {
        try {
          const sbRes = await fetch(
            `${CFG.supabaseUrl.replace(/\/$/, "")}/rest/v1/church_bulletins?slug=eq.${encodeURIComponent(
              churchSlug
            )}&select=slug,plan,ai_uploads_used,free_upload_limit,bulletin_json`,
            {
              headers: {
                apikey: CFG.supabasePublishableKey,
                Authorization: `Bearer ${CFG.supabasePublishableKey}`
              }
            }
          );
          if (sbRes.ok) {
            const rows = await sbRes.json();
            if (rows && rows.length && rows[0].bulletin_json && rows[0].bulletin_json.church) {
              originalData = rows[0].bulletin_json;
              data = clone(originalData);
              aiUsage = {
                plan: rows[0].plan || "free",
                aiUploadsUsed: rows[0].ai_uploads_used || 0,
                freeUploadLimit: rows[0].free_upload_limit ?? (CFG.freeAiUploadLimit || 4)
              };
              loadedFromSupabase = true;
            }
          }
        } catch (sbErr) {
          console.warn("Supabase fallback to static JSON:", sbErr);
        }
      }

      if (!loadedFromSupabase) {
        const res = await fetch(`churches/${churchSlug}.json`);
        if (!res.ok) throw new Error(`Could not find churches/${churchSlug}.json`);
        originalData = await res.json();
        const saved = localStorage.getItem(storageKey());
        data = saved ? JSON.parse(saved) : clone(originalData);
        aiUsage = getLocalAiUsage();
      }

      notesInput.value = localStorage.getItem(notesKey()) || "";
      renderAll();

      if (isNfcAutoTap) {
        const added = performCheckIn("NFC Auto-Tap");
        if (added) showToast("✓ Checked in automatically via NFC!");
      } else {
        renderCheckinBar();
      }

      if (requestedTab && ["home", "sermon", "hymns", "news", "family"].includes(requestedTab)) {
        switchTab(requestedTab);
      }
    } catch (err) {
      console.error(err);
      document.getElementById("loadErrorBanner").classList.remove("hidden");
      document.getElementById("loadErrorText").textContent =
        `No bulletin file found for "${churchSlug}". Make sure churches/${churchSlug}.json exists.`;
      document.getElementById("tab-home").classList.remove("active");
    }
  }

  init();
})();
