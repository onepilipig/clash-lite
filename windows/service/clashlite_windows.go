// Built into the bundled core via go build -overlay. The service never reads
// subscriptions, executable paths or configuration supplied by the client.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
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
	case "lite-install", "lite-remove":
		err = manageService(os.Args)
	case "lite-check":
		_, err = executor.ParseWithBytes(relayConfig(7897))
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
	src, err := os.Executable()
	if err != nil {
		return err
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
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

func relayConfig(port int) []byte {
	return []byte(fmt.Sprintf(`log-level: warning
mode: rule
find-process-mode: off
tun:
  enable: true
  device: ClashLiteTun
  stack: mixed
  auto-route: true
  auto-detect-interface: true
  dns-hijack: ["any:53"]
dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  nameserver: [223.5.5.5, 119.29.29.29]
proxies:
  - {name: LocalCore, type: socks5, server: 127.0.0.1, port: %d, udp: true}
rules: ["MATCH,LocalCore"]
`, port))
}

type tunService struct{}

func (tunService) Execute(args []string, requests <-chan svc.ChangeRequest, state chan<- svc.Status) (bool, uint32) {
	state <- svc.Status{State: svc.StartPending, WaitHint: 12000}
	if len(args) != 4 {
		return false, 87
	}
	port, err := strconv.Atoi(args[1])
	if err != nil || port < 1024 || port > 65535 {
		return false, 87
	}
	var owners []windows.Handle
	for _, raw := range args[2:] {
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
	cfg, err := executor.ParseWithBytes(relayConfig(port))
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
