#!/usr/bin/env python3
"""鼠窝 Nest 云端更新发布器（Matrix 更新助手账号）。

凭据两种提供方式（二选一）：
  1. 环境变量 NEST_UPDATER_ACCOUNT_JSON：直接放账号 JSON 内容（GitHub Actions 用这个）
  2. 环境变量 NEST_UPDATER_ACCOUNT_FILE 或默认同目录上一级的 nest-updater-account.json

事件类型 com.shuwo.update，只有更新助手账号发出的事件会被 App 信任。
"""
import argparse
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

EVENT_TYPE = 'com.shuwo.update'


def load_state():
    raw = os.environ.get('NEST_UPDATER_ACCOUNT_JSON', '').strip()
    if raw:
        try:
            st = json.loads(raw)
        except json.JSONDecodeError as e:
            raise SystemExit(f'NEST_UPDATER_ACCOUNT_JSON 不是合法 JSON: {e}')
        # 环境变量模式不落盘，只在内存里更新 token
        return st, None
    path = os.environ.get('NEST_UPDATER_ACCOUNT_FILE', '').strip()
    if not path:
        here = os.path.dirname(os.path.abspath(__file__))
        path = os.path.join(os.path.dirname(here), 'nest-updater-account.json')
    if not os.path.isfile(path):
        raise SystemExit(
            '找不到更新助手账号文件。请设置 NEST_UPDATER_ACCOUNT_JSON（GitHub Secret），'
            '或在项目根放 nest-updater-account.json。'
        )
    with open(path, encoding='utf-8') as f:
        return json.load(f), path


def save_state(st, path):
    if not path:
        return
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(st, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def mx_req(hs, method, path, body=None, token=None, timeout=25):
    data = json.dumps(body).encode() if body is not None else None
    headers = {'Content-Type': 'application/json', 'Accept': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    req = urllib.request.Request(hs.rstrip('/') + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {'raw': raw.decode('utf-8', 'replace')[:500]}
    except urllib.error.URLError as e:
        raise SystemExit(f'连不上 Matrix 服务器 {hs}: {e.reason}')


def ensure_login(st, state_path):
    hs = st['base']
    token = st.get('access_token', '')
    if token:
        code, who = mx_req(hs, 'GET', '/_matrix/client/v3/account/whoami', token=token)
        if code == 200 and who.get('user_id') == st.get('user_id'):
            return token
    code, data = mx_req(hs, 'POST', '/_matrix/client/v3/login', {
        'type': 'm.login.password',
        'identifier': {'type': 'm.id.user', 'user': st['bot_username']},
        'password': st['bot_password'],
        'initial_device_display_name': 'Shuwo Cloud Publisher'
    })
    if code != 200 or not data.get('access_token'):
        raise SystemExit(f'更新助手登录失败: HTTP {code} {data}')
    st['access_token'] = data['access_token']
    st['user_id'] = data['user_id']
    st['device_id'] = data.get('device_id', '')
    save_state(st, state_path)
    return st['access_token']


def sync_once(hs, token, since=None, timeout=0):
    qs = {'timeout': str(timeout)}
    if since:
        qs['since'] = since
    qs['filter'] = json.dumps({
        'room': {'timeline': {'limit': 20}, 'state': {'lazy_load_members': True},
                 'ephemeral': {'not_types': ['*']}, 'account_data': {'not_types': ['*']}},
        'presence': {'not_types': ['*']}, 'account_data': {'not_types': ['*']}
    })
    code, data = mx_req(hs, 'GET', '/_matrix/client/v3/sync?' + urllib.parse.urlencode(qs), token=token, timeout=timeout + 20)
    if code != 200:
        raise RuntimeError(f'sync 失败: HTTP {code} {data}')
    return data


def room_name(room):
    for ev in (room.get('state', {}).get('events') or []):
        if ev.get('type') == 'm.room.name' and ev.get('state_key') == '':
            return (ev.get('content') or {}).get('name') or ''
    return ''


def ensure_room(st, token, wanted=None, auto_join=True, state_path=None):
    hs = st['base']
    data = sync_once(hs, token)
    invites = list((data.get('rooms', {}).get('invite') or {}).keys())
    joined = data.get('rooms', {}).get('join') or {}

    if wanted:
        target = wanted.strip()
        code, res = mx_req(hs, 'POST', f'/_matrix/client/v3/join/{urllib.parse.quote(target, safe="")}', {}, token=token)
        if code != 200:
            raise SystemExit(f'加入房间失败: HTTP {code} {res}')
        rid = res.get('room_id') or target
        st['room_id'] = rid
        fresh = sync_once(hs, token).get('rooms', {}).get('join') or {}
        st['room_name'] = room_name((joined.get(rid) or fresh.get(rid) or {}))
        save_state(st, state_path)
        return rid

    if auto_join:
        for rid in invites:
            code, res = mx_req(hs, 'POST', f'/_matrix/client/v3/join/{urllib.parse.quote(rid, safe="")}', {}, token=token)
            if code == 200:
                print(f'[助手] 已接受邀请并进入房间 {rid}')
            else:
                print(f'[助手] 加入邀请房间 {rid} 失败: HTTP {code} {res}', file=sys.stderr)
        if invites:
            data = sync_once(hs, token)
            joined = data.get('rooms', {}).get('join') or {}

    room_id = st.get('room_id') or ''
    if room_id and room_id in joined:
        st['room_name'] = room_name(joined[room_id]) or st.get('room_name') or ''
        return room_id
    if len(joined) == 1:
        room_id = next(iter(joined))
        st['room_id'] = room_id
        st['room_name'] = room_name(joined[room_id])
        print(f'[助手] 已选中唯一房间「{st["room_name"]}」 {room_id}')
        return room_id
    candidates = [(rid, room_name(r)) for rid, r in joined.items() if 'test' not in (room_name(r) or '').lower()]
    if len(candidates) == 1:
        room_id, name = candidates[0]
        st['room_id'] = room_id
        st['room_name'] = name
        print(f'[助手] 已选中房间「{name}」 {room_id}')
        return room_id
    listing = '\n'.join(f'  {rid}  {room_name(r) or "(未命名)"}' for rid, r in joined.items()) or '  (还没有加入任何房间)'
    raise SystemExit(
        '无法自动确定同步房间。先在手机「我的 → 云端推送 → 拉更新助手进当前房间」，'
        '或者用 --room-id 指定：\n' + listing
    )


def list_rooms(st, token):
    hs = st['base']
    data = sync_once(hs, token)
    joined = data.get('rooms', {}).get('join') or {}
    invites = list((data.get('rooms', {}).get('invite') or {}).keys())
    print('已加入房间:')
    for rid, r in joined.items():
        print(f'  {rid}  {room_name(r) or "(未命名)"}  {rid == st.get("room_id") and "<= 当前" or ""}')
    if invites:
        print('待接受邀请:')
        for rid in invites:
            print('  ' + rid)


def publish(st, token, room_id, manifest):
    content = {
        'versionCode': int(manifest['versionCode']),
        'versionName': str(manifest['versionName']),
        'apkUrl': manifest['apkUrl'],
        'sha256': str(manifest.get('sha256', '')).lower(),
        'size': int(manifest.get('size') or 0),
        'changelog': manifest.get('changelog') or '',
        'publishedAt': int(manifest.get('publishedAt') or time.time() * 1000),
    }
    txn = 'nest-upd-%d-%s' % (int(time.time() * 1000), secrets.token_hex(4))
    hs = st['base']
    path = (
        f'/_matrix/client/v3/rooms/{urllib.parse.quote(room_id, safe="")}'
        f'/send/{urllib.parse.quote(EVENT_TYPE, safe="")}/{txn}'
    )
    code, data = mx_req(hs, 'PUT', path, content, token=token)
    if code != 200 or not data.get('event_id'):
        raise SystemExit(f'发布失败: HTTP {code} {data}')
    print(json.dumps({'ok': True, 'roomId': room_id, 'eventId': data['event_id'], 'latest': content}, ensure_ascii=False, indent=2))
    return data['event_id']


def load_manifest(args):
    manifest = {}
    if args.manifest:
        with open(args.manifest, encoding='utf-8') as f:
            manifest = json.load(f)
    for key in ('versionCode', 'versionName', 'apkUrl', 'sha256', 'size', 'changelog', 'publishedAt'):
        val = getattr(args, key, None)
        if val not in (None, ''):
            manifest[key] = val
    if not (manifest.get('versionCode') and manifest.get('versionName') and manifest.get('apkUrl')):
        raise SystemExit('发布需要 versionCode、versionName、apkUrl（可用 --manifest latest.json 或对应参数）')
    if not str(manifest['apkUrl']).startswith('https://'):
        raise SystemExit('apkUrl 必须是 https:// 开头')
    sha = str(manifest.get('sha256') or '').lower()
    if len(sha) != 64:
        raise SystemExit('sha256 必须是 64 位十六进制，用于 App 校验安装包')
    manifest['sha256'] = sha
    return manifest


def main():
    ap = argparse.ArgumentParser(description='发布鼠窝 Nest 云端更新到 Matrix 同步房间')
    ap.add_argument('--room-id', default=os.environ.get('NEST_MATRIX_ROOM_ID', ''),
                    help='同步房间 ID（默认用环境变量 NEST_MATRIX_ROOM_ID 或助手已加入的房间）')
    ap.add_argument('--list-rooms', action='store_true', help='列出助手已加入/被邀请的房间后退出')
    ap.add_argument('--manifest', default='', help='latest.json 清单路径')
    ap.add_argument('--version-code', dest='versionCode', type=int, help='Android versionCode，必须大于旧版本')
    ap.add_argument('--version-name', dest='versionName', help='版本名，如 3.3.6')
    ap.add_argument('--apk-url', dest='apkUrl', help='APK 的 https 下载地址')
    ap.add_argument('--sha256', default='', help='APK SHA-256')
    ap.add_argument('--size', type=int, default=None, help='APK 字节数')
    ap.add_argument('--changelog', default='', help='更新说明')
    ap.add_argument('--published-at', dest='publishedAt', type=int, default=None, help='发布时间戳(ms)')
    args = ap.parse_args()

    st, state_path = load_state()
    token = ensure_login(st, state_path)
    if args.list_rooms:
        list_rooms(st, token)
        return
    manifest = load_manifest(args)
    room_id = ensure_room(st, token, wanted=args.room_id, state_path=state_path)
    publish(st, token, room_id, manifest)


if __name__ == '__main__':
    main()