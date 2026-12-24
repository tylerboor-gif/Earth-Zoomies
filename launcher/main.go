package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

const (
	preferredAddress = "127.0.0.1:41837"
	activityPath     = "/_earth_zoomies/activity"
	statusPath       = "/_earth_zoomies/status"
	scriptPath       = "/_earth_zoomies/launcher.js"
	keyPath          = "/_earth_zoomies/key"
	idleTimeout      = 5 * time.Minute
)

const heartbeat = `
const keepLauncherOpen = () => fetch('/_earth_zoomies/activity', {
  method: 'POST', cache: 'no-store', keepalive: true
}).catch(() => {});
keepLauncherOpen();
setInterval(keepLauncherOpen, 30000);
window.addEventListener('pageshow', keepLauncherOpen);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) keepLauncherOpen();
});
`

func main() {
	serving := len(os.Args) > 1 && os.Args[1] == "--serve"
	var err error
	if serving {
		err = serveFromArguments(os.Args[2:])
	} else {
		err = launch()
	}
	if err == nil {
		return
	}

	fmt.Fprintln(os.Stderr, err)
	if !serving && runtime.GOOS == "darwin" {
		// Finder launches the binary without a terminal. Pass the error as data.
		_ = exec.Command("/usr/bin/osascript", "-e",
			`on run argv
				display alert "Earth Zoomies could not start" message (item 1 of argv)
			end run`, err.Error()).Run()
	}
	os.Exit(1)
}

func launch() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	game := bundledGame(executable)
	if _, err := os.Stat(filepath.Join(game, "index.html")); err != nil {
		return errors.New("The game files are missing from the app. Extract a fresh copy of Earth Zoomies.")
	}

	// Hand the browser its URL, then let the local server follow the tab's lifetime.
	child := exec.Command(executable, "--serve", "--dist", game)
	address, err := child.StdoutPipe()
	if err != nil {
		return err
	}
	if err := child.Start(); err != nil {
		return err
	}
	defer address.Close()

	line, err := bufio.NewReader(address).ReadString('\n')
	if err != nil {
		_ = child.Wait()
		return errors.New("The local game server could not start.")
	}
	if err := exec.Command("/usr/bin/open", strings.TrimSpace(line)).Run(); err != nil {
		_ = child.Process.Kill()
		_ = child.Wait()
		return fmt.Errorf("Could not open the default browser: %w", err)
	}
	return child.Process.Release()
}

func bundledGame(executable string) string {
	return filepath.Join(filepath.Dir(executable), "..", "Resources", "game")
}

func serveFromArguments(args []string) error {
	flags := flag.NewFlagSet("serve", flag.ContinueOnError)
	dist := flags.String("dist", "", "path to the built game")
	idle := flags.Duration("idle", idleTimeout, "time before the server closes without game activity")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if *dist == "" {
		executable, err := os.Executable()
		if err != nil {
			return err
		}
		*dist = bundledGame(executable)
	}
	if *idle <= 0 {
		return errors.New("the idle timeout must be positive")
	}

	ctx, finish := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer finish()
	// The player's Google Maps key lives in their own settings folder, never beside the game.
	keyFile := ""
	if config, err := os.UserConfigDir(); err == nil {
		keyFile = filepath.Join(config, "Earth Zoomies", "google-maps-key")
	}
	return serveGame(ctx, *dist, keyFile, *idle, os.Stdout)
}

func serveGame(ctx context.Context, gamePath, keyFile string, idle time.Duration, ready io.Writer) error {
	index, err := os.ReadFile(filepath.Join(gamePath, "index.html"))
	if err != nil {
		return err
	}
	build := fmt.Sprintf("%x", sha256.Sum256(index))
	index = bytes.Replace(index, []byte("</body>"), []byte(
		"<script defer src=\""+scriptPath+"\"></script>\n</body>"), 1)

	// A stable browser origin preserves the player's settings across launches.
	listener, err := net.Listen("tcp4", preferredAddress)
	if err != nil {
		if alreadyServing(build) {
			_, err = fmt.Fprintln(ready, "http://"+preferredAddress+"/")
			return err
		}
		listener, err = net.Listen("tcp4", "127.0.0.1:0")
	}
	if err != nil {
		return err
	}
	defer listener.Close()

	address := listener.Addr().String()
	var lastActivity atomic.Int64
	touch := func() { lastActivity.Store(time.Now().UnixNano()) }
	touch()
	static := http.FileServer(http.Dir(gamePath))
	server := &http.Server{
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       45 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Host != address {
				http.Error(w, "Invalid local address", http.StatusForbidden)
				return
			}

			w.Header().Set("X-Content-Type-Options", "nosniff")
			switch r.URL.Path {
			case statusPath:
				w.Header().Set("X-Earth-Zoomies-Build", build)
				w.WriteHeader(http.StatusNoContent)
			case activityPath:
				if r.Method != http.MethodPost || r.Header.Get("Origin") != "http://"+address {
					http.Error(w, "Invalid game activity request", http.StatusForbidden)
					return
				}
				touch()
				w.WriteHeader(http.StatusNoContent)
			case keyPath:
				serveKey(w, r, "http://"+address, keyFile)
			case scriptPath:
				w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
				http.ServeContent(w, r, "launcher.js", time.Time{}, strings.NewReader(heartbeat))
			case "/", "/index.html":
				touch()
				w.Header().Set("Cache-Control", "no-cache")
				http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(index))
			default:
				static.ServeHTTP(w, r)
			}
		}),
	}

	result := make(chan error, 1)
	go func() { result <- server.Serve(listener) }()
	if _, err := fmt.Fprintln(ready, "http://"+address+"/"); err != nil {
		_ = server.Close()
		return err
	}

	ticker := time.NewTicker(max(time.Millisecond, min(idle/4, 15*time.Second)))
	defer ticker.Stop()
	for {
		select {
		case err := <-result:
			if errors.Is(err, http.ErrServerClosed) {
				return nil
			}
			return err
		case <-ctx.Done():
			return stopServer(server)
		case now := <-ticker.C:
			if now.Sub(time.Unix(0, lastActivity.Load())) >= idle {
				return stopServer(server)
			}
		}
	}
}

func alreadyServing(build string) bool {
	client := http.Client{
		Timeout:       400 * time.Millisecond,
		Transport:     &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	response, err := client.Get("http://" + preferredAddress + statusPath)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode == http.StatusNoContent &&
		response.Header.Get("X-Earth-Zoomies-Build") == build
}

func stopServer(server *http.Server) error {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	return server.Shutdown(ctx)
}
