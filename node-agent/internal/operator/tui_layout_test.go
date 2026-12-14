package operator

import (
	"fmt"
	"image/color"
	"os"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
)

func TestTUILayoutFitsTerminalAcrossViews(t *testing.T) {
	for _, size := range []tea.WindowSizeMsg{{Width: 80, Height: 24}, {Width: 120, Height: 40}, {Width: 60, Height: 18}} {
		for tab := range 4 {
			t.Run(fmt.Sprintf("%dx%d/tab%d", size.Width, size.Height, tab), func(t *testing.T) {
				m, _ := connectedTUI()
				m, _ = send(m, size)
				m, _ = send(m, tuiKey(fmt.Sprint(tab+1)))
				for _, key := range []string{"", "enter", "esc", "n", "esc"} {
					if key != "" {
						m, _ = send(m, tuiKey(key))
					}
					lines := strings.Split(m.View().Content, "\n")
					if len(lines) > size.Height {
						t.Fatalf("screen has %d rows, terminal has %d", len(lines), size.Height)
					}
					for _, line := range lines {
						if ansi.StringWidth(line) > size.Width {
							t.Fatalf("screen line overflows: %q", line)
						}
					}
				}
			})
		}
	}
}

func TestTUIThemesAndMonochromeKeepStatusReadable(t *testing.T) {
	previous, existed := os.LookupEnv("NO_COLOR")
	_ = os.Unsetenv("NO_COLOR")
	t.Cleanup(func() {
		if existed {
			_ = os.Setenv("NO_COLOR", previous)
		} else {
			_ = os.Unsetenv("NO_COLOR")
		}
	})
	t.Setenv("TERM", "xterm-256color")
	m, _ := connectedTUI()
	m, _ = send(m, tea.BackgroundColorMsg{Color: color.Black})
	dark := m.View().Content
	m, _ = send(m, tea.BackgroundColorMsg{Color: color.White})
	light := m.View().Content
	if dark == light || ansi.Strip(dark) != ansi.Strip(light) {
		t.Fatal("theme must adapt colors without changing information")
	}
	t.Setenv("NO_COLOR", "1")
	m.renderContent()
	plain := m.View().Content
	if plain != ansi.Strip(plain) || !strings.Contains(plain, "CONNECTED") || !strings.Contains(plain, "unavailable") || !strings.Contains(plain, "[1 Overview]") {
		t.Fatal("monochrome output lost explicit status or emitted styling")
	}
	m.connected = false
	m.renderContent()
	if !strings.Contains(m.View().Content, "DISCONNECTED") {
		t.Fatal("disconnected state requires a text label")
	}
	m.connected = true
	m.snapshot.Report.Observed = time.Now().Add(-time.Minute)
	m.message = "An earlier action was accepted."
	m.renderContent()
	if !strings.Contains(m.View().Content, "stale metrics") {
		t.Fatal("stale samples must remain visible when a message occupies the footer")
	}
}

func TestTUISelectedRowStaysVisibleAfterResizeAndTabReturn(t *testing.T) {
	m, _ := connectedTUI()
	m.entries = nil
	for i := range 40 {
		entry := tuiEntry(fmt.Sprintf("game-%02d", i))
		entry.Definition.Name = strings.Repeat("Arena ", 10)
		m.entries = append(m.entries, entry)
	}
	m, _ = send(m, tuiKey("3"))
	for range 35 {
		m, _ = send(m, tuiKey("down"))
	}
	selected := m.selected[2]
	for _, message := range []tea.Msg{tea.WindowSizeMsg{Width: 120, Height: 40}, tuiKey("1"), tuiKey("3"), tea.WindowSizeMsg{Width: 80, Height: 24}} {
		m, _ = send(m, message)
		if m.tab == 2 && (m.selected[2] != selected || !strings.Contains(ansi.Strip(m.viewport.View()), "> ")) {
			t.Fatal("selected game was lost or left offscreen")
		}
	}
}
