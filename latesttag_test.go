package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// GitHub отвечает на …/releases/latest перенаправлением на страницу тега. У переименованного
// репозитория перед этим есть ещё одно перенаправление — со старого имени на новое: проверка
// обновлений должна пройти его и взять тег, а не сдаться с «неожиданным ответом».
func TestLatestTagFollowsRepositoryRename(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/old/naivka/releases/latest", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/new/naivka/releases/latest", http.StatusMovedPermanently)
	})
	mux.HandleFunc("/new/naivka/releases/latest", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/new/naivka/releases/tag/v2.40.1", http.StatusFound)
	})
	mux.HandleFunc("/new/naivka/releases/tag/", func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("страница тега не должна запрашиваться: %s", r.URL.Path)
	})
	mux.HandleFunc("/loop/naivka/releases/latest", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, r.URL.Path, http.StatusMovedPermanently)
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()
	old := githubWeb
	githubWeb = srv.URL + "/"
	defer func() { githubWeb = old }()

	for _, repo := range []string{"old/naivka", "new/naivka"} {
		tag, err := latestTag(repo)
		if err != nil || tag != "v2.40.1" {
			t.Errorf("%s: тег %q, ошибка %v", repo, tag, err)
		}
	}
	if tag, err := latestTag("loop/naivka"); err == nil {
		t.Errorf("бесконечное перенаправление дало тег %q", tag)
	}
}
