"""Only accept the compatible x64 binary from a stable MetaCubeX release."""
import hashlib
import io
import json
import re
import shutil
import subprocess
import zipfile

import paths

BUNDLED = 'v1.19.35'
REPO = 'MetaCubeX/mihomo'
TAG = re.compile(r'v\d{1,5}\.\d{1,5}\.\d{1,5}')


def version(tag):
    if not TAG.fullmatch(tag):
        raise ValueError('无效的内核版本')
    return tuple(map(int, tag[1:].split('.')))


def latest(download):
    data = json.loads(download(f'https://api.github.com/repos/{REPO}/releases/latest', 4 << 20))
    tag = data['tag_name']
    version(tag)
    name = f'mihomo-windows-amd64-compatible-{tag}.zip'
    for asset in data['assets']:
        digest = asset.get('digest') or ''
        if asset['name'] == name and re.fullmatch('sha256:[0-9a-f]{64}', digest):
            return tag, f'https://github.com/{REPO}/releases/download/{tag}/{name}', digest[7:]
    raise ValueError('未找到带 SHA-256 校验的官方 x64 兼容包')


def binary(tag):
    if not tag:
        return paths.CORE_EXE
    version(tag)
    return paths.DATA_DIR / 'cores' / (tag + '.exe')


def install(release, download):
    tag, url, digest = release
    raw = download(url)
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError('内核下载校验失败')
    target = binary(tag)
    target.parent.mkdir(exist_ok=True)
    tmp = target.with_suffix('.tmp.exe')
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            items = [i for i in z.infolist() if i.filename.lower().endswith('.exe')]
            if len(items) != 1 or not 0 < items[0].file_size <= 128 << 20:
                raise ValueError('内核压缩包格式异常')
            with z.open(items[0]) as src, tmp.open('wb') as out:
                shutil.copyfileobj(src, out)
        info = subprocess.check_output([str(tmp), '-v'], timeout=10, creationflags=0x08000000)
        if f' {tag} windows amd64 '.encode() not in info:
            raise ValueError('内核版本或架构不符')
        tmp.replace(target)
    finally:
        tmp.unlink(missing_ok=True)
