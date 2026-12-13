//go:build !legacy

package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestPanelReadOnly(t *testing.T) {
	for _, raw := range []string{"http://test.org", "https://u:p@test.org", "https://test.org/api", "https://test.org/?token=a"} {
		if _, err := panelEndpoint(raw, 0); err == nil {
			t.Fatal(raw)
		}
	}
	if v, err := panelEndpoint("https://panel.example.org/", 25); err != nil || v != "https://panel.example.org/api/users?start=25&size=25" {
		t.Fatal(v, err)
	}
	p, err := parsePanelPage(strings.NewReader(`{"response":{"total":1,"users":[{"username":"fixture","subscriptionUrl":"secret","userTraffic":{"usedTrafficBytes":123}}]}}`))
	if err != nil || len(p.Users) != 1 || p.Users[0].Traffic.Used != 123 {
		t.Fatal(p, err)
	}
	b, _ := json.Marshal(p)
	if strings.Contains(string(b), "secret") {
		t.Fatal("subscription leaked")
	}
	for _, v := range []string{"{}", `{"response":{"users":null}}`, strings.Repeat("x", 2<<20+1)} {
		if _, err := parsePanelPage(strings.NewReader(v)); err == nil {
			t.Fatal("malformed response")
		}
	}
}

func TestVPSCoreTransaction(t *testing.T) {
	for _, r := range []vpsServiceReq{{Service: "xray", Confirm: true}, {Service: "sing-box"}} {
		r.Action = "core-update"
		if r.validate() == nil {
			t.Fatal("accepted invalid request")
		}
	}
	if _, err := exec.LookPath("flock"); err != nil {
		t.Skip("requires flock")
	}
	dir := t.TempDir()
	write := func(name, content string) {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0700); err != nil {
			t.Fatal(err)
		}
	}
	write("etc/sing-box/config.json", "{}")
	write("etc/sing-box/naivka.env", "")
	write("bin/dpkg-query", "#!/bin/sh\necho \"$CURRENT\"")
	write("bin/apt-cache", "#!/bin/sh\necho Candidate: 2")
	write("bin/apt-get", `#!/bin/sh
for arg; do case "$arg" in sing-box=*) echo "${arg#*=}" > package.deb;; esac; done`)
	write("bin/dpkg-deb", `#!/bin/sh
case "$1" in
 -f) if [ "$3" = Package ]; then echo sing-box; else cat "$2"; fi;;
 -x) mkdir -p extracted/usr/bin; cp "$ROOT/bin/sing-box" extracted/usr/bin/;;
esac`)
	write("bin/dpkg", `#!/bin/sh
if [ "$1" = --compare-versions ]; then test "$2" "-$3" "$4";else cat "$3" >> "$ROOT/changes"; fi`)
	write("bin/systemctl", `#!/bin/sh
if [ "$1" = restart ] && [ "$FAIL" = yes ] && [ "$(tail -1 "$ROOT/changes")" = 2 ]; then exit 1;fi
exit 0`)
	write("bin/sing-box", "#!/bin/sh\nexit 0")
	write("bin/sleep", "#!/bin/sh\nexit 0")
	script := strings.NewReplacer("/etc/", dir+"/etc/", "/var/lib/", dir+"/lib/", "PATH=/usr/sbin:/usr/bin:/sbin:/bin", "PATH="+dir+"/bin:/usr/bin:/bin", "= /usr/bin/sing-box", "= "+dir+"/bin/sing-box").Replace(vpsCoreScript)
	run := func(action, current, fail, want string) {
		cmd := exec.Command("sh", "-s", "--", "sing-box", action)
		cmd.Env = []string{"ROOT=" + dir, "CURRENT=" + current, "FAIL=" + fail}
		cmd.Stdin = strings.NewReader(script)
		b, err := cmd.CombinedOutput()
		if err != nil || strings.TrimSpace(string(b)) != want {
			t.Fatalf("%v %s", err, b)
		}
	}
	run("core-update", "1", "yes", "restored")
	run("core-update", "1", "no", "active")
	run("core-rollback", "2", "no", "active")
	run("core-update", "2", "no", "unchanged")
	b, _ := os.ReadFile(filepath.Join(dir, "changes"))
	if string(b) != "2\n1\n2\n1\n" {
		t.Fatal(string(b))
	}
}
