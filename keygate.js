/* keygate.js — キー・ターミナルの登録簿から、トークンと API キーを受け取る部品（各アプリにコピーして使う）
 * 正本は key-terminal-dev の keygate.js
 *
 * キー・ターミナル（https://kyunkyunpeachdisco-maker.github.io/key-terminal/）は、同じ github.io の
 * localStorage に登録簿を置く。同じ github.io のアプリは、この部品でそれを読む
 *
 * 使い方
 *   keygate.getToken('owner/repo', 'owner-rw')  // そのリポジトリのトークン。無ければ null
 *   keygate.getApiKey('gemini')                 // サービスの API キー。無ければ null
 *   keygate.findRepo('honkowa-soup')            // そのアプリ用に登録したリポジトリ（'owner/repo'）。無ければ null
 *   keygate.getTokenInfo('owner/repo', 'owner-rw') // 値は返さず { repo, role, expires }。無ければ null（画面に「登録済み・期限」を出す）
 *   keygate.getKeyInfo('gemini')                // 値は返さず { service, expires }。無ければ null
 *   keygate.getLinkInfo()                       // GitHub 連携の様子 { login }。連携していなければ null
 *   keygate.setupUrl({ app: 'honkowa-soup', role: 'owner-rw', back: location.href })
 *                                               // ターミナルの設定画面のアドレス。未登録のときに画面に出す
 *   keygate.receiveUrl({ back: location.href }) // ほかの端末から送ってもらう入口（AI のブラウザで開いたときなど）
 *   keygate.receiveUrl({ back, apps: ['honkowa-soup'], keys: ['gemini'] })
 *                                               // 頼む対象も付ける。送る側で「頼まれたものだけ」を選べる（back がアプリのページなら、apps を省いてもそのアプリの分になる）
 * GitHub 連携：ターミナルで GitHub と連携し、そのリポジトリを選んであれば、getToken は登録したトークンが無いときに連携トークンを返す
 *   （自分用 'owner-rw' のときだけ、書き込める連携なら返す。友達に渡す用途 'friend-ro'・'friend-rw' には返さない：
 *   連携トークンは連携した人の選んだリポジトリ全部に届くので、招待リンクなどで人に渡してはいけない）。getTokenInfo は { repo, role, expires: 'none', via: 'link' } になる
 *   連携トークンが 401 になったら、アプリは「キー・ターミナルで連携を確かめてください」と出し、setupUrl へのボタンを出す
 * アプリの決まり：トークン・キーは**ターミナルの値を優先**し、無いときだけアプリが前から保存している値を使う。
 *   アプリには入力欄と発行の手順を置かず、状況（登録済み・期限）とターミナルへのボタンだけを出す
 * 役割（role）：'owner-rw'（自分用・読み書き）／'friend-ro'（友達に渡す・読むだけ）／'friend-rw'（友達に渡す・読み書き）
 * サービス（service）：'gemini' 'groq' 'anthropic' 'openai' 'openrouter' 'youtube' 'gtts'
 *
 * 気をつけること
 *   - 受け取った値を画面の文・ログ・URL に出さない
 *   - 同じ github.io のアプリは互いの保存を読める（安全の仕切りではない）。仕切りはトークンをリポジトリごとに発行することで作る
 */
(function () {
  'use strict';
  const TERMINAL = 'https://kyunkyunpeachdisco-maker.github.io/key-terminal/';
  const LEDGER = 'key-terminal-ledger', SECRETS = 'key-terminal-secrets';
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const norm = s => String(s || '').trim().toLowerCase();

  // 連携トークンで届くか（自分用の読み書きだけ。友達に渡す用途には使わない。書き込める連携だけ）
  function viaLink(l, s, r, ro) {
    if (ro !== 'owner-rw' || !l.link || typeof s.link !== 'string' || !s.link || !Array.isArray(l.linkRepos)) return false;
    return l.linkRepos.some(x => norm(x.repo) === r && x.push !== false);
  }
  function getToken(repo, role) {
    const l = read(LEDGER), s = read(SECRETS);
    if (!l || !s) return null;
    const r = norm(repo), ro = role || 'owner-rw';
    const t = Array.isArray(l.tokens) && l.tokens.find(x => norm(x.repo) === r && x.role === ro && s[x.id]);
    if (t) return s[t.id];
    return viaLink(l, s, r, ro) ? s.link : null;
  }
  function getApiKey(service) {
    const l = read(LEDGER), s = read(SECRETS);
    if (!l || !s || !Array.isArray(l.keys)) return null;
    const k = l.keys.find(x => x.service === service && s[x.id]);
    return k ? s[k.id] : null;
  }
  function findRepo(app) {
    const l = read(LEDGER);
    if (!l || !Array.isArray(l.repos)) return null;
    const r = l.repos.find(x => x.app === app);
    return r ? r.repo : null;
  }
  // 値は返さず、登録の様子だけ（画面に「登録済み・期限」を出すため）。無ければ null。expires は 'YYYY-MM-DD'・'none'（期限なし）・''（不明）
  function getTokenInfo(repo, role) {
    const l = read(LEDGER), s = read(SECRETS);
    if (!l || !s) return null;
    const r = norm(repo), ro = role || 'owner-rw';
    const t = Array.isArray(l.tokens) && l.tokens.find(x => norm(x.repo) === r && x.role === ro && s[x.id]);
    if (t) return { repo: t.repo, role: t.role, expires: t.expires || '' };
    return viaLink(l, s, r, ro) ? { repo, role: ro, expires: 'none', via: 'link' } : null;
  }
  function getLinkInfo() {
    const l = read(LEDGER), s = read(SECRETS);
    return l && l.link && s && typeof s.link === 'string' && s.link ? { login: String(l.link.login || '') } : null;
  }
  function getKeyInfo(service) {
    const l = read(LEDGER), s = read(SECRETS);
    if (!l || !s || !Array.isArray(l.keys)) return null;
    const k = l.keys.find(x => x.service === service && s[x.id]);
    return k ? { service: k.service, expires: k.expires || '' } : null;
  }
  // ほかの端末から送ってもらう入口（AI のブラウザで開いたときなど）。受け取ったあと back へ戻れる
  function receiveUrl({ back, apps, keys } = {}) {
    const p = new URLSearchParams();
    if (apps && apps.length) p.set('app', [].concat(apps).join(','));
    if (keys && keys.length) p.set('key', [].concat(keys).join(','));
    if (back) p.set('back', back);
    const q = p.toString();
    return TERMINAL + '#receive' + (q ? '?' + q : '');
  }
  function setupUrl({ app, role, service, back } = {}) {
    const p = new URLSearchParams();
    if (app) p.set('app', app);
    if (role) p.set('role', role);
    if (service) p.set('service', service);
    if (back) p.set('back', back);
    return TERMINAL + '#setup?' + p.toString();
  }
  window.keygate = { getToken, getApiKey, findRepo, getTokenInfo, getKeyInfo, getLinkInfo, setupUrl, receiveUrl, TERMINAL };
})();
