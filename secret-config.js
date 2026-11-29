// secret-config.js — 送るページ（secret.html）に出してよい欄（正本の説明は game-relay の client/secret/secret-config.js）
window.SECRET_APP = {
  app: 'drive-wipe',
  name: 'ドライブ実況ワイプ',
  fields: [
    { k: 'data-repo', label: 'リポジトリ', kind: 'repo', ls: 'drive-wipe-data-repo', placeholder: '例: yourname/drive-wipe-data（URL貼り付けも可）' },
    { k: 'github-pat', label: 'トークン', kind: 'secret', ls: 'drive-wipe-github-pat', placeholder: 'github_pat_…', keyUrl: 'https://github.com/settings/personal-access-tokens/new?name=drive-wipe' },
  ],
};
