//go:build windows

package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLifecycleBrowserWithoutAssociation(t *testing.T) {
	root := t.TempDir()
	create := func(path string) string {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("fixture"), 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	edge := create(filepath.Join(root, browserLocations[0]))
	firefox := create(filepath.Join(root, `Mozilla Firefox\firefox.exe`))
	user := create(filepath.Join(t.TempDir(), "chrome.exe"))
	for _, tc := range []struct {
		preferred string
		elevated  bool
		first     string
	}{{"", false, edge}, {firefox, false, firefox}, {user, false, user}, {user, true, edge}} {
		got := installedBrowsers(tc.preferred, []string{root}, tc.elevated)
		if len(got) == 0 || got[0] != tc.first {
			t.Fatalf("candidates: %v", got)
		}
		if tc.elevated {
			for _, p := range got {
				if p == user {
					t.Fatal("untrusted browser path")
				}
			}
		}
	}
	if got := installedBrowsers("", []string{t.TempDir()}, false); len(got) != 0 {
		t.Fatal(got)
	}
}
