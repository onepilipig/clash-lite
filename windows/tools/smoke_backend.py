"""后端冒烟测试（无窗口）：python tools/smoke_backend.py"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import backend as bk
import paths
import sysproxy


def show(title, obj):
    s = json.dumps(obj, ensure_ascii=False)
    print(f'== {title}: {s[:600]}')


def main():
    b = bk.Backend()
    b.startup()
    try:
        for _ in range(30):
            if b.core_alive:
                break
            time.sleep(0.3)
        show('state', {k: v for k, v in b.get_state().items() if k not in ('traffic',)})
        px = b.get_proxies()
        groups = px['groups']
        for g in groups:
            delays = [i['delay'] for i in g['items'] if i['delay'] is not None]
            print(f"   group {g['name']} type={g['type']} selectable={g['selectable']} now={g['now']} items={len(g['items'])} tested={len(delays)}")
        sel = [g for g in groups if g['selectable']][0]
        print('   first 3 items:', [(i['name'], i['type'], i['delay']) for i in sel['items'][:3]])

        # mode switch
        print('set_mode global ->', b.set_mode('global'))
        print('mode now:', b.get_state()['mode'])
        print('set_mode rule ->', b.set_mode('rule'))

        # select another node then switch back
        cur = b.get_state()['current_node']['name']
        alt = next(i['name'] for i in sel['items'] if i['name'] != cur)
        print('select alt ->', b.select_proxy(sel['name'], alt), ' current:', b.get_state()['current_node']['name'])
        print('select back ->', b.select_proxy(sel['name'], cur), ' current:', b.get_state()['current_node']['name'])

        # delay test on a couple of nodes via test_delay on the group (limited print)
        t0 = time.time()
        r = b.test_delay(sel['name'])
        ok_delays = r.get('delays', {}) if isinstance(r, dict) else {}
        good = {k: v for k, v in ok_delays.items() if v}
        print(f'test_delay group: ok={r.get("ok")} total={len(ok_delays)} good={len(good)} took={time.time()-t0:.1f}s sample={list(good.items())[:3]}')

        rules = b.get_rules()
        print('rules count:', len(rules['rules']), 'first:', rules['rules'][:2], 'last:', rules['rules'][-1:])

        conns = b.get_connections()
        print('conns:', len(conns['connections']))

        # system proxy toggle on/off and verify registry
        before = sysproxy.current()
        print('sysproxy before:', before)
        print('enable ->', b.set_system_proxy(True))
        print('sysproxy on:', sysproxy.current())
        print('state sys:', b.get_state()['system_proxy'])
        print('disable ->', b.set_system_proxy(False))
        print('sysproxy restored:', sysproxy.current(), 'backup exists:', paths.SYSPROXY_BACKUP.exists())

        # settings
        print('set allow_lan ->', b.set_setting('allow_lan', True))
        print('state allow_lan:', b.get_state()['settings']['allow_lan'], 'core_running:', b.get_state()['core_running'])
        print('set allow_lan off ->', b.set_setting('allow_lan', False))
        print('core_running:', b.get_state()['core_running'])

        # port change
        print('set_port 7898 ->', b.set_port(7898))
        print('mixed_port:', b.get_state()['mixed_port'], 'core_running:', b.get_state()['core_running'])
        print('set_port 7897 ->', b.set_port(7897))

        time.sleep(2.2)
        st = b.get_state()
        print('traffic points:', len(st['traffic']['points']), 'rates:', st['traffic']['up_rate'], st['traffic']['down_rate'])

        profs = b.get_profiles()
        show('profiles', {k: [{kk: vv for kk, vv in p.items() if kk != 'url'} for p in v] for k, v in profs.items()})
    finally:
        b.shutdown()
        print('shutdown done; backup exists:', paths.SYSPROXY_BACKUP.exists(), 'sysproxy:', sysproxy.current())


if __name__ == '__main__':
    main()
