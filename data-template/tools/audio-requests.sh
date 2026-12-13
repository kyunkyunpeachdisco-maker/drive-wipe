#!/usr/bin/env bash
# 台本の音声を VOICEVOX か AivisSpeech で作って、台本1本ごとに audio/ に保存する（Actions の make-audio から呼ばれる）。
# 対象は環境変数 KEY（と VOICE）か、なければ audio/request.txt の「台本の名前 [話者ID]」。
# 話者IDは audio/voices.json の id（VOICEVOX は 8 のような数字、AivisSpeech は aivisspeech:888753760 の形）。
# AivisSpeech は、その声を頼まれたときと、声の一覧を頼まれたときだけ起動する（起動に2分ほどかかるため）。
# 台本の名前の代わりに talks と書けば、広告のあいだの小話（talks/index.json）の声を作る。
# 台本の声を作ったときは、同じ声で小話の声も作る（もうあるものは作らない）。
# 動くたびに、選べる声の一覧を audio/voices.json に書く。request.txt に「声の一覧」とだけ書けば、一覧だけを作る。
# 自作の声のモデル（audio/声のモデル.txt に書いたもの）は、AivisSpeech を起動したあとに入れる（書き方は 声の作り方.md）。
set -u
. tools/git-save.sh

jobs_in_file() {
  local def
  def=$(node -e 'try{const s=JSON.parse(require("fs").readFileSync("avatar/settings.json","utf8"));process.stdout.write(String(s["player-voice-voicevox"]||""))}catch(e){}')
  [ -z "$def" ] && def=8
  if [ -n "${KEY:-}" ]; then
    echo "$KEY ${VOICE:-$def}"
  elif [ -f audio/request.txt ]; then
    tr -d '\r' < audio/request.txt | grep -v '^\s*#' | awk -v d="$def" 'NF{print $1, (NF>1?$2:d)}'
  fi
}
# 自作の声のモデルを、起動した AivisSpeech に入れる。1行に1つ。
#   https:// で始まる行 … そのアドレスから、エンジンが取ってくる
#   それ以外（ファイル名）… このリポジトリのリリース「voice-models」に添付したファイル。非公開のまま、Actions の鍵で取る
install_models() {
  local f=audio/声のモデル.txt line name bad=0
  [ -f "$f" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    line=$(printf '%s' "$line" | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
    case "$line" in ""|\#*) continue ;; esac
    name=${line%%\?*}   # ログには、アドレスの ? から後（鍵が入ることがある）を出さない
    echo "声のモデルを入れます: $name"
    if [[ "$line" =~ ^https?:// ]]; then
      curl -sf -X POST --form-string "url=$line" http://127.0.0.1:10101/aivm_models/install >/dev/null \
        || { echo "::error::声のモデルを入れられませんでした: $name"; bad=1; }
      continue
    fi
    if [[ ! "$line" =~ ^[A-Za-z0-9._-]+\.aivmx$ ]]; then
      echo "::error::声のモデルの名前は、英数字と . _ - で、.aivmx で終わるものにしてください: $line"; bad=1; continue
    fi
    if [ -z "${GH_TOKEN:-}" ]; then
      echo "::error::リリースからモデルを取るには、ワークフローの更新が要ります。AIエージェントに「道具を更新して」と頼んでください"; bad=1; continue
    fi
    rm -rf /tmp/voice-models && mkdir -p /tmp/voice-models
    gh release download voice-models -p "$line" -D /tmp/voice-models \
      && curl -sf -X POST -F "file=@/tmp/voice-models/$line" http://127.0.0.1:10101/aivm_models/install >/dev/null \
      || { echo "::error::声のモデルを入れられませんでした: $line（リリース voice-models に添付してあるか確かめてください）"; bad=1; }
    rm -rf /tmp/voice-models
  done < "$f"
  return $bad
}
src_of() { [ "$1" = talks ] && echo talks/index.json || echo "scripts/$1.json"; }
remake() { [ ! -f "$(src_of "$k")" ] || node tools/make-audio.mjs "$k" "$v"; }

main() {   # 途中でこのファイルが入れ替わってもよいように、全体を読み込んでから動かす
# 依頼は上書きして書かれることがあるので、頼まれた時点のものと、最新のものの両方を対象にする
before=$(jobs_in_file)
sync_latest || { echo "::error::最新の取り込みに失敗しました"; exit 1; }
mkdir -p audio
all=$(printf '%s\n' "$before" "$(jobs_in_file)" | awk 'NF && !seen[$0]++')
echo "対象:"; echo "$all"
[ -z "$all" ] && exit 0
# 小話も、頼まれた台本と同じ声でそろえる
if [ -f talks/index.json ]; then
  all=$(printf '%s
' "$all" "$(echo "$all" | awk '$1 != "声の一覧" { print "talks", $2 }')" | awk 'NF && !seen[$0]++')
fi
mapfile -t jobs <<< "$all"

docker run -d --name vv -p 50021:50021 voicevox/voicevox_engine:cpu-latest >/dev/null
aivis=0
printf '%s\n' "$all" | grep -q -E '^声の一覧|[[:space:]]aivisspeech:' && aivis=1
[ $aivis = 1 ] && docker run -d --name aivis -p 10101:10101 ghcr.io/aivis-project/aivisspeech-engine:cpu-latest >/dev/null
for i in $(seq 90); do curl -sf http://127.0.0.1:50021/version >/dev/null && break; sleep 5; done
curl -sf http://127.0.0.1:50021/version >/dev/null || { echo "VOICEVOXが起動しませんでした"; docker logs vv | tail -20; exit 1; }
if [ $aivis = 1 ]; then
  for i in $(seq 180); do curl -sf http://127.0.0.1:10101/version >/dev/null && break; sleep 5; done
  curl -sf http://127.0.0.1:10101/version >/dev/null || { echo "AivisSpeechが起動しませんでした"; docker logs aivis | tail -20; exit 1; }
  install_models || echo "入れられなかった声のモデルがあります（その声の台本は作れません。ほかは続けます）"
fi

voices() { node tools/make-audio.mjs --voices; }
voices && save_work "更新: 声の一覧" voices audio || echo "声の一覧を保存できませんでした（声づくりは続けます）"

failed=0
for job in "${jobs[@]}"; do
  read -r k v <<< "$job"
  [ "$k" = "声の一覧" ] && continue
  [ -f "$(src_of "$k")" ] || { echo "台本がありません: $k"; continue; }
  remake || { echo "音声を作れませんでした: $k"; failed=1; }
  # ぶつかったときは、最新の台本で作り直す（できている音声はそのまま使われ、一覧だけ新しくなる）
  save_work "追加: 音声" remake audio || { echo "::error::保存（push）に失敗しました"; exit 1; }
done
exit $failed
}
main
