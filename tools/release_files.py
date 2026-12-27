"""Stage versioned Release downloads and generate the README download table."""
import argparse
import hashlib
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def version(file, pattern):
    result = re.search(pattern, (ROOT / file).read_text('utf8'))
    if not result:
        raise ValueError(f'Cannot determine version in {file}')
    return 'v' + result[1]


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('directory', type=Path, help='Isolated folder containing four release builds')
    cli.add_argument('--android-release', action='store_true', help='Tag by Android version and reuse verified Windows builds')
    cli.add_argument('--write', action='store_true', help='Create versioned copies, checksums and README table')
    args = cli.parse_args()
    folder = args.directory.resolve(strict=True)
    if folder == (ROOT / 'dist').resolve():
        cli.error('Use a staging directory outside the live distribution')
    semver = r'(\d+\.\d+\.\d+)'
    app = version('windows/paths.py', "APP_VERSION = '" + semver + "'")
    android = version('android/app/build.gradle.kts', 'versionName = if .* else "' + semver + '"')
    core = version('windows/core_update.py', "BUNDLED = 'v" + semver + "'")
    core_android = version('android/app/src/main/java/com/clashlite/app/CorePack.kt', 'BUNDLED = "v' + semver + '"')
    if core != core_android:
        cli.error('Bundled core versions differ')
    if app != android and not args.android_release:
        cli.error('Windows and Android versions differ')
    rows = [
        ('Windows 单文件版 (x64)', app, 'ClashLite.exe', f'ClashLite-{app}.exe', '直接运行，升级时保留 data 目录'),
        ('Windows 便携版 (x64)', app, 'ClashLite-Portable.zip', f'ClashLite-Portable-{app}.zip', '完整解压后运行目录中的 ClashLite.exe'),
        ('Android 主应用 (ARM64)', android, 'ClashLite-Android.apk', f'ClashLite-Android-{android}.apk', '手机安装此包即可，已内置内核'),
        ('Android 独立内核 (ARM64)', core, f'ClashLite-Core-{core}.apk', f'ClashLite-Core-{core}.apk', '可选，同版本无需重复安装'),
    ]
    release = android if args.android_release else app
    manifest = f'SHA256SUMS-{release}.txt'
    base = f'https://github.com/onepilipig/clash-lite/releases/download/{release}'
    table = ['| 平台 | 版本号 | 安装包 | 说明 |', '|---|---|---|---|']
    hashes = {}
    for platform, tag, original, name, note in rows:
        source, dest = folder / original, folder / name
        if args.write and not dest.exists():
            shutil.copyfile(source, dest)
        if not dest.stat().st_size:
            cli.error(f'Empty file: {name}')
        digest = hashlib.sha256(dest.read_bytes()).hexdigest()
        if source.exists() and source != dest and hashlib.sha256(source.read_bytes()).hexdigest() != digest:
            cli.error(f'Existing file differs: {name}')
        hashes[name] = digest
        table.append(f'| {platform} | **{tag}** | [{name}]({base}/{name}) | {note} |')
    table += ['', f'[SHA-256 校验清单]({base}/{manifest}) · [全部版本](https://github.com/onepilipig/clash-lite/releases)']
    sums = ''.join(f'{hashes[n]}  {n}\n' for n in sorted(hashes))
    readme = ROOT / 'README.md'
    text = readme.read_text('utf8')
    before, start, rest = text.partition('<!-- downloads:start -->\n')
    current, end, after = rest.partition('\n<!-- downloads:end -->')
    if not start or not end:
        cli.error('Missing README download markers')
    rendered = '\n' + '\n'.join(table) + '\n'
    if args.write:
        (folder / manifest).write_bytes(sums.encode())
        readme.write_text(before + start + rendered + end + after, encoding='utf8')
    elif current != rendered or (folder / manifest).read_text('utf8') != sums:
        cli.error('README or checksums are stale')
    print(*hashes, manifest, sep='\n')


if __name__ == '__main__':
    main()
