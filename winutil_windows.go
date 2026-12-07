//go:build windows

package main

import (
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

var (
	shell32              = syscall.NewLazyDLL("shell32.dll")
	procIsUserAnAdmin    = shell32.NewProc("IsUserAnAdmin")
	procShellExecuteW    = shell32.NewProc("ShellExecuteW")
	user32               = syscall.NewLazyDLL("user32.dll")
	procMessageBoxW      = user32.NewProc("MessageBoxW")
	kernel32             = syscall.NewLazyDLL("kernel32.dll")
	procCreateJobObjectW = kernel32.NewProc("CreateJobObjectW")
	procSetInfoJobObject = kernel32.NewProc("SetInformationJobObject")
	procAssignProcToJob  = kernel32.NewProc("AssignProcessToJobObject")
)

func u16(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(s)
	return p
}

func isAdmin() bool {
	r, _, _ := procIsUserAnAdmin.Call()
	return r != 0
}

func relaunchElevated(replace, connect bool) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	args := "--no-elevate"
	if replace {
		args += " --replace"
	}
	if connect {
		args += " --connect"
	}
	r, _, _ := procShellExecuteW.Call(0,
		uintptr(unsafe.Pointer(u16("runas"))),
		uintptr(unsafe.Pointer(u16(exe))),
		uintptr(unsafe.Pointer(u16(args))),
		uintptr(unsafe.Pointer(u16(filepath.Dir(exe)))),
		1) // SW_SHOWNORMAL
	if r <= 32 {
		return fmt.Errorf("запуск с правами администратора отменён (код %d)", r)
	}
	return nil
}

func messageBox(title, text string) {
	procMessageBoxW.Call(0,
		uintptr(unsafe.Pointer(u16(text))),
		uintptr(unsafe.Pointer(u16(title))),
		0x10) // MB_ICONERROR
}

// hideWindow — чтобы у sing-box не появлялось консольное окно.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
}

// ---------- Job Object: если Naivka упадёт, sing-box завершится вместе с ней ----------

type ioCounters struct {
	ReadOperationCount, WriteOperationCount, OtherOperationCount uint64
	ReadTransferCount, WriteTransferCount, OtherTransferCount    uint64
}

type jobBasicLimit struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}

type jobExtLimit struct {
	Basic                 jobBasicLimit
	IoInfo                ioCounters
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

var (
	jobOnce   sync.Once
	jobHandle uintptr
)

func attachToJob(p *os.Process) {
	jobOnce.Do(func() {
		h, _, _ := procCreateJobObjectW.Call(0, 0)
		if h == 0 {
			return
		}
		var info jobExtLimit
		info.Basic.LimitFlags = 0x2000 // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
		r, _, _ := procSetInfoJobObject.Call(h, 9 /* JobObjectExtendedLimitInformation */, uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info))
		if r == 0 {
			syscall.CloseHandle(syscall.Handle(h))
			return
		}
		jobHandle = h
	})
	if jobHandle == 0 || p == nil {
		return
	}
	ph, err := syscall.OpenProcess(0x0100|0x0001, false, uint32(p.Pid)) // PROCESS_SET_QUOTA | PROCESS_TERMINATE
	if err != nil {
		return
	}
	defer syscall.CloseHandle(ph)
	procAssignProcToJob.Call(jobHandle, uintptr(ph))
}

// ---------- окно интерфейса ----------

// Query the default web browser without asking Windows to open a protocol.
var assocQueryString = syscall.NewLazyDLL("shlwapi.dll").NewProc("AssocQueryStringW")

func associatedBrowser(scheme string) string {
	var buf [32768]uint16
	size := uint32(len(buf))
	// ASSOCF_IS_PROTOCOL, ASSOCSTR_EXECUTABLE.
	hr, _, _ := assocQueryString.Call(0x1000, 2, uintptr(unsafe.Pointer(u16(scheme))), uintptr(unsafe.Pointer(u16("open"))), uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)))
	if hr != 0 {
		return ""
	}
	return syscall.UTF16ToString(buf[:])
}

var browserLocations = []string{
	`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`,
	`Mozilla Firefox\firefox.exe`, `BraveSoftware\Brave-Browser\Application\brave.exe`,
	`Yandex\YandexBrowser\Application\browser.exe`, `Vivaldi\Application\vivaldi.exe`,
	`Opera\opera.exe`,
}

func browserCandidates(scheme string) []string {
	roots := []string{knownFolder(&folderProgramFiles), knownFolder(&folderProgramFilesX86)}
	elevated := isAdmin()
	if !elevated {
		roots = append(roots, os.Getenv("LOCALAPPDATA"))
	}
	return installedBrowsers(associatedBrowser(scheme), roots, elevated)
}

func installedBrowsers(preferred string, roots []string, elevated bool) []string {
	var out []string
	seen := map[string]bool{}
	add := func(path string) {
		if !filepath.IsAbs(path) {
			return
		}
		path = filepath.Clean(path)
		k := strings.ToLower(path)
		if seen[k] {
			return
		}
		seen[k] = true
		if st, err := os.Stat(path); err == nil && st.Mode().IsRegular() {
			out = append(out, path)
		}
	}
	for _, rel := range browserLocations {
		if !strings.EqualFold(filepath.Base(preferred), filepath.Base(rel)) {
			continue
		}
		if !elevated {
			add(preferred)
			break
		}
		// In an elevated process the user-controlled association can only
		// select one of the known machine installation paths.
		for _, root := range roots {
			if root != "" && strings.EqualFold(filepath.Join(root, rel), preferred) {
				add(preferred)
				break
			}
		}
	}
	for _, rel := range browserLocations {
		for _, root := range roots {
			if root != "" {
				add(filepath.Join(root, rel))
			}
		}
	}
	return out
}

func browserProfile(dir string) string {
	if root := protectedBase(); root != "" {
		return filepath.Join(root, "window-admin")
	}
	return filepath.Join(dir, "window")
}

func launchWebLink(raw, profile string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return fmt.Errorf("некорректная веб-ссылка")
	}
	for _, path := range browserCandidates(u.Scheme) {
		args := []string{raw}
		if profile != "" && !strings.EqualFold(filepath.Base(path), "firefox.exe") {
			args = []string{"--app=" + raw, "--user-data-dir=" + profile, "--window-size=1180,820", "--no-first-run", "--no-default-browser-check", "--disable-features=Translate", "--lang=ru"}
		}
		cmd := exec.Command(path, args...)
		if err := cmd.Start(); err == nil {
			go cmd.Wait()
			return nil
		}
	}
	return fmt.Errorf("не удалось запустить браузер. Установите Edge, Chrome или Firefox")
}

func openWindow(raw, profile string) {
	if err := launchWebLink(raw, profile); err != nil {
		messageBox("Naivka", "Для окна Naivka нужен WebView2 или браузер. "+err.Error())
	}
}

var (
	ntdll             = syscall.NewLazyDLL("ntdll.dll")
	procRtlGetVersion = ntdll.NewProc("RtlGetVersion")
)

type osVersionInfo struct {
	Size, Major, Minor, Build, Platform uint32
	CSD                                 [128]uint16
}

func windowsVersion() (major, minor, build uint32) {
	v := osVersionInfo{Size: uint32(unsafe.Sizeof(osVersionInfo{}))}
	procRtlGetVersion.Call(uintptr(unsafe.Pointer(&v)))
	return v.Major, v.Minor, v.Build
}

// legacyWindows — Windows 7/8/8.1: для них нужна отдельная сборка sing-box.
func legacyWindows() bool {
	major, _, _ := windowsVersion()
	return major < 10
}

// protectedBase — папка, куда может писать только администратор.
func protectedBase() string {
	if !isAdmin() {
		return ""
	}
	pf := programFilesDir()
	if pf == "" {
		return ""
	}
	return filepath.Join(pf, "Naivka")
}

func openURL(u string) error {
	if !strings.HasPrefix(u, "tg://") {
		return launchWebLink(u, "")
	}
	// Telegram links still belong to the registered Telegram client.
	info := shellExecuteInfo{fMask: 0x400 | 0x100, lpFile: u16(u), nShow: 1}
	info.cbSize = uint32(unsafe.Sizeof(info))
	if r, _, _ := procShellExecuteExW.Call(uintptr(unsafe.Pointer(&info))); r == 0 {
		return fmt.Errorf("не удалось открыть Telegram Desktop")
	}
	return nil
}
