package main

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestComponentRollback(t *testing.T) {
	for _, failAt := range []string{"second file", "restart", "success"} {
		t.Run(failAt, func(t *testing.T) {
			dir := t.TempDir()
			stage, err := componentStage(dir, "v2")
			if err != nil {
				t.Fatal(err)
			}
			for f, data := range map[string]string{"core": "old", "version.txt": "v1"} {
				if err = os.WriteFile(filepath.Join(dir, f), []byte(data), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if err = os.WriteFile(filepath.Join(stage, "core"), []byte("new"), 0600); err != nil {
				t.Fatal(err)
			}
			if failAt == "second file" {
				if err = os.Remove(filepath.Join(stage, "version.txt")); err != nil {
					t.Fatal(err)
				}
			}
			err = commitComponent(stage, dir, []string{"core", "version.txt"}, func() error {
				if failAt == "restart" {
					return errors.New("failed")
				}
				return nil
			})
			if (err == nil) != (failAt == "success") {
				t.Fatalf("unexpected result: %v", err)
			}
			core, err := os.ReadFile(filepath.Join(dir, "core"))
			if err != nil {
				t.Fatal(err)
			}
			want, version := "old", "v1"
			if failAt == "success" {
				want, version = "new", "v2"
			}
			if string(core) != want || readVersion(dir) != version {
				t.Fatalf("inconsistent installation: %s %s", core, readVersion(dir))
			}
		})
	}
}
