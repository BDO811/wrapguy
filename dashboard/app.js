/* WrapGuy dashboard — Firebase auth + Firestore, vanilla JS */
(async function () {
  const CFG = window.__WRAPGUY_CFG__;
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  function showErr(msg) { const e = $("#apperr"); e.textContent = msg; e.style.display = "block"; }

  // ---- load firebase SDK (compat) ----
  const V = "10.12.2", base = `https://www.gstatic.com/firebasejs/${V}/`;
  const load = (src) => new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  try {
    await load(base + "firebase-app-compat.js");
    await Promise.all([load(base + "firebase-auth-compat.js"), load(base + "firebase-firestore-compat.js")]);
  } catch (e) { $("#loginerr").textContent = "Could not load Firebase SDK — check connection."; $("#loginerr").style.display = "block"; return; }
  const fb = window.firebase;
  fb.initializeApp(CFG.firebase);
  const auth = fb.auth(), db = fb.firestore();

  // ---- auth ----
  const provider = new fb.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  $("#gsignin").onclick = () => auth.signInWithRedirect(provider).catch((e) => {
    const le = $("#loginerr"); le.textContent = e.message; le.style.display = "block";
  });
  // handle return from redirect (compat SDK resolves on page load)
  auth.getRedirectResult().then((r) => { if (r && r.user) console.log("redirect sign-in ok:", r.user.email); })
    .catch((e) => { const le = $("#loginerr"); if (le) { le.textContent = e.message; le.style.display = "block"; } });
  $("#signout").onclick = () => auth.signOut();

  auth.onAuthStateChanged((user) => {
    if (!user) { $("#login").style.display = "flex"; $("#app").style.display = "none"; return; }
    if (!ALLOWED.includes(user.email)) {
      $("#login").style.display = "flex"; $("#app").style.display = "none";
      const le = $("#loginerr"); le.textContent = `Signed in as ${user.email}, which is not on the allowed list.`; le.style.display = "block";
      auth.signOut(); return;
    }
    $("#login").style.display = "none"; $("#app").style.display = "block";
    $("#uemail").textContent = user.email;
    startApp();
  });

  // ---- navigation ----
  const views = ["overview", "ads", "leads", "content", "os"];
  document.querySelectorAll(".navitem[data-view]").forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll(".navitem[data-view]").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      views.forEach((v) => { $("#view-" + v).style.display = v === b.dataset.view ? "block" : "none"; });
    };
  });

  // ---- data helpers ----
  const col = (name) => db.collection(name);
  function onSnap(name, render) {
    col(name).onSnapshot(
      (snap) => { const rows = []; snap.forEach((d) => rows.push({ id: d.id, ...d.data() })); try { render(rows); } catch (e) { showErr(String(e)); } },
      (e) => showErr(e.message)
    );
  }
  const save = (name, id, patch) => col(name).doc(id).set({ ...patch, updatedAt: fb.firestore.FieldValue.serverTimestamp() }, { merge: true });
  const del = (name, id) => { if (confirm("Delete this row?")) col(name).doc(id).delete(); };
  const today = () => new Date().toISOString().slice(0, 10);
  const monthKey = (d) => (d || "").slice(0, 7);

  function cellInput(row, name, value, tag, opts) {
    let e;
    if (tag === "select") {
      e = el("select");
      opts.forEach((o) => { const op = el("option", null, o.label || o); op.value = o.value || o; e.appendChild(op); });
      e.value = value || "";
    } else if (tag === "textarea") { e = el("textarea"); e.value = value || ""; e.rows = 2; }
    else { e = el("input"); e.type = tag === "date" ? "date" : tag === "number" ? "number" : "text"; e.value = value != null ? value : ""; }
    e.onchange = () => save(name, row.id, { [e.dataset.field || name]: e.value });
    return e;
  }
  function fieldInput(row, coll, field, type, value) {
    let e;
    if (type === "select") { e = el("select"); (type === "select" ? null : null); }
    return e;
  }

  function makeEditableCell(row, coll, field, type, value, opts) {
    let e;
    if (type === "select") {
      e = el("select");
      opts.forEach((o) => { const op = el("option", null, o); op.value = o; e.appendChild(op); });
      e.value = value || opts[0];
      e.className = "chip " + value;
      e.onchange = () => { e.className = "chip " + e.value; save(coll, row.id, { [field]: e.value }); };
    } else if (type === "textarea") {
      e = el("textarea"); e.value = value || ""; e.rows = 3;
      e.onchange = () => save(coll, row.id, { [field]: e.value });
    } else {
      e = el("input"); e.type = type === "date" ? "date" : type === "number" ? "number" : "text";
      if (type === "number") e.step = "0.01";
      e.value = value != null ? value : "";
      e.onchange = () => save(coll, row.id, { [field]: type === "number" ? parseFloat(e.value || "0") : e.value });
    }
    return e;
  }

  function delButton(coll, id) {
    const b = el("button", "btn sm danger", "✕");
    b.onclick = () => del(coll, id);
    return b;
  }

  // ---- KPIs ----
  let leads = [], spend = [], campaigns = [], content = [];
  function computeKpis() {
    const mk = monthKey(today());
    const mLeads = leads.filter((l) => monthKey(l.date) === mk);
    const mSpend = spend.filter((s) => monthKey(s.date) === mk).reduce((a, s) => a + (s.amount || 0), 0);
    const open = leads.filter((l) => !["won", "lost"].includes(l.status)).length;
    const won = leads.filter((l) => l.status === "won").length;
    const cpl = mLeads.length ? mSpend / mLeads.length : 0;
    const posted = content.filter((c) => c.status === "posted").length;
    return { mk, mLeads: mLeads.length, mSpend, open, won, cpl, posted };
  }
  function renderKpis() {
    const k = computeKpis();
    const box = $("#kpis"); box.innerHTML = "";
    const items = [
      ["Leads this month", k.mLeads, ""],
      ["Ad spend this month", "$" + k.mSpend.toFixed(0), ""],
      ["Cost per lead", k.cpl ? "$" + k.cpl.toFixed(0) : "—", k.cpl && k.cpl <= 40 ? "good" : k.cpl > 60 ? "bad" : ""],
      ["Open leads", k.open, ""],
      ["Jobs won", k.won, "good"],
      ["Posts published", k.posted + "/" + content.length, ""],
    ];
    items.forEach(([l, v, cls]) => {
      const c = el("div", "kpi");
      c.appendChild(el("div", "l", l));
      c.appendChild(el("div", "v " + cls, String(v)));
      box.appendChild(c);
    });
    // leads-page KPIs (same numbers, compact)
    const lb = $("#leadkpis"); lb.innerHTML = "";
    [["This month", k.mLeads + " leads · $" + k.mSpend.toFixed(0) + " spend"], ["Cost per lead", k.cpl ? "$" + k.cpl.toFixed(0) : "—"], ["Open", String(k.open)], ["Won", String(k.won)]].forEach(([l, v]) => {
      const c = el("div", "kpi"); c.appendChild(el("div", "l", l)); c.appendChild(el("div", "v", v)); lb.appendChild(c);
    });
    // overview cards
    const rl = $("#recent-leads");
    rl.innerHTML = "";
    if (!leads.length) rl.textContent = "No leads yet — add them from Marketing · Leads & Spend (or export from Meta Leads Center).";
    else {
      const t = el("table");
      t.innerHTML = "<thead><tr><th>Date</th><th>Name</th><th>Service</th><th>Status</th></tr></thead>";
      const tb = el("tbody");
      [...leads].sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 8).forEach((l) => {
        const tr = el("tr");
        [l.date, l.name, l.service, l.status].forEach((v) => tr.appendChild(el("td", null, v || "—")));
        tb.appendChild(tr);
      });
      t.appendChild(tb); rl.appendChild(t);
    }
    const rc = $("#recent-content");
    rc.innerHTML = "";
    if (!content.length) rc.textContent = "Content calendar is empty — open Marketing · IG Content and hit “Load starter content”.";
    else {
      const t = el("table");
      t.innerHTML = "<thead><tr><th>When</th><th>Format</th><th>Hook</th><th>Status</th></tr></thead>";
      const tb = el("tbody");
      content.slice(0, 8).forEach((c) => {
        const tr = el("tr");
        [c.week, c.format, c.hook, c.status].forEach((v) => tr.appendChild(el("td", null, v || "—")));
        tb.appendChild(tr);
      });
      t.appendChild(tb); rc.appendChild(t);
    }
  }

  // ---- tables ----
  function renderLeads(rows) {
    leads = rows.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const tb = $("#leads"); tb.innerHTML = "";
    rows.forEach((l) => {
      const tr = el("tr");
      const cells = [
        ["date", "date"], ["name", "text"], ["phone", "text"], ["vehicle", "text"], ["service", "text"],
      ];
      cells.forEach(([f, t]) => { const td = el("td"); td.appendChild(makeEditableCell(l, "leads", f, t, l[f])); tr.appendChild(td); });
      const tdS = el("td"); tdS.appendChild(makeEditableCell(l, "leads", "status", "select", l.status, LEAD_STATUSES)); tr.appendChild(tdS);
      const tdN = el("td"); tdN.appendChild(makeEditableCell(l, "leads", "notes", "textarea", l.notes)); tr.appendChild(tdN);
      const tdD = el("td"); tdD.appendChild(delButton("leads", l.id)); tr.appendChild(tdD);
      tb.appendChild(tr);
    });
    renderKpis();
  }
  function renderSpend(rows) {
    spend = rows.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const tb = $("#spend"); tb.innerHTML = "";
    rows.forEach((s) => {
      const tr = el("tr");
      const td1 = el("td"); td1.appendChild(makeEditableCell(s, "spend", "date", "date", s.date)); tr.appendChild(td1);
      const td2 = el("td"); td2.appendChild(makeEditableCell(s, "spend", "item", "text", s.item)); tr.appendChild(td2);
      const td3 = el("td"); td3.appendChild(makeEditableCell(s, "spend", "amount", "number", s.amount)); tr.appendChild(td3);
      const td4 = el("td"); td4.appendChild(delButton("spend", s.id)); tr.appendChild(td4);
      tb.appendChild(tr);
    });
    renderKpis();
  }
  function renderCampaigns(rows) {
    campaigns = rows;
    const tb = $("#campaigns"); tb.innerHTML = "";
    rows.forEach((c) => {
      const tr = el("tr");
      const td1 = el("td"); td1.appendChild(makeEditableCell(c, "campaigns", "name", "text", c.name)); tr.appendChild(td1);
      const td2 = el("td"); td2.appendChild(makeEditableCell(c, "campaigns", "objective", "text", c.objective)); tr.appendChild(td2);
      const td3 = el("td"); td3.appendChild(makeEditableCell(c, "campaigns", "dailyBudget", "number", c.dailyBudget)); tr.appendChild(td3);
      const td4 = el("td"); td4.appendChild(makeEditableCell(c, "campaigns", "startDate", "date", c.startDate)); tr.appendChild(td4);
      const td5 = el("td"); td5.appendChild(makeEditableCell(c, "campaigns", "status", "select", c.status, ["planned", "live", "paused", "done"])); tr.appendChild(td5);
      const td6 = el("td"); td6.appendChild(makeEditableCell(c, "campaigns", "notes", "textarea", c.notes)); tr.appendChild(td6);
      const td7 = el("td"); td7.appendChild(delButton("campaigns", c.id)); tr.appendChild(td7);
      tb.appendChild(tr);
    });
  }
  function renderContent(rows) {
    content = rows.sort((a, b) => (a.week || "").localeCompare(b.week || "") || (a.day || "").localeCompare(b.day || ""));
    const tb = $("#content"); tb.innerHTML = "";
    $("#seed-content").style.display = rows.length ? "none" : "";
    rows.forEach((c) => {
      const tr = el("tr");
      const td0 = el("td");
      const when = el("input"); when.value = [c.week, c.day].filter(Boolean).join(" · "); when.onchange = () => { const [w, d] = when.value.split("·").map((s) => s.trim()); save("content", c.id, { week: w || c.week, day: d || c.day }); };
      td0.appendChild(when); tr.appendChild(td0);
      const td1 = el("td"); td1.appendChild(makeEditableCell(c, "content", "format", "text", c.format)); tr.appendChild(td1);
      const td2 = el("td"); td2.appendChild(makeEditableCell(c, "content", "hook", "textarea", c.hook)); tr.appendChild(td2);
      const td3 = el("td"); td3.appendChild(makeEditableCell(c, "content", "caption", "textarea", c.caption)); tr.appendChild(td3);
      const td4 = el("td"); td4.appendChild(makeEditableCell(c, "content", "status", "select", c.status, CONTENT_STATUSES)); tr.appendChild(td4);
      const td5 = el("td"); td5.appendChild(delButton("content", c.id)); tr.appendChild(td5);
      tb.appendChild(tr);
    });
    renderKpis();
  }

  // ---- add buttons ----
  $("#add-lead").onclick = () => col("leads").add({ date: today(), name: "", phone: "", vehicle: "", service: "Wrap quote", source: "Instagram", status: "new", notes: "" }).then((r) => save("leads", r.id, {}));
  $("#add-spend").onclick = () => col("spend").add({ date: today(), item: "Meta ads", amount: 0 });
  $("#add-campaign").onclick = () => col("campaigns").add({ name: "New campaign", objective: "Leads", dailyBudget: 30, startDate: today(), status: "planned", notes: "" });
  $("#add-content").onclick = () => col("content").add({ week: "", day: "", format: "Reel", hook: "", caption: "", status: "idea" });

  // ---- starter content (16 posts, ~3 weeks) ----
  const SEED = [
    { week: "Wk1", day: "Mon", format: "Reel", hook: "He said black was boring. So we gave him this.", caption: "Full color change, done right. 🎬 Sound on for the reveal.\n\n📍 San Antonio — free quotes in 2 min. Link in bio.\n\n#sanantonio #satx #cartwrap #colorchange #satxcars #vinylwrap #texascars #wraplife #automotivedesign #sanantoniotx", status: "idea" },
    { week: "Wk1", day: "Tue", format: "Carousel", hook: "5 wrap finishes — which one is your vibe?", caption: "Gloss · Matte · Satin · Chrome · Color-shift.\nSwipe to see each finish on the same car. Which one would you pick? 👇\n\n#sanantonio #satx #cartwrap #matteblack #chromedelete #satxcars #vinylwrap #carsofinstagram #texascars", status: "idea" },
    { week: "Wk1", day: "Wed", format: "Reel", hook: "This bumper was toast. Watch what happened next.", caption: "Scratches, fade, road rash — gone. Before & after in 20 seconds. 🔥\n\nDM “QUOTE” and we’ll get you a price today.\n\n#sanantonio #satx #cartwrap #beforeafter #ppf #satxcars #automotiverepair #vinylwrap #txlcars", status: "idea" },
    { week: "Wk1", day: "Thu", format: "Post", hook: "Meet the hands behind every wrap", caption: "Real talk: your car spends weeks in our bay with the same installer start to finish. No surprises, no half-done edges.\n\n📍 San Antonio, TX — come see the shop.\n\n#sanantonio #satx #supportlocalsmallbusiness #cartwrap #satxcars #shoplife #texascars", status: "idea" },
    { week: "Wk1", day: "Fri", format: "Reel", hook: "ASMR: the most satisfying squeegee you’ll see today", caption: "No music. Just vinyl, edges, and a clean wrap. 🎧\n\n#sanantonio #satx #asmr #cartwrap #satisfying #vinylwrap #satxcars #wrapasmr #oddlysatisfying", status: "idea" },
    { week: "Wk2", day: "Mon", format: "Reel", hook: "3 things to know BEFORE you wrap your truck", caption: "1️⃣ Film quality matters more than price\n2️⃣ Prep work is 50% of the job\n3️⃣ Ask to see finished cars, not catalogs\n\nQuestions? Drop them below 👇\n\n#sanantonio #satx #trucklife #cartwrap #trucks_of_instagram #satxcars #vinylwrap #texascars", status: "idea" },
    { week: "Wk2", day: "Tue", format: "Post", hook: "What our clients say", caption: "“Best money I’ve spent on my truck. Looks better than showroom.” — client, [month]\n\nThank you 🙏 — reviews like this are why we do what we do.\n\n📍 San Antonio — link in bio for a free quote.\n\n#sanantonio #satx #clientreview #cartwrap #satxcars #testimonials #texascars #5star", status: "idea" },
    { week: "Wk2", day: "Wed", format: "Reel", hook: "Heat lamp test: tint that actually rejects heat", caption: "Same heat lamp. One pane stock, one pane with our tint. Watch the difference. ☀️ San Antonio summers are no joke.\n\n#sanantonio #satx #windowtint #tintlife #satxcars #heatrejection #texascars #summerready", status: "idea" },
    { week: "Wk2", day: "Thu", format: "Post", hook: "A local business, wrapped", caption: "This [business] van pulls up to jobs and advertises for them 24/7. Fleet + commercial wraps available — quote in 24h.\n\n📍 San Antonio\n\n#sanantonio #satx #commercialewrap #fleetwrap #smallbusiness #satxbusiness #cartwrap #texascars #mobilemarketing", status: "idea" },
    { week: "Wk2", day: "Fri", format: "Reel", hook: "POV: you buy the Tacoma and want it perfect", caption: "Tacoma, matte PPF + color-shift accent. These build themselves. 🚀\n\n#sanantonio #satx #toyota #tacoma #tacoma4x4 #ppf #cartwrap #satxcars #trucklife #texascars", status: "idea" },
    { week: "Wk3", day: "Mon", format: "Reel", hook: "PPF vs vinyl wrap — what’s the difference?", caption: "PPF = protection (clear, saves your paint). Wrap = style (color, finishes).\nSome cars need both. We’ll tell you straight — no upsell.\n\nSave this 📌\n\n#sanantonio #satx #ppf #paintprotectionfilm #cartwrap #carsatx #texascars #carcare", status: "idea" },
    { week: "Wk3", day: "Tue", format: "Post", hook: "Free quote in 2 minutes", caption: "Tell us your car + what you want. We’ll send a price — no pressure, no dealership runaround.\n\n📲 DM “QUOTE” or hit the link in bio.\n\n#sanantonio #satx #freequote #cartwrap #satxcars #linkinbio #texascars", status: "idea" },
    { week: "Wk3", day: "Wed", format: "Reel", hook: "Full install, start to finish, in 30 seconds", caption: "Teardown → prep → print → install → finish. Every day looks like this in our bay. 🎬\n\n#sanantonio #satx #cartwrap #install #timelapse #satxcars #vinylwrap #shoplife #texascars", status: "idea" },
    { week: "Wk3", day: "Thu", format: "Post", hook: "Guess what this wrap cost 👇", caption: "Full color change, [finish name] vinyl. Drop your guess — closest correct answer gets [small prize / featured]. Winner announced Friday.\n\n#sanantonio #satx #guessthecost #cartwrap #engagement #satxcars #texascars #giveaway", status: "idea" },
    { week: "Wk3", day: "Fri", format: "Reel", hook: "“Will a wrap ruin my paint?” — the honest answer", caption: "Short version: no — done right, it protects it. The damage comes from bad prep and cheap film.\n\nHere’s what we check before we wrap anything…\n\n#sanantonio #satx #cartwrap #paintedprotect #carcaremyths #satxcars #vinylwrap #texascars #mythbusting", status: "idea" },
    { week: "Wk3", day: "Sat", format: "Post", hook: "Bay’s open this weekend", caption: "2 slots left next week. Wrap, tint, or PPF — free quotes this weekend only.\n\n📍 San Antonio · 📲 link in bio\n\n#sanantonio #satx #weekendplans #cartwrap #satxcars #booknow #texascars", status: "idea" },
  ];
  $("#seed-content").onclick = async () => {
    if (!confirm("Load 16 starter Instagram posts into the calendar?")) return;
    const batch = db.batch();
    SEED.forEach((p) => batch.set(col("content").doc(), { ...p, updatedAt: fb.firestore.FieldValue.serverTimestamp() }));
    await batch.commit();
    const cb = db.collection("campaigns");
    const snap = await cb.get();
    if (snap.empty) {
      await cb.add({ name: "Wrap Reveal Reels — Leads", objective: "Leads (Instant Form)", dailyBudget: 35, startDate: today(), status: "planned", notes: "2–3 before/after Reels, 15–25mi radius, age 21–55, Advantage+ placements. Don’t touch for 14 days." });
      await cb.add({ name: "Retarget — Video Engagers", objective: "Leads", dailyBudget: 10, startDate: "", status: "planned", notes: "Later: audience = IG engagers / 50%+ video viewers. Show testimonials + finished cars." });
    }
  };

  // ---- UGC video ideas repository (static; add new ideas to UGC_IDEAS) ----
  const UGC_IDEAS = [
    {
      id: "ai-ugc-creator",
      title: "AI UGC creator — promote any brand's product without filming",
      added: "2026-12-06",
      source: { name: "Sophie Navarrett", handle: "@SophieNavarrett", date: "2026-12-04",
                url: "https://x.com/SophieNavarrett/status/2128999243755229296" },
      summary: "Everything in the video is 100% AI: build a reusable AI character, then recreate any reference UGC video with that character — no filming, no camera, no real influencer. One character can front hundreds of ads for different products.",
      steps: [
        "Find a good UGC video to use as a reference (the performance/camera work you want to copy).",
        "Generate your own character from scratch using the character prompt below.",
        "Upload your character image + the reference video and run the video-generation prompt.",
        "Reuse the same character across products — one identity, hundreds of UGC ads.",
      ],
      prompts: [
        { label: "Character generation prompt",
          text: "Hyper-realistic iPhone selfie of a young woman wearing a black and white striped outfit. Long dark wavy hair, natural makeup, realistic skin texture and a cheerful facial expression. One arm extended toward the camera, clean white background, natural lighting. Authentic smartphone photography." },
        { label: "UGC video recreation prompt ({video1} = reference video, {image1} = your character)",
          text: "Create a hyper-realistic 9:16 UGC video that recreates {video1} as closely as possible, replacing the original creator with the woman from {image1}.\n\nUse {image1} only for character identity. Keep her exact face, hair, skin tone, body proportions and outfit.\n\nUse {video1} for everything else: product interaction, hand gestures, facial expressions, body movements, camera angles, environment, lighting and timing.\n\nMatch the original performance and camera behavior as closely as possible.\n\nKeep natural reactions, realistic skin texture and authentic smartphone imperfections.\n\nAvoid identity drift, facial distortion, broken anatomy and unrealistic product interaction." },
      ],
      tags: ["AI video", "UGC", "no-filming", "reusable character"],
    },
  ];

  function renderUgcIdeas() {
    const wrap = $("#ugc-ideas");
    if (!wrap) return;
    wrap.innerHTML = "";
    UGC_IDEAS.forEach((idea) => {
      const card = el("div", "card");
      card.style.marginBottom = "14px";
      const h = el("h2", null, idea.title);
      card.appendChild(h);
      const meta = el("div", "muted",
        `Source: ${idea.source.name} (${idea.source.handle}) · posted ${idea.source.date} · added to repo ${idea.added} · `);
      const a = el("a", null, "view original post");
      a.href = idea.source.url; a.target = "_blank"; a.rel = "noopener";
      meta.appendChild(a);
      card.appendChild(meta);
      card.appendChild(el("p", null, idea.summary));
      if (idea.steps && idea.steps.length) {
        card.appendChild(el("h3", null, "How to do it"));
        const ol = el("ol");
        idea.steps.forEach((s) => ol.appendChild(el("li", null, s)));
        card.appendChild(ol);
      }
      (idea.prompts || []).forEach((p) => {
        const ph = el("h3", null, p.label);
        card.appendChild(ph);
        const pre = el("pre", null, p.text);
        pre.style.whiteSpace = "pre-wrap";
        pre.style.background = "var(--panel2)";
        pre.style.padding = "10px 12px";
        pre.style.borderRadius = "8px";
        pre.style.fontSize = "13px";
        card.appendChild(pre);
        const btn = el("button", "btn sm", "Copy prompt");
        btn.onclick = () => {
          navigator.clipboard.writeText(p.text).then(() => { btn.textContent = "Copied ✓"; setTimeout(() => (btn.textContent = "Copy prompt"), 1500); });
        };
        card.appendChild(btn);
      });
      if (idea.tags && idea.tags.length) {
        const tg = el("div", "muted", idea.tags.map((t) => "#" + t).join("  "));
        tg.style.marginTop = "8px";
        card.appendChild(tg);
      }
      wrap.appendChild(card);
    });
  }
  renderUgcIdeas();

  // ---- start ----
  function startApp() {
    onSnap("leads", renderLeads);
    onSnap("spend", renderSpend);
    onSnap("campaigns", renderCampaigns);
    onSnap("content", renderContent);
  }
})();