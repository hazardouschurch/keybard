"""Launcher, --diagnose, pointing pills and the GNOME focus link: regressions."""
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
from types import ModuleType, SimpleNamespace
import unittest
from unittest import mock

os.environ.setdefault('QT_QPA_PLATFORM', 'offscreen')
try:
    from keybard_host import diagnose, foreground, gnome
    from keybard_host import __main__ as main
except ModuleNotFoundError as e:  # the release packaging job has no Qt; the overlay-host job runs these
    if not (e.name or '').startswith('PySide6'): raise
    raise unittest.SkipTest('Requires Qt: keybard_host imports PySide6')

LAUNCHER = Path(__file__).resolve().parents[1] / 'packaging' / 'linux' / 'keybard-overlay'


def find_bash():
    """A bash that can run the Linux launcher here (not Windows' WSL stub, which can't see this Python)."""
    bash = shutil.which('bash')
    if not bash: return None
    # Windows' WSL stubs (System32 and the WindowsApps alias) can't see this Python or Windows paths.
    if sys.platform == 'win32' and ('system32' in bash.lower() or 'windowsapps' in bash.lower()): return None
    return bash


class LauncherInstallsGnomeExtension(unittest.TestCase):
    """The real launcher, with a stub runtime that runs this Python and a stub keybard_host."""

    def test_install_gnome_extension_finds_the_bundled_package(self):
        bash = find_bash()
        if not bash: self.skipTest('no bash')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copy(LAUNCHER, root / 'keybard-overlay')
            (root / 'runtime' / 'bin').mkdir(parents=True)
            py = root / 'runtime' / 'bin' / 'python3'
            py.write_text(f'#!/bin/sh\nexec "{Path(sys.executable).as_posix()}" "$@"\n', newline='\n')
            py.chmod(py.stat().st_mode | stat.S_IEXEC)
            (root / 'app' / 'keybard_host').mkdir(parents=True)
            (root / 'app' / 'keybard_host' / '__init__.py').write_text('')
            (root / 'app' / 'keybard_host' / '__main__.py').write_text(
                'import sys\nprint("keybard_host ran:", " ".join(sys.argv[1:]))\n')
            env = {k: v for k, v in os.environ.items() if k not in ('PYTHONPATH', 'PYTHONHOME', 'APPDIR')}
            env.update(HOME=tmp, XDG_STATE_HOME=str(root / 'state'))
            run = subprocess.run([bash, str(root / 'keybard-overlay').replace('\\', '/'), '--install-gnome-extension'],
                                 cwd=tmp, env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertIn('keybard_host ran: --install-gnome-extension', run.stdout)


class DiagnoseKeepsAtspiState(unittest.TestCase):
    def test_atspi_line_reports_atspi_not_the_extension(self):
        src = gnome.GnomeFocus(connect=lambda: (_ for _ in ()).throw(gnome.BusError('x')))
        with mock.patch.object(sys, 'platform', 'linux'), \
             mock.patch.object(foreground, 'linux_sites', return_value=('ready', None)), \
             mock.patch.object(foreground, 'source', return_value=src), \
             mock.patch.object(gnome, 'is_gnome_wayland', return_value=True), \
             mock.patch.object(gnome, 'status', return_value='missing'):
            lines = list(diagnose.sites_lines())
        self.assertIn('AT-SPI: ready', lines)
        self.assertTrue(any(line.startswith('GNOME extension: missing') for line in lines))


class PointingModesAfterHidden(unittest.TestCase):
    def still(self, sniper):
        hand = dict(dx=0, dy=0, valid=True, touchValid=False, touchX=0, touchY=0, fingers=0, scrolling=False)
        return dict(sniper=sniper, boost=False, elapsedMs=16, left=dict(hand), right=dict(hand))

    def test_mode_changed_while_hidden_is_sent_after_show(self):
        sent = []
        host = SimpleNamespace(pointing_pending=None, pointing_sides={}, pointing_source=None,
                               pointing_sent=0.0, pointing_idle=None,
                               state=SimpleNamespace(visible=True, config=dict(showPointing=True, pointingPills=True)),
                               surface=SimpleNamespace(page=lambda: SimpleNamespace(runJavaScript=sent.append)))

        def forward(motion):
            main.Host.forward_pointing(host, motion)
            host.pointing_sent = 0.0  # past the 15 ms spacing

        forward(self.still(False))  # shown: sniper off is drawn
        host.state.visible = False  # hidden; another board keeps reads coming
        forward(self.still(True))   # sniper on while hidden: nothing drawn
        host.state.visible = True
        before = len(sent)
        forward(self.still(True))
        self.assertEqual(len(sent), before + 1)
        self.assertIn('"sniper":true', sent[-1])
        forward(self.still(True))   # unchanged and still: not sent again
        self.assertEqual(len(sent), before + 1)

    def test_unchanged_mode_is_sent_again_after_hide_and_show(self):
        # The page drops its pointing view while hidden and starts at sniper off on show.
        sent = []
        host = SimpleNamespace(pointing_pending=None, pointing_sides={}, pointing_source=None,
                               pointing_sent=0.0, pointing_idle=None,
                               state=SimpleNamespace(visible=True, config=dict(showPointing=True, pointingPills=True)),
                               surface=SimpleNamespace(page=lambda: SimpleNamespace(runJavaScript=sent.append)))

        def forward(motion):
            main.Host.forward_pointing(host, motion)
            host.pointing_sent = 0.0

        forward(self.still(True))   # shown: sniper on is drawn
        host.state.visible = False
        forward(self.still(True))   # a read while hidden: nothing drawn
        host.state.visible = True
        before = len(sent)
        forward(self.still(True))
        self.assertEqual(len(sent), before + 1)
        self.assertIn('"sniper":true', sent[-1])

    def test_show_command_resends_the_idle_report(self):
        # No read at all while hidden: the show command alone clears the idle state.
        host = SimpleNamespace(pointing_idle=('idle',), boards={}, state=SimpleNamespace(visible=False),
                               controls=SimpleNamespace(set_collapsed=lambda v: None, setVisible=lambda v: None),
                               surface=SimpleNamespace(setVisible=lambda v: None),
                               show_action=SimpleNamespace(setChecked=lambda v: None), publish_state=lambda: None)
        main.Host.command(host, dict(op='show', value=True))
        self.assertIsNone(host.pointing_idle)


class FakeRule:
    def __init__(self, **fields): self.fields, self.args = fields, {}
    def add_arg_condition(self, n, value): self.args[n] = value


class FakeRouter:
    def __init__(self, owner=':1.42'):
        self.owner, self.added, self.local, self.asked = owner, [], [], 0

    def filter(self, rule, queue): self.local.append(rule); return object()

    def send_and_get_reply(self, message, timeout=None):
        kind, arg = message
        if kind == 'AddMatch': self.added.append(arg); body = ()
        elif kind == 'GetNameOwner':
            self.asked += 1
            if self.owner is None:
                return SimpleNamespace(header=SimpleNamespace(message_type='error'), body=('no owner',))
            body = (self.owner,)
        else: body = (True,)
        return SimpleNamespace(header=SimpleNamespace(message_type='reply'), body=body)

    def close(self): pass


def fake_jeepney(router):
    jeepney = ModuleType('jeepney')
    jeepney.MatchRule = FakeRule
    jeepney.MessageType = SimpleNamespace(error='error')
    jeepney.HeaderFields = SimpleNamespace(member='member', sender='sender')
    bus = ModuleType('jeepney.bus_messages')
    bus.message_bus = SimpleNamespace(AddMatch=lambda rule: ('AddMatch', rule),
                                      NameHasOwner=lambda name: ('NameHasOwner', name),
                                      GetNameOwner=lambda name: ('GetNameOwner', name))
    io = ModuleType('jeepney.io')
    threading_mod = ModuleType('jeepney.io.threading')
    threading_mod.open_dbus_connection = lambda address: None
    threading_mod.DBusRouter = lambda conn: router
    return {'jeepney': jeepney, 'jeepney.bus_messages': bus, 'jeepney.io': io, 'jeepney.io.threading': threading_mod}


def focus_signal(sender, title):
    return SimpleNamespace(header=SimpleNamespace(fields={'member': 'FocusChanged', 'sender': sender}),
                           body=({'title': ('s', title)},))


def owner_signal(new_owner):
    return SimpleNamespace(header=SimpleNamespace(fields={'member': 'NameOwnerChanged', 'sender': 'org.freedesktop.DBus'}),
                           body=(gnome.NAME, '', new_owner))


class FocusLinkTests(unittest.TestCase):
    def link(self, router):
        with mock.patch.dict(sys.modules, fake_jeepney(router)):
            return gnome.FocusLink(address='unix:path=/nowhere')

    def test_unread_signals_stay_bounded_and_keep_the_newest(self):
        link = self.link(FakeRouter())
        for n in range(1000): link.queue.put(focus_signal(':1.42', f't{n}'))
        self.assertLessEqual(link.queue.qsize(), gnome.BACKLOG)
        with mock.patch.dict(sys.modules, fake_jeepney(FakeRouter())):
            events = link.events()
        self.assertEqual(events[-1], ('focus', {'title': 't999'}))

    def test_bus_match_names_the_extension(self):
        router = FakeRouter()
        self.link(router)
        focus = [r for r in router.added if r.fields.get('member') == 'FocusChanged']
        self.assertEqual([r.fields.get('sender') for r in focus], [gnome.NAME])

    def test_focus_from_another_process_is_dropped(self):
        router = FakeRouter(owner=':1.42')
        link = self.link(router)
        link.queue.put(focus_signal(':1.99', 'fake'))
        link.queue.put(focus_signal(':1.42', 'real'))
        link.queue.put(focus_signal(':1.99', 'fake again'))
        self.assertEqual(link.events(), [('focus', {'title': 'real'})])
        self.assertEqual(router.asked, 1)

    def test_no_extension_on_the_bus_drops_every_focus(self):
        link = self.link(FakeRouter(owner=None))
        link.queue.put(focus_signal(':1.99', 'fake'))
        self.assertEqual(link.events(), [])

    def test_a_restarted_extension_is_followed(self):
        router = FakeRouter(owner=':1.42')
        link = self.link(router)
        link.queue.put(focus_signal(':1.42', 'one'))
        link.queue.put(owner_signal(':1.50'))
        link.queue.put(focus_signal(':1.50', 'two'))
        self.assertEqual(link.events(), [('focus', {'title': 'one'}), ('owner', True), ('focus', {'title': 'two'})])


if __name__ == '__main__':
    unittest.main()
