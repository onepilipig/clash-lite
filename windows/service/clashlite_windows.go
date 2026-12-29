// Built into the bundled core via go build -overlay. The service never reads
// subscriptions, executable paths or configuration supplied by the client.
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/hub/executor"
	"github.com/metacubex/mihomo/listener"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const serviceName = "ClashLiteTun"

// Windows dispatches ServiceMain on a new OS thread. Its Go callback waits
// for package initialization to finish, so svc.Run must run from main.
func runLiteCommand() {
	if len(os.Args) < 2 {
		return
	}
	var err error
	switch os.Args[1] {
	case "lite-tun":
		err = svc.Run(serviceName, tunService{})
	case "lite-install", "lite-remove", "lite-update":
		err = manageService(os.Args)
	case "lite-check":
		fmt.Println("ClashLiteTun/revision=4;")
		_, err = executor.ParseWithBytes(relayConfig(7897, []string{"Test App.exe"}))
	default:
		return
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Exit(0)
}

func manageService(args []string) error {
	if !windows.GetCurrentProcessToken().IsElevated() {
		return windows.ERROR_ACCESS_DENIED
	}
	pf, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, 0)
	if err != nil {
		return err
	}
	dir := filepath.Join(pf, serviceName)
	target := filepath.Join(dir, "relay.exe")
	scm, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer scm.Disconnect()
	if args[1] == "lite-update" {
		return upgradeService(scm, target, args[2:])
	}
	if args[1] == "lite-remove" {
		service, err := scm.OpenService(serviceName)
		if err != nil {
			return err
		}
		defer service.Close()
		state, err := service.Query()
		if err != nil {
			return err
		}
		if state.State != svc.Stopped {
			return errors.New("stop TUN first")
		}
		if err = service.Delete(); err != nil {
			return err
		}
		for _, file := range []string{target, filepath.Join(dir, "cache.db")} {
			os.Remove(file)
		}
		os.Remove(dir)
		return nil
	}
	if len(args) != 3 {
		return windows.ERROR_INVALID_PARAMETER
	}
	sid, err := windows.StringToSid(args[2])
	if err != nil {
		return err
	}
	_, _, kind, err := sid.LookupAccount("")
	if err != nil || kind != windows.SidTypeUser {
		return windows.ERROR_INVALID_SID
	}
	// Only the installing user can start/stop. No right to replace the service.
	sd, err := windows.SecurityDescriptorFromString("D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;LCRPWP;;;" + sid.String() + ")")
	if err != nil {
		return err
	}
	acl, _, err := sd.DACL()
	if err != nil {
		return err
	}
	if err = os.Mkdir(dir, 0755); err != nil {
		return err
	}
	installed := false
	defer func() {
		if !installed {
			os.Remove(target)
			os.Remove(dir)
		}
	}()
	if err = copySelf(target); err != nil {
		return err
	}
	service, err := scm.CreateService(serviceName, target, mgr.Config{StartType: mgr.StartManual, DisplayName: "Clash Lite TUN"}, "lite-tun")
	if err != nil {
		return err
	}
	defer service.Close()
	if err = windows.SetSecurityInfo(service.Handle, windows.SE_SERVICE, windows.DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		service.Delete()
		return err
	}
	installed = true
	return nil
}

func copySelf(target string) error {
	src, err := os.Executable()
	if err != nil {
		return err
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0755)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	closeErr := out.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return nil
}

// Replace only the fixed relay, preserving the SCM registration and ACL.
func upgradeService(scm *mgr.Mgr, target string, resume []string) error {
	service, err := scm.OpenService(serviceName)
	if err != nil {
		return err
	}
	defer service.Close()
	cfg, err := service.Config()
	if err != nil || cfg.BinaryPathName != `"`+target+`" lite-tun` {
		return windows.ERROR_INVALID_DATA
	}
	state, err := service.Query()
	if err != nil {
		return err
	}
	if !(len(resume) == 0 && state.State == svc.Stopped || len(resume) == 3 && state.State == svc.Running) {
		return windows.ERROR_BUSY
	}
	next, backup := target+".new.exe", target+".bak"
	os.Remove(next)
	defer os.Remove(next)
	if err = copySelf(next); err != nil {
		return err
	}
	if err = exec.Command(next, "lite-check").Run(); err != nil {
		return err
	}
	os.Remove(backup)
	if err = os.Link(target, backup); err != nil {
		return err
	}
	defer func() {
		if err == nil || len(resume) == 0 {
			os.Remove(backup)
		}
	}()
	if len(resume) > 0 {
		if _, err = service.Control(svc.Stop); err != nil {
			return err
		}
		if err = waitState(service, svc.Stopped); err != nil {
			return err
		}
	}
	if err = os.Rename(next, target); err != nil {
		return err
	}
	if len(resume) == 0 {
		return nil
	}
	if err = service.Start(resume...); err == nil {
		err = waitState(service, svc.Running)
	}
	if err != nil {
		if waitState(service, svc.Stopped) == nil {
			if restore := os.Rename(backup, target); restore != nil {
				return restore
			}
		}
		return err
	}
	return nil
}

func waitState(service *mgr.Service, want svc.State) error {
	for i := 0; i < 120; i++ {
		state, err := service.Query()
		if err != nil {
			return err
		}
		if state.State == want {
			return nil
		}
		if state.State == svc.Stopped {
			return errors.New("relay failed to start")
		}
		time.Sleep(100 * time.Millisecond)
	}
	return windows.ERROR_TIMEOUT
}

// Accept only a bounded set of executable basenames from the service caller.
var appName = regexp.MustCompile(`^[\pL\pN_.() +\-]{1,80}\.[eE][xX][eE]$`)

var fakeIPFilter = []string{
	"*.lan",
	"*.local",
	"*.localhost",
	"localhost.ptlogin2.qq.com",
	"localhost.sec.qq.com",
	"*.msftconnecttest.com",
	"*.msftncsi.com",
	"captive.apple.com",
	"connectivitycheck.gstatic.com",
	"connectivitycheck.platform.hicloud.com",
	"detectportal.firefox.com",
	"time.*.com",
	"time.*.gov",
	"time.*.edu.cn",
	"time.*.apple.com",
	"time-ios.apple.com",
	"ntp.*.com",
	"*.ntp.org.cn",
	"+.pool.ntp.org",
	"stun.*.*",
	"stun.*.*.*",
	"+.stun.*.*",
	"+.stun.*.*.*",
	"*.mcdn.bilivideo.cn",
	"lens.l.google.com",
	"*.srv.nintendo.net",
	"*.stun.playstation.net",
	"xbox.*.microsoft.com",
	"*.xboxlive.com",
}

func relayConfig(port int, apps []string) []byte {
	rules := make([]string, 0, len(apps)+1)
	for _, app := range apps {
		rules = append(rules, "PROCESS-NAME,"+app+",DIRECT")
	}
	raw, _ := json.Marshal(append(rules, "MATCH,LocalCore"))
	filterRaw, _ := json.Marshal(fakeIPFilter)
	lookup := "off"
	if len(apps) > 0 {
		lookup = "strict"
	}
	return []byte(fmt.Sprintf(`log-level: warning
mode: rule
find-process-mode: "%s"
profile:
  store-fake-ip: true
tun:
  enable: true
  device: ClashLiteTun
  stack: mixed
  mtu: 1500
  auto-route: true
  auto-detect-interface: true
  dns-hijack: ["any:53"]
dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  fake-ip-filter: %s
  nameserver: [223.5.5.5, 119.29.29.29]
proxies:
  - {name: LocalCore, type: socks5, server: 127.0.0.1, port: %d, udp: true}
rules: %s
`, lookup, filterRaw, port, raw))
}

type tunService struct{}

func (tunService) Execute(args []string, requests <-chan svc.ChangeRequest, state chan<- svc.Status) (bool, uint32) {
	state <- svc.Status{State: svc.StartPending, WaitHint: 12000}
	if len(args) < 4 || len(args) > 68 {
		return false, 87
	}
	port, err := strconv.Atoi(args[1])
	if err != nil || port < 1024 || port > 65535 {
		return false, 87
	}
	var owners []windows.Handle
	for _, app := range args[4:] {
		if !appName.MatchString(app) || strings.TrimSpace(app) != app {
			return false, 87
		}
	}
	for _, raw := range args[2:4] {
		pid, err := strconv.ParseUint(raw, 10, 32)
		if err != nil || pid == 0 {
			return false, 87
		}
		h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
		if err != nil {
			return false, 87
		}
		defer windows.CloseHandle(h)
		owners = append(owners, h)
	}
	exe, err := os.Executable()
	if err != nil {
		return false, 2
	}
	C.SetHomeDir(filepath.Dir(exe))
	cfg, err := executor.ParseWithBytes(relayConfig(port, args[4:]))
	if err != nil {
		return false, 13
	}
	executor.ApplyConfig(cfg, true)
	defer executor.Shutdown()
	if !listener.GetTunConf().Enable {
		return true, 1
	}
	running := svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	state <- running
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case req := <-requests:
			switch req.Cmd {
			case svc.Stop, svc.Shutdown:
				state <- svc.Status{State: svc.StopPending}
				return false, 0
			case svc.Interrogate:
				state <- running
			}
		case <-tick.C:
			for _, h := range owners {
				if status, _ := windows.WaitForSingleObject(h, 0); status != uint32(windows.WAIT_TIMEOUT) {
					return false, 0
				}
			}
		}
	}
}
