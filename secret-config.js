// secret-config.js — 送るページ（secret.html）に出してよい欄（正本の説明は game-relay の client/secret/secret-config.js）
window.SECRET_APP = {
  app: 'drive-wipe',
  name: 'ドライブ実況ワイプ',
  fields: [
    { k: 'data-repo', label: 'リポジトリ', kind: 'repo', ls: 'drive-wipe-data-repo', placeholder: '例: yourname/drive-wipe-data（URL貼り付けも可）' },
    { k: 'github-pat', label: 'トークン', kind: 'secret', ls: 'drive-wipe-github-pat', placeholder: 'github_pat_…', keyUrl: 'https://github.com/settings/personal-access-tokens/new?name=drive-wipe' },
    // 台本づくりのセットアップ（#receive-keys）で受け取るキー。どれも空でもよい
    { k: 'gemini-api-key', label: 'Gemini の API キー', kind: 'secret', ls: 'drive-wipe-gemini-api-key', optional: true, placeholder: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey' },
    { k: 'yt-api-key', label: 'YouTube Data API のキー', kind: 'secret', ls: 'drive-wipe-yt-api-key', optional: true, placeholder: 'AIza…', keyUrl: 'https://console.cloud.google.com/apis/credentials' },
    { k: 'gtts-api-key', label: '読み上げ（Google Cloud Text-to-Speech）のキー', kind: 'secret', ls: 'drive-wipe-gtts-api-key', optional: true, placeholder: 'AIza…', keyUrl: 'https://console.cloud.google.com/apis/credentials' },
  ],
};
