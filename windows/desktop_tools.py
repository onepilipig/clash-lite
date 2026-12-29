"""Offline Windows helpers. No registry, controller or system proxy changes."""
import hashlib
import json
import os
import re
import time
from pathlib import Path

PRESETS = {
    '微信': ['WeChat.exe','Weixin.exe'], 'QQ': ['QQ.exe'], '企业微信': ['WXWork.exe'],
    '抖音': ['Douyin.exe'], '哔哩哔哩': ['bilibili.exe'], '腾讯视频': ['QQLive.exe'],
    '网易云音乐': ['cloudmusic.exe'], 'QQ 音乐': ['QQMusic.exe'], '钉钉': ['DingTalk.exe'],
    '飞书': ['Feishu.exe'], 'WPS': ['wps.exe','et.exe','wpp.exe'],
    '百度网盘': ['BaiduNetdisk.exe'], '迅雷': ['Thunder.exe'], 'WeGame': ['WeGame.exe']
}
SPECIAL = {'DIRECT','GLOBAL','REJECT','REJECT-DROP','PASS','COMPATIBLE'}
def app_list(values):
    if not isinstance(values,list) or len(values)>64:
        raise ValueError('最多允许 64 个进程名')
    out={}
    for s in values:
        if not isinstance(s,str) or s!=s.strip() or not re.fullmatch(r'[\w.() +\-]{1,80}\.[eE][xX][eE]',s):
            raise ValueError('请使用程序名，例如 QQ.exe，不含目录或通配符')
        out.setdefault(s.lower(), s)
    return list(out.values())

def valid_exit(proxies, name, change=None):
    seen=set()
    while isinstance(name,str) and name and name not in seen:
        seen.add(name)
        if name.upper() in SPECIAL: return False
        row=proxies.get(name)
        if not isinstance(row,dict): return False
        if 'all' not in row:
            return str(row.get('type','')).lower() not in ('','direct','reject','rejectdrop','pass','compatible')
        name=change[1] if change and name==change[0] else row.get('now')
    return False

def safe_log(lines):
    # Do not attempt to enumerate possible URL, key, hostname or address formats.
    result=[]
    for line in lines[-300:]:
        stamp=re.search(r'\b(\d\d:\d\d:\d\d)\b',line)
        level=re.search(r'level=(debug|info|warn(?:ing)?|error|fatal)\b',line,re.I)
        category=next((title for key,title in [
            ('timeout','连接超时'),('timed out','连接超时'),('refused','连接被拒绝'),
            ('reset','连接重置'),('dns','DNS'),('tls','TLS'),('udp','UDP'),('tcp','TCP'),
            ('tun','TUN'),('initial','初始化')] if key in line.lower()),'其他')
        result.append(' '.join([stamp[1] if stamp else '--:--:--',level[1].upper() if level else 'LOG',category]))
    return '\n'.join(result)

def lookup(host,mode,rules,connections):
    from urllib.parse import urlsplit
    try:
        raw=host.strip()
        host=urlsplit(raw if '://' in raw else '//'+raw).hostname.rstrip('.').encode('idna').decode().lower()
        if len(host)>253 or not re.fullmatch(r'[a-z0-9][a-z0-9.-]*',host) or '..' in host:
            raise ValueError()
    except Exception:
        return {'ok':False,'error':'请输入有效域名或网址'}
    for c in connections:
        meta=c.get('metadata') or {}
        if (meta.get('host') or '').lower().rstrip('.')==host and c.get('chains'):
            return {'ok':True,'label':'已有连接 · '+str(c.get('rule') or '默认')+' · '+' ← '.join(c['chains'])}
    if mode!='rule':
        return {'ok':True,'label':'模式预测 · '+('直连' if mode=='direct' else '全局出口')+'，应用绕过可能优先'}
    uncertain=False
    for rule in rules:
        typ=rule['type'].replace('-','').lower()
        v=rule['payload'].lower()
        if typ == 'and' and 'udp' in v and '443' in v and str(rule.get('proxy') or '').upper() in ('REJECT', 'REJECT-DROP'):
            continue
        if typ not in ('domain','domainsuffix','domainkeyword','match'):
            uncertain=True
            continue
        if (typ=='match' or (typ=='domain' and host==v) or
            (typ=='domainsuffix' and (host==v or host.endswith('.'+v))) or
            (typ=='domainkeyword' and v in host)):
            return {'ok':True,'label':('候选 · 前置条件待确认 · ' if uncertain else '规则预测 · ')+
                    rule['type']+' '+v+' → '+rule['proxy']}
    return {'ok':True,'label':'没有可确定的匹配，请发起连接后再查'}

LIMIT=16*1024*1024
MAGIC=b'CLB120\x01'
def archive(password,data=None,blob=None):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    if not isinstance(password,str) or not 10<=len(password)<=256:
        raise ValueError('请使用 10 至 256 位密码')
    if data is not None:
        plain=json.dumps(data,ensure_ascii=False).encode()
        if len(plain)>LIMIT: raise ValueError('备份内容超过 16 MB')
        header=MAGIC+os.urandom(28)
    else:
        if not blob.startswith(MAGIC) or not 51<len(blob)<=LIMIT+51:
            raise ValueError('无效的备份文件')
        header=blob[:35]
    cipher=AESGCM(hashlib.pbkdf2_hmac('sha256',password.encode(),header[7:23],600000,32))
    if data is not None: return header+cipher.encrypt(header[23:],plain,header)
    return json.loads(cipher.decrypt(header[23:],blob[35:],header))

def save_new(path,content):
    # Never overwrite an existing file, even if a native dialog returns its name.
    with Path(path).open('xb') as f:
        f.write(content)

def network_probe(url,port):
    import urllib.request,urllib.error
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args): return None
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    req=urllib.request.Request(url,method='HEAD')
    req.set_proxy('127.0.0.1:'+str(int(port)),'http')
    start=time.monotonic()
    try:
        with opener.open(req,timeout=4) as r: code=r.status
    except urllib.error.HTTPError as e:
        code=e.code
        e.close()
    except Exception: return '连接失败或超时'
    return 'HTTP %d · %d ms'%(code,(time.monotonic()-start)*1000)
