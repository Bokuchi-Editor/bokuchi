/**
 * 既存の latest.json にプラットフォームのエントリを 1 つ追加（上書き）する
 * CI で別ジョブがビルドしたアーキテクチャ（例: windows-aarch64）を後から載せるために使う。
 * 使い方: node scripts/add-latest-json-platform.js <latest.json> <platform> <.sig パス> <ダウンロード URL>
 */

import fs from 'fs';

const [latestJsonPath, platform, sigPath, url] = process.argv.slice(2);

if (!latestJsonPath || !platform || !sigPath || !url) {
  console.error(
    '使い方: node scripts/add-latest-json-platform.js <latest.json> <platform> <.sig パス> <ダウンロード URL>'
  );
  process.exit(1);
}

const json = JSON.parse(fs.readFileSync(latestJsonPath, 'utf8'));
const signature = fs.readFileSync(sigPath, 'utf8').replace(/\n/g, '');

json.platforms = { ...json.platforms, [platform]: { signature, url } };

fs.writeFileSync(latestJsonPath, JSON.stringify(json, null, 2));

console.log('追加しました:', platform, '->', url);
