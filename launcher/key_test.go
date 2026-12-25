package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestServeKey(t *testing.T) {
	const origin = "http://127.0.0.1:41837"
	const key = "AIzaTestKeyNotReal_0123456789-abcdef"
	file := filepath.Join(t.TempDir(), "Earth Zoomies", "google-maps-key")
	ask := func(method, from, header, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, origin+keyPath, strings.NewReader(body))
		if from != "" {
			r.Header.Set("Origin", from)
		}
		if header != "" {
			r.Header.Set("X-Earth-Zoomies", header)
		}
		w := httptest.NewRecorder()
		serveKey(w, r, origin, file)
		return w
	}

	if w := ask(http.MethodPut, origin, "key", key); w.Code != http.StatusNoContent {
		t.Fatalf("save: %d", w.Code)
	}
	if info, err := os.Stat(file); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("saved file is not private: %v %v", info, err)
	}
	if w := ask(http.MethodGet, "", "key", ""); w.Body.String() != key || w.Header().Get("X-Earth-Zoomies-Key-Store") != "app" {
		t.Fatal("saved key was not returned")
	}
	for _, refused := range []*httptest.ResponseRecorder{
		ask(http.MethodGet, "", "", ""),
		ask(http.MethodGet, "https://example.com", "key", ""),
		ask(http.MethodPut, "", "key", key),
		ask(http.MethodDelete, "https://example.com", "key", ""),
		ask(http.MethodOptions, "https://example.com", "", ""),
	} {
		if refused.Code != http.StatusForbidden || strings.Contains(refused.Body.String(), key) {
			t.Fatalf("outside request was answered: %d", refused.Code)
		}
	}
	if w := ask(http.MethodPut, origin, "key", "not a key"); w.Code != http.StatusBadRequest {
		t.Fatalf("bad key: %d", w.Code)
	}
	if w := ask(http.MethodDelete, origin, "key", ""); w.Code != http.StatusNoContent {
		t.Fatalf("remove: %d", w.Code)
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatal("key file is still there")
	}
}
