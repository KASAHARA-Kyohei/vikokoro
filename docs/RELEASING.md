# GitHub Releases の作成

## 1. バージョンをそろえる

1. 次の安定版の番号を `X.Y.Z` 形式で決めます。公開済みのタグは再利用しません。
2. `npm version X.Y.Z --no-git-tag-version` で npm のマニフェストとロックファイルを更新します。
3. `src-tauri/tauri.conf.json` と `src-tauri/Cargo.toml` のアプリのバージョンを更新し、`cargo check --manifest-path src-tauri/Cargo.toml` で Cargo.lock に反映します。
4. `docs/releases/vX.Y.Z.md` に変更点、配布対象、既知の制限を記載します。Python 3.11 以上で `python3 scripts/release.py` を実行し、期待するタグが出ることを確認します。
5. 差分をレビューして main にマージし、quality の成功を確認します。

## 2. ビルドと下書き

[tauri-build](https://github.com/KASAHARA-Kyohei/vikokoro/actions/workflows/tauri-build.yml) の **Run workflow** で main を選び、**Create a draft GitHub Release from main** にチェックを入れて実行します。チェックなしなら任意のブランチでビルドだけを試せます。

テスト後、macOS の Apple Silicon・Intel、Windows x64、Linux x64 をビルドします。6ファイルの名前、件数、サイズを確認し、SHA-256 一覧とともに実行対象のコミットを指定して下書きを作ります。事前のタグ作成は不要です。

## 3. 公開前の確認

- 下書きの対象コミットとワークフローの SHA が一致すること、説明と6個のインストーラー、SHA256SUMS.txt がそろっていることを確認します。
- ダウンロード先で macOS は `shasum -a 256 ファイル名`、Windows は PowerShell の `Get-FileHash ファイル名`、Linux は `sha256sum ファイル名` で一覧と照合します。
- 各環境で起動、ノードの編集、保存、再起動、Markdown 入出力を確認します。署名・公証の有無をリリースノートに明記します。
- [Releases](https://github.com/KASAHARA-Kyohei/vikokoro/releases) で内容を確認し、**Publish release** を押します。公開後に README のリンクとダウンロードを確認します。

ビルド失敗時はログを確認し、同じコミットで再実行するか修正をマージしてやり直します。アップロード中に失敗した場合は既存の下書きと添付ファイルを確認してください。既存リリースの上書きや公開済みタグの付け替えは行いません。
