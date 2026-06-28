// all-star-quiz client. Talks to scripts/server.py over SSE (state push) and
// JSON POST (actions). Answer time is measured locally (question render -> tap)
// so network latency does not affect scoring.
(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const letter = (i) => String.fromCharCode(65 + i);
  const SESSION_KEY = "asq.session";
  const NAME_KEY = "asq.name";  // kept across "back to start" so the nickname carries over

  // ---- session (survives a page refresh; not external storage) ------------
  function saveSession(s) { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); }
  function loadSession() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); }
    catch (e) { return null; }
  }
  function clearSession() { sessionStorage.removeItem(SESSION_KEY); }

  let session = null;     // {code, pid, role, name}
  let es = null;          // EventSource
  let lastSnap = null;

  // ---- HTTP ---------------------------------------------------------------
  async function api(path, body) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || I18N.t("err.generic"));
    return data;
  }

  // ---- view switching -----------------------------------------------------
  function setView(id) {
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    $("#" + id).classList.add("active");
  }

  // =========================================================================
  // Entry screen
  // =========================================================================
  let role = "owner";
  let editorQuestions = [];

  function setRole(r) {
    role = r;
    $("#role-owner").classList.toggle("active", r === "owner");
    $("#role-member").classList.toggle("active", r === "member");
    $("#owner-block").hidden = r !== "owner";
    $("#member-block").hidden = r !== "member";
    hideEntryError();
  }

  function blankQuestion() { return { text: "", choices: ["", ""], answer: 0 }; }

  function renderEditor() {
    const list = $("#questions-list");
    list.innerHTML = "";
    if (editorQuestions.length === 0) {
      const p = document.createElement("p");
      p.className = "editor-empty";
      p.textContent = I18N.t("editor.empty");
      list.appendChild(p);
    }
    editorQuestions.forEach((q, qi) => list.appendChild(buildQuestionCard(q, qi)));
    $("#editor-count").textContent = I18N.t("editor.count", { n: editorQuestions.length });
    $("#add-question").disabled = editorQuestions.length >= 10;
  }

  function buildQuestionCard(q, qi) {
    const card = document.createElement("div");
    card.className = "q-card";

    const head = document.createElement("div");
    head.className = "q-card-head";
    const num = document.createElement("span");
    num.className = "q-card-num";
    num.textContent = "Q" + (qi + 1);
    head.appendChild(num);
    card.appendChild(head);

    const text = document.createElement("input");
    text.className = "text-input";
    text.type = "text";
    text.value = q.text;
    text.placeholder = I18N.t("editor.question.ph");
    text.addEventListener("input", () => { q.text = text.value; });
    card.appendChild(text);

    q.choices.forEach((c, ci) => {
      const row = document.createElement("div");
      row.className = "choice-row";

      const lt = document.createElement("span");
      lt.className = "letter";
      lt.textContent = letter(ci);
      row.appendChild(lt);

      const inp = document.createElement("input");
      inp.type = "text";
      inp.value = c;
      inp.placeholder = I18N.t("editor.choice.ph") + " " + letter(ci);
      inp.addEventListener("input", () => { q.choices[ci] = inp.value; });
      row.appendChild(inp);

      const pick = document.createElement("label");
      pick.className = "pick";
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "ans-" + qi;
      radio.checked = q.answer === ci;
      radio.addEventListener("change", () => { q.answer = ci; });
      pick.appendChild(radio);
      pick.appendChild(document.createTextNode(I18N.t("editor.correct")));
      row.appendChild(pick);

      if (q.choices.length > 2) {
        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "rm-choice";
        rm.textContent = "×";
        rm.addEventListener("click", () => {
          q.choices.splice(ci, 1);
          if (q.answer >= q.choices.length) q.answer = 0;
          renderEditor();
        });
        row.appendChild(rm);
      }
      card.appendChild(row);
    });

    const foot = document.createElement("div");
    foot.className = "q-card-foot";
    if (q.choices.length < 4) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "add-choice";
      add.textContent = I18N.t("editor.addChoice");
      add.addEventListener("click", () => { q.choices.push(""); renderEditor(); });
      foot.appendChild(add);
    } else {
      foot.appendChild(document.createElement("span"));
    }
    const rmq = document.createElement("button");
    rmq.type = "button";
    rmq.className = "rm-question";
    rmq.textContent = I18N.t("editor.removeQuestion");
    rmq.addEventListener("click", () => { editorQuestions.splice(qi, 1); renderEditor(); });
    foot.appendChild(rmq);
    card.appendChild(foot);

    return card;
  }

  function loadQuestionsFromObject(obj) {
    const qs = (obj && obj.questions) || [];
    const cleaned = [];
    for (const q of qs) {
      if (!q || typeof q.text !== "string") continue;
      const choices = Array.isArray(q.choices) ? q.choices.map(String) : [];
      if (choices.length < 2 || choices.length > 4) continue;
      let ans = Number.isInteger(q.answer) ? q.answer : 0;
      if (ans < 0 || ans >= choices.length) ans = 0;
      cleaned.push({ text: q.text, choices, answer: ans });
      if (cleaned.length >= 10) break;
    }
    if (cleaned.length === 0) throw new Error(I18N.t("err.noQuestions"));
    editorQuestions = cleaned;
    renderEditor();
  }

  function validateEditor() {
    if (editorQuestions.length < 1) return I18N.t("editor.err.min");
    if (editorQuestions.length > 10) return I18N.t("editor.err.max");
    for (let i = 0; i < editorQuestions.length; i++) {
      const q = editorQuestions[i];
      const n = i + 1;
      if (!q.text.trim()) return I18N.t("editor.err.text", { n });
      if (q.choices.length < 2 || q.choices.length > 4) return I18N.t("editor.err.choices", { n });
      if (q.choices.some((c) => !String(c).trim())) return I18N.t("editor.err.empty", { n });
      if (!(q.answer >= 0 && q.answer < q.choices.length)) return I18N.t("editor.err.answer", { n });
    }
    return "";
  }

  function showEntryError(msg) { const e = $("#entry-error"); e.textContent = msg; e.hidden = false; }
  function hideEntryError() { $("#entry-error").hidden = true; }

  // =========================================================================
  // Connection / snapshots
  // =========================================================================
  function connect() {
    if (es) es.close();
    es = new EventSource(`/api/events?code=${encodeURIComponent(session.code)}&pid=${encodeURIComponent(session.pid)}`);
    let got = false;
    es.onmessage = (ev) => {
      got = true;
      let snap;
      try { snap = JSON.parse(ev.data); } catch (e) { return; }
      handleSnapshot(snap);
    };
    // If the room/player is unknown (e.g. server restarted), fall back to entry.
    setTimeout(() => {
      if (!got) { es.close(); clearSession(); session = null; setView("view-entry"); }
    }, 4000);
  }

  function me() {
    if (!lastSnap || !session) return null;
    return lastSnap.players.find((p) => p.pid === session.pid) || null;
  }

  let resultsShown = false;  // results are final; render (and animate) only once

  function handleSnapshot(snap) {
    lastSnap = snap;
    if (snap.state !== "finished") resultsShown = false;
    switch (snap.state) {
      case "lobby": renderLobby(snap); setView("view-lobby"); break;
      case "playing":
      case "reveal": renderQuestion(snap); setView("view-question"); break;
      case "finished":
        // Later snapshots (e.g. someone reconnects) must not replay the flip
        // animation or wipe the owner's open answer panel.
        if (!resultsShown) { renderResults(snap); resultsShown = true; }
        setView("view-result");
        break;
    }
  }

  // =========================================================================
  // Lobby
  // =========================================================================
  function renderLobby(snap) {
    $("#lobby-code").textContent = snap.code;
    renderPlayers(snap, $("#players-list"));

    const mine = me();
    const isOwner = mine && mine.role === "owner";
    $("#owner-controls").hidden = !isOwner;
    $("#member-waiting").hidden = isOwner;
    renderAccessInfo(snap, isOwner);

    if (isOwner) {
      // The owner is the host -- only connected members count toward starting.
      const members = snap.players.filter((p) => p.role === "member" && p.connected).length;
      const startBtn = $("#start-game");
      startBtn.disabled = !snap.canStart;
      let hint;
      if (snap.questionCount === 0) hint = I18N.t("lobby.needQuestions");
      else if (members < 2) hint = I18N.t("lobby.needPlayers", { n: Math.max(1, 2 - members) });
      else hint = I18N.t("lobby.ready");
      $("#start-hint").textContent = hint;
    } else {
      $("#owner-activity").textContent = I18N.t("lobby.ownerActivity." + (snap.ownerActivity || "idle"));
    }
  }

  // Show the shareable join address(es) on the owner's lobby so the owner can
  // screen-share it (room code is already shown in the card above).
  function renderAccessInfo(snap, isOwner) {
    const box = $("#access-info");
    box.hidden = !isOwner;
    if (!isOwner) return;
    const ul = $("#access-urls");
    ul.innerHTML = "";
    const urls = (snap.serverUrls && snap.serverUrls.length) ? snap.serverUrls : [location.origin];
    urls.forEach((u) => {
      const li = document.createElement("li");
      li.textContent = u;
      ul.appendChild(li);
    });
    $(".access-hint").textContent = (snap.serverUrls && snap.serverUrls.length)
      ? I18N.t("lobby.access.hint")
      : I18N.t("lobby.access.none");
  }

  function renderPlayers(snap, ul) {
    ul.innerHTML = "";
    snap.players.forEach((p) => {
      const li = document.createElement("li");
      li.className = "player-item" + (p.pid === session.pid ? " me" : "") + (p.connected ? "" : " off");

      const dot = document.createElement("span");
      dot.className = "player-dot";
      li.appendChild(dot);

      const name = document.createElement("span");
      name.className = "player-name";
      name.textContent = p.name;
      li.appendChild(name);

      if (p.pid === session.pid) li.appendChild(tag("you", I18N.t("badge.you")));
      li.appendChild(tag(p.role, I18N.t("badge." + p.role)));
      ul.appendChild(li);
    });
  }

  function tag(cls, text) {
    const s = document.createElement("span");
    s.className = "tag " + cls;
    s.textContent = text;
    return s;
  }

  // =========================================================================
  // Question
  // =========================================================================
  let shownIndex = -1;
  let qRenderTime = 0;
  let answeredLocally = false;
  let myPick = -1;
  let countdownTimer = null;

  function stopCountdown() {
    if (countdownTimer) { cancelAnimationFrame(countdownTimer); countdownTimer = null; }
  }

  function startCountdown(limitMs) {
    stopCountdown();
    const fill = $("#timebar-fill");
    const tick = () => {
      const remain = Math.max(0, limitMs - (performance.now() - qRenderTime));
      fill.style.width = (remain / limitMs * 100) + "%";
      if (remain > 0) countdownTimer = requestAnimationFrame(tick);
    };
    tick();
  }

  function renderQuestion(snap) {
    const q = snap.question;
    if (!q) return;
    const mine = me();
    const isOwner = mine && mine.role === "owner";

    // New question: reset local timing/answer state and rebuild choices.
    if (q.index !== shownIndex) {
      shownIndex = q.index;
      qRenderTime = performance.now();
      answeredLocally = isOwner ? true : !!(mine && mine.answered);
      myPick = -1;
      buildChoices(q, isOwner);
      startCountdown(q.timeLimitMs);
    }

    $("#q-progress").textContent = I18N.t("q.progress", { n: q.index + 1, total: q.total });
    $("#q-text").textContent = q.text;
    // Only members answer, so the count is over members.
    const members = snap.players.filter((p) => p.role === "member");
    const done = members.filter((p) => p.answered).length;
    $("#q-answered-count").textContent = I18N.t("q.answeredCount", { done, total: members.length });

    if (snap.state === "reveal") {
      stopCountdown();
      $("#timebar-fill").style.width = "0%";
      // No correct/incorrect feedback for anyone during play. Just hold the
      // question and lock the choices until the next one.
      document.querySelectorAll("#choices .choice").forEach((b) => { b.disabled = true; });
      $("#host-banner").hidden = !isOwner;
      $("#answered-overlay").hidden = isOwner ? true : !answeredLocally;
    } else if (isOwner) {
      $("#host-banner").hidden = false;
      $("#answered-overlay").hidden = true;
    } else {
      $("#host-banner").hidden = true;
      $("#answered-overlay").hidden = !answeredLocally;
    }
  }

  function buildChoices(q, isOwner) {
    const box = $("#choices");
    box.innerHTML = "";
    $("#answered-overlay").hidden = true;
    $("#host-banner").hidden = true;
    q.choices.forEach((text, ci) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice" + (isOwner ? " readonly" : "");
      btn.dataset.index = ci;

      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = letter(ci);
      btn.appendChild(badge);

      const label = document.createElement("span");
      label.textContent = text;
      btn.appendChild(label);

      const mark = document.createElement("span");
      mark.className = "mark";
      btn.appendChild(mark);

      if (isOwner) {
        btn.disabled = true;  // host watches, does not answer
      } else {
        btn.addEventListener("click", () => submitAnswer(ci));
      }
      box.appendChild(btn);
    });
  }

  async function submitAnswer(choice) {
    const mine = me();
    if (mine && mine.role === "owner") return;  // host does not answer
    if (answeredLocally || !lastSnap || lastSnap.state !== "playing") return;
    answeredLocally = true;
    myPick = choice;
    const elapsedMs = Math.round(performance.now() - qRenderTime);

    document.querySelectorAll("#choices .choice").forEach((b) => {
      b.disabled = true;
      if (Number(b.dataset.index) === choice) b.classList.add("picked");
    });
    $("#answered-overlay").hidden = false;

    try {
      await api("/api/answer", {
        code: session.code, pid: session.pid,
        qIndex: shownIndex, choice, elapsedMs,
      });
    } catch (e) { /* server rejects late answers; ignore */ }
  }

  // =========================================================================
  // Results
  // =========================================================================
  let resultQuestions = null;  // Q&A for the owner's post-game review

  function renderResults(snap) {
    stopCountdown();
    shownIndex = -1;

    // Owner-only "review answers" control (the data arrives in the snapshot).
    const mine = me();
    const isOwner = mine && mine.role === "owner";
    resultQuestions = snap.questions || null;
    const showBtn = $("#show-answers");
    const panel = $("#answers-panel");
    panel.hidden = true;
    panel.innerHTML = "";
    showBtn.hidden = !(isOwner && resultQuestions && resultQuestions.length);
    showBtn.textContent = I18N.t("result.showAnswers");

    const ol = $("#ranking");
    ol.innerHTML = "";
    const medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
    // Flip panels open from the top rank downward; hold a beat before the last.
    const n = snap.results.length;
    const STEP = 0.5;        // seconds between flips
    const LAST_PAUSE = 1.1;  // extra suspense before the lowest rank
    snap.results.forEach((r, i) => {
      const li = document.createElement("li");
      li.className = "rank-row top" + (r.rank <= 3 ? r.rank : "") + (r.pid === session.pid ? " me" : "");
      const isLast = i === n - 1;
      const delay = (isLast && n > 1) ? (n - 1) * STEP + LAST_PAUSE : i * STEP;
      li.style.animationDelay = delay.toFixed(2) + "s";

      const num = document.createElement("div");
      num.className = "rank-num";
      num.textContent = r.rank;
      li.appendChild(num);

      if (medals[r.rank]) {
        const m = document.createElement("div");
        m.className = "rank-medal";
        m.textContent = medals[r.rank];
        li.appendChild(m);
      }

      const info = document.createElement("div");
      info.className = "rank-info";
      const nm = document.createElement("div");
      nm.className = "rank-name";
      nm.textContent = r.name + (r.pid === session.pid ? " (" + I18N.t("badge.you") + ")" : "");
      info.appendChild(nm);
      const sub = document.createElement("div");
      sub.className = "rank-sub";
      sub.textContent = I18N.t("result.time") + ": " + (r.totalMs / 1000).toFixed(2) + " " + I18N.t("result.seconds");
      info.appendChild(sub);
      li.appendChild(info);

      const cor = document.createElement("div");
      cor.className = "rank-correct";
      cor.innerHTML = r.correct + "<small>" + I18N.t("result.unit.correct") + "</small>";
      li.appendChild(cor);

      ol.appendChild(li);
    });
  }

  function renderAnswersPanel() {
    const panel = $("#answers-panel");
    panel.innerHTML = "";
    if (!resultQuestions) return;
    const title = document.createElement("div");
    title.className = "answers-title";
    title.textContent = I18N.t("result.answersTitle");
    panel.appendChild(title);

    resultQuestions.forEach((q, qi) => {
      const card = document.createElement("div");
      card.className = "ans-q";
      const text = document.createElement("div");
      text.className = "ans-q-text";
      const qn = document.createElement("span");
      qn.className = "qn";
      qn.textContent = "Q" + (qi + 1);
      text.appendChild(qn);
      text.appendChild(document.createTextNode(q.text));
      card.appendChild(text);

      q.choices.forEach((c, ci) => {
        const row = document.createElement("div");
        row.className = "ans-choice" + (ci === q.answer ? " correct" : "");
        const lt = document.createElement("span");
        lt.className = "letter";
        lt.textContent = letter(ci);
        row.appendChild(lt);
        const lbl = document.createElement("span");
        lbl.textContent = c;
        row.appendChild(lbl);
        if (ci === q.answer) {
          const ok = document.createElement("span");
          ok.className = "ok";
          ok.textContent = "◯ " + I18N.t("result.answerMark");
          row.appendChild(ok);
        }
        card.appendChild(row);
      });
      panel.appendChild(card);
    });
  }

  function toggleAnswers() {
    const panel = $("#answers-panel");
    const btn = $("#show-answers");
    const show = panel.hidden;
    if (show) renderAnswersPanel();
    panel.hidden = !show;
    btn.textContent = I18N.t(show ? "result.hideAnswers" : "result.showAnswers");
  }

  // =========================================================================
  // Wiring
  // =========================================================================
  function bind() {
    $("#role-owner").addEventListener("click", () => setRole("owner"));
    $("#role-member").addEventListener("click", () => setRole("member"));

    $("#load-sample").addEventListener("click", async () => {
      try {
        const res = await fetch("questions/sample.json");
        loadQuestionsFromObject(await res.json());
      } catch (e) { showEntryError(I18N.t("err.sampleLoad")); }
    });

    $("#upload-json").addEventListener("change", (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try { loadQuestionsFromObject(JSON.parse(reader.result)); hideEntryError(); }
        catch (e) { showEntryError(I18N.t("err.jsonLoad", { msg: e.message })); }
      };
      reader.readAsText(file);
      ev.target.value = "";
    });

    $("#add-question").addEventListener("click", () => {
      if (editorQuestions.length >= 10) return;
      editorQuestions.push(blankQuestion());
      renderEditor();
    });

    $("#create-room").addEventListener("click", async () => {
      hideEntryError();
      const name = $("#name-input").value.trim();
      if (!name) return showEntryError(I18N.t("err.needName"));
      const err = validateEditor();
      if (err) return showEntryError(err);
      try {
        const data = await api("/api/create", { name, questions: editorQuestions });
        session = { code: data.code, pid: data.pid, role: data.role, name: data.name };
        saveSession(session);
        sessionStorage.setItem(NAME_KEY, data.name);
        connect();
      } catch (e) { showEntryError(e.message); }
    });

    $("#join-room").addEventListener("click", async () => {
      hideEntryError();
      const name = $("#name-input").value.trim();
      const code = $("#code-input").value.trim().toUpperCase();
      if (!name) return showEntryError(I18N.t("err.needName"));
      if (!code) return showEntryError(I18N.t("err.needCode"));
      try {
        const data = await api("/api/join", { name, code });
        session = { code: data.code, pid: data.pid, role: data.role, name: data.name };
        saveSession(session);
        sessionStorage.setItem(NAME_KEY, data.name);
        connect();
      } catch (e) { showEntryError(e.message); }
    });

    $("#start-game").addEventListener("click", async () => {
      try { await api("/api/start", { code: session.code, pid: session.pid }); }
      catch (e) { $("#start-hint").textContent = e.message; }
    });

    $("#show-answers").addEventListener("click", toggleAnswers);

    $("#back-start").addEventListener("click", () => {
      clearSession();
      location.reload();
    });

    $("#lang-toggle").addEventListener("click", () => I18N.toggle());

    // Best-effort leave on close while still in lobby.
    window.addEventListener("pagehide", () => {
      if (session && lastSnap && lastSnap.state === "lobby") {
        navigator.sendBeacon(
          "/api/leave",
          new Blob([JSON.stringify({ code: session.code, pid: session.pid })], { type: "application/json" })
        );
      }
    });
  }

  // Re-render dynamic views when the language changes.
  window.onLangChange = function () {
    if (!lastSnap) { renderEditor(); return; }
    resultsShown = false;  // allow the results screen to re-render with new labels
    handleSnapshot(lastSnap);
  };

  function init() {
    bind();
    I18N.apply();
    setRole("owner");
    renderEditor();
    const savedName = sessionStorage.getItem(NAME_KEY);
    if (savedName) $("#name-input").value = savedName;  // carry the nickname over
    session = loadSession();
    if (session) connect(); else setView("view-entry");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
