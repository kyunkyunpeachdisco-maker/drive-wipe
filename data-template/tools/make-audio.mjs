// 台本の音声をVOICEVOX か AivisSpeech で作り、audio/ に置く（Node / 依存なし）
//
// 使い方: node tools/make-audio.mjs <台本の名前> <話者ID> [エンジンURL]
//   例:   node tools/make-audio.mjs BvjXJuwZZTg_0-3399 8
//         node tools/make-audio.mjs BvjXJuwZZTg_0-3399 aivisspeech:888753760
//   話者IDが数字だけなら VOICEVOX、「aivisspeech:」で始まれば AivisSpeech の声（audio/voices.json の id をそのまま書く）。
//   ふだんは Actions（.github/workflows/make-audio.yml）が、頼まれたときに実行する。
//   PCで手元のVOICEVOX・AivisSpeechを使うこともできる（起動してから実行する）。
//         node tools/make-audio.mjs --voices [VOICEVOXのURL] [AivisSpeechのURL]
//   選べる声の一覧（話者IDと名前）を audio/voices.json に書く。アプリの設定の画面と、AIエージェントが読む。
//   つながらなかったエンジンの声は、前の一覧のものを残す。
//
// - すでにある音声は作り直さない（ファイル名が本文のハッシュなので、書き換えた発話だけ作る）
// - 同じ声・同じセリフの音声がほかの台本にあれば、作らずに写す（同じ動画の台本を作り足したときの実況など）
// - 台本から消えた発話の音声は片づける
// - アプリの保存形式に合わせる：16kHzモノラルのwav、index.json は {engine, voice, rate, style, title, items[]}
//
// 読みを直す（台本の書き方.md「読みを直す」）
// - セリフに {表記|よみ} と書くと、台本の say に読みが入る。声は say を読む
// - audio/読み辞書.txt に「表記 よみ [アクセント]」を書くと、どの台本でもその読みになる
//     行って いって          … よみだけ：声を作る前に、文を書き換える
//     七里ヶ浜 シチリガハマ 4  … アクセント（高く読む最後の音が何音目か。0は平ら）付き：声を作るエンジンの辞書に入れる
// - セリフのはじめの表情（[驚く] など）に合わせて、声の高さ・抑揚・速さを変える（marks.mjs の TONES）。表情を変えると、その発話は作り直す
//   AivisSpeech では速さだけを変える（高さを動かすと音質が落ち、抑揚の値は「スタイルの感情の強さ」という別の意味になるため）
// - 読みが変わった発話は、ファイル名（字幕のハッシュ）が同じでも作り直す。index.json の items[].yomi に、作ったときの読みを控える
// - 作るたびに、全部の発話の読み（エンジンがどう読むつもりか）を 読み.txt に書く。読み違いはこれで見つける

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { TONES } from "./marks.mjs";

// エンジンごとの違い。label は音声の置き場（index.json）と声の一覧に出す名前の頭
const ENGINES = {
  voicevox:    { url: "http://127.0.0.1:50021", label: "VOICEVOX" },
  aivisspeech: { url: "http://127.0.0.1:10101", label: "AivisSpeech" },
};
// 話者ID → { engine, id }。数字だけは VOICEVOX（前からの書き方）
function parseVoice(v) {
  const m = /^(?:(aivisspeech):)?(\d+)$/.exec(String(v || "").trim());
  return m ? { engine: m[1] || "voicevox", id: m[2] } : null;
}

if (process.argv[2] === "--voices") {
  const urls = { voicevox: process.argv[3] || ENGINES.voicevox.url, aivisspeech: process.argv[4] || ENGINES.aivisspeech.url };
  let old = [];
  try { old = JSON.parse(readFileSync("audio/voices.json", "utf8")).voices || []; } catch (e) {}
  const engineOf = v => parseVoice(v.id)?.engine || "voicevox";
  const lists = {};
  for (const engine of Object.keys(ENGINES)) {
    let speakers = null;
    try { const r = await fetch(`${urls[engine]}/speakers`); if (r.ok) speakers = await r.json(); } catch (e) {}
    if (!speakers) { lists[engine] = old.filter(v => engineOf(v) === engine); console.log(`${ENGINES[engine].label} につながらないので、前の一覧のまま: ${lists[engine].length}件`); continue; }
    lists[engine] = [];
    for (const sp of speakers) for (const st of sp.styles || []) {
      const name = `${sp.name}（${st.name}）`;
      lists[engine].push(engine === "voicevox" ? { id: st.id, name, speaker: sp.name, style: st.name }
        : { id: `${engine}:${st.id}`, name: `${ENGINES[engine].label}:${name}`, speaker: sp.name, style: st.name, engine });
    }
  }
  // VOICEVOX は番号順。そのあとに AivisSpeech を、エンジンの並び（話者ごと）のまま
  const voices = [...lists.voicevox.sort((a, b) => a.id - b.id), ...lists.aivisspeech];
  mkdirSync("audio", { recursive: true });
  // 1行に1つ。差分が読みやすく、AIエージェントが名前で探しやすい
  writeFileSync("audio/voices.json", `{\n  "voices": [\n${voices.map(v => "    " + JSON.stringify(v)).join(",\n")}\n  ]\n}\n`);
  console.log(`声の一覧を書きました: ${voices.length}件`);
  process.exit(0);
}
const [key, voiceArg, urlArg] = process.argv.slice(2);
const voice = parseVoice(voiceArg);
if (!key || !voice) { console.error("使い方: node tools/make-audio.mjs <台本の名前> <話者ID> [エンジンURL]（話者IDは 8 や aivisspeech:888753760）"); process.exit(1); }
const { engine, id: speakerId } = voice, ENGINE = ENGINES[engine], engineUrl = urlArg || ENGINE.url;

// talks は、広告のあいだに話す小話（talks/index.json）。台本と同じに扱う
const script = key === "talks"
  ? { meta: { title: "広告のあいだの小話" }, items: JSON.parse(readFileSync("talks/index.json", "utf8")).talks.flatMap(t => t.lines) }
  : JSON.parse(readFileSync(`scripts/${key}.json`, "utf8"));
// 字幕ごとに、読む文（say があればそれ）
const sayOf = new Map();
for (const it of script.items) if (it.line && !sayOf.has(it.line)) sayOf.set(it.line, it.say || it.line);
// 字幕ごとに、言い方を決める表情（セリフのはじめの表情）
const toneOf = new Map();
for (const it of script.items) if (it.line && !toneOf.has(it.line)) toneOf.set(it.line, TONES[it.face] ? it.face : "");
const lines = [...sayOf.keys()];
const hash12 = text => createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);

// 話者IDがこのエンジンにあるか確かめ、表示名を控える
const speakers = await (await fetch(`${engineUrl}/speakers`)).json();
let voiceName = "";
for (const sp of speakers) for (const st of sp.styles) if (String(st.id) === String(speakerId)) voiceName = `${sp.name}（${st.name}）`;
if (!voiceName) { console.error(`話者ID ${speakerId} は、この${ENGINE.label}にありません。`); process.exit(1); }
console.log(`台本: ${script.meta?.title || key} ／ 発話 ${lines.length}件 ／ 声: ${voiceName}`);

// 読み辞書
const kata = s => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
const dict = [], dictBad = [];
if (existsSync("audio/読み辞書.txt")) {
  for (const [i, raw] of readFileSync("audio/読み辞書.txt", "utf8").split(/\r?\n/).entries()) {
    const l = raw.replace(/#.*/, "").trim();
    if (!l) continue;
    const [surface, yomi, acc, ...rest] = l.split(/[\s　]+/);
    if (!yomi || rest.length || (acc !== undefined && !/^\d+$/.test(acc))) { dictBad.push(`${i + 1}行目: 「表記 よみ [アクセント]」の形になっていません → ${l}`); continue; }
    if (acc !== undefined && !/^[ァ-ヶー]+$/.test(kata(yomi))) { dictBad.push(`${i + 1}行目: アクセントを書くときは、よみをカナだけで書きます → ${l}`); continue; }
    dict.push({ surface, yomi, acc: acc === undefined ? null : +acc });
  }
}
for (const e of dictBad) console.error("読み辞書 " + e);
dict.sort((a, b) => b.surface.length - a.surface.length);   // 長い言葉を先に
const plain = dict.filter(e => e.acc === null), accented = dict.filter(e => e.acc !== null);
// 読む文と、作り直すかを決める控え（読む文＋効いているアクセント）
function spoken(text) {
  let s = sayOf.get(text) || text;
  for (const e of plain) s = s.split(e.surface).join(e.yomi);
  const acc = accented.filter(e => s.includes(e.surface)).map(e => `${e.surface}=${kata(e.yomi)}${e.acc}`);
  const tone = toneOf.get(text) || "";
  return { say: s, tone, yomi: s + (acc.length ? "／" + acc.join("、") : "") + (tone ? "／声:" + tone : "") };
}
const dictIds = [];
for (const e of accented) {
  const r = await fetch(`${engineUrl}/user_dict_word?surface=${encodeURIComponent(e.surface)}&pronunciation=${encodeURIComponent(kata(e.yomi))}&accent_type=${e.acc}&priority=10`, { method: "POST" });
  if (r.ok) dictIds.push(await r.json());
  else console.error(`読み辞書: 「${e.surface}」を入れられませんでした（${r.status} ${(await r.text()).slice(0, 120)}）`);
}
// 手元の VOICEVOX・AivisSpeech を使ったときに、辞書を残さない
async function dictClear() { for (const id of dictIds.splice(0)) await fetch(`${engineUrl}/user_dict_word/${id}`, { method: "DELETE" }).catch(() => {}); }

async function query(text) {
  const q = await fetch(`${engineUrl}/audio_query?text=${encodeURIComponent(text)}&speaker=${speakerId}`, { method: "POST" });
  if (!q.ok) throw new Error(`audio_query ${q.status}`);
  return q.json();
}
// 読みの記録に書くカナ。VOICEVOX は kana をそのまま使う。AivisSpeech の kana は渡した文のままなので、
// 音（モーラ）のカナから組み立てる（アクセントの位置に ' 、句の切れ目に / 、間に 、）
function kanaOf(q) {
  if (q.kana && /[ァ-ヴ]/.test(q.kana) && !/[一-龯ぁ-ゖA-Za-z0-9]/.test(q.kana)) return q.kana;
  return (q.accent_phrases || []).map(p => p.moras.map((m, i) => m.text + (i + 1 === p.accent ? "'" : "")).join("") + (p.pause_mora ? "、" : "/")).join("").replace(/[/、]$/, "") || q.kana || "";
}
async function synth(text, tone) {
  const q = await query(text), t = TONES[tone];
  q.speedScale = t ? t.speed : 1;
  if (t && engine === "voicevox") { q.pitchScale = (q.pitchScale || 0) + t.pitch; q.intonationScale = (q.intonationScale ?? 1) * t.int; }
  q.outputSamplingRate = 16000;   // アプリと同じ。24kHzステレオのままだと台本1本で13MBを超える
  q.outputStereo = false;
  const s = await fetch(`${engineUrl}/synthesis?speaker=${speakerId}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q)
  });
  if (!s.ok) throw new Error(`synthesis ${s.status}`);
  return Buffer.from(await s.arrayBuffer());
}

const tag = `${engine}-${speakerId}`;   // 声のフォルダ名。「エンジン-話者ID」
const dir = `audio/${key}/${tag}`;
mkdirSync(dir, { recursive: true });
const items = [];
// 前に作ったときの読み（ファイル名 → 読み）。読みを控えていない古い音声は、字幕のとおりに読んだもの
const yomiIn = d => {
  try { return new Map(JSON.parse(readFileSync(`${d}/index.json`, "utf8")).items.map(x => [x.h, x.yomi || x.text])); } catch (e) { return new Map(); }
};
const yomiHere = yomiIn(dir);
// 前の回が途中で落ちたときに作れていた分の読み。これがあれば、作り直さない
const PART = `${dir}/作りかけ.json`;
try { for (const [h, y] of Object.entries(JSON.parse(readFileSync(PART, "utf8")))) yomiHere.set(h, y); } catch (e) {}
const partial = {};
// ほかの台本の同じ声の置き場
const others = readdirSync("audio", { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== key)
  .map(d => `audio/${d.name}/${tag}`).filter(d => existsSync(d));
const yomiOthers = new Map(others.map(d => [d, yomiIn(d)]));
let made = 0, kept = 0, shared = 0, reread = 0;
const readings = [];
try {
  for (const text of lines) {
    const h = hash12(text), { say, yomi, tone } = spoken(text);
    const same = d => existsSync(`${d}/${h}.wav`) && (d === dir ? yomiHere : yomiOthers.get(d)).get(h) === yomi;
    const from = others.find(same);
    if (same(dir)) kept++;
    else if (from) {
      copyFileSync(`${from}/${h}.wav`, `${dir}/${h}.wav`);
      shared++;
    } else {
      if (existsSync(`${dir}/${h}.wav`)) reread++;
      writeFileSync(`${dir}/${h}.wav`, await synth(say, tone));
      partial[h] = yomi;
      made++;
      if (made % 10 === 0) console.log(`  ${made}件 作りました`);
    }
    items.push({ h, ext: "wav", enc: "file", rate: 0, text, ...(yomi !== text ? { yomi } : {}) });
    // エンジンが読むつもりのカナ。' のすぐ前の音が高い。/ と 、 は区切り
    readings.push(`${text}\n    ${kanaOf(await query(say))}`);
  }
} catch (e) {
  if (Object.keys(partial).length) {
    let had = {};
    try { had = JSON.parse(readFileSync(PART, "utf8")); } catch (err) {}
    writeFileSync(PART, JSON.stringify({ ...had, ...partial }) + "\n");
  }
  throw e;
} finally { await dictClear(); }
if (existsSync(PART)) unlinkSync(PART);
writeFileSync(`${dir}/読み.txt`, `# ${script.meta?.title || key} の読み（${voiceName}）。tools/make-audio.mjs が書く。手で直さない\n# 各セリフの下が、${ENGINE.label} の読み。' のすぐ前の音が高く、そのあと下がる。/ と 、 は区切り\n\n${readings.join("\n")}\n`);
const want = new Set(items.map(x => `${x.h}.wav`));
let removed = 0;
for (const f of readdirSync(dir)) if (f.endsWith(".wav") && !want.has(f)) { unlinkSync(`${dir}/${f}`); removed++; }

let createdAt = new Date().toISOString();
if (!made && !shared && !removed) {
  try { createdAt = JSON.parse(readFileSync(`${dir}/index.json`, "utf8")).createdAt || createdAt; } catch {}
}
writeFileSync(`${dir}/index.json`, JSON.stringify({
  engine, voice: String(speakerId), voiceName, label: `${ENGINE.label}:${voiceName}`, rate: "1", style: "",
  title: script.meta?.title || script.videoId, createdAt, items
}, null, 2) + "\n");
console.log(`完了: ${dir}（新しく ${made}件（読みを直した ${reread}件を含む）・ほかの台本から ${shared}件・そのまま ${kept}件・片づけ ${removed}件）`);
if (dictBad.length) process.exitCode = 1;
