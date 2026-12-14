# shellcheck shell=sh
# Only for Naivka-managed, running Debian packages. Never accept a URL or version.
set -eu
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive
umask 077
case "$1/$2" in sing-box/core-update|sing-box/core-rollback) ;; *) exit 2;; esac
exec 8>/etc/sing-box.install.lock
flock -n 8
if [ -d /etc/naivka-friends ]; then
  exec 9>/etc/naivka-friends/lock
  flock -n 9
fi
conf=/etc/sing-box
[ -f "$conf/naivka.env" ] && [ -f "$conf/config.json" ] || exit 3
systemctl is-active --quiet sing-box
[ "$(command -v sing-box)" = /usr/bin/sing-box ]
current=$(dpkg-query -W -f='${Version}' sing-box)
[ -n "$current" ]
root=/var/lib/naivka-core
install -d -m 700 "$root"
work=$(mktemp -d "$root/job.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
download() {
  mkdir "$1"
  (cd "$1" && apt-get -o Acquire::Retries=1 -o Acquire::https::Timeout=15 -o APT::Get::AllowUnauthenticated=false download "sing-box=$2" >/dev/null)
  set -- "$1" "$2" "$1"/*.deb
  [ "$#" = 3 ] && [ -f "$3" ] || exit 4
  [ "$(dpkg-deb -f "$3" Package)" = sing-box ]
  [ "$(dpkg-deb -f "$3" Version)" = "$2" ]
  mv "$3" "$1.deb"
}
if [ "$2" = core-update ]; then
  # Use only already configured APT sources and authenticated local indexes.
  target=$(apt-cache policy sing-box | awk '/Candidate:/ {print $2;exit}')
  if ! dpkg --compare-versions "$target" gt "$current"; then echo unchanged; exit 0; fi
  download next "$target"
  download old "$current"
else
  [ -f "$root/previous.deb" ]
  cp "$root/previous.deb" next.deb
  [ "$(dpkg-deb -f next.deb Package)" = sing-box ]
  target=$(dpkg-deb -f next.deb Version)
  dpkg --compare-versions "$target" lt "$current"
  download old "$current"
fi
dpkg-deb -x next.deb extracted
extracted/usr/bin/sing-box check -c "$conf/config.json" >/dev/null 2>&1
cp -a "$conf" "$(mktemp -d /etc/sing-box.backup.XXXXXXXX)/sing-box"
apply_package() {
  dpkg --force-confold -i "$1" >/dev/null &&
    sing-box check -c "$conf/config.json" >/dev/null 2>&1 &&
    systemctl restart sing-box >/dev/null &&
    sleep 2 && systemctl is-active --quiet sing-box
}
# Preserve the previous package even if the SSH session is lost.
if [ "$2" = core-update ]; then
  cp old.deb previous.tmp
  mv previous.tmp "$root/previous.deb"
fi
trap '' HUP
if apply_package next.deb; then
  echo active
elif apply_package old.deb; then
  echo restored
else
  echo failed
fi
