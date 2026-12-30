package main

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var keyPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{20,120}$`)

// serveKey reads, saves and removes the player's Google Maps key. Only the game's own
// page may ask: another site cannot send the custom header without a preflight, which
// is refused here. The key is never written to output.
func serveKey(w http.ResponseWriter, r *http.Request, origin, file string) {
	w.Header().Set("Cache-Control", "no-store")
	from := r.Header.Get("Origin")
	site := r.Header.Get("Sec-Fetch-Site")
	if file == "" || r.Header.Get("X-Earth-Zoomies") != "key" ||
		(from != "" && from != origin) || (site != "" && site != "same-origin") ||
		(r.Method != http.MethodGet && from != origin) {
		http.Error(w, "Invalid key request", http.StatusForbidden)
		return
	}

	switch r.Method {
	case http.MethodGet:
		saved, err := os.ReadFile(file)
		if err != nil && !os.IsNotExist(err) {
			http.Error(w, "The key could not be read", http.StatusInternalServerError)
			return
		}
		key := strings.TrimSpace(string(saved))
		if !keyPattern.MatchString(key) {
			key = ""
		}
		w.Header().Set("X-Earth-Zoomies-Key-Store", "app")
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = io.WriteString(w, key)
	case http.MethodPut:
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256))
		if err != nil || !keyPattern.Match(body) {
			http.Error(w, "That is not a key", http.StatusBadRequest)
			return
		}
		if err := writePrivate(file, body); err != nil {
			http.Error(w, "The key could not be saved", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	case http.MethodDelete:
		if err := os.Remove(file); err != nil && !os.IsNotExist(err) {
			http.Error(w, "The key could not be removed", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	default:
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	}
}

// writePrivate replaces a file that only this user can read.
func writePrivate(file string, contents []byte) error {
	folder := filepath.Dir(file)
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return err
	}
	draft, err := os.CreateTemp(folder, "key-*") // created readable by this user only
	if err != nil {
		return err
	}
	defer os.Remove(draft.Name())
	_, err = draft.Write(contents)
	if closed := draft.Close(); err == nil {
		err = closed
	}
	if err != nil {
		return err
	}
	return os.Rename(draft.Name(), file)
}
