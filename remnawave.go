//go:build !legacy

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

type panelUserSummary struct {
	Username string `json:"username"`
	Status   string `json:"status"`
	ExpireAt string `json:"expireAt"`
	Limit    int64  `json:"trafficLimitBytes"`
	Traffic  struct {
		Used int64 `json:"usedTrafficBytes"`
	} `json:"userTraffic"`
}
type panelPage struct {
	Total int                `json:"total"`
	Users []panelUserSummary `json:"users"`
}

func panelEndpoint(origin string, start int) (string, error) {
	u, err := url.Parse(strings.TrimSpace(origin))
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery || (u.Path != "" && u.Path != "/") || start < 0 || start > 10000000 {
		return "", errors.New("Укажите HTTPS-адрес панели без пути, параметров и данных входа")
	}
	return fmt.Sprintf("https://%s/api/users?start=%d&size=25", u.Host, start), nil
}

// Resolve once, dial the checked literal IP and keep TLS verification against the hostname.
func panelDial(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil {
		return nil, err
	}
	for _, ip := range ips {
		ip = ip.Unmap()
		if !ip.IsGlobalUnicast() || ip.IsPrivate() || netip.MustParsePrefix("100.64.0.0/10").Contains(ip) {
			continue
		}
		conn, err := (&net.Dialer{Timeout: 4 * time.Second}).DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		if err == nil {
			return conn, nil
		}
	}
	return nil, errors.New("нет доступного публичного адреса")
}

func parsePanelPage(r io.Reader) (panelPage, error) {
	var data struct {
		Response *panelPage `json:"response"`
	}
	b, err := io.ReadAll(io.LimitReader(r, 2<<20+1))
	if err != nil || len(b) > 2<<20 || json.Unmarshal(b, &data) != nil || data.Response == nil || data.Response.Users == nil || len(data.Response.Users) > 25 || data.Response.Total < len(data.Response.Users) {
		return panelPage{}, errors.New("Неожиданный формат списка пользователей Remnawave")
	}
	return *data.Response, nil
}

func remnawaveUsers(r *http.Request) (any, error) {
	var q struct {
		Origin, Token string
		Start         int
	}
	if err := decode(r, &q); err != nil {
		return nil, err
	}
	endpoint, err := panelEndpoint(q.Origin, q.Start)
	if err != nil {
		return nil, err
	}
	if q.Token == "" || len(q.Token) > 8192 || strings.ContainsAny(q.Token, " \t\r\n") {
		return nil, errors.New("Проверьте API-токен панели")
	}
	req, err := http.NewRequestWithContext(r.Context(), "GET", endpoint, nil)
	if err != nil {
		return nil, errors.New("Неверный адрес панели")
	}
	req.Header.Set("Authorization", "Bearer "+q.Token)
	client := http.Client{Timeout: 12 * time.Second, Transport: &http.Transport{DialContext: panelDial, DisableKeepAlives: true, MaxResponseHeaderBytes: 32768}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return nil, errors.New("Нет связи с панелью. Проверьте публичный адрес и сертификат HTTPS")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("Remnawave вернула HTTP %d. Проверьте адрес и права токена", res.StatusCode)
	}
	return parsePanelPage(res.Body)
}
