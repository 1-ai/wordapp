// 손글씨 인식: MyScript iink REST(batch). 캔버스에 쓴 획을 보내 글자로 받음.
// 키(Application key, HMAC key)는 설정에서 입력 → 이 기기(localStorage)에만 저장.
(function (root) {
  const URL = 'https://cloud.myscript.com/api/v4.0/iink/batch';
  const LANG = { 영어: 'en_US', 스페인어: 'es_ES', 일본어: 'ja_JP', 중국어: 'zh_CN', 프랑스어: 'fr_FR', 독일어: 'de_DE' };
  const cfg = () => { try { return JSON.parse(localStorage.getItem('wa_hwr') || '{}'); } catch (e) { return {}; } };
  const setCfg = o => { try { localStorage.setItem('wa_hwr', JSON.stringify(Object.assign(cfg(), o))); } catch (e) { } };
  const ready = () => { const c = cfg(); return !!(c.app && c.hmac); };
  const month = () => new Date().toISOString().slice(0, 7);
  const used = () => { const c = cfg(); return c.month === month() ? (c.used || 0) : 0; };
  const bump = () => setCfg({ month: month(), used: used() + 1 });

  async function hmacHex(key, msg) {
    const enc = new TextEncoder();
    const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', k, enc.encode(msg));
    return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // strokes: [{x:[], y:[], t:[], p:[]}] (CSS px, ms). strict=true면 사전(언어 지식) 보정을 꺼서 철자 그대로 읽게 함
  async function recognize(strokes, lang, width, height, strict) {
    const c = cfg();
    if (!c.app || !c.hmac) throw new Error('설정에서 MyScript 키를 먼저 입력하세요');
    const base = { lang: LANG[lang] || 'en_US' };
    const send = async configuration => {
      const body = JSON.stringify({
        configuration, contentType: 'Text', xDPI: 96, yDPI: 96, width: Math.round(width), height: Math.round(height),
        strokeGroups: [{ strokes: strokes.map(s => ({ x: s.x, y: s.y, t: s.t, p: s.p, pointerType: 'PEN' })) }],
      });
      const r = await fetch(URL, { method: 'POST', body, headers: {
        Accept: 'application/vnd.myscript.jiix,application/json', 'Content-Type': 'application/json',
        applicationKey: c.app, hmac: await hmacHex(c.app + c.hmac, body) } });
      bump();
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { }
      return { r, j, txt };
    };
    let res = await send(strict ? Object.assign({ text: { configuration: { addLKText: false } } }, base) : base);
    if (strict && (res.r.status === 400 || res.r.status === 422)) res = await send(base);   // 사전 끄기 설정을 거부하면 기본 설정으로 재시도
    if (!res.r.ok) {
      const m = res.j && (res.j.message || res.j.code);
      if (res.r.status === 401 || res.r.status === 403) throw new Error('키가 맞지 않아요 (' + (m || res.r.status) + ')');
      if (res.r.status === 429) throw new Error('이번 달 무료 사용량을 다 썼어요');
      throw new Error(m || ('HTTP ' + res.r.status));
    }
    const label = String((res.j && res.j.label) || (res.j ? '' : res.txt) || '').trim();
    return { label };
  }

  root.HWR = { cfg, setCfg, ready, used, recognize, LANG };
})(self);
