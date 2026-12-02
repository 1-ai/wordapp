/* 클래스카드식 학습 모드: 암기(플래시카드) / 리콜 / 스펠(틀린 글자 표시·흐릿한 정답 위 다시 쓰기) / 테스트 / 매칭(짝 맞추기) / 크래시(레벨·콤보) / 말하기(음성 인식) */
(function (root) {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  root.initModes = function (ctx) {
    const { S, Core, touch, speakWord, speakMeaning, finishStudy, main, toast } = ctx;
    const curSt = () => S.study;
    const rate = (w, ok) => { w.reviews++; w.lastReview = Core.today(); if (ok) w.right++; else { w.wrong++; w.done = false; w.doneDate = ''; } touch(w); };
    const activeWords = () => S.words.filter(w => !w.deleted && w.word && w.meaning);
    function distract(w, n, key) {
      const same = Core.shuffle(activeWords().filter(x => x.id !== w.id && x.lang === w.lang && x[key] !== w[key]));
      const seen = new Set([w[key]]), out = [];
      for (const x of same) { if (out.length >= n) break; if (!seen.has(x[key])) { seen.add(x[key]); out.push(x); } }
      if (out.length < n) for (const x of Core.shuffle(activeWords().filter(x => x.id !== w.id))) { if (out.length >= n) break; if (!seen.has(x[key])) { seen.add(x[key]); out.push(x); } }
      return out;
    }
    const head = (st, label, pct) => `<div class="row fixed" style="justify-content:space-between"><button class="ghost" data-act="quit">✕ 종료</button>
      <span class="muted">${label}</span><span style="width:60px"></span></div><div class="bar"><i style="width:${Math.round(pct * 100)}%"></i></div>`;
    const meta = w => `<div class="meta"><span class="chip">${esc(w.lang)} · ${esc(w.source)}</span><button class="star" data-act="star">${w.star ? '★' : '☆'}</button></div>`;
    function stopTimers() { const st = S.study; if (!st) return; if (st.raf) cancelAnimationFrame(st.raf); clearInterval(st.iv); clearTimeout(st.tm); st.atok = (st.atok || 0) + 1; st.auto = false; st.raf = 0; }
    // 틀린 카드는 몇 장 뒤에 다시 (마스터할 때까지 반복 — 클래스카드 방식)
    const requeue = (st, w, gap = 3) => { st.q.splice(Math.min(st.q.length, st.i + 1 + gap), 0, w); };
    const prog = st => st.known.size / st.total;

    /* ---- 공통: 철자 비교(틀린 글자 빨강) · 정답 단어+뜻 카드 · 글자 칸(흐릿한 정답 깔기) ---- */
    // 내가 쓴 것과 정답을 글자 단위로 맞춰(편집 거리) 맞음/틀림/빠짐/남음을 표시
    function diffOps(typed, word) {
      const a = [...typed], b = [...word], n = a.length, m = b.length;
      const eq = (x, y) => x.toLowerCase() === y.toLowerCase();
      const D = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
      for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
        D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (eq(a[i - 1], b[j - 1]) ? 0 : 1));
      const ops = []; let i = n, j = m;
      while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (eq(a[i - 1], b[j - 1]) ? 0 : 1)) { ops.push(eq(a[i - 1], b[j - 1]) ? ['ok', a[i - 1], b[j - 1]] : ['sub', a[i - 1], b[j - 1]]); i--; j--; }
        else if (j > 0 && D[i][j] === D[i][j - 1] + 1) { ops.push(['miss', '', b[j - 1]]); j--; }
        else { ops.push(['extra', a[i - 1], '']); i--; }
      }
      return ops.reverse();
    }
    function diffHtml(typed, word) {
      const ops = diffOps(typed || '', word);
      const mine = ops.map(([t, x]) => t === 'ok' ? esc(x) : t === 'sub' ? `<b class="d-bad">${esc(x)}</b>` : t === 'extra' ? `<s class="d-bad">${esc(x)}</s>` : '<b class="d-bad">_</b>').join('');
      const right = ops.map(([t, , y]) => t === 'ok' ? esc(y) : t === 'extra' ? '' : `<b class="d-fix">${esc(y)}</b>`).join('');
      return `<div class="diff"><div><span class="muted">내 답</span> <span class="dw">${mine || '-'}</span></div><div><span class="muted">정답</span> <span class="dw">${right}</span></div></div>`;
    }
    const pairHtml = w => `<div class="pairshow"><b>${esc(w.word)}</b><span>${esc(w.meaning)}</span></div>`;
    // ghost=true: 정답을 흐릿하게 깔아 두고 그 위에 따라 쓰기, 틀린 글자는 빨강
    function slotsHtml(w, typed, hint, ghost) {
      typed = typed || '';
      return [...w.word].map((ch, k) => {
        if (/[\s\-'’.,!?]/.test(ch)) return `<span class="sl sp">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`;
        const t = typed[k];
        if (t) return `<span class="sl f ${ghost && t.toLowerCase() !== ch.toLowerCase() ? 'x' : ''}">${esc(t)}</span>`;
        if (ghost) return `<span class="sl gh">${esc(ch)}</span>`;
        return `<span class="sl">${k < hint ? `<u>${esc(ch)}</u>` : ''}</span>`;
      }).join('');
    }

    /* ---- 암기학습: 플래시카드(앞=단어, 탭하면 뒤집혀 뜻) ---- */
    function learn(skipAuto) {
      const st = curSt(), w = st.q[st.i]; if (!w) { st.auto = false; return finishStudy(); }
      main().innerHTML = `<div class="sess">${head(st, `${st.i + 1} / ${st.q.length} · 외웠어요 ${st.ok}`, st.i / st.q.length)}
        <div class="fcard ${st.rev ? 'flipped' : ''}" id="fcard" data-act="lrevL"><div class="fc-in">
          <div class="fc-face fc-front">${meta(w)}<div class="front">${esc(w.word)}</div>
            <button class="spk" data-act="speak" aria-label="발음">🔈</button><div class="muted">탭하면 뒤집혀요 (Space)</div></div>
          <div class="fc-face fc-back">${meta(w)}<div class="fc-word">${esc(w.word)}</div><div class="back">${esc(w.meaning)}</div>
            ${w.memo ? `<div class="memo">📝 ${esc(w.memo)}</div>` : ''}<div class="muted">${w.done ? '✔ 이미 암기한 단어' : '왼쪽으로 밀면 헷갈려요, 오른쪽은 다음'}</div></div>
        </div></div>
        <div class="acts"><button class="bad" data-act="lconfL">🔁 헷갈려요</button><button class="pri" data-act="lnextL">다음 ▶</button><button class="ok" data-act="lmemL">🎯 외웠어요</button></div>
        <div class="acts"><button data-act="lprevL">⏮ 이전</button><button class="${st.auto ? 'on' : ''}" data-act="lautoL">${st.auto ? '⏸ 자동재생 중' : '▶ 자동재생'}</button></div></div>`;
      const el = $('#fcard'); let x0 = null, y0 = 0;
      el.addEventListener('touchstart', e => { if (e.target.closest('button')) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
      el.addEventListener('touchend', e => {
        if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) { el.dataset.swiped = '1'; dx > 0 ? learnNext(false) : learnConfused(); }
      });
      if (skipAuto) return;
      if (st.auto) autoStep(); else if (!st.rev && S.set.autoSpeak) speakWord(w);
    }
    function setFlip(st, on) { st.rev = on; const el = $('#fcard'); if (el) el.classList.toggle('flipped', on); }
    async function autoStep() {
      const st = curSt(), tok = ++st.atok, w = st.q[st.i];
      const alive = () => S.study === st && st.auto && st.atok === tok;
      if (!st.rev) { await speakWord(w); if (!alive()) return; await sleep(2200); if (!alive()) return; setFlip(st, true); }
      await speakMeaning(w); if (!alive()) return; await sleep(1000); if (!alive()) return;
      learnNext(false);
    }
    // 카드 탭/Space: 앞↔뒤 뒤집기 (뒤로 넘기면 뜻 읽어 줌)
    const learnReveal = () => {
      const st = curSt(), el = $('#fcard'); if (el && el.dataset.swiped) { delete el.dataset.swiped; return; }
      const w = st.q[st.i]; st.atok++; setFlip(st, !st.rev);
      if (st.auto) autoStep(); else if (st.rev) speakMeaning(w); else speakWord(w);
    };
    const learnAuto = () => { const st = curSt(); st.auto = !st.auto; st.atok++; learn(); };
    const learnNext = mem => { const st = curSt(), w = st.q[st.i]; if (!w) return; w.lastReview = Core.today(); if (mem) { w.done = true; w.doneDate = Core.today(); st.ok++; } touch(w); st.i++; st.rev = false; st.atok++; learn(); };
    const learnConfused = () => { const st = curSt(), w = st.q[st.i]; if (!w) return; w.lastReview = Core.today(); touch(w); requeue(st, w, 3); st.i++; st.rev = false; st.atok++; learn(); };
    const learnPrev = () => { const st = curSt(); if (st.i > 0) { st.i--; st.rev = false; st.atok++; learn(); } };

    /* ---- 리콜학습: 단어를 보고 4개 보기에서 뜻 고르기, 틀리면 반복 (클래스카드) ---- */
    function recall() {
      const st = curSt(), w = st.q[st.i]; if (!w) return finishStudy();
      const r = st.res, d = st.dir, key = d === 'w2m' ? 'meaning' : 'word';
      if (!st.opts || st.optsFor !== w.id + ':' + st.i) { st.opts = Core.shuffle([w, ...distract(w, 3, key)]); st.optsFor = w.id + ':' + st.i; }
      main().innerHTML = `<div class="sess">${head(st, `마스터 ${st.known.size} / ${st.total} · 남은 카드 ${st.q.length - st.i} · ❌${st.bad}`, prog(st))}
        <div class="card flash">${meta(w)}<div class="front">${esc(d === 'w2m' ? w.word : w.meaning)}</div>
        ${d === 'w2m' ? '<button class="spk" data-act="speak" aria-label="발음">🔈</button>' : ''}
        <div class="grid2" style="width:100%;max-width:640px">${st.opts.map((o, k) => {
          let cls = ''; if (r) { if (o.id === w.id) cls = 'ok'; else if (k === r.pick) cls = 'bad'; }
          return `<button class="${cls}" style="min-height:64px" data-act="rcpick" data-k="${k}" ${r ? 'disabled' : ''}><span class="kbd">${k + 1}</span> ${esc(o[key])}</button>`; }).join('')}</div>
        ${r && !r.ok && w.memo ? `<div class="memo">📝 ${esc(w.memo)}</div>` : ''}</div>
        <div class="acts">${r ? '<button class="pri" data-act="rcnext">다음 ↵</button>' : '<button class="ghost" data-act="rcpick" data-k="-1">모르겠어요</button>'}</div></div>`;
      if (!r && d === 'w2m' && S.set.autoSpeak) speakWord(w);
    }
    function recallPick(k) {
      const st = curSt(), w = st.q[st.i]; if (!w || st.res) return;
      const ok = k >= 0 && st.opts[k].id === w.id;
      rate(w, ok); st.res = { ok, pick: k };
      if (ok) { st.known.add(w.id); st.ok++; } else { st.bad++; requeue(st, w); }
      recall(); if (ok) { if (st.dir === 'm2w') speakWord(w); st.tm = setTimeout(() => { if (S.study === st && st.res) recallNext(); }, 900); }
    }
    function recallNext() { const st = curSt(); clearTimeout(st.tm); st.i++; st.res = null; st.opts = null; recall(); }

    /* ---- 스펠학습: 틀리면 틀린 글자 빨강 + 흐릿한 정답 위에 다시 쓰기, 맞으면 단어·뜻 함께 ---- */
    function spell() {
      const st = curSt(), w = st.q[st.i]; if (!w) return finishStudy();
      const r = st.res, copy = r && r.stage === 'copy';
      main().innerHTML = `<div class="sess">${head(st, `마스터 ${st.known.size} / ${st.total} · 남은 카드 ${st.q.length - st.i}`, prog(st))}
        <div class="card flash">${meta(w)}<div class="front">${esc(w.meaning)}</div>
        ${r && r.ok ? `<div class="back" style="color:${r.hinted || r.copied ? 'var(--warn)' : 'var(--ok)'}">${r.copied ? '✍️ 다시 쓰기 완료 — 정답은 아니에요(오답 기록), 뒤에서 다시 나와요' : r.hinted ? '💡 힌트를 써서 오답 처리 — 다시 나와요' : '⭕ 정답!'}</div>${pairHtml(w)}`
          : `${copy ? `<div class="back" style="color:var(--bad)">❌ 틀렸어요</div>${diffHtml(r.ans, w.word)}<div class="muted">흐릿한 정답 위에 다시 써 보세요</div>` : ''}<div class="slots" id="slots"></div>`}
        <input id="sp" autocomplete="off" autocapitalize="none" spellcheck="false" ${r && r.ok ? 'disabled' : ''} placeholder="${copy ? '정답 다시 쓰기' : esc(w.lang) + ' 철자'}" value="${r && r.ok ? esc(r.ans || '') : ''}" style="max-width:420px;text-align:center;font-size:1.4rem"></div>
        <div class="acts">${r && r.ok ? '<button class="pri" data-act="spnext">다음 ↵</button>' : `${copy ? '' : '<button data-act="sphint">💡 힌트</button>'}<button data-act="splisten">🔈 듣기</button><button class="pri" data-act="spok">확인 ↵</button>`}</div></div>`;
      const inp = $('#sp'), slots = $('#slots'), h = copy ? 0 : st.hint;
      if (slots) slots.innerHTML = slotsHtml(w, '', h, copy);
      if (!(r && r.ok)) {
        inp.focus();
        inp.oninput = () => { slots.innerHTML = slotsHtml(w, inp.value, h, copy); };
        inp.onkeydown = e => { if (e.key === 'Enter') spellCheck(); };
      }
    }
    function spellCheck() {
      const st = curSt(), w = st.q[st.i], ans = ($('#sp').value || '').trim(); if (!ans) return;
      const good = Core.norm(ans) === Core.norm(w.word);
      if (st.res && st.res.stage === 'copy') {
        if (good) { st.res = { ok: true, copied: true, ans }; spell(); speakWord(w); return; }   // 다시 쓰기 성공 → 단어·뜻 보여 주고 다음
        toast('빨간 글자를 확인하고 다시 써 보세요'); $('#sp').value = ''; $('#sp').dispatchEvent(new Event('input')); return;
      }
      if (good && !st.hint) { rate(w, true); st.known.add(w.id); st.ok++; st.res = { ok: true, ans }; spell(); speakWord(w); }
      else if (good) { rate(w, false); st.bad++; requeue(st, w); st.res = { ok: true, hinted: true, ans }; spell(); speakWord(w); }
      else { rate(w, false); st.bad++; requeue(st, w); st.res = { ok: false, stage: 'copy', ans }; spell(); speakWord(w); }
    }
    const spellNext = () => { const st = curSt(); st.i++; st.res = null; st.hint = 0; spell(); };

    /* ---- 테스트: 객관식 / 주관식 / 듣기 ---- */
    function buildTest(st) {
      const type = S.set.testType || 'mix';
      const n = S.set.testN === 0 ? st.q.length : Math.min(S.set.testN || 20, st.q.length);
      st.q = Core.shuffle(st.q.slice()).slice(0, n);
      st.qs = st.q.map(w => {
        let t = type === 'mix' ? ['mc', 'mc', 'sub', 'ls'][Math.floor(Math.random() * 4)] : type;
        const d = Math.random() < .5 ? 'w2m' : 'm2w', key = t === 'ls' ? 'word' : (d === 'w2m' ? 'meaning' : 'word');
        let opts = null;
        if (t === 'mc' || t === 'ls') { const ds = distract(w, 3, key); if (ds.length < 3) t = 'sub'; else opts = Core.shuffle([w, ...ds]); }
        return { w, t, d, opts, key };
      });
      st.wrongs = []; st.t0 = Date.now();
    }
    function test() {
      const st = curSt(); const q = st.qs[st.i];
      if (!q) return testResult();
      const w = q.w, r = st.res;
      const prompt = q.t === 'sub' ? w.meaning : q.t === 'ls' ? '🔈 듣고 알맞은 단어를 고르세요' : (q.d === 'w2m' ? w.word : w.meaning);
      let body;
      if (q.t === 'mc' || q.t === 'ls') {
        body = `${q.t === 'ls' ? '<button class="spk" data-act="tplay" aria-label="다시 듣기">🔈</button>' : ''}<div class="grid2" style="width:100%;max-width:640px">${q.opts.map((o, k) => {
          let cls = ''; if (r) { if (o.id === w.id) cls = 'ok'; else if (k === r.pick) cls = 'bad'; }
          return `<button class="${cls}" style="min-height:64px" data-act="tch" data-k="${k}" ${r ? 'disabled' : ''}>${esc(o[q.key])}</button>`; }).join('')}</div>`;
      } else {
        body = `<input id="sp" autocomplete="off" autocapitalize="none" spellcheck="false" ${r ? 'disabled' : ''} value="${r ? esc(r.ans || '') : ''}" style="max-width:420px;text-align:center;font-size:1.3rem">
          ${r ? `<div class="back" style="color:${r.ok ? 'var(--ok)' : 'var(--bad)'}">${r.ok ? '⭕' : '❌'} ${esc(w.word)}</div>` : ''}`;
      }
      main().innerHTML = `<div class="sess">${head(st, `${st.i + 1} / ${st.qs.length} · 정답 ${st.ok} · ⏱ ${Math.round((Date.now() - st.t0) / 1000)}초`, st.i / st.qs.length)}
        <div class="card flash"><span class="chip">${{ mc: '객관식', sub: '주관식', ls: '듣기' }[q.t]}</span><div class="front" style="${q.t === 'ls' ? 'font-size:1.3rem' : ''}">${esc(prompt)}</div>${body}</div>
        <div class="acts">${r ? '<button class="pri" data-act="tnext">다음 ↵</button>' : (q.t === 'sub' ? '<button class="pri" data-act="tsub">확인 ↵</button>' : '<button class="ghost" data-act="tskip">모르겠어요</button>')}</div></div>`;
      const inp = $('#sp'); if (inp && !r) { inp.focus(); inp.onkeydown = e => { if (e.key === 'Enter') testSub(); }; }
      if (q.t === 'ls' && !r) speakWord(w);
      clearInterval(st.iv);
      const lim = (({ slow: 20, normal: 12, fast: 7, vfast: 4 })[S.set.testSpeed] || 0) * (q.t === 'sub' ? 2.5 : q.t === 'ls' ? 1.4 : 1);
      if (lim && !r) {
        const t0 = Date.now(), card = $('.flash'); card.insertAdjacentHTML('beforeend', '<div class="bar" style="width:100%;max-width:640px"><i id="tbar" style="width:100%;background:var(--bad)"></i></div>');
        st.iv = setInterval(() => {
          const bar = $('#tbar'), left = 1 - (Date.now() - t0) / (lim * 1000);
          if (S.study !== st || !bar || st.res) return clearInterval(st.iv);
          bar.style.width = Math.max(0, left * 100) + '%';
          if (left <= 0) { clearInterval(st.iv); testAnswer(false, -1, ''); }
        }, 100);
      }
    }
    function testAnswer(ok, pick, ans) {
      const st = curSt(), q = st.qs[st.i]; if (st.res) return; clearInterval(st.iv);
      st.res = { ok, pick, ans }; rate(q.w, ok); if (ok) st.ok++; else st.wrongs.push(q.w);
      test();
      if (ok) { if (q.t !== 'ls') speakWord(q.w); st.tm = setTimeout(() => { if (S.study === st && st.res) testNext(); }, 1100); }
    }
    const testPick = k => { const q = curSt().qs[curSt().i]; testAnswer(q.opts[k].id === q.w.id, k); };
    const testSkip = () => testAnswer(false, -1);
    function testSub() { const q = curSt().qs[curSt().i], v = ($('#sp').value || '').trim(); if (!v) return; testAnswer(Core.norm(v) === Core.norm(q.w.word), -1, v); }
    function testNext() { const st = curSt(); clearTimeout(st.tm); st.i++; st.res = null; test(); }
    const testPlay = () => { const st = curSt(); speakWord(st.qs[st.i].w); };
    function testResult() {
      const st = curSt(), n = st.qs.length, pct = Math.round(st.ok / n * 100), sec = Math.round((Date.now() - st.t0) / 1000);
      ctx.markStage('test', pct);
      main().innerHTML = `<div class="card" style="text-align:center"><div class="big">${pct >= 90 ? '🏆' : pct >= 70 ? '👍' : '💪'} ${pct}점</div><p>${st.ok} / ${n} 정답 · ⏱ ${sec}초</p></div>
        ${st.wrongs.length ? `<div class="card"><h2>오답 노트</h2>${st.wrongs.map(w => `<div class="hb" style="grid-template-columns:1fr 1fr"><b>${esc(w.word)}</b><span>${esc(w.meaning)}</span></div>`).join('')}</div>` : ''}
        <div class="row">${ctx.nextHtml()}${st.wrongs.length ? '<button class="pri" data-act="tretry">오답만 다시 시험</button>' : ''}<button class="ok" data-act="tmem">맞힌 단어 암기완료 처리</button><button data-act="quit">세트로</button></div>`;
    }
    function testRetry() { const st = curSt(); st.q = st.wrongs.slice(); st.i = 0; st.ok = 0; st.res = null; buildTest(st); test(); }
    function testMemAll() { const st = curSt(); const wr = new Set(st.wrongs.map(w => w.id)); let n = 0; st.qs.forEach(q => { if (!wr.has(q.w.id) && !q.w.done) { q.w.done = true; q.w.doneDate = Core.today(); touch(q.w); n++; } }); toast(`${n}개 암기완료로 표시했어요`); }

    /* ---- 매칭(짝 맞추기): 카드를 모두 엎어 두고 두 장씩 뒤집기. 짝이면 열린 채 보여 준 뒤 새 카드로 교체, 아니면 다시 엎음 ---- */
    // 판(최대 12칸)에는 항상 완성된 짝이 남도록, 짝이 없는 반쪽 카드는 최대 2장만 둔다
    const BOARD = 12;
    const card = (w, k) => ({ id: w.id, k, t: k === 'w' ? w.word : w.meaning, s: 'down' });
    function matchStart(st) {
      const words = st.q.slice(); st.mwords = words; st.t0 = Date.now(); st.miss = 0; st.matched = 0;
      st.missed = new Set(); st.up = []; st.lock = false; st.dangling = [];
      let cards = [];
      if (words.length * 2 <= BOARD) { words.forEach(w => cards.push(card(w, 'w'), card(w, 'm'))); st.ni = words.length; }
      else {
        const full = BOARD / 2 - 1;                               // 5쌍은 완성, 나머지 두 칸은 서로 다른 단어의 반쪽
        words.slice(0, full).forEach(w => cards.push(card(w, 'w'), card(w, 'm')));
        cards.push(card(words[full], 'w')); st.dangling.push(card(words[full], 'm'));
        cards.push(card(words[full + 1], 'm')); st.dangling.push(card(words[full + 1], 'w'));
        st.ni = full + 2;
      }
      st.board = Core.shuffle(cards);
      matchDraw();
      clearInterval(st.iv); st.iv = setInterval(() => { const el = $('#mt'); if (!el || S.study !== st) return clearInterval(st.iv); el.textContent = Math.round((Date.now() - st.t0) / 1000) + '초'; }, 500);
    }
    function matchDraw() {
      const st = curSt(), total = st.mwords.length;
      main().innerHTML = `<div class="sess">${head(st, `짝 ${st.matched} / ${total} · ⏱ <span id="mt">${Math.round((Date.now() - st.t0) / 1000)}초</span> · 실수 ${st.miss}`, st.matched / total)}
        <div class="mem">${st.board.map((c, k) => !c ? '<div class="mc empty"></div>'
          : `<button class="mc ${c.s} ${c.k === 'w' ? 'kw' : 'km'} ${st.anim && st.anim.includes(k) ? 'anim' : ''}" data-act="mt" data-k="${k}" ${c.s !== 'down' ? 'disabled' : ''}>
              <span class="mc-face">${c.s === 'down' ? '?' : esc(c.t)}</span></button>`).join('')}</div></div>`;
      st.anim = null;
    }
    function matchTap(k) {
      const st = curSt(), c = st.board[k];
      if (!c || c.s !== 'down' || st.lock) return;
      c.s = 'up'; st.up.push(k); st.anim = [k];
      if (c.k === 'w') speakIf(c);
      if (st.up.length < 2) return matchDraw();
      const [a, b] = st.up.map(i => st.board[i]); const pair = st.up.slice(); st.up = [];
      if (a.id === b.id) {                                         // 짝! 열린 채로 잠깐 보여 주고 새 카드로 교체
        a.s = b.s = 'done'; st.matched++; st.lock = true;
        const w = st.mwords.find(x => x.id === a.id); const clean = !st.missed.has(a.id);
        rate(w, clean); if (clean) st.ok++; else st.bad++;
        matchDraw();
        st.tm = setTimeout(() => { if (S.study !== st) return; refill(st, pair); st.lock = false; if (st.matched >= st.mwords.length) return matchDone(); matchDraw(); }, 800);
      } else {                                                     // 짝이 아님 → 보여 준 뒤 다시 엎기
        st.miss++; st.missed.add(a.id); st.missed.add(b.id); st.lock = true;
        a.s = b.s = 'wrong'; matchDraw();
        st.tm = setTimeout(() => { if (S.study !== st) return; a.s = b.s = 'down'; st.lock = false; matchDraw(); }, 900);
      }
    }
    // 비운 두 칸: 기다리던 반쪽의 짝 1장 + 새 단어의 반쪽 1장(남은 단어가 없으면 기다리던 짝만)
    function refill(st, slots) {
      const words = st.mwords;
      slots.forEach((k, n) => {
        let c = null;
        if (n === 0 && st.dangling.length) c = st.dangling.shift();
        else if (st.ni < words.length) { const w = words[st.ni++]; const half = Math.random() < .5 ? 'w' : 'm'; c = card(w, half); st.dangling.push(card(w, half === 'w' ? 'm' : 'w')); }
        else if (st.dangling.length) c = st.dangling.shift();
        st.board[k] = c;
      });
      st.anim = slots.filter(k => st.board[k]);
    }
    const speakIf = t => { if (t.k === 'w' && S.set.autoSpeak) { const w = S.words.find(x => x.id === t.id); w && speakWord(w); } };
    function matchDone() {
      const st = curSt(); clearInterval(st.iv);
      const sec = +((Date.now() - st.t0) / 1000).toFixed(1);
      const best = ctx.recordBest('matchBest', sec, true);
      st.extra = `⏱ ${sec}초 · 실수 ${st.miss}회${best ? ' · 🏅 신기록!' : ''}`;
      st.i = st.q.length; finishStudy();
    }

    /* ---- 크래시: 떨어지는 단어/뜻을 맞히기. 레벨·속도·콤보·보너스 목숨·효과음 ---- */
    let actx = null;
    function sfx(kind) {
      if (S.set.sfx === false) return;
      try {
        actx = actx || new (window.AudioContext || window.webkitAudioContext)();
        const notes = { ok: [[660, .07], [880, .09]], bad: [[150, .22]], up: [[523, .08], [659, .08], [784, .08], [1047, .14]], life: [[880, .08], [1175, .12]] }[kind] || [];
        let t = actx.currentTime;
        for (const [f, d] of notes) {
          const o = actx.createOscillator(), g = actx.createGain();
          o.type = kind === 'bad' ? 'sawtooth' : 'triangle'; o.frequency.value = f;
          g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
          o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d); t += d;
        }
      } catch (e) { }
    }
    function crashStart(st) { st.lives = 3; st.score = 0; st.combo = 0; st.maxCombo = 0; st.hits = 0; st.level = 1; st.i = 0; crashQ(); }
    function crashQ() {
      const st = curSt(); stopTimers(); const w = st.q[st.i];
      if (!w || st.lives <= 0) {
        const clear = !w && st.lives > 0; if (clear) st.score += st.lives * 50;                // 완주 보너스
        st.ok = st.hits; st.bad = st.misses || 0;
        const nb = ctx.recordBest('crashBest', st.score, false);
        st.extra = `${clear ? '🏁 완주! (남은 목숨 보너스) · ' : '💥 게임 오버 · '}점수 ${st.score} · 레벨 ${st.level} · 최대 콤보 ${st.maxCombo}${nb ? ' · 🏅 신기록!' : ''}`;
        return finishStudy();
      }
      st.dir = Math.random() < .6 ? 'm2w' : 'w2m';                 // 뜻→단어 / 단어→뜻 섞기
      const key = st.dir === 'm2w' ? 'word' : 'meaning';
      st.opts = Core.shuffle([w, ...distract(w, 3, key)]); st.lock = false;
      st.dur = Math.max(2200, 7500 - (st.level - 1) * 650);
      main().innerHTML = `<div class="sess">${head(st, `Lv.${st.level} · 점수 ${st.score} · 콤보 ${st.combo}🔥 · ${'❤️'.repeat(st.lives)}`, st.i / st.q.length)}
        <div class="crash lv${Math.min(st.level, 6)}" id="cr"><button class="ghost sfxbtn" data-act="sfx">${S.set.sfx === false ? '🔇' : '🔊'}</button>
          <div class="fall ${st.dir}" id="fall">${esc(st.dir === 'm2w' ? w.meaning : w.word)}</div><div class="ground"></div></div>
        <div class="grid2">${st.opts.map((o, k) => `<button style="min-height:64px;font-size:1.1rem" data-act="cpick" data-k="${k}"><span class="kbd">${k + 1}</span> ${esc(o[key])}</button>`).join('')}</div></div>`;
      if (st.dir === 'w2m' && S.set.autoSpeak) speakWord(w);
      st.t0 = performance.now();
      const step = now => {
        if (S.study !== st || st.lock) return;
        const el = $('#fall'), box = $('#cr'); if (!el) return;
        const p = Math.min(1, (now - st.t0) / st.dur);
        el.style.transform = `translate(-50%, ${p * (box.clientHeight - el.offsetHeight - 6)}px)`;
        if (p >= 1) return crashHit(-1);
        st.raf = requestAnimationFrame(step);
      };
      st.raf = requestAnimationFrame(step);
    }
    function pop(text, cls) {
      const box = $('#cr'), f = $('#fall'); if (!box) return;
      const d = document.createElement('div'); d.className = 'pop ' + (cls || ''); d.textContent = text;
      if (f) { const fr = f.getBoundingClientRect(), br = box.getBoundingClientRect(); d.style.top = Math.max(0, fr.top - br.top) + 'px'; }
      box.appendChild(d);
    }
    function crashHit(k) {
      const st = curSt(); if (st.lock) return; st.lock = true; cancelAnimationFrame(st.raf);
      const w = st.q[st.i], ok = k >= 0 && st.opts[k].id === w.id;
      const left = Math.max(0, 1 - (performance.now() - st.t0) / st.dur);
      rate(w, ok);
      document.querySelectorAll('[data-act=cpick]').forEach((b, j) => { b.disabled = true; if (st.opts[j].id === w.id) b.classList.add('ok'); else if (j === k) b.classList.add('bad'); });
      const box = $('#cr'), f = $('#fall');
      if (ok) {
        st.hits++; st.combo++; st.maxCombo = Math.max(st.maxCombo, st.combo);
        const gain = 10 * st.level + Math.min(st.combo, 10) * 3 + Math.round(left * 20);   // 레벨 + 콤보 + 빨리 맞힌 보너스
        st.score += gain; sfx('ok'); if (f) f.classList.add('boom'); pop('+' + gain, 'good');
        if (st.combo > 1) pop(`콤보 x${st.combo}!`, 'combo');
        if (st.combo % 8 === 0 && st.lives < 5) { st.lives++; setTimeout(() => sfx('life'), 200); pop('❤️ +1', 'life'); }
        if (st.hits % 5 === 0) { st.level++; setTimeout(() => sfx('up'), 250); pop(`레벨 업! Lv.${st.level}`, 'level'); }
        if (st.dir === 'm2w') speakWord(w);
      } else {
        st.misses = (st.misses || 0) + 1; st.combo = 0; st.lives--; st.q.splice(Math.min(st.q.length, st.i + 4), 0, w);
        sfx('bad'); if (box) box.classList.add('shake'); if (f) f.classList.add('miss'); pop(k < 0 ? '놓쳤어요!' : '❌', 'bad');
      }
      st.tm = setTimeout(() => { if (S.study !== st) return; st.i++; crashQ(); }, ok ? 650 : 1300);
    }

    /* ---- 말하기 암기: 뜻 보고 영어로 말하기 / 영단어 보고 뜻 말하기 (음성 인식) ---- */
    // 개선: ① 마이크를 켜기 전에 앱 소리(발음 재생)를 끄고 잠깐 기다림 → 앱 소리를 엉뚱한 말로 받아 적는 문제 방지
    //       ② 최종 결과 없이 끝나도 들은 말(중간 결과)로 채점 → "인식했는데 취소" 방지
    //       ③ 한두 글자 차이는 인정, 못 알아들으면 한 번은 벌점 없이 다시 말하기
    const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
    const kn = s => String(s || '').toLowerCase().replace(/[^a-z0-9가-힣À-ɏ]/g, '');
    function lev(a, b) {
      if (Math.abs(a.length - b.length) > 2) return 9;
      const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
      for (let j = 1; j <= b.length; j++) d[0][j] = j;
      for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      return d[a.length][b.length];
    }
    const tol = n => (n >= 11 ? 2 : n >= 8 ? 1 : 0);         // 긴 단어만 한두 글자 인식 오차 허용 (짧은 단어는 bandana≠banana처럼 다른 단어일 수 있음)
    const sameStem = (x, t) => [t + 's', t + 'es', t + 'ed', t + 'd', t + 'ing', t.replace(/e$/, '') + 'ing'].includes(x);   // apples·enrolled·making
    function speakJudge(w, dir, alts) {
      if (dir === 'm2w') {
        const t = Core.norm(w.word);
        return alts.some(a => {
          const words = String(a || '').toLowerCase().replace(/^(a|an|the|to)\s+/, '').trim();
          const x = Core.norm(words);
          if (!x) return false;
          if (x === t || (x.includes(t) && x.length - t.length <= 6)) return true;
          if (sameStem(x, t) || lev(x, t) <= tol(t.length)) return true;
          return words.split(/\s+/).some(p => { const y = Core.norm(p); return y && (y === t || sameStem(y, t) || lev(y, t) <= tol(t.length)); });
        });
      }
      const parts = String(w.meaning).split(/\s*[,;\/]\s*/).map(kn).filter(Boolean);
      return alts.some(a => { const x = kn(a); if (!x) return false;
        return parts.some(p => {
          const stem = p.replace(/(하다|되다|이다|다)$/, '');
          if (x.includes(p) || (stem.length >= 2 && x.includes(stem)) || (x.length >= 2 && p.includes(x))) return true;
          return p.length >= 3 && lev(x.replace(/(요|이요|입니다|이에요|예요)$/, ''), p) <= 1;   // 한 글자 차이
        }); });
    }
    function speakDraw() {
      const st = curSt(), w = st.q[st.i]; if (!w) return finishStudy();
      if (st.sdFor !== st.i) { const sd = S.set.speakDir || 'mix'; st.sd = sd === 'mix' ? (Math.random() < .5 ? 'm2w' : 'w2m') : sd; st.sdFor = st.i; st.tries = 0; st.retryMsg = ''; }
      const r = st.res, dir = st.sd, can = !!SR();
      const ask = dir === 'm2w' ? `<div class="askbar en">🇺🇸 이 뜻의 <b>${esc(w.lang)} 단어</b>를 말하세요</div>` : `<div class="askbar ko">🇰🇷 이 단어의 <b>한국어 뜻</b>을 말하세요</div>`;
      main().innerHTML = `<div class="sess">${head(st, `마스터 ${st.known.size} / ${st.total} · 남은 카드 ${st.q.length - st.i} · ❌${st.bad}`, prog(st))}
        <div class="card flash">${meta(w)}
          ${ask}
          <div class="front">${esc(dir === 'm2w' ? w.meaning : w.word)}</div>
          ${dir === 'w2m' ? '<button class="spk" data-act="speak" aria-label="발음">🔈</button>' : ''}
          ${r ? (r.ok ? `<div class="back" style="color:var(--ok)">⭕ ${r.forced ? '정답으로 처리했어요' : '정답!'}</div>${pairHtml(w)}`
              : `<div class="back" style="color:var(--bad)">❌ 들린 말: "${esc(r.heard || '')}"</div>${r.alts && r.alts.length > 1 ? `<div class="muted">다른 후보: ${r.alts.slice(1).map(esc).join(' / ')}</div>` : ''}${pairHtml(w)}`) : ''}
          ${!r && st.retryMsg ? `<div class="back" style="color:var(--warn);font-size:1.1rem">${st.retryMsg}</div>` : ''}
          ${!(r && r.ok) && !r ? (can ? `<button class="mic ${st.listening ? 'on' : ''}" data-act="skmic" aria-label="말하기">🎤</button><div class="muted" id="sktxt">${st.listening ? '듣는 중… 말해 보세요' : '마이크를 누르고 말하세요 (Space)'}</div>`
            : '<div class="muted">이 브라우저는 음성 인식을 지원하지 않아요. 안드로이드 Chrome에서 사용해 주세요.</div>') : ''}
        </div>
        <div class="acts">${r && r.ok ? '<button class="pri" data-act="sknext">다음 ↵</button>'
          : r ? '<button data-act="skforce">인식이 틀렸어요<br><span class="kbd">맞게 말했으면 정답 처리</span></button><button class="pri" data-act="sknext">다음 ↵</button>'
          : '<button class="ghost" data-act="skskip">모르겠어요</button>'}</div></div>`;
      if (!r && !st.tries && dir === 'w2m' && S.set.autoSpeak) speakWord(w);
    }
    async function speakListen() {
      const st = curSt(), w = st.q[st.i], Rec = SR(); if (!w || !Rec || st.listening) return;
      if (st.res) return;
      if (ctx.stopSpeech) ctx.stopSpeech();                       // ① 발음 재생 중이면 끄고
      st.listening = true; speakDraw();
      await sleep(250);                                            //    스피커 소리가 마이크에 들어가지 않게 잠깐 대기
      if (S.study !== st || st.q[st.i] !== w || !st.listening) return;
      const rec = new Rec(); st.rec = rec; st.heardAlts = [];
      rec.lang = st.sd === 'm2w' ? ctx.langCode(w) : 'ko-KR'; rec.interimResults = true; rec.maxAlternatives = 5; rec.continuous = false;
      let done = false;
      const finish = alts => { if (done) return; done = true; try { rec.abort(); } catch (e) { } speakResult(st, w, alts); };
      rec.onresult = e => {
        const res = e.results[e.results.length - 1], alts = [...res].map(a => a.transcript).filter(Boolean);
        if (alts.length) st.heardAlts = alts;
        const t = $('#sktxt'); if (t) t.textContent = '🗣 ' + (alts[0] || '');
        if (res.isFinal) finish(alts);
      };
      rec.onerror = e => {
        if (done) return;
        if (st.heardAlts.length) return finish(st.heardAlts);       // ② 오류로 끝나도 들은 말이 있으면 그걸로 채점
        if (e.error === 'aborted') return;                         //    (화면 이동 등으로 멈춘 경우는 조용히)
        done = true; st.listening = false;
        const msg = { 'not-allowed': '마이크 권한을 허용해 주세요', 'no-speech': '아무 말도 들리지 않았어요. 마이크를 다시 눌러 주세요', network: '인터넷 연결을 확인하세요', 'audio-capture': '마이크를 찾을 수 없어요' }[e.error] || ('음성 인식 오류: ' + e.error);
        if (S.study === st) { speakDraw(); toast(msg); }
      };
      rec.onend = () => {
        if (done) return;
        if (st.heardAlts.length) return finish(st.heardAlts);       // ② 최종 결과 없이 끝나도 중간 결과로 채점
        done = true; st.listening = false;
        if (S.study === st && st.q[st.i] === w) { speakDraw(); toast('잘 안 들렸어요. 마이크를 다시 눌러 주세요'); }
      };
      try { rec.start(); } catch (e) { st.listening = false; speakDraw(); return toast('음성 인식을 시작하지 못했어요'); }
    }
    function speakResult(st, w, alts) {
      st.listening = false; if (S.study !== st || st.q[st.i] !== w) return;
      alts = (alts || []).filter(a => String(a).trim());
      const ok = alts.length > 0 && speakJudge(w, st.sd, alts);
      if (ok) {
        rate(w, true); st.known.add(w.id); st.ok++; st.res = { ok: true, heard: alts[0], alts }; st.retryMsg = '';
        speakDraw(); speakWord(w); return;
      }
      if (alts.length && !st.tries) {                              // ③ 첫 실패는 벌점 없이 다시 말하기
        st.tries = 1; st.retryMsg = `🤔 "${esc(alts[0])}"(으)로 들렸어요. 한 번 더 또박또박 말해 보세요`;
        speakDraw(); return;
      }
      rate(w, false); st.bad++; st.reqAt = Math.min(st.q.length, st.i + 4); st.q.splice(st.reqAt, 0, w);
      st.res = { ok: false, heard: alts[0] || '', alts }; st.retryMsg = '';
      speakDraw();
    }
    function speakForce() {
      const st = curSt(), w = st.q[st.i]; if (!st.res || st.res.ok) return;
      w.wrong = Math.max(0, w.wrong - 1); w.right++; touch(w); st.bad = Math.max(0, st.bad - 1); st.ok++; st.known.add(w.id);
      if (st.q[st.reqAt] === w) st.q.splice(st.reqAt, 1);
      st.res = { ok: true, forced: true, heard: st.res.heard }; speakDraw();
    }
    function speakSkip() { const st = curSt(), w = st.q[st.i]; if (st.rec) try { st.rec.abort(); } catch (e) { } st.listening = false; st.tries = 1; speakResult(st, w, []); }
    function speakNext() { const st = curSt(); if (st.rec) try { st.rec.abort(); } catch (e) { } st.listening = false; st.i++; st.res = null; speakDraw(); }

    root.Modes = { learn, learnNext, learnPrev, learnAuto, learnReveal, learnConfused, recall, recallPick, recallNext, spell, spellCheck, spellNext, slotsHtml, diffHtml, pairHtml,
      buildTest, test, testPick, testSkip, testSub, testNext, testRetry, testMemAll, testPlay,
      matchStart, matchDraw, matchTap, crashStart, crashQ, crashHit, speakDraw, speakListen, speakForce, speakSkip, speakNext, speakJudge, stopTimers, rate, sfx };
  };
})(self);
