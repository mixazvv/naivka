package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

// Files and directories are prepared on the destination volume. Keep the old
// entries until every rename and the optional restart have succeeded.
func commitComponent(stage, dst string, names []string, activate func() error) error {
	backup, err := os.MkdirTemp(dst, ".component-backup-")
	if err != nil {
		return err
	}
	var moved, installed []string
	apply := func() error {
		for _, name := range names {
			target := filepath.Join(dst, name)
			if _, err := os.Lstat(filepath.Join(stage, name)); err != nil {
				return err
			}
			if _, err := os.Lstat(target); err == nil {
				if err := os.Rename(target, filepath.Join(backup, name)); err != nil {
					return err
				}
				moved = append(moved, name)
			} else if !os.IsNotExist(err) {
				return err
			}
			if err := os.Rename(filepath.Join(stage, name), target); err != nil {
				return err
			}
			installed = append(installed, name)
		}
		if activate != nil {
			return activate()
		}
		return nil
	}
	if err = apply(); err != nil {
		var recovery error
		for i := len(installed) - 1; i >= 0; i-- {
			n := installed[i]
			if e := os.Rename(filepath.Join(dst, n), filepath.Join(stage, n)); e != nil {
				recovery = e
			}
		}
		for _, n := range moved {
			if e := os.Rename(filepath.Join(backup, n), filepath.Join(dst, n)); e != nil {
				recovery = e
			}
		}
		if recovery != nil {
			return fmt.Errorf("%w; восстановление: %v (резервная копия: %s)", err, recovery, backup)
		}
	}
	_ = os.RemoveAll(backup)
	return err
}

func componentStage(dir, tag string) (string, error) {
	if tag == "" || tag == "." || tag == ".." || filepath.Base(tag) != tag {
		return "", errors.New("неверный тег релиза")
	}
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", err
	}
	stage, err := os.MkdirTemp(dir, ".component-")
	if err != nil {
		return "", err
	}
	if err = os.WriteFile(filepath.Join(stage, "version.txt"), []byte(tag), 0644); err != nil {
		os.RemoveAll(stage)
		return "", err
	}
	return stage, nil
}
