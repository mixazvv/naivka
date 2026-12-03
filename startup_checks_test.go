package main

import (
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"sync/atomic"
	"testing"
	"time"
)

func TestUpdateStartupProtectedProfiles(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows DPAPI")
	}
	was := encryptSecrets
	encryptSecrets = true
	defer func() { encryptSecrets = was }()
	for _, n := range []int{10, 100, 500} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			dir := t.TempDir()
			s, dirty, err := loadStartupSettings(dir)
			if err != nil || !dirty {
				t.Fatal("first run", err)
			}
			for i := 0; i < n; i++ {
				s.Servers = append(s.Servers, Server{ID: fmt.Sprint(i), Type: "trojan", Password: "fixture"})
			}
			if err := SaveSettings(dir, s); err != nil {
				t.Fatal(err)
			}
			read := time.Now()
			s, dirty, err = loadStartupSettings(dir)
			elapsed := time.Since(read)
			if err != nil || dirty || len(s.Servers) != n || s.Servers[0].Password != "fixture" {
				t.Fatal("sealed profile should be read-only", err)
			}
			start := time.Now()
			if err := SaveSettings(dir, s); err != nil {
				t.Fatal(err)
			}
			t.Logf("%d servers: read %s, redundant write avoided %s", n, elapsed, time.Since(start))
			if err := os.WriteFile(settingsPath(dir), []byte(`{"servers":[{"password":"legacy"}]}`), 0600); err != nil {
				t.Fatal(err)
			}
			_, dirty, err = loadStartupSettings(dir)
			if err != nil || !dirty {
				t.Fatal("legacy profile not scheduled for migration", err)
			}
		})
	}
}

func TestUpdateStartupShowRetry(t *testing.T) {
	var shows atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/show" && shows.Add(1) == 1 {
			http.Error(w, "busy", 503)
		}
	}))
	defer server.Close()
	if !showRunningInstance(instanceInfo{Port: server.Listener.Addr().(*net.TCPAddr).Port}) || shows.Load() != 2 {
		t.Fatal("show was not retried")
	}
}
