# 公開手順（Cloudflare Pages）

`app/` をそのまま静的サイトとして配信する。ビルドは無い。公開されるのは `app/` の中だけで、`muse/` `claude/` `spec/` `docs/` は出ない。

## 最初の1回（アカウント操作が要るので本人が行う）

1. Cloudflare にログインし、**Workers & Pages → 作成 → Pages → Git に接続**
2. GitHub の `KusakaYua/life-event-scheduler` を選ぶ（Cloudflare の GitHub アプリに、このリポジトリだけ許可すれば足りる）
3. ビルドの設定：

   | 項目 | 値 |
   |---|---|
   | プロジェクト名 | `okane-no-shitsuji`（URL が `https://okane-no-shitsuji.pages.dev` になる。使われていたら別名） |
   | 本番ブランチ | `main` |
   | フレームワーク プリセット | なし |
   | ビルドコマンド | （空欄） |
   | ビルド出力ディレクトリ | `app` |

4. 「保存してデプロイ」。1分ほどで `*.pages.dev` の URL が出る

以後は `main` にマージするたびに自動で本番に出る。PR のブランチにはプレビュー URL（`<ブランチ名>.okane-no-shitsuji.pages.dev`）が付くので、マージ前にスマホで確認できる。

### Git 連携を使わない場合（手元から直接）

```sh
npx wrangler login                 # ブラウザで Cloudflare の許可
npx wrangler pages deploy          # wrangler.toml の pages_build_output_dir（app）を上げる
```

## スマホで日常使いする

- iPhone：Safari で公開 URL を開き、共有 → **ホーム画面に追加**
- Android：Chrome で開き、メニュー → **アプリをインストール**（またはホーム画面に追加）
- 一度開けば電波がなくても開ける（Service Worker）
- **データは端末のブラウザの中だけ**（localStorage）。サーバーには送らない。機種変更・ブラウザのデータ削除の前に、設定から**バックアップを書き出す**
  - iPhone のホーム画面アプリと Safari は保存場所が別。どちらか片方で使う
  - 設定の一番下の **データを全て削除** で、この端末のデータを全部消して最初の画面（登録）に戻せる（確認を挟む。元に戻せない）

## 公開まわりのファイル

| パス | 役割 |
|---|---|
| `app/_headers` | セキュリティヘッダー（CSP など）とキャッシュ指定。Cloudflare Pages が読む（配信はされない） |
| `wrangler.toml` | 直接デプロイ用の設定（出力ディレクトリ = `app`） |
| `app/icons/*.png`・`app/favicon.ico` | ファビコン・ホーム画面用。`python tools/make-icons.py` で元絵 `tools/icon-source.webp` から書き出す |
| `tests/deploy.test.js` | SW のキャッシュ漏れ・参照切れ・CSP で止まる書き方を検知 |

## 更新を出すとき

- ファイルを足したら `app/sw.js` の `SHELL` に足し、`CACHE` の版を上げる（足し忘れはテストが落ちる）
- 入口（`index.html`）と `sw.js` はキャッシュさせない設定なので、更新は次に開いたときに届く
- CSP は自分のオリジン以外を読まない設定。外部のフォント・解析タグ・API を足すときは `_headers` も直す

## 独自ドメイン（任意・あとで）

Pages のプロジェクト → カスタムドメイン から追加する。ドメインを Cloudflare で管理していれば DNS は自動で入る。
