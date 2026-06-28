// i18n -- single source of truth for UI language (Japanese + English).
// Any missing key falls back to Japanese so the UI never breaks. Static text
// uses [data-i18n] / [data-i18n-ph]; dynamic text uses I18N.t(key, params).
// Note: error messages returned by the server are Japanese regardless of the
// selected language (the server is language-agnostic); client-side strings are
// fully localized.
(function (global) {
  const DICT = {
    ja: {
      "app.title": "みんなで早押しクイズ",
      "app.tagline": "同じWi-Fiの端末で、いっせいに早押し。",
      "lang.toggle": "EN",

      // entry
      "entry.name": "ニックネーム",
      "entry.name.ph": "なまえ（24文字まで）",
      "entry.role": "役割",
      "entry.role.owner": "オーナー（主催）",
      "entry.role.member": "メンバー（参加）",
      "entry.owner.hint": "あなたのPCでサーバを動かし、問題を用意して開始します。",
      "entry.member.hint": "オーナーから教わったルームコードで参加します。",
      "entry.code": "ルームコード",
      "entry.code.ph": "例: ABCD",
      "entry.create": "ルームを作成",
      "entry.join": "参加する",

      // editor
      "editor.title": "問題をつくる（最大10問）",
      "editor.loadSample": "サンプルを読み込む",
      "editor.upload": "JSONを読み込む",
      "editor.add": "＋ 問題を追加",
      "editor.question": "問題文",
      "editor.question.ph": "問題文を入力",
      "editor.choice.ph": "選択肢",
      "editor.correct": "正解",
      "editor.addChoice": "＋ 選択肢",
      "editor.removeChoice": "削除",
      "editor.removeQuestion": "この問題を削除",
      "editor.count": "{n} / 10 問",
      "editor.empty": "「サンプルを読み込む」か「＋ 問題を追加」で問題を用意してください。",
      "editor.err.min": "問題を1問以上用意してください。",
      "editor.err.max": "問題は最大10問です。",
      "editor.err.text": "Q{n}: 問題文を入力してください。",
      "editor.err.choices": "Q{n}: 選択肢は2〜4個です。",
      "editor.err.empty": "Q{n}: 空の選択肢があります。",
      "editor.err.answer": "Q{n}: 正解を選んでください。",

      // lobby
      "lobby.code": "ルームコード",
      "lobby.share": "このコードを参加者に伝えてください。",
      "lobby.access.title": "参加用アドレス（同じWi-Fiで開く）",
      "lobby.access.hint": "💡 この画面を共有（TV・プロジェクター等）すると、アドレス・ルームコード・出題中の問題を全員に見せられます。",
      "lobby.access.none": "（LANのアドレスを取得できませんでした。サーバ起動時に表示されるURLを使ってください）",
      "lobby.players": "参加者",
      "lobby.start": "ゲーム開始",
      "lobby.needPlayers": "あと{n}人以上のメンバー参加で開始できます（回答メンバー2名以上）。",
      "lobby.ownerNote": "あなたは出題者です。回答はせず、進行と開始を担当します。",
      "lobby.needQuestions": "問題が用意されていません。",
      "lobby.ready": "準備OK！開始できます。",
      "lobby.waitingForOwner": "オーナーの開始を待っています…",
      "lobby.ownerActivity.idle": "オーナーは準備中です…",
      "lobby.ownerActivity.editing": "オーナーが問題を作成中です…",
      "lobby.ownerActivity.ready": "オーナーの問題準備が完了しました。開始待ちです。",
      "lobby.leave": "退出",

      // badges
      "badge.you": "あなた",
      "badge.owner": "オーナー",
      "badge.member": "メンバー",
      "badge.answered": "回答済み",
      "badge.offline": "切断",

      // question
      "q.progress": "第 {n} / {total} 問",
      "q.answered": "回答しました",
      "q.host": "あなたは出題者です（回答なし）",
      "q.waitingOthers": "ほかの参加者を待っています…",
      "q.answeredCount": "{done} / {total} 人が回答",
      "q.timeUp": "時間切れ",
      "q.correct": "正解！",
      "q.wrong": "不正解",
      "q.noAnswer": "未回答",
      "q.correctAnswer": "正解は {letter}",
      "q.elapsed": "{sec} 秒",

      // results
      "result.title": "結果発表",
      "result.rank": "順位",
      "result.name": "名前",
      "result.correct": "正解",
      "result.time": "合計タイム",
      "result.back": "最初の画面に戻る",
      "result.showAnswers": "回答を見る",
      "result.hideAnswers": "回答を隠す",
      "result.answersTitle": "問題と正解",
      "result.answerMark": "正解",
      "result.unit.correct": "問",
      "result.unit.ms": "ms",
      "result.winner": "優勝",
      "result.seconds": "秒",

      // misc
      "common.connecting": "接続中…",
      "common.reconnecting": "再接続しています…",
      "common.error": "エラー",
      "err.generic": "エラーが発生しました。",
      "err.noQuestions": "有効な問題が見つかりませんでした。",
      "err.needName": "ニックネームを入力してください。",
      "err.needCode": "ルームコードを入力してください。",
      "err.sampleLoad": "サンプルの読み込みに失敗しました。",
      "err.jsonLoad": "JSONの読み込みに失敗しました: {msg}",
    },
    en: {
      "app.title": "Quiz Buzzer Party",
      "app.tagline": "Buzz in together from phones on the same Wi-Fi.",
      "lang.toggle": "日本語",

      // entry
      "entry.name": "Nickname",
      "entry.name.ph": "Your name (up to 24 chars)",
      "entry.role": "Role",
      "entry.role.owner": "Owner (host)",
      "entry.role.member": "Member (player)",
      "entry.owner.hint": "Run the server on your PC, prepare questions, and start the game.",
      "entry.member.hint": "Join with the room code from the owner.",
      "entry.code": "Room code",
      "entry.code.ph": "e.g. ABCD",
      "entry.create": "Create room",
      "entry.join": "Join",

      // editor
      "editor.title": "Create questions (up to 10)",
      "editor.loadSample": "Load sample",
      "editor.upload": "Load JSON",
      "editor.add": "+ Add question",
      "editor.question": "Question",
      "editor.question.ph": "Enter the question",
      "editor.choice.ph": "Choice",
      "editor.correct": "Correct",
      "editor.addChoice": "+ Choice",
      "editor.removeChoice": "Remove",
      "editor.removeQuestion": "Remove this question",
      "editor.count": "{n} / 10",
      "editor.empty": "Use “Load sample” or “+ Add question” to prepare questions.",
      "editor.err.min": "Add at least one question.",
      "editor.err.max": "Up to 10 questions.",
      "editor.err.text": "Q{n}: Enter the question text.",
      "editor.err.choices": "Q{n}: 2-4 choices are required.",
      "editor.err.empty": "Q{n}: A choice is empty.",
      "editor.err.answer": "Q{n}: Select the correct answer.",

      // lobby
      "lobby.code": "Room code",
      "lobby.share": "Share this code with the players.",
      "lobby.access.title": "Join address (open on the same Wi-Fi)",
      "lobby.access.hint": "💡 Share this screen (TV/projector) to show the address, room code, and the current question to everyone.",
      "lobby.access.none": "(Couldn't get a LAN address. Use the URL printed when the server started.)",
      "lobby.players": "Players",
      "lobby.start": "Start game",
      "lobby.needPlayers": "Need {n} more member(s) to start (2+ answering members).",
      "lobby.ownerNote": "You are the host: you don't answer — you start and run the game.",
      "lobby.needQuestions": "No questions are prepared.",
      "lobby.ready": "Ready! You can start.",
      "lobby.waitingForOwner": "Waiting for the owner to start…",
      "lobby.ownerActivity.idle": "The owner is getting ready…",
      "lobby.ownerActivity.editing": "The owner is creating questions…",
      "lobby.ownerActivity.ready": "The owner's questions are ready. Waiting to start.",
      "lobby.leave": "Leave",

      // badges
      "badge.you": "You",
      "badge.owner": "Owner",
      "badge.member": "Member",
      "badge.answered": "Answered",
      "badge.offline": "Offline",

      // question
      "q.progress": "Question {n} / {total}",
      "q.answered": "Answered",
      "q.host": "You are the host (no answering)",
      "q.waitingOthers": "Waiting for the other players…",
      "q.answeredCount": "{done} / {total} answered",
      "q.timeUp": "Time's up",
      "q.correct": "Correct!",
      "q.wrong": "Wrong",
      "q.noAnswer": "No answer",
      "q.correctAnswer": "Answer: {letter}",
      "q.elapsed": "{sec} s",

      // results
      "result.title": "Results",
      "result.rank": "Rank",
      "result.name": "Name",
      "result.correct": "Correct",
      "result.time": "Total time",
      "result.back": "Back to start",
      "result.showAnswers": "Show answers",
      "result.hideAnswers": "Hide answers",
      "result.answersTitle": "Questions & answers",
      "result.answerMark": "Correct",
      "result.unit.correct": "✓",
      "result.unit.ms": "ms",
      "result.winner": "Winner",
      "result.seconds": "s",

      // misc
      "common.connecting": "Connecting…",
      "common.reconnecting": "Reconnecting…",
      "common.error": "Error",
      "err.generic": "Something went wrong.",
      "err.noQuestions": "No valid questions were found.",
      "err.needName": "Please enter a nickname.",
      "err.needCode": "Please enter a room code.",
      "err.sampleLoad": "Failed to load the sample.",
      "err.jsonLoad": "Failed to load JSON: {msg}",
    },
  };

  let lang = "ja";

  function fmt(s, params) {
    if (!params) return s;
    return s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
  }

  const I18N = {
    get lang() { return lang; },
    setLang(l) {
      lang = l in DICT ? l : "ja";
      this.apply();
      if (typeof global.onLangChange === "function") global.onLangChange();
    },
    toggle() { this.setLang(lang === "ja" ? "en" : "ja"); },
    t(key, params) {
      const d = DICT[lang] || {};
      const s = (key in d) ? d[key] : (DICT.ja[key] != null ? DICT.ja[key] : key);
      return fmt(s, params);
    },
    // Fill all static [data-i18n] / placeholder nodes.
    apply(root) {
      const scope = root || document;
      if (!root) {
        document.documentElement.lang = lang;
        document.title = this.t("app.title");
      }
      scope.querySelectorAll("[data-i18n]").forEach((el) => {
        el.textContent = this.t(el.getAttribute("data-i18n"));
      });
      scope.querySelectorAll("[data-i18n-ph]").forEach((el) => {
        el.setAttribute("placeholder", this.t(el.getAttribute("data-i18n-ph")));
      });
    },
  };

  global.I18N = I18N;
})(window);
