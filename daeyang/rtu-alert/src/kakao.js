'use strict';
// 카카오 "나에게 보내기" + 토큰 자동 갱신
// 토큰 파일(DATA_DIR/kakao_token.json): access_token, refresh_token, expires_in, issued_at(초) ...
// access_token 은 약 6시간, refresh_token 은 60일 — 갱신 때 refresh_token 이 새로 오면 같이 저장

const fs = require('fs');
const path = require('path');
const https = require('https');
const querystring = require('querystring');

function post(url, form, headers = {}) {
  const body = querystring.stringify(form);
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: u.hostname, path: u.pathname, method: 'POST', timeout: 15000,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8', 'Content-Length': Buffer.byteLength(body), ...headers },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (_) { /* 그대로 */ }
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
        else reject(new Error(`HTTP ${res.statusCode} ${data.slice(0, 300)}`));
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

class Kakao {
  constructor({ restApiKey, clientSecret, tokenFile, linkUrl, dryRun, log }) {
    this.restApiKey = restApiKey;
    this.clientSecret = clientSecret;
    this.tokenFile = tokenFile;
    this.receiversFile = path.join(path.dirname(tokenFile), 'kakao_receivers.json');
    this.linkUrl = linkUrl;
    this.dryRun = dryRun;
    this.log = log || console.log;
  }

  readToken() {
    return JSON.parse(fs.readFileSync(this.tokenFile, 'utf8'));
  }

  writeToken(t) {
    const tmp = this.tokenFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(t, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.tokenFile);
  }

  async refresh(force = false) {
    const t = this.readToken();
    const nowSec = Math.floor(Date.now() / 1000);
    const expAt = (t.issued_at || 0) + (t.expires_in || 0);
    if (!force && expAt - nowSec > 30 * 60) return t;              // 30분 넘게 남았으면 그대로
    const form = { grant_type: 'refresh_token', client_id: this.restApiKey, refresh_token: t.refresh_token };
    if (this.clientSecret) form.client_secret = this.clientSecret;
    const r = await post('https://kauth.kakao.com/oauth/token', form);
    const next = { ...t, access_token: r.access_token, expires_in: r.expires_in, issued_at: nowSec };
    if (r.refresh_token) {                                          // 만료 1개월 안쪽이면 새 refresh_token 이 옴
      next.refresh_token = r.refresh_token;
      next.refresh_token_expires_in = r.refresh_token_expires_in;
      next.refresh_issued_at = nowSec;
      this.log('[kakao] refresh_token 새로 받음');
    }
    this.writeToken(next);
    this.log('[kakao] access_token 갱신');
    return next;
  }

  // 갱신 토큰 남은 일수 (요약에 경고용)
  refreshDaysLeft() {
    try {
      const t = this.readToken();
      const base = t.refresh_issued_at || t.issued_at;
      if (!base || !t.refresh_token_expires_in) return null;
      return Math.floor((base + t.refresh_token_expires_in - Date.now() / 1000) / 86400);
    } catch (_) { return null; }
  }

  // 받는 사람 목록(receivers.json: {"receivers":[{"name","uuid"}]}) — 있으면 "친구에게 보내기", 없으면 "나에게 보내기"
  // 나에게 보내기는 휴대폰 알림이 안 울려서(12/7 확인) 친구에게 보내기를 기본으로 씀
  readReceivers() {
    try {
      const r = JSON.parse(fs.readFileSync(this.receiversFile, 'utf8')).receivers || [];
      return r.filter((x) => x && x.uuid);
    } catch (_) { return []; }
  }

  async send(text) {
    if (this.dryRun) { this.log('[미리보기 — 카톡 안 보냄]\n' + text + '\n'); return; }
    const tmpl = { object_type: 'text', text, link: { web_url: this.linkUrl, mobile_web_url: this.linkUrl }, button_title: '모니터링 열기' };
    const receivers = this.readReceivers();
    const calls = [];
    if (receivers.length) {
      for (let i = 0; i < receivers.length; i += 5) {                // 한 번에 최대 5명
        calls.push({
          url: 'https://kapi.kakao.com/v1/api/talk/friends/message/default/send',
          form: { receiver_uuids: JSON.stringify(receivers.slice(i, i + 5).map((x) => x.uuid)), template_object: JSON.stringify(tmpl) },
        });
      }
    } else {
      calls.push({ url: 'https://kapi.kakao.com/v2/api/talk/memo/default/send', form: { template_object: JSON.stringify(tmpl) } });
    }
    let t = await this.refresh();
    for (const c of calls) {
      try {
        await post(c.url, c.form, { Authorization: 'Bearer ' + t.access_token });
      } catch (e) {
        if (!/HTTP 401/.test(e.message)) throw e;
        t = await this.refresh(true);                                // 토큰이 예상보다 일찍 끊긴 경우 한 번 더
        await post(c.url, c.form, { Authorization: 'Bearer ' + t.access_token });
      }
    }
  }
}

module.exports = { Kakao };
